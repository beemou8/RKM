import { useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { MapContainer, Marker, Popup, CircleMarker } from 'react-leaflet';
import L from 'leaflet';
import { CartoTileLayer, FitBounds, FlyTo } from '../components/mapUtils';
import {
  Users, UserCheck, Star, Moon, UserX, FileSpreadsheet, UploadCloud, Download,
  X, Tag, Search, MapPin, List, ExternalLink, Navigation, Copy, Check, RotateCcw,
  Layers, Building2
} from 'lucide-react';
import {
  fetchMemberTipe, exportMemberTipeUrl, applyTipeMember,
  memberTipeUploadTemplateUrl, previewUploadTipeMember, type TipeMemberUploadPreviewResult,
  memberPilihanTemplateUrl, uploadMemberPilihan, type MemberPilihanUploadResult,
} from '../lib/api';
import type { MemberTipeRow, TipeMember as MemberTipeValue } from '../types';
import { Card, CardHeader, StatCard, Badge, EmptyState, Button, Select, Pagination } from '../components/ui';
import type { LayoutContext } from '../components/Layout';

const TONE: Record<string, 'emerald' | 'amber' | 'rose' | 'slate'> = {
  Aktif: 'emerald',
  Sleeper: 'amber',
  'Belum Aktivasi': 'rose',
  'Tidak Aktif': 'slate',
};

const STATUS_CONFIG: Record<string, { color: string; border: string; label: string }> = {
  Aktif: { color: '#10b981', border: '#059669', label: 'Aktif' },
  Sleeper: { color: '#f59e0b', border: '#d97706', label: 'Sleeper (>3 bln)' },
  'Belum Aktivasi': { color: '#f43f5e', border: '#e11d48', label: 'Belum Aktivasi' },
  'Tidak Aktif': { color: '#64748b', border: '#475569', label: 'Tidak Aktif' },
};

const storeBranchIcon = L.divIcon({
  className: 'branch-marker',
  html: `<div style="background:#2563eb;color:#ffffff;border-radius:50%;width:32px;height:32px;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:bold;border:2.5px solid #ffffff;box-shadow:0 3px 8px rgba(0,0,0,0.35);cursor:pointer;" title="Pusat Cabang">CAB</div>`,
  iconSize: [32, 32],
  iconAnchor: [16, 16],
  popupAnchor: [0, -16],
});

type FilterTipe = 'semua' | 'Aktif' | 'Member Pilihan' | 'Sleeper' | 'Belum Aktivasi' | 'Tidak Aktif';
const now = new Date();

export default function TipeMember() {
  const { cabang } = useOutletContext<LayoutContext>();
  const [data, setData] = useState<MemberTipeRow[]>([]);
  const [tokoCabang, setTokoCabang] = useState<{ nama_toko?: string; lat: number; lng: number } | null>(null);
  const [totals, setTotals] = useState({ aktif: 0, sleeper: 0, belum_aktivasi: 0, tidak_aktif: 0, member_pilihan: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterTipe, setFilterTipe] = useState<FilterTipe>('semua');
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [showApplyModal, setShowApplyModal] = useState(false);
  const [showUploadTipeModal, setShowUploadTipeModal] = useState(false);
  const [uploadPresetTipe, setUploadPresetTipe] = useState<'dari_file' | MemberTipeValue>('dari_file');
  const [applyFeedback, setApplyFeedback] = useState<string | null>(null);
  const [showPilihanModal, setShowPilihanModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [bulan, setBulan] = useState(String(now.getMonth() + 1).padStart(2, '0'));
  const [tahun, setTahun] = useState(String(now.getFullYear()));
  const [refreshKey, setRefreshKey] = useState(0);

  // Map state
  const [viewMode, setViewMode] = useState<'table' | 'map'>('table');
  const [advisorFilter, setAdvisorFilter] = useState<string>('semua');
  const [statusFilter, setStatusFilter] = useState({
    Aktif: true,
    Sleeper: true,
    'Belum Aktivasi': true,
    'Tidak Aktif': false,
    'Member Pilihan': false,
  });
  const [selectedMember, setSelectedMember] = useState<MemberTipeRow | null>(null);
  const [flyPoint, setFlyPoint] = useState<[number, number] | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setData([]);
    setChecked({});

    fetchMemberTipe(cabang, { limit: 3000, tipe: filterTipe, bulan, tahun, search: debouncedSearch })
      .then((r) => {
        if (cancelled) return;
        setData(r.data);
        setTotals(r.totals);
        if (r.toko_cabang) setTokoCabang(r.toko_cabang);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [cabang, filterTipe, bulan, tahun, debouncedSearch, refreshKey]);

  const filteredTotal = useMemo(() => {
    if (filterTipe === 'Aktif') return totals.aktif;
    if (filterTipe === 'Member Pilihan') return totals.member_pilihan;
    if (filterTipe === 'Sleeper') return totals.sleeper;
    if (filterTipe === 'Belum Aktivasi') return totals.belum_aktivasi;
    if (filterTipe === 'Tidak Aktif') return totals.tidak_aktif;
    return totals.total;
  }, [filterTipe, totals]);

  const filteredData = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return data;
    return data.filter(
      (d) =>
        (d.kode_member || '').toLowerCase().includes(q) ||
        (d.nama_member || '').toLowerCase().includes(q) ||
        (d.advisor || '').toLowerCase().includes(q) ||
        (d.tipe || '').toLowerCase().includes(q)
    );
  }, [data, searchQuery]);

  const pagedData = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredData.slice(start, start + pageSize);
  }, [filteredData, page, pageSize]);

  const selectedRows = useMemo(() => filteredData.filter((d) => checked[d.kode_member]), [filteredData, checked]);
  const toggleAll = () => {
    const allChecked = pagedData.length > 0 && pagedData.every((d) => checked[d.kode_member]);
    const next = { ...checked };
    pagedData.forEach((d) => (next[d.kode_member] = !allChecked));
    setChecked(next);
  };

  const advisorList = useMemo(() => {
    const set = new Set<string>();
    for (const d of data) {
      if (d.advisor) set.add(d.advisor.toUpperCase());
    }
    return Array.from(set).sort();
  }, [data]);

  const withCoordsCount = useMemo(() => data.filter((d) => d.lat && d.lng).length, [data]);

  const mapPoints = useMemo(() => {
    return filteredData.filter((d) => {
      if (!d.lat || !d.lng) return false;
      if (advisorFilter !== 'semua' && (d.advisor || '').toUpperCase() !== advisorFilter) return false;
      if (statusFilter['Member Pilihan'] && !d.member_pilihan) return false;
      if (!statusFilter[d.tipe as keyof typeof statusFilter]) return false;
      return true;
    });
  }, [filteredData, advisorFilter, statusFilter]);

  const mapBoundsPoints = useMemo<[number, number][]>(() => {
    const pts = mapPoints.map((d) => [d.lat!, d.lng!] as [number, number]);
    if (tokoCabang?.lat && tokoCabang?.lng) {
      pts.push([tokoCabang.lat, tokoCabang.lng]);
    }
    return pts;
  }, [mapPoints, tokoCabang]);

  const copyCoords = (lat: number, lng: number, code: string) => {
    const text = `${lat},${lng}`;
    navigator.clipboard?.writeText(text);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const tabs: Array<{ value: FilterTipe; label: string; count: number; icon: any }> = [
    { value: 'semua', label: 'Semua Member', count: totals.total, icon: Users },
    { value: 'Aktif', label: 'Member Aktif', count: totals.aktif, icon: UserCheck },
    { value: 'Member Pilihan', label: 'Member Pilihan', count: totals.member_pilihan, icon: Star },
    { value: 'Sleeper', label: 'Sleeper', count: totals.sleeper, icon: Moon },
    { value: 'Belum Aktivasi', label: 'Belum Aktivasi', count: totals.belum_aktivasi, icon: UserX },
    { value: 'Tidak Aktif', label: 'Tidak Aktif', count: totals.tidak_aktif, icon: UserX },
  ];

  const handleSelectTab = (tabValue: FilterTipe) => {
    setFilterTipe(tabValue);
    setPage(1);
  };

  return (
    <div className="max-w-[1600px] mx-auto space-y-4">
      {/* Header Card */}
      <Card className="p-4 sm:p-5">
        <div className="flex flex-col xl:flex-row gap-4 xl:items-center justify-between">
          <div>
            <h1 className="font-display text-xl font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Users className="w-5 h-5 text-blue-400" /> Tipe Member
            </h1>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Cabang <span className="text-amber-400 font-semibold">{cabang}</span> &middot; Klasifikasi member berdasarkan histori transaksi dan target kunjungan.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            {/* View Mode Toggle */}
            <div className="flex items-center gap-1 bg-[var(--wash-1)] p-1 rounded-xl border border-[var(--border)] mr-1">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  viewMode === 'table'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <List className="w-3.5 h-3.5" /> Tabel Data
              </button>
              <button
                type="button"
                onClick={() => setViewMode('map')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  viewMode === 'map'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <MapPin className="w-3.5 h-3.5" /> Peta Zonasi
              </button>
            </div>

            <Select value={bulan} onChange={(e) => setBulan(e.target.value)} className="w-28 text-xs">
              {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((m) => (
                <option key={m} value={m}>Bulan {m}</option>
              ))}
            </Select>
            <Select value={tahun} onChange={(e) => setTahun(e.target.value)} className="w-24 text-xs">
              {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((y) => (
                <option key={y} value={String(y)}>{y}</option>
              ))}
            </Select>
            <Button variant="primary" onClick={() => setShowPilihanModal(true)}>
              <Star className="w-3.5 h-3.5" /> Upload Member Pilihan
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setUploadPresetTipe(
                  filterTipe === 'Aktif' || filterTipe === 'Sleeper' || filterTipe === 'Belum Aktivasi' || filterTipe === 'Tidak Aktif'
                    ? filterTipe
                    : 'dari_file'
                );
                setShowUploadTipeModal(true);
              }}
            >
              <UploadCloud className="w-3.5 h-3.5" /> Upload Tipe Member
            </Button>
            <a href={exportMemberTipeUrl(cabang, bulan, tahun, filterTipe)}>
              <Button variant="success">
                <FileSpreadsheet className="w-3.5 h-3.5" /> Export Excel
              </Button>
            </a>
          </div>
        </div>
      </Card>

      {/* Ringkasan Stat Cards (Dapat Diklik untuk Filter Langsung) */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <div
          onClick={() => handleSelectTab('semua')}
          className={`cursor-pointer rounded-2xl transition-all hover:-translate-y-0.5 ${
            filterTipe === 'semua' ? 'ring-2 ring-blue-500/70 shadow-sm' : ''
          }`}
        >
          <StatCard
            icon={Users}
            tone="slate"
            label="Total Member"
            value={totals.total.toLocaleString('id-ID')}
          />
        </div>
        <div
          onClick={() => handleSelectTab('Aktif')}
          className={`cursor-pointer rounded-2xl transition-all hover:-translate-y-0.5 ${
            filterTipe === 'Aktif' ? 'ring-2 ring-emerald-500/70 shadow-sm' : ''
          }`}
        >
          <StatCard
            icon={UserCheck}
            tone="emerald"
            label="Member Aktif"
            value={totals.aktif.toLocaleString('id-ID')}
          />
        </div>
        <div
          onClick={() => handleSelectTab('Member Pilihan')}
          className={`cursor-pointer rounded-2xl transition-all hover:-translate-y-0.5 ${
            filterTipe === 'Member Pilihan' ? 'ring-2 ring-blue-500/70 shadow-sm' : ''
          }`}
        >
          <StatCard
            icon={Star}
            tone="blue"
            label="Member Pilihan (2x)"
            value={totals.member_pilihan.toLocaleString('id-ID')}
          />
        </div>
        <div
          onClick={() => handleSelectTab('Sleeper')}
          className={`cursor-pointer rounded-2xl transition-all hover:-translate-y-0.5 ${
            filterTipe === 'Sleeper' ? 'ring-2 ring-amber-500/70 shadow-sm' : ''
          }`}
        >
          <StatCard
            icon={Moon}
            tone="amber"
            label="Sleeper (>3 bln)"
            value={totals.sleeper.toLocaleString('id-ID')}
          />
        </div>
        <div
          onClick={() => handleSelectTab('Belum Aktivasi')}
          className={`cursor-pointer rounded-2xl transition-all hover:-translate-y-0.5 ${
            filterTipe === 'Belum Aktivasi' ? 'ring-2 ring-rose-500/70 shadow-sm' : ''
          }`}
        >
          <StatCard
            icon={UserX}
            tone="rose"
            label="Belum Aktivasi"
            value={totals.belum_aktivasi.toLocaleString('id-ID')}
          />
        </div>
        <div
          onClick={() => handleSelectTab('Tidak Aktif')}
          className={`cursor-pointer rounded-2xl transition-all hover:-translate-y-0.5 ${
            filterTipe === 'Tidak Aktif' ? 'ring-2 ring-slate-500/70 shadow-sm' : ''
          }`}
        >
          <StatCard
            icon={UserX}
            tone="slate"
            label="Tidak Aktif"
            value={totals.tidak_aktif.toLocaleString('id-ID')}
          />
        </div>
      </div>

      {/* Tabs Filter Bar */}
      <Card className="p-1.5">
        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = filterTipe === tab.value;
            return (
              <button
                key={tab.value}
                onClick={() => handleSelectTab(tab.value)}
                className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors flex items-center gap-2 cursor-pointer ${
                  active
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                    : 'bg-[var(--wash-1)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                  active ? 'bg-white/20 text-white' : 'bg-[var(--bg-card)] text-[var(--text-secondary)]'
                }`}>
                  {tab.count.toLocaleString('id-ID')}
                </span>
              </button>
            );
          })}
        </div>
      </Card>

      {error && (
        <Card className="p-4 border-rose-500/30 bg-rose-500/5">
          <p className="text-sm text-rose-400">{error}</p>
        </Card>
      )}

      {applyFeedback && (
        <Card className="p-3.5 border-emerald-500/30 bg-emerald-500/10 flex items-center justify-between gap-3">
          <p className="text-xs font-medium text-emerald-400 flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" /> {applyFeedback}
          </p>
          <button
            type="button"
            onClick={() => setApplyFeedback(null)}
            className="text-emerald-400/80 hover:text-emerald-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </Card>
      )}

      {/* Konten: Peta Zonasi vs Tabel Data */}
      {viewMode === 'map' ? (
        <Card className="overflow-hidden border border-[var(--border)]">
          {/* Map Toolbar */}
          <div className="p-3.5 border-b border-[var(--border)] bg-[var(--wash-1)] space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Advisor & Search */}
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] font-medium">
                  <Layers className="w-3.5 h-3.5 text-blue-400" />
                  <span>Advisor:</span>
                </div>
                <Select
                  value={advisorFilter}
                  onChange={(e) => setAdvisorFilter(e.target.value)}
                  className="w-40 text-xs py-1"
                >
                  <option value="semua">Semua Advisor</option>
                  {advisorList.map((adv) => (
                    <option key={adv} value={adv}>{adv}</option>
                  ))}
                </Select>

                <div className="relative w-64">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    placeholder="Cari toko / kode member di peta..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-8 pr-3 py-1 text-xs rounded-lg border border-[var(--border)] bg-[var(--bg-card)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>

              {/* Stats & Reset */}
              <div className="flex items-center gap-2">
                <span className="text-xs text-[var(--text-muted)]">
                  Menampilkan <strong className="text-[var(--text-primary)]">{mapPoints.length.toLocaleString('id-ID')}</strong> titik ({withCoordsCount.toLocaleString('id-ID')} terpetakan)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFlyPoint(null);
                    setSelectedMember(null);
                    setResetSignal((s) => s + 1);
                  }}
                  className="px-2.5 py-1 text-xs font-medium rounded-lg border border-[var(--border)] bg-[var(--bg-card)] hover:bg-[var(--wash-2)] text-[var(--text-primary)] flex items-center gap-1 transition-colors cursor-pointer"
                  title="Kembalikan posisi peta ke seluruh titik sebaran"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset Peta
                </button>
              </div>
            </div>

            {/* Layer Filter Chips */}
            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--border)]/60">
              <span className="text-[11px] text-[var(--text-muted)] font-medium">Layer Sebaran:</span>
              <button
                type="button"
                onClick={() => setStatusFilter((s) => ({ ...s, Aktif: !s.Aktif }))}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-colors cursor-pointer ${
                  statusFilter.Aktif
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                    : 'bg-[var(--bg-card)] text-[var(--text-faint)] border-[var(--border)] opacity-60'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                Aktif ({data.filter((d) => d.tipe === 'Aktif' && d.lat).length})
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter((s) => ({ ...s, Sleeper: !s.Sleeper }))}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-colors cursor-pointer ${
                  statusFilter.Sleeper
                    ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                    : 'bg-[var(--bg-card)] text-[var(--text-faint)] border-[var(--border)] opacity-60'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                Sleeper ({data.filter((d) => d.tipe === 'Sleeper' && d.lat).length})
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter((s) => ({ ...s, 'Belum Aktivasi': !s['Belum Aktivasi'] }))}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-colors cursor-pointer ${
                  statusFilter['Belum Aktivasi']
                    ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                    : 'bg-[var(--bg-card)] text-[var(--text-faint)] border-[var(--border)] opacity-60'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                Belum Aktivasi ({data.filter((d) => d.tipe === 'Belum Aktivasi' && d.lat).length})
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter((s) => ({ ...s, 'Tidak Aktif': !s['Tidak Aktif'] }))}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-colors cursor-pointer ${
                  statusFilter['Tidak Aktif']
                    ? 'bg-slate-500/15 text-slate-300 border-slate-500/30'
                    : 'bg-[var(--bg-card)] text-[var(--text-faint)] border-[var(--border)] opacity-60'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-slate-400" />
                Tidak Aktif ({data.filter((d) => d.tipe === 'Tidak Aktif' && d.lat).length})
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter((s) => ({ ...s, 'Member Pilihan': !s['Member Pilihan'] }))}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-colors cursor-pointer ${
                  statusFilter['Member Pilihan']
                    ? 'bg-blue-500/15 text-blue-400 border-blue-500/30'
                    : 'bg-[var(--bg-card)] text-[var(--text-faint)] border-[var(--border)]'
                }`}
              >
                <Star className="w-3 h-3 text-blue-400" />
                Hanya Member Pilihan ({data.filter((d) => d.member_pilihan && d.lat).length})
              </button>
            </div>
          </div>

          {/* Leaflet Map */}
          <div className="relative h-[650px] w-full">
            <MapContainer
              preferCanvas={true}
              center={tokoCabang?.lat ? [tokoCabang.lat, tokoCabang.lng] : [-6.9946, 107.5657]}
              zoom={12}
              style={{ height: '100%', width: '100%' }}
            >
              <CartoTileLayer />

              {flyPoint ? (
                <FlyTo point={flyPoint} zoom={17} />
              ) : (
                <FitBounds points={mapBoundsPoints} resetSignal={resetSignal} />
              )}

              {/* Depo / Cabang Marker */}
              {tokoCabang && (
                <Marker position={[tokoCabang.lat, tokoCabang.lng]} icon={storeBranchIcon}>
                  <Popup>
                    <div className="text-xs p-1 space-y-1">
                      <p className="font-bold text-blue-600 flex items-center gap-1">
                        <Building2 className="w-3.5 h-3.5" /> {tokoCabang.nama_toko || `Pusat Cabang ${cabang}`}
                      </p>
                      <p className="text-[11px] text-gray-600">Titik Acuan Depo / Cabang</p>
                      <p className="font-mono text-[10px] text-gray-500">{tokoCabang.lat}, {tokoCabang.lng}</p>
                    </div>
                  </Popup>
                </Marker>
              )}

              {/* Member Circle Markers */}
              {mapPoints.map((m) => {
                const conf = STATUS_CONFIG[m.tipe] || STATUS_CONFIG['Tidak Aktif'];
                const isSelected = selectedMember?.kode_member === m.kode_member;
                return (
                  <CircleMarker
                    key={m.kode_member}
                    center={[m.lat!, m.lng!]}
                    radius={m.member_pilihan ? 8 : (isSelected ? 9 : 5.5)}
                    pathOptions={{
                      fillColor: conf.color,
                      fillOpacity: 0.85,
                      color: m.member_pilihan ? '#2563eb' : (isSelected ? '#ffffff' : conf.border),
                      weight: m.member_pilihan ? 3 : (isSelected ? 3 : 1.5),
                    }}
                    eventHandlers={{
                      click: () => {
                        setSelectedMember(m);
                      },
                    }}
                  >
                    <Popup>
                      <div className="text-xs p-1 space-y-2 min-w-[220px]">
                        <div>
                          <p className="font-bold text-gray-900 leading-tight">{m.nama_member}</p>
                          <p className="font-mono text-blue-600 font-semibold text-[11px]">{m.kode_member}</p>
                        </div>

                        <div className="flex flex-wrap gap-1">
                          <span
                            className="px-1.5 py-0.5 rounded text-[10px] font-semibold text-white"
                            style={{ background: conf.color }}
                          >
                            {m.tipe}
                          </span>
                          {m.member_pilihan && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800 flex items-center gap-0.5">
                              Pilihan (2x)
                            </span>
                          )}
                          {m.advisor && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-gray-200 text-gray-800">
                              Advisor: {m.advisor.toUpperCase()}
                            </span>
                          )}
                        </div>

                        <div className="text-[11px] text-gray-600 space-y-0.5 pt-1 border-t border-gray-200">
                          <p>Belanja Terakhir: <strong>{m.belanja_terakhir || '-'}</strong></p>
                          <p>Belanja Pertama: <strong>{m.belanja_pertama || '-'}</strong></p>
                          <p className="font-mono text-[10px] text-gray-500 pt-0.5">
                            {m.lat?.toFixed(6)}, {m.lng?.toFixed(6)}
                          </p>
                        </div>

                        <div className="pt-2 flex gap-1.5 border-t border-gray-200">
                          <a
                            href={`https://www.google.com/maps?q=${m.lat},${m.lng}`}
                            target="_blank"
                            rel="noreferrer"
                            className="flex-1 px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white text-center rounded text-[11px] font-semibold flex items-center justify-center gap-1"
                          >
                            <ExternalLink className="w-3 h-3" /> G-Maps
                          </a>
                          <button
                            type="button"
                            onClick={() => copyCoords(m.lat!, m.lng!, m.kode_member)}
                            className="px-2 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                          >
                            {copiedCode === m.kode_member ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3 text-gray-600" />}
                            {copiedCode === m.kode_member ? 'Tersalin' : 'Salin'}
                          </button>
                        </div>
                      </div>
                    </Popup>
                  </CircleMarker>
                );
              })}
            </MapContainer>

            {/* Quick Card Overlay saat Marker Diklik */}
            {selectedMember && (
              <div className="absolute bottom-4 right-4 z-[1000] w-80 bg-[var(--bg-card)]/95 backdrop-blur-md border border-[var(--border-strong)] rounded-xl p-3.5 shadow-xl space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-[var(--text-primary)] leading-snug">{selectedMember.nama_member}</h4>
                    <span className="font-mono text-[11px] text-blue-400 font-semibold">{selectedMember.kode_member}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedMember(null)}
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex flex-wrap gap-1 text-[10px]">
                  <Badge tone={TONE[selectedMember.tipe] || 'slate'}>{selectedMember.tipe}</Badge>
                  {selectedMember.member_pilihan && <Badge tone="blue">Pilihan (2x)</Badge>}
                  {selectedMember.advisor && <Badge tone="slate">Adv: {selectedMember.advisor.toUpperCase()}</Badge>}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] space-y-0.5">
                  <p>Belanja Terakhir: <strong className="text-[var(--text-secondary)]">{selectedMember.belanja_terakhir || '-'}</strong></p>
                  <p>Koordinat: <span className="font-mono text-[10px]">{selectedMember.lat}, {selectedMember.lng}</span></p>
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--wash-1)] hover:bg-[var(--wash-2)] text-[var(--text-primary)] text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer transition-colors"
                    onClick={() => {
                      if (selectedMember.lat && selectedMember.lng) {
                        setFlyPoint([selectedMember.lat, selectedMember.lng]);
                      }
                    }}
                  >
                    <Navigation className="w-3 h-3 text-blue-400" /> Pusatkan
                  </button>
                  <a
                    href={`https://www.google.com/maps?q=${selectedMember.lat},${selectedMember.lng}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1"
                  >
                    <Button variant="primary" className="w-full text-[11px] justify-center py-1.5">
                      <ExternalLink className="w-3 h-3" /> G-Maps
                    </Button>
                  </a>
                </div>
              </div>
            )}
          </div>
        </Card>
      ) : (
        /* Tabel Data View (Sederhana, Bersih, dan Padat) */
        <Card>
          <CardHeader
            title={`Daftar ${filterTipe === 'semua' ? 'Semua Member' : filterTipe}`}
            icon={Users}
            right={
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="slate">{filteredData.length.toLocaleString('id-ID')} / {filteredTotal.toLocaleString('id-ID')}</Badge>
                {filterTipe === 'Member Pilihan' ? (
                  <Button variant="ghost" onClick={() => setShowPilihanModal(true)}>
                    <UploadCloud className="w-3.5 h-3.5" /> Upload Member Pilihan
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setUploadPresetTipe(filterTipe === 'semua' ? 'dari_file' : filterTipe);
                      setShowUploadTipeModal(true);
                    }}
                  >
                    <UploadCloud className="w-3.5 h-3.5" />
                    {filterTipe === 'semua' ? 'Upload Tipe Member' : `Upload ${filterTipe}`}
                  </Button>
                )}
                {filterTipe !== 'Member Pilihan' && (selectedRows.length > 0 || filteredData.length > 0) && (
                  <Button variant="primary" onClick={() => setShowApplyModal(true)}>
                    <Tag className="w-3.5 h-3.5" />
                    {selectedRows.length > 0
                      ? `Terapkan (${selectedRows.length} dipilih)`
                      : filterTipe === 'semua'
                        ? `Terapkan (${filteredData.length.toLocaleString('id-ID')})`
                        : `Terapkan ${filterTipe} (${filteredData.length.toLocaleString('id-ID')})`}
                  </Button>
                )}
              </div>
            }
          />
          <div className="p-3 border-b border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[var(--wash-1)]/50">
            <div className="relative w-full sm:w-80">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-2.5" />
              <input
                type="text"
                placeholder="Cari kode member / nama toko / advisor..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--bg-card)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <span className="text-xs text-[var(--text-muted)]">
              {searchQuery ? `Ditemukan ${filteredData.length} member` : `Total: ${filteredTotal.toLocaleString('id-ID')} member (${withCoordsCount.toLocaleString('id-ID')} terpetakan)`}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-[var(--wash-1)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="p-3 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={pagedData.length > 0 && pagedData.every((d) => checked[d.kode_member])}
                      onChange={toggleAll}
                      className="cursor-pointer"
                    />
                  </th>
                  <th className="p-3 font-semibold">Kode Member</th>
                  <th className="p-3 font-semibold">Nama Toko / Member</th>
                  <th className="p-3 font-semibold">Advisor</th>
                  <th className="p-3 font-semibold">Belanja Terakhir</th>
                  <th className="p-3 font-semibold">Belanja Pertama</th>
                  <th className="p-3 font-semibold text-center">Tipe Member</th>
                  <th className="p-3 font-semibold text-center">Target Pilihan</th>
                  <th className="p-3 font-semibold text-center">Titik Lokasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {!loading && pagedData.length === 0 && (
                  <tr>
                    <td colSpan={9}>
                      <EmptyState
                        icon={Users}
                        text={searchQuery ? 'Tidak ada member yang cocok dengan kata kunci pencarian' : 'Tidak ada member pada kategori ini'}
                      />
                    </td>
                  </tr>
                )}
                {pagedData.map((d) => (
                  <tr key={d.kode_member} className="hover:bg-[var(--wash-1)] transition-colors text-sm">
                    <td className="p-3 text-center">
                      <input
                        type="checkbox"
                        checked={!!checked[d.kode_member]}
                        onChange={(e) => setChecked((c) => ({ ...c, [d.kode_member]: e.target.checked }))}
                        className="cursor-pointer"
                      />
                    </td>
                    <td className="p-3 font-mono text-blue-400 text-xs font-semibold">{d.kode_member}</td>
                    <td className="p-3 text-[var(--text-primary)] font-medium">{d.nama_member}</td>
                    <td className="p-3 text-[var(--text-muted)] text-xs font-medium">{(d.advisor || '-').toUpperCase()}</td>
                    <td className="p-3 text-[var(--text-secondary)] text-xs">{d.belanja_terakhir || '-'}</td>
                    <td className="p-3 text-[var(--text-muted)] text-xs">{d.belanja_pertama || '-'}</td>
                    <td className="p-3 text-center">
                      <Badge tone={TONE[d.tipe] || 'slate'}>{d.tipe}</Badge>
                    </td>
                    <td className="p-3 text-center">
                      {d.member_pilihan ? (
                        <Badge tone="blue">2x / Bulan</Badge>
                      ) : (
                        <span className="text-[var(--text-faint)] text-xs">-</span>
                      )}
                    </td>
                    <td className="p-3 text-center">
                      {d.lat && d.lng ? (
                        <button
                          type="button"
                          title="Buka titik toko di Peta Zonasi"
                          onClick={() => {
                            setSelectedMember(d);
                            setFlyPoint([d.lat!, d.lng!]);
                            setViewMode('map');
                          }}
                          className="p-1 rounded-lg hover:bg-blue-500/15 text-blue-400 hover:text-blue-300 transition-colors cursor-pointer inline-flex items-center gap-1 text-xs"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <span title="Koordinat belum ada" className="text-[var(--text-faint)] text-[10px]">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Pagination
            currentPage={page}
            totalItems={filteredData.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(sz) => {
              setPageSize(sz);
              setPage(1);
            }}
          />
        </Card>
      )}

      {loading && <p className="text-sm text-[var(--text-faint)] text-center py-6">Memuat data member...</p>}

      {showApplyModal && (
        <ApplyTipeModal
          items={selectedRows.length > 0 ? selectedRows : filteredData}
          cabang={cabang}
          defaultTargetTipe={
            filterTipe === 'Aktif' || filterTipe === 'Sleeper' || filterTipe === 'Belum Aktivasi' || filterTipe === 'Tidak Aktif'
              ? filterTipe
              : 'keep'
          }
          onClose={() => setShowApplyModal(false)}
          onDone={(count, label) => {
            setShowApplyModal(false);
            setChecked({});
            setRefreshKey((k) => k + 1);
            setApplyFeedback(`Tipe ${label} berhasil diterapkan untuk ${count.toLocaleString('id-ID')} member di jadwal bulanan.`);
          }}
        />
      )}
      {showUploadTipeModal && (
        <UploadTipeMemberModal
          cabang={cabang}
          initialTipe={uploadPresetTipe}
          onClose={() => setShowUploadTipeModal(false)}
          onDone={(count) => {
            setShowUploadTipeModal(false);
            setRefreshKey((k) => k + 1);
            setApplyFeedback(`Upload selesai. Tipe member berhasil diterapkan untuk ${count.toLocaleString('id-ID')} member di jadwal bulanan.`);
          }}
        />
      )}
      {showPilihanModal && (
        <UploadMemberPilihanModal
          cabang={cabang}
          bulan={bulan}
          tahun={tahun}
          onClose={() => setShowPilihanModal(false)}
          onDone={() => {
            setShowPilihanModal(false);
            setFilterTipe('Member Pilihan');
            setRefreshKey((k) => k + 1);
          }}
        />
      )}
    </div>
  );
}

const TIPE_OPTIONS: MemberTipeValue[] = ['Aktif', 'Sleeper', 'Belum Aktivasi', 'Tidak Aktif'];

function ApplyTipeModal({
  items,
  cabang,
  defaultTargetTipe = 'keep',
  onClose,
  onDone,
}: {
  items: MemberTipeRow[];
  cabang: string;
  defaultTargetTipe?: 'keep' | MemberTipeValue;
  onClose: () => void;
  onDone: (count: number, label: string) => void;
}) {
  const [targetTipe, setTargetTipe] = useState<'keep' | MemberTipeValue>(defaultTargetTipe);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const summaryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of items) {
      const tipe = targetTipe === 'keep' ? item.tipe : targetTipe;
      counts[tipe] = (counts[tipe] || 0) + 1;
    }
    return counts;
  }, [items, targetTipe]);

  const submit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const payload = items.map((i) => ({
        kode_member: i.kode_member,
        tipe: targetTipe === 'keep' ? i.tipe : targetTipe,
      }));
      const res = await applyTipeMember(payload, cabang);
      const label = targetTipe === 'keep' ? 'member' : targetTipe;
      onDone(res.count, label);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm px-4">
      <Card className="w-full max-w-lg p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Tag className="w-4 h-4 text-blue-400" /> Preview &amp; Terapkan Tipe Member
          </h3>
          <button onClick={onClose} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[var(--text-muted)]">
          Sebanyak <strong className="text-[var(--text-primary)]">{items.length.toLocaleString('id-ID')}</strong> member akan diperbarui kolom <span className="font-mono">tipe_member</span> di <span className="font-mono">tbtr_jadwal_bulanan</span> (Member Pilihan tetap dipertahankan).
        </p>

        <div>
          <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Tipe yang Diterapkan</label>
          <Select
            value={targetTipe}
            onChange={(e) => setTargetTipe(e.target.value as 'keep' | MemberTipeValue)}
            className="w-full text-xs"
          >
            <option value="keep">Sesuai tipe masing-masing di tabel</option>
            {TIPE_OPTIONS.map((t) => (
              <option key={t} value={t}>Set semua sebagai: {t}</option>
            ))}
          </Select>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {Object.entries(summaryCounts).map(([tipe, count]) => (
            <Badge key={tipe} tone={TONE[tipe] || 'slate'}>
              {tipe}: {count.toLocaleString('id-ID')}
            </Badge>
          ))}
        </div>

        <div className="border border-[var(--border)] rounded-lg overflow-hidden">
          <div className="max-h-44 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--wash-1)] text-[10px] uppercase text-[var(--text-muted)] sticky top-0">
                <tr>
                  <th className="px-3 py-2">Kode</th>
                  <th className="px-3 py-2">Nama Member</th>
                  <th className="px-3 py-2 text-right">Tipe Baru</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {items.slice(0, 12).map((item) => {
                  const nextTipe = targetTipe === 'keep' ? item.tipe : targetTipe;
                  return (
                    <tr key={item.kode_member}>
                      <td className="px-3 py-1.5 font-mono text-blue-400">{item.kode_member}</td>
                      <td className="px-3 py-1.5 text-[var(--text-primary)] truncate max-w-[200px]">{item.nama_member}</td>
                      <td className="px-3 py-1.5 text-right">
                        <Badge tone={TONE[nextTipe] || 'slate'}>{nextTipe}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {items.length > 12 && (
            <div className="px-3 py-1.5 text-[11px] text-[var(--text-muted)] bg-[var(--wash-1)] border-t border-[var(--border)]">
              + {(items.length - 12).toLocaleString('id-ID')} member lainnya
            </div>
          )}
        </div>

        {error && <p className="text-xs text-rose-400">{error}</p>}
        <div className="flex gap-2.5 pt-1">
          <Button variant="ghost" className="flex-1" onClick={onClose} disabled={submitting}>
            Batal
          </Button>
          <Button variant="primary" className="flex-1" disabled={submitting || items.length === 0} onClick={submit}>
            {submitting ? 'Menerapkan...' : `Terapkan (${items.length.toLocaleString('id-ID')})`}
          </Button>
        </div>
      </Card>
    </div>
  );
}

function UploadMemberPilihanModal({
  cabang,
  bulan,
  tahun,
  onClose,
  onDone,
}: {
  cabang: string;
  bulan: string;
  tahun: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<MemberPilihanUploadResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!file) {
      setError('Pilih file .xlsx terlebih dahulu.');
      return;
    }
    setUploading(true);
    setError(null);
    setResult(null);
    try {
      const r = await uploadMemberPilihan(file, cabang, bulan, tahun);
      setResult(r);
      setFile(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9999] bg-black/60 flex items-center justify-center p-4">
      <Card className="w-full max-w-lg p-5">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Star className="w-4 h-4 text-blue-400" /> Upload Member Pilihan
          </h2>
          <button onClick={onClose} className="cursor-pointer text-[var(--text-muted)] hover:text-[var(--text-primary)]">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="space-y-4">
          <div className="p-3 rounded-xl bg-blue-500/5 border border-blue-500/20 text-xs text-[var(--text-secondary)]">
            Cabang <strong>{cabang}</strong>. Upload terbaru akan mengganti daftar Member Pilihan aktif cabang ini. Maksimal 50 member unik per MR, masing-masing ditargetkan 2x kunjungan setiap bulan.
          </div>
          <a href={memberPilihanTemplateUrl()} target="_blank" rel="noreferrer">
            <Button variant="ghost" className="w-full justify-center">
              <Download className="w-3.5 h-3.5" /> Download Template Member Pilihan
            </Button>
          </a>
          <input
            type="file"
            accept=".xlsx"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="w-full text-xs text-[var(--text-secondary)] file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-blue-600 file:text-white file:text-xs file:font-semibold cursor-pointer"
          />
          {error && <p className="text-xs text-rose-400">{error}</p>}
          {result && (
            <div className="bg-[var(--bg-card)] border border-[var(--border-strong)] rounded-lg p-3 text-xs text-[var(--text-secondary)] space-y-2">
              <p>
                Berhasil: <strong className="text-emerald-400">{result.inserted}</strong> &middot; Daftar lama diganti: <strong>{result.replaced}</strong> &middot; Dilewati: <strong className="text-rose-400">{result.skipped_count}</strong>
              </p>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(result.per_advisor).map(([adv, count]) => (
                  <Badge key={adv} tone="blue">{adv.toUpperCase()}: {count}</Badge>
                ))}
              </div>
              {result.skipped.length > 0 && (
                <div className="max-h-28 overflow-y-auto">
                  {result.skipped.map((s, i) => (
                    <p key={i} className="text-[10px] text-rose-300/80">Baris {s.row}: {s.reason}</p>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="flex gap-3 mt-5">
          <Button variant="ghost" className="flex-1" onClick={result ? onDone : onClose}>
            {result ? 'Selesai' : 'Tutup'}
          </Button>
          <Button variant="primary" className="flex-1" disabled={uploading || !file} onClick={submit}>
            {uploading ? 'Mengupload...' : 'Upload & Ganti Daftar'}
          </Button>
        </div>
      </Card>
    </div>
  );
}

function UploadTipeMemberModal({
  cabang,
  initialTipe = 'dari_file',
  onClose,
  onDone,
}: {
  cabang: string;
  initialTipe?: 'dari_file' | MemberTipeValue;
  onClose: () => void;
  onDone: (count: number) => void;
}) {
  const [targetTipe, setTargetTipe] = useState<'dari_file' | MemberTipeValue>(initialTipe);
  const [forceTargetTipe, setForceTargetTipe] = useState(initialTipe !== 'dari_file');
  const [file, setFile] = useState<File | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [applying, setApplying] = useState(false);
  const [previewResult, setPreviewResult] = useState<TipeMemberUploadPreviewResult | null>(null);
  const [appliedCount, setAppliedCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handlePreview = async () => {
    if (!file) {
      setError('Pilih file .xlsx terlebih dahulu.');
      return;
    }
    setLoadingPreview(true);
    setError(null);
    setPreviewResult(null);
    setAppliedCount(null);
    try {
      const r = await previewUploadTipeMember(
        file,
        cabang,
        targetTipe,
        targetTipe !== 'dari_file' && forceTargetTipe
      );
      setPreviewResult(r);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleApply = async () => {
    if (!previewResult || previewResult.preview.length === 0) return;
    setApplying(true);
    setError(null);
    try {
      const res = await applyTipeMember(
        previewResult.preview.map((row) => ({
          kode_member: row.kode_member,
          tipe: row.tipe_baru,
        })),
        cabang
      );
      setAppliedCount(res.count);
      onDone(res.count);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setApplying(false);
    }
  };

  const resetPreview = () => {
    setPreviewResult(null);
    setAppliedCount(null);
    setError(null);
  };

  return (
    <div className="fixed inset-0 z-[9999] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <Card className="w-full max-w-2xl p-5 max-h-[90vh] flex flex-col">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
            <UploadCloud className="w-4 h-4 text-blue-400" />
            {targetTipe === 'dari_file' ? 'Upload Tipe Member' : `Upload Member ${targetTipe}`}
          </h2>
          <button onClick={onClose} className="cursor-pointer text-[var(--text-muted)] hover:text-[var(--text-primary)]">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto pr-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
                Target Tipe Member
              </label>
              <Select
                value={targetTipe}
                onChange={(e) => {
                  const next = e.target.value as 'dari_file' | MemberTipeValue;
                  setTargetTipe(next);
                  setForceTargetTipe(next !== 'dari_file');
                  resetPreview();
                }}
                className="w-full text-xs"
              >
                <option value="dari_file">Sesuai Kolom Tipe di Excel</option>
                {TIPE_OPTIONS.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </Select>
            </div>
            <a href={memberTipeUploadTemplateUrl(targetTipe)} target="_blank" rel="noreferrer">
              <Button variant="ghost" className="w-full justify-center">
                <Download className="w-3.5 h-3.5" /> Download Template (.xlsx)
              </Button>
            </a>
          </div>

          {targetTipe !== 'dari_file' && (
            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={forceTargetTipe}
                onChange={(e) => {
                  setForceTargetTipe(e.target.checked);
                  resetPreview();
                }}
                className="cursor-pointer"
              />
              <span>Gunakan tipe <strong>{targetTipe}</strong> untuk semua baris di file (kolom B boleh kosong)</span>
            </label>
          )}

          <input
            type="file"
            accept=".xlsx"
            onChange={(e) => {
              setFile(e.target.files?.[0] || null);
              resetPreview();
            }}
            className="w-full text-xs text-[var(--text-secondary)] file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-blue-600 file:text-white file:text-xs file:font-semibold cursor-pointer"
          />

          {error && <p className="text-xs text-rose-400">{error}</p>}

          {previewResult && (
            <div className="space-y-3 pt-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge tone="slate">Total: {previewResult.total_baris}</Badge>
                <Badge tone="emerald">Siap Diterapkan: {previewResult.valid_count}</Badge>
                {previewResult.skipped_count > 0 && (
                  <Badge tone="rose">Dilewati: {previewResult.skipped_count}</Badge>
                )}
              </div>

              {previewResult.preview.length > 0 && (
                <div className="border border-[var(--border)] rounded-lg overflow-hidden">
                  <div className="max-h-64 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[var(--wash-1)] text-[10px] uppercase text-[var(--text-muted)] sticky top-0">
                        <tr>
                          <th className="px-3 py-2">Kode</th>
                          <th className="px-3 py-2">Nama Member</th>
                          <th className="px-3 py-2">Advisor</th>
                          <th className="px-3 py-2">Tipe DB</th>
                          <th className="px-3 py-2">Tipe Baru</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {previewResult.preview.slice(0, 100).map((row) => (
                          <tr key={`${row.row}-${row.kode_member}`}>
                            <td className="px-3 py-1.5 font-mono text-blue-400">{row.kode_member}</td>
                            <td className="px-3 py-1.5 text-[var(--text-primary)]">{row.nama_member}</td>
                            <td className="px-3 py-1.5 text-[var(--text-muted)]">{(row.advisor || '-').toUpperCase()}</td>
                            <td className="px-3 py-1.5">
                              {row.tipe_sekarang ? (
                                <Badge tone={TONE[row.tipe_sekarang] || 'slate'}>{row.tipe_sekarang}</Badge>
                              ) : (
                                <span className="text-[var(--text-faint)]">-</span>
                              )}
                            </td>
                            <td className="px-3 py-1.5">
                              <Badge tone={TONE[row.tipe_baru] || 'slate'}>{row.tipe_baru}</Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {previewResult.preview.length > 100 && (
                    <div className="px-3 py-1.5 text-[11px] text-[var(--text-muted)] bg-[var(--wash-1)] border-t border-[var(--border)]">
                      Menampilkan 100 dari {previewResult.preview.length.toLocaleString('id-ID')} baris valid. Semua baris valid ikut diterapkan.
                    </div>
                  )}
                </div>
              )}

              {previewResult.skipped.length > 0 && (
                <div className="bg-rose-500/5 border border-rose-500/20 rounded-lg p-3 max-h-28 overflow-y-auto space-y-1">
                  <p className="text-[11px] font-semibold text-rose-400">Baris dilewati:</p>
                  {previewResult.skipped.map((s, i) => (
                    <p key={i} className="text-[11px] text-rose-300/90">
                      Baris {s.row} ({s.kode_member}): {s.reason}
                    </p>
                  ))}
                </div>
              )}

              {appliedCount !== null && (
                <p className="text-xs text-emerald-400 font-medium">
                  Berhasil diterapkan ke {appliedCount.toLocaleString('id-ID')} member.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex gap-3 mt-5 pt-3 border-t border-[var(--border)]">
          <Button variant="ghost" className="flex-1" onClick={onClose} disabled={loadingPreview || applying}>
            Tutup
          </Button>
          {!previewResult ? (
            <Button variant="primary" className="flex-1" disabled={loadingPreview || !file} onClick={handlePreview}>
              {loadingPreview ? 'Membaca File...' : 'Upload & Preview'}
            </Button>
          ) : (
            <>
              <Button variant="ghost" className="flex-1" disabled={loadingPreview || applying || !file} onClick={handlePreview}>
                {loadingPreview ? 'Memuat...' : 'Preview Ulang'}
              </Button>
              <Button
                variant="primary"
                className="flex-1"
                disabled={applying || previewResult.preview.length === 0}
                onClick={handleApply}
              >
                <Tag className="w-3.5 h-3.5" />
                {applying ? 'Menerapkan...' : `Terapkan (${previewResult.preview.length.toLocaleString('id-ID')})`}
              </Button>
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
