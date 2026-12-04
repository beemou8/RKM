import { Router } from 'express';
import { queryLocal, getDbStatus } from '../lib/db.js';
import { fetchSupabase, updateSupabase } from '../lib/supabase.js';
import { sendWorkbook, styleHeaderRow } from '../lib/excel.js';
import ExcelJS from 'exceljs';
import { resolveCabang } from '../lib/cabang.js';

export const memberTipeRouter = Router();

export type MemberTipe = 'Aktif' | 'Sleeper' | 'Belum Aktivasi' | 'Tidak Aktif';
export type MemberTipeFilter = 'semua' | 'Aktif' | 'Member Pilihan' | 'Sleeper' | 'Belum Aktivasi' | 'Tidak Aktif' | 'butuh_visit';

export interface MemberTipeRow {
  kode_member: string;
  nama_member: string;
  advisor?: string | null;
  cabang?: string;
  belanja_pertama?: string | null;
  belanja_terakhir?: string | null;
  tipe: MemberTipe;
  member_pilihan?: boolean;
  lat?: number | null;
  lng?: number | null;
}

export interface MemberTipeTotals {
  aktif: number;
  sleeper: number;
  belum_aktivasi: number;
  tidak_aktif: number;
  member_pilihan: number;
  total: number;
}

function parseLimit(value: unknown): number {
  const parsed = Number(value ?? 250);
  if (!Number.isFinite(parsed)) return 250;
  return Math.min(Math.max(Math.trunc(parsed), 1), 5000);
}

function parseTipe(value: unknown): MemberTipeFilter {
  const tipe = String(value ?? 'semua');
  const allowed: MemberTipeFilter[] = ['semua', 'Aktif', 'Member Pilihan', 'Sleeper', 'Belum Aktivasi', 'Tidak Aktif', 'butuh_visit'];
  return allowed.includes(tipe as MemberTipeFilter) ? (tipe as MemberTipeFilter) : 'semua';
}

function parsePeriode(req: any) {
  const now = new Date();
  const bulan = Math.min(Math.max(parseInt(String(req.query.bulan || now.getMonth() + 1), 10), 1), 12);
  const tahun = parseInt(String(req.query.tahun || now.getFullYear()), 10);
  return { bulan, tahun };
}

function parseCoords(koordinat: string | null | undefined): { lat: number | null; lng: number | null } {
  if (!koordinat) return { lat: null, lng: null };
  const parts = String(koordinat).split(',');
  if (parts.length !== 2) return { lat: null, lng: null };
  const lat = parseFloat(parts[0].trim());
  const lng = parseFloat(parts[1].trim());
  if (Number.isNaN(lat) || Number.isNaN(lng) || Math.abs(lat) < 0.01 || Math.abs(lng) < 0.01) {
    return { lat: null, lng: null };
  }
  return { lat, lng };
}

const KLASIFIKASI_CTE = `
  WITH klas AS (
    SELECT
      cust.cus_kodemember   AS kode_member,
      cust.cus_namamember   AS nama_member,
      cust.cus_pic_member   AS advisor,
      crm.crm_koordinat     AS koordinat,
      TO_CHAR(b.belanja_pertama, 'YYYY-MM-DD')  AS belanja_pertama,
      TO_CHAR(b.belanja_terakhir, 'YYYY-MM-DD') AS belanja_terakhir,
      CASE
        WHEN cust.cus_recordid = '1' THEN 'Tidak Aktif'
        WHEN b.belanja_pertama IS NULL THEN 'Belum Aktivasi'
        WHEN b.belanja_terakhir < CURRENT_DATE - INTERVAL '3 months' THEN 'Sleeper'
        ELSE 'Aktif'
      END AS tipe
    FROM tbmaster_customer cust
    LEFT JOIN tbmaster_customercrm crm ON cust.cus_kodemember = crm.crm_kodemember
    LEFT JOIN (
      SELECT
        jh_cus_kodemember,
        DATE_TRUNC('day', MIN(jh_transactiondate)) AS belanja_pertama,
        DATE_TRUNC('day', MAX(jh_transactiondate)) AS belanja_terakhir
      FROM tbtr_jualheader
      WHERE jh_cus_kodemember IS NOT NULL
      GROUP BY jh_cus_kodemember
    ) b ON cust.cus_kodemember = b.jh_cus_kodemember
    WHERE cust.cus_kodeigr = $1
      AND cust.cus_namamember <> 'NEW'
  )
`;

async function getPilihanCodes(cabang: string): Promise<string[]> {
  const rows = await fetchSupabase<any>(
    `tbtr_member_pilihan?select=kode_member&cabang=eq.${encodeURIComponent(cabang)}&order=advisor.asc,kode_member.asc`
  ).catch(() => []);
  return Array.from(new Set((rows || []).map((r: any) => String(r.kode_member || '').trim().toUpperCase()).filter(Boolean)));
}

async function getTokoCabang(cabang: string): Promise<{ nama_toko?: string; lat: number; lng: number } | null> {
  try {
    const rows = await fetchSupabase<any>(`tbmaster_tikortoko?cabang=ilike.${encodeURIComponent(cabang)}&limit=1`);
    if (rows && rows[0] && rows[0].latitude && rows[0].longitude) {
      return {
        nama_toko: rows[0].nama_toko || `Cabang ${cabang}`,
        lat: parseFloat(rows[0].latitude),
        lng: parseFloat(rows[0].longitude),
      };
    }
  } catch {}
  return null;
}

async function queryMemberRows(cabang: string, tipe: MemberTipeFilter, limit: number, pilihanCodes: string[], search: string = ''): Promise<MemberTipeRow[]> {
  const searchPattern = search.trim() ? `%${search.trim().toLowerCase()}%` : '';
  let rows: any[] = [];
  if (tipe === 'Member Pilihan') {
    if (pilihanCodes.length === 0) return [];
    rows = await queryLocal<any>(
      `${KLASIFIKASI_CTE}
       SELECT kode_member, nama_member, advisor, koordinat, belanja_pertama, belanja_terakhir, tipe
       FROM klas
       WHERE UPPER(kode_member) = ANY($2::text[])
         AND ($4 = '' OR LOWER(kode_member) LIKE $4 OR LOWER(nama_member) LIKE $4 OR LOWER(COALESCE(advisor, '')) LIKE $4)
       ORDER BY advisor ASC NULLS LAST, nama_member ASC
       LIMIT $3`,
      [cabang, pilihanCodes, limit, searchPattern]
    );
  } else {
    rows = await queryLocal<any>(
      `${KLASIFIKASI_CTE}
       SELECT kode_member, nama_member, advisor, koordinat, belanja_pertama, belanja_terakhir, tipe
       FROM klas
       WHERE (($2 = 'semua')
          OR ($2 = 'butuh_visit' AND tipe IN ('Sleeper', 'Belum Aktivasi'))
          OR (tipe = $2))
         AND ($4 = '' OR LOWER(kode_member) LIKE $4 OR LOWER(nama_member) LIKE $4 OR LOWER(COALESCE(advisor, '')) LIKE $4)
       ORDER BY
         CASE WHEN $2 = 'Sleeper' THEN belanja_terakhir END ASC NULLS FIRST,
         belanja_terakhir DESC NULLS LAST,
         nama_member ASC
       LIMIT $3`,
      [cabang, tipe, limit, searchPattern]
    );
  }
  const pilihanSet = new Set(pilihanCodes);
  return rows.map((r) => {
    const coords = parseCoords(r.koordinat);
    return {
      kode_member: r.kode_member,
      nama_member: r.nama_member,
      advisor: r.advisor,
      belanja_pertama: r.belanja_pertama,
      belanja_terakhir: r.belanja_terakhir,
      tipe: r.tipe,
      member_pilihan: tipe === 'Member Pilihan' ? true : pilihanSet.has(String(r.kode_member || '').trim().toUpperCase()),
      lat: coords.lat,
      lng: coords.lng,
    };
  });
}

async function queryTotals(cabang: string, memberPilihan: number): Promise<MemberTipeTotals> {
  const rows = await queryLocal<any>(
    `${KLASIFIKASI_CTE}
     SELECT
       COUNT(*) FILTER (WHERE tipe = 'Aktif')           AS aktif,
       COUNT(*) FILTER (WHERE tipe = 'Sleeper')         AS sleeper,
       COUNT(*) FILTER (WHERE tipe = 'Belum Aktivasi')  AS belum_aktivasi,
       COUNT(*) FILTER (WHERE tipe = 'Tidak Aktif')     AS tidak_aktif,
       COUNT(*)                                          AS total
     FROM klas`,
    [cabang]
  );
  const r = rows[0] || {};
  return {
    aktif: Number(r.aktif) || 0,
    sleeper: Number(r.sleeper) || 0,
    belum_aktivasi: Number(r.belum_aktivasi) || 0,
    tidak_aktif: Number(r.tidak_aktif) || 0,
    member_pilihan: memberPilihan,
    total: Number(r.total) || 0,
  };
}

memberTipeRouter.get('/', async (req, res) => {
  try {
    const branch = resolveCabang(req.query.cabang);
    if (!branch.ok) {
      res.status(403).json({ error: branch.reason, cabang: branch.cabang });
      return;
    }
    const cabang = branch.cabang;
    const tipe = parseTipe(req.query.tipe);
    const limit = parseLimit(req.query.limit);
    const search = String(req.query.search || '').trim();
    const { bulan, tahun } = parsePeriode(req);
    const pilihanCodes = await getPilihanCodes(cabang);
    const [data, totals, toko_cabang] = await Promise.all([
      queryMemberRows(cabang, tipe, limit, pilihanCodes, search),
      queryTotals(cabang, pilihanCodes.length),
      getTokoCabang(cabang),
    ]);
    res.json({ data, totals, toko_cabang, bulan, tahun, db_lokal_connected: getDbStatus().connected });
  } catch (err: any) {
    console.error('[member-tipe] GET error:', err);
    res.status(500).json({ error: err?.message || 'Gagal mengambil data member tipe' });
  }
});

memberTipeRouter.get('/export', async (req, res) => {
  try {
    const branch = resolveCabang(req.query.cabang);
    if (!branch.ok) {
      res.status(403).json({ error: branch.reason, cabang: branch.cabang });
      return;
    }
    const cabang = branch.cabang;
    const { bulan, tahun } = parsePeriode(req);
    const tipe = parseTipe(req.query.tipe || 'semua');
    const pilihanCodes = await getPilihanCodes(cabang);
    const data = await queryMemberRows(cabang, tipe, 10000, pilihanCodes);

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Tipe Member');
    ws.addRow([`Data Tipe Member - Cabang ${cabang}`]);
    ws.addRow([`Filter: ${tipe === 'semua' ? 'Semua Member' : tipe}`]);
    ws.addRow([]);
    const header = ws.addRow(['Kode Member', 'Nama Member', 'Advisor', 'Belanja Pertama', 'Belanja Terakhir', 'Tipe', 'Member Pilihan', 'Latitude', 'Longitude']);
    styleHeaderRow(header);
    for (const row of data) {
      ws.addRow([
        row.kode_member,
        row.nama_member,
        row.advisor || '-',
        row.belanja_pertama || '-',
        row.belanja_terakhir || '-',
        row.tipe,
        row.member_pilihan ? 'YA' : '-',
        row.lat ?? '-',
        row.lng ?? '-',
      ]);
    }
    ws.columns.forEach((c) => (c.width = 22));
    await sendWorkbook(res, wb, `Tipe_Member_${cabang}_${tahun}_${String(bulan).padStart(2, '0')}.xlsx`);
  } catch (err: any) {
    console.error('[member-tipe] export error:', err);
    res.status(500).json({ error: err?.message || 'Gagal export data member tipe' });
  }
});

const VALID_TIPE_MEMBER = new Set<MemberTipe>(['Aktif', 'Sleeper', 'Belum Aktivasi', 'Tidak Aktif']);

function normalizeUploadedTipe(raw: string): MemberTipe | null {
  const v = raw.trim().toLowerCase();
  if (!v) return null;
  if (v.startsWith('sleep')) return 'Sleeper';
  if (v.includes('tidak aktif') || v.includes('tidak_aktif') || v.includes('nonaktif') || v.includes('non-aktif') || v.includes('non aktif')) {
    return 'Tidak Aktif';
  }
  if (v.startsWith('belum')) return 'Belum Aktivasi';
  if (v.startsWith('aktif')) return 'Aktif';
  return null;
}

function excelCellToText(cell: ExcelJS.CellValue): string {
  if (cell === null || cell === undefined) return '';
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  if (typeof cell === 'object' && 'text' in (cell as any)) {
    return String((cell as any).text || '').trim();
  }
  if (typeof cell === 'object' && 'result' in (cell as any)) {
    return String((cell as any).result ?? '').trim();
  }
  return String(cell).trim();
}

memberTipeRouter.get('/upload-template', async (req, res) => {
  try {
    const requestedTipe = normalizeUploadedTipe(String(req.query.tipe || ''));
    const sampleTipe = requestedTipe || 'Sleeper';

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Tipe Member');
    const header = ws.addRow(['Kode Member', 'Tipe Member']);
    styleHeaderRow(header);
    ws.addRow(['2T000123', sampleTipe]);
    ws.columns = [{ width: 20 }, { width: 22 }];
    ws.getColumn(1).numFmt = '@';

    const ws2 = wb.addWorksheet('Petunjuk');
    const title = ws2.addRow(['Petunjuk Upload Tipe Member']);
    title.getCell(1).font = { bold: true, size: 13 };
    ws2.addRow([]);
    [
      '1. Kolom A (Kode Member) wajib diisi dengan kode member yang terdaftar di cabang.',
      '2. Kolom B (Tipe Member) dapat diisi: Aktif, Sleeper, Belum Aktivasi, atau Tidak Aktif.',
      '3. Jika mengupload daftar member untuk 1 kategori khusus (misal Sleeper atau Tidak Aktif), kolom B boleh dikosongkan dan pilih Target Tipe di menu upload.',
      '4. Setelah upload, sistem menampilkan preview data member terlebih dahulu sebelum tombol Terapkan dijalankan.',
      '5. Hapus baris contoh sebelum mengupload data asli.',
    ].forEach((p) => {
      const row = ws2.addRow([p]);
      row.getCell(1).alignment = { wrapText: true, vertical: 'top' };
    });
    ws2.getColumn(1).width = 100;

    const suffix = requestedTipe ? requestedTipe.replace(/\s+/g, '_') : 'Tipe_Member';
    await sendWorkbook(res, wb, `Template_Upload_${suffix}.xlsx`);
  } catch (err: any) {
    console.error('[member-tipe] upload-template error:', err);
    res.status(500).json({ error: err?.message || 'Gagal membuat template upload' });
  }
});

memberTipeRouter.post('/upload-preview', async (req, res) => {
  try {
    const branch = resolveCabang(req.body?.cabang);
    if (!branch.ok) {
      res.status(403).json({ error: branch.reason, cabang: branch.cabang });
      return;
    }
    const cabang = branch.cabang;
    const { fileBase64, defaultTipe, forceDefaultTipe } = req.body || {};
    if (!fileBase64) {
      res.status(400).json({ error: 'File tidak ditemukan. Pilih file .xlsx terlebih dahulu.' });
      return;
    }

    const fallbackTipe = defaultTipe ? normalizeUploadedTipe(String(defaultTipe)) : null;
    if (defaultTipe && defaultTipe !== 'dari_file' && !fallbackTipe) {
      res.status(400).json({ error: 'Target tipe member tidak valid.' });
      return;
    }

    const buffer = Buffer.from(String(fileBase64).split(',').pop() || '', 'base64');
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(buffer as any);
    } catch {
      res.status(400).json({ error: 'File tidak valid. Pastikan file berformat .xlsx.' });
      return;
    }

    const ws = wb.worksheets[0];
    if (!ws) {
      res.status(400).json({ error: 'Sheet data tidak ditemukan di file.' });
      return;
    }

    const parsed: Array<{ row: number; kode_member: string; tipe_baru: MemberTipe }> = [];
    const skipped: Array<{ row: number; kode_member: string; reason: string }> = [];
    const seen = new Set<string>();

    ws.eachRow((row, rowNumber) => {
      const col1 = excelCellToText(row.getCell(1).value);
      const col2 = excelCellToText(row.getCell(2).value);
      if (!col1 && !col2) return;

      // Lewati baris header jika kolom 1 berisi kata header standar
      if (rowNumber === 1 && /kode|member|customer|id/i.test(col1)) {
        return;
      }

      const kodeMember = col1.toUpperCase();
      if (!kodeMember) {
        skipped.push({ row: rowNumber, kode_member: '-', reason: 'Kode Member kosong.' });
        return;
      }
      if (seen.has(kodeMember)) {
        skipped.push({ row: rowNumber, kode_member: kodeMember, reason: 'Kode Member duplikat di file.' });
        return;
      }

      const parsedCol2 = col2 ? normalizeUploadedTipe(col2) : null;
      let targetTipe: MemberTipe | null = null;
      if (forceDefaultTipe && fallbackTipe) {
        targetTipe = fallbackTipe;
      } else if (col2) {
        targetTipe = parsedCol2;
      } else {
        targetTipe = fallbackTipe;
      }

      if (!targetTipe || !VALID_TIPE_MEMBER.has(targetTipe)) {
        skipped.push({
          row: rowNumber,
          kode_member: kodeMember,
          reason: col2
            ? `Tipe Member "${col2}" tidak dikenali (gunakan: Aktif, Sleeper, Belum Aktivasi, atau Tidak Aktif).`
            : 'Tipe Member kosong dan target tipe belum dipilih.',
        });
        return;
      }

      seen.add(kodeMember);
      parsed.push({ row: rowNumber, kode_member: kodeMember, tipe_baru: targetTipe });
    });

    if (parsed.length === 0 && skipped.length === 0) {
      res.status(400).json({ error: 'File tidak berisi baris data yang dapat diproses.' });
      return;
    }

    const codes = parsed.map((p) => p.kode_member);
    const [dbRows, pilihanCodes] = await Promise.all([
      codes.length > 0
        ? queryLocal<any>(
            `${KLASIFIKASI_CTE}
             SELECT UPPER(kode_member) AS kode_member, nama_member, advisor, belanja_terakhir, tipe
             FROM klas
             WHERE UPPER(kode_member) = ANY($2::text[])`,
            [cabang, codes]
          ).catch(() => [])
        : Promise.resolve([]),
      getPilihanCodes(cabang),
    ]);

    const dbMap = new Map<string, any>();
    for (const r of dbRows || []) {
      dbMap.set(String(r.kode_member || '').trim().toUpperCase(), r);
    }
    const pilihanSet = new Set(pilihanCodes);

    const preview: Array<{
      row: number;
      kode_member: string;
      nama_member: string;
      advisor: string | null;
      belanja_terakhir: string | null;
      tipe_sekarang: MemberTipe | null;
      tipe_baru: MemberTipe;
      member_pilihan: boolean;
      status: 'valid' | 'not_found';
    }> = [];

    for (const item of parsed) {
      const match = dbMap.get(item.kode_member);
      if (!match) {
        skipped.push({
          row: item.row,
          kode_member: item.kode_member,
          reason: `Kode ${item.kode_member} tidak ditemukan di master cabang ${cabang}.`,
        });
        continue;
      }
      preview.push({
        row: item.row,
        kode_member: item.kode_member,
        nama_member: match.nama_member || item.kode_member,
        advisor: match.advisor || null,
        belanja_terakhir: match.belanja_terakhir || null,
        tipe_sekarang: match.tipe || null,
        tipe_baru: item.tipe_baru,
        member_pilihan: pilihanSet.has(item.kode_member),
        status: 'valid',
      });
    }

    res.json({
      success: true,
      cabang,
      total_baris: parsed.length + skipped.length,
      valid_count: preview.length,
      skipped_count: skipped.length,
      preview,
      skipped,
    });
  } catch (err: any) {
    console.error('[member-tipe] upload-preview error:', err);
    res.status(500).json({ error: err?.message || 'Gagal memproses preview file upload' });
  }
});

memberTipeRouter.post('/apply-tipe', async (req, res) => {
  try {
    const branch = resolveCabang(req.body?.cabang);
    if (!branch.ok) {
      res.status(403).json({ error: branch.reason, cabang: branch.cabang });
      return;
    }
    const cabang = branch.cabang;
    const items: Array<{ kode_member: string; tipe: string }> = req.body?.items || [];
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Tidak ada member yang dipilih.' });
      return;
    }

    // Kelompokkan per tipe agar update ke Supabase cukup dalam batch per 80 kode member
    const grouped = new Map<MemberTipe, string[]>();
    const invalidCodes: string[] = [];

    for (const item of items) {
      const kode = String(item.kode_member || '').trim().toUpperCase();
      const tipe = normalizeUploadedTipe(String(item.tipe || ''));
      if (!kode) continue;
      if (!tipe || !VALID_TIPE_MEMBER.has(tipe)) {
        invalidCodes.push(kode);
        continue;
      }
      const list = grouped.get(tipe) || [];
      if (!list.includes(kode)) list.push(kode);
      grouped.set(tipe, list);
    }

    const gagal: string[] = [...invalidCodes];
    let count = 0;
    const CHUNK_SIZE = 80;

    for (const [tipe, codes] of grouped.entries()) {
      for (let i = 0; i < codes.length; i += CHUNK_SIZE) {
        const chunk = codes.slice(i, i + CHUNK_SIZE);
        const inList = chunk.map((c) => encodeURIComponent(c)).join(',');
        try {
          await updateSupabase(
            'tbtr_jadwal_bulanan',
            `kode_member=in.(${inList})&cabang=eq.${encodeURIComponent(cabang)}&tipe_member=neq.Member%20Pilihan`,
            { tipe_member: tipe }
          );
          count += chunk.length;
        } catch {
          // Fallback satu per satu jika batch gagal
          for (const kode of chunk) {
            try {
              await updateSupabase(
                'tbtr_jadwal_bulanan',
                `kode_member=eq.${encodeURIComponent(kode)}&cabang=eq.${encodeURIComponent(cabang)}&tipe_member=neq.Member%20Pilihan`,
                { tipe_member: tipe }
              );
              count++;
            } catch {
              gagal.push(kode);
            }
          }
        }
      }
    }

    res.json({ success: true, count, gagal });
  } catch (err: any) {
    console.error('[member-tipe] apply-tipe error:', err);
    res.status(500).json({ error: err?.message || 'Gagal menerapkan tipe member' });
  }
});
