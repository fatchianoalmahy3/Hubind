import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CopyCheck,
  GitMerge,
  Link2,
  Loader2,
  RefreshCw,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  CANONICAL_PLACEMENT_STATUSES,
  CanonicalPlacementStatus,
} from '../../core/utils/relationHelpers';
import type { DataAuditMode } from '../../hooks/useDataAudit';
import type {
  DudiDuplicateAuditReport,
  PlacementAuditReport,
  SiswaDuplicateAuditReport,
} from '../../services/DataAuditService';

interface DataAuditModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: DataAuditMode;
  loading: boolean;
  executing: boolean;
  error: string | null;
  placementReport: PlacementAuditReport | null;
  siswaReport: SiswaDuplicateAuditReport | null;
  dudiReport: DudiDuplicateAuditReport | null;
  selectedOrphanIds: string[];
  onChangeOrphanIds: (ids: string[]) => void;
  selectedDupPlacementIds: string[];
  onChangeDupPlacementIds: (ids: string[]) => void;
  statusOverrides: Record<string, CanonicalPlacementStatus>;
  onChangeStatusOverride: (rowId: string, status: CanonicalPlacementStatus) => void;
  selectedLinkableIds: string[];
  onChangeLinkableIds: (ids: string[]) => void;
  siswaKeepByGroup: Record<string, string>;
  onSelectSiswaKeep: (groupKey: string, keepId: string, allIdsInGroup: string[]) => void;
  selectedSiswaDeleteIds: string[];
  onChangeSiswaDeleteIds: (ids: string[]) => void;
  dudiKeepByGroup: Record<string, string>;
  onSelectDudiKeep: (groupKey: string, keepId: string) => void;
  selectedDudiGroupKeys: string[];
  onChangeSelectedDudiGroupKeys: (keys: string[]) => void;
  onRescan: () => void;
  onDeleteOrphans: () => void;
  onDeleteDupPlacements: () => void;
  onNormalizeStatuses: () => void;
  onApplyLinkable: () => void;
  onDeleteSiswaDuplicates: () => void;
  onMergeDudiDuplicates: () => void;
}

type PlacementTab = 'orphan' | 'duplicate' | 'status' | 'linkable';
type SiswaTab = 'nis' | 'same_name';

export const DataAuditModal: React.FC<DataAuditModalProps> = ({
  isOpen,
  onClose,
  mode,
  loading,
  executing,
  error,
  placementReport,
  siswaReport,
  dudiReport,
  selectedOrphanIds,
  onChangeOrphanIds,
  selectedDupPlacementIds,
  onChangeDupPlacementIds,
  statusOverrides,
  onChangeStatusOverride,
  selectedLinkableIds,
  onChangeLinkableIds,
  siswaKeepByGroup,
  onSelectSiswaKeep,
  selectedSiswaDeleteIds,
  onChangeSiswaDeleteIds,
  dudiKeepByGroup,
  onSelectDudiKeep,
  selectedDudiGroupKeys,
  onChangeSelectedDudiGroupKeys,
  onRescan,
  onDeleteOrphans,
  onDeleteDupPlacements,
  onNormalizeStatuses,
  onApplyLinkable,
  onDeleteSiswaDuplicates,
  onMergeDudiDuplicates,
}) => {
  const [placementTab, setPlacementTab] = useState<PlacementTab>('orphan');
  const [siswaTab, setSiswaTab] = useState<SiswaTab>('nis');

  // Auto-select first non-empty tab when report finishes loading
  useEffect(() => {
    if (mode === 'siswa_pkl' && placementReport) {
      if (placementReport.orphanPlacements.length > 0) setPlacementTab('orphan');
      else if (placementReport.duplicatePlacements.length > 0) setPlacementTab('duplicate');
      else if (placementReport.nonStandardStatuses.length > 0) setPlacementTab('status');
      else if (placementReport.linkablePlacements.length > 0) setPlacementTab('linkable');
    } else if (mode === 'siswa' && siswaReport) {
      if (siswaReport.nisDuplicates.length > 0) setSiswaTab('nis');
      else if (siswaReport.sameNameDiffNis.length > 0) setSiswaTab('same_name');
    }
  }, [mode, placementReport, siswaReport]);

  if (!isOpen) return null;

  const title =
    mode === 'siswa_pkl'
      ? 'Sinkronisasi & Audit Data Siswa PKL'
      : mode === 'siswa'
        ? 'Cek Duplikat Master Siswa (NIS & Nama)'
        : 'Cek & Gabung Duplikat Master DUDI';

  const subtitle =
    mode === 'siswa_pkl'
      ? 'Menarik data terbaru Spreadsheet, mendeteksi siswa terhapus (orphan), duplikat aktif, dan status tidak standar'
      : mode === 'siswa'
        ? 'Pengecekan 2 kondisi: duplikat NIS identik dipisahkan dari nama kembar yang NIS-nya berbeda'
        : 'Mendeteksi nama DUDI kembar (termasuk beda penulisan PT/CV/spasi) dan menggabungkan relasinya';

  const toggleId = (list: string[], id: string, setter: (next: string[]) => void) => {
    if (list.includes(id)) setter(list.filter((x) => x !== id));
    else setter([...list, id]);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4">
      <div className="bg-white w-full sm:max-w-4xl max-h-[92vh] sm:rounded-2xl rounded-t-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center shrink-0">
              {mode === 'siswa_pkl' ? (
                <Link2 className="w-5 h-5" />
              ) : mode === 'siswa' ? (
                <Users className="w-5 h-5" />
              ) : (
                <Building2 className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                {title}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onRescan}
              disabled={loading || executing}
              className="h-9 px-2.5 sm:px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="Pindai ulang langsung dari Cloud Server"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`} />
              <span className="hidden sm:inline">Pindai Ulang</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={executing}
              className="w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 hover:text-slate-800 inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
              title="Tutup"
              aria-label="Tutup modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 bg-slate-50/50">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-600">
              <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
              <div className="text-sm font-semibold text-slate-800">
                Menarik Data Terbaru &amp; Memeriksa Konsistensi...
              </div>
              <p className="text-xs text-slate-500 text-center max-w-md">
                Sistem sedang menyinkronkan Spreadsheet terbaru (Master Siswa, Master DUDI, Guru
                Pendamping, dan Data Penempatan PKL).
              </p>
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Gagal Menjalankan Pemeriksaan</div>
                <div className="text-rose-700 mt-1">{error}</div>
              </div>
            </div>
          ) : mode === 'siswa_pkl' && placementReport ? (
            <>
              {/* Sync Status Banner */}
              <div className="p-3.5 rounded-xl bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-slate-700">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    Total <strong className="tabular-nums">{placementReport.totalPlacements}</strong>{' '}
                    baris diperiksa langsung dari Cloud Server.
                    {placementReport.syncedSummary && (
                      <>
                        {' '}
                        Sinkronisasi otomatis memperbarui{' '}
                        <strong className="tabular-nums">
                          {placementReport.syncedSummary.updatedPlacements}
                        </strong>{' '}
                        plotting &amp;{' '}
                        <strong className="tabular-nums">
                          {placementReport.syncedSummary.updatedDudi}
                        </strong>{' '}
                        DUDI.
                      </>
                    )}
                  </span>
                </div>
              </div>

              {/* Clean State if 0 issues */}
              {placementReport.orphanPlacements.length === 0 &&
              placementReport.duplicatePlacements.length === 0 &&
              placementReport.nonStandardStatuses.length === 0 &&
              placementReport.linkablePlacements.length === 0 ? (
                <div className="py-12 px-4 rounded-xl bg-white border border-emerald-200 text-center space-y-2">
                  <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                  <h3 className="text-sm font-bold text-slate-900">
                    Seluruh Data Siswa PKL Sudah Konsisten
                  </h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Tidak ditemukan siswa orphan yang terhapus dari Master Siswa, tidak ada
                    duplikat penempatan aktif, dan seluruh status PKL sudah standar.
                  </p>
                </div>
              ) : (
                <>
                  {/* Category Tabs */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={() => setPlacementTab('orphan')}
                      className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        placementTab === 'orphan'
                          ? 'bg-rose-50 border-rose-300 text-rose-900'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-[11px] font-medium text-slate-500">Siswa Terhapus</div>
                      <div className="text-lg font-bold tabular-nums mt-0.5">
                        {placementReport.orphanPlacements.length}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPlacementTab('duplicate')}
                      className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        placementTab === 'duplicate'
                          ? 'bg-amber-50 border-amber-300 text-amber-950'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-[11px] font-medium text-slate-500">Duplikat Aktif</div>
                      <div className="text-lg font-bold tabular-nums mt-0.5">
                        {placementReport.duplicatePlacements.length}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPlacementTab('status')}
                      className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        placementTab === 'status'
                          ? 'bg-blue-50 border-blue-300 text-blue-950'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-[11px] font-medium text-slate-500">Status Non-Standar</div>
                      <div className="text-lg font-bold tabular-nums mt-0.5">
                        {placementReport.nonStandardStatuses.length}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPlacementTab('linkable')}
                      className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        placementTab === 'linkable'
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-[11px] font-medium text-slate-500">Tautan Master</div>
                      <div className="text-lg font-bold tabular-nums mt-0.5">
                        {placementReport.linkablePlacements.length}
                      </div>
                    </button>
                  </div>

                  {/* Tab 1: Orphan Placements */}
                  {placementTab === 'orphan' && (
                    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                      <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-slate-900">
                            Siswa Tidak Terdaftar di Master Siswa ({placementReport.orphanPlacements.length})
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Biasanya muncul setelah Anda menghapus baris siswa/duplikat langsung di Spreadsheet.
                          </div>
                        </div>
                        {placementReport.orphanPlacements.length > 0 && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                onChangeOrphanIds(
                                  selectedOrphanIds.length === placementReport.orphanPlacements.length
                                    ? []
                                    : placementReport.orphanPlacements.map((o) => o.row.id)
                                )
                              }
                              className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              {selectedOrphanIds.length === placementReport.orphanPlacements.length
                                ? 'Batal Pilih'
                                : 'Pilih Semua'}
                            </button>
                            <button
                              type="button"
                              disabled={selectedOrphanIds.length === 0 || executing}
                              onClick={onDeleteOrphans}
                              className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Hapus Terpilih ({selectedOrphanIds.length})</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {placementReport.orphanPlacements.length === 0 ? (
                        <div className="p-8 text-center text-xs text-slate-500">
                          Tidak ada baris orphan di Data Siswa PKL.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                          {placementReport.orphanPlacements.map(({ row, reason }) => {
                            const checked = selectedOrphanIds.includes(row.id);
                            return (
                              <label
                                key={row.id}
                                className="p-3 flex items-start gap-3 hover:bg-slate-50 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    toggleId(selectedOrphanIds, row.id, onChangeOrphanIds)
                                  }
                                  className="mt-1 w-4 h-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                                />
                                <div className="min-w-0 flex-1 text-xs">
                                  <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                                    <span>{row.namaSiswa || '(Tanpa Nama)'}</span>
                                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                                      NIS: {row.nis || '-'}
                                    </span>
                                    <span className="text-slate-400">·</span>
                                    <span className="font-mono text-[11px] text-slate-500">
                                      {row.idPenempatan || row.id}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-600 mt-0.5">
                                    DUDI: {row.namaDudi || '-'} · Status:{' '}
                                    {row.statusPenempatan || '(Kosong)'}
                                  </div>
                                  <div className="text-[11px] text-rose-700 mt-0.5">{reason}</div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tab 2: Duplicate Placements */}
                  {placementTab === 'duplicate' && (
                    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                      <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-slate-900">
                            Duplikat Penempatan Aktif ({placementReport.duplicatePlacements.length} siswa)
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Siswa yang sama tercatat lebih dari 1 kali dengan status aktif.
                          </div>
                        </div>
                        {placementReport.duplicatePlacements.length > 0 && (
                          <button
                            type="button"
                            disabled={selectedDupPlacementIds.length === 0 || executing}
                            onClick={onDeleteDupPlacements}
                            className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Hapus Duplikat ({selectedDupPlacementIds.length})</span>
                          </button>
                        )}
                      </div>

                      {placementReport.duplicatePlacements.length === 0 ? (
                        <div className="p-8 text-center text-xs text-slate-500">
                          Tidak ditemukan duplikat penempatan aktif.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-200 max-h-80 overflow-y-auto">
                          {placementReport.duplicatePlacements.map((g) => (
                            <div key={g.key} className="p-3.5 space-y-2">
                              <div className="text-xs font-bold text-slate-900">{g.label}</div>
                              <div className="space-y-1.5">
                                {g.rows.map((r) => {
                                  const isKeep = r.id === g.recommendedKeepId;
                                  const checked = selectedDupPlacementIds.includes(r.id);
                                  return (
                                    <label
                                      key={r.id}
                                      className={`p-2.5 rounded-lg border flex items-start gap-2.5 text-xs ${
                                        isKeep
                                          ? 'bg-emerald-50/70 border-emerald-200'
                                          : 'bg-slate-50 border-slate-200 cursor-pointer'
                                      }`}
                                    >
                                      {!isKeep ? (
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={() =>
                                            toggleId(
                                              selectedDupPlacementIds,
                                              r.id,
                                              onChangeDupPlacementIds
                                            )
                                          }
                                          className="mt-0.5 w-4 h-4 rounded border-slate-300 text-rose-600"
                                        />
                                      ) : (
                                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                                      )}
                                      <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-800">
                                          <span className="font-mono text-[11px]">
                                            {r.idPenempatan || r.id}
                                          </span>
                                          <span>·</span>
                                          <span>{r.namaDudi || '-'}</span>
                                          {isKeep && (
                                            <span className="text-[11px] font-bold text-emerald-700">
                                              (Dipertahankan)
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-[11px] text-slate-500 mt-0.5">
                                          Pendamping: {r.guruPendamping || '-'} · Status:{' '}
                                          {r.statusPenempatan || '(Kosong)'}
                                        </div>
                                      </div>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tab 3: Non-Standard Statuses */}
                  {placementTab === 'status' && (
                    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                      <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-slate-900">
                            Status PKL Kosong / Tidak Standar ({placementReport.nonStandardStatuses.length})
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Baris ini tidak terhitung di kartu statistik (Sedang Berjalan / Terjadwal / Selesai PKL).
                          </div>
                        </div>
                        {placementReport.nonStandardStatuses.length > 0 && (
                          <button
                            type="button"
                            disabled={executing}
                            onClick={onNormalizeStatuses}
                            className="h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <CopyCheck className="w-3.5 h-3.5" />
                            <span>
                              Terapkan Status ({placementReport.nonStandardStatuses.length})
                            </span>
                          </button>
                        )}
                      </div>

                      {placementReport.nonStandardStatuses.length === 0 ? (
                        <div className="p-8 text-center text-xs text-slate-500">
                          Semua status PKL sudah menggunakan format standar.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                          {placementReport.nonStandardStatuses.map((item) => (
                            <div
                              key={item.row.id}
                              className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900">
                                  {item.row.namaSiswa || '-'} ·{' '}
                                  <span className="font-mono text-[11px] text-slate-500">
                                    {item.row.nis || '-'}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  {item.row.namaDudi || '-'} · Status saat ini:{' '}
                                  <span className="font-semibold text-amber-700">
                                    {item.currentStatus}
                                  </span>
                                </div>
                              </div>
                              <select
                                value={statusOverrides[item.row.id] || item.suggestedStatus}
                                onChange={(e) =>
                                  onChangeStatusOverride(
                                    item.row.id,
                                    e.target.value as CanonicalPlacementStatus
                                  )
                                }
                                className="h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 shrink-0"
                              >
                                {CANONICAL_PLACEMENT_STATUSES.map((st) => (
                                  <option key={st} value={st}>
                                    → {st}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tab 4: Linkable Master Repairs */}
                  {placementTab === 'linkable' && (
                    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                      <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-slate-900">
                            Tautan Relasi ke Master Siswa / DUDI / Guru ({placementReport.linkablePlacements.length})
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Menyelaraskan ID, penulisan nama DUDI/Siswa, dan Guru Pendamping dari data Master.
                          </div>
                        </div>
                        {placementReport.linkablePlacements.length > 0 && (
                          <button
                            type="button"
                            disabled={selectedLinkableIds.length === 0 || executing}
                            onClick={onApplyLinkable}
                            className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            <span>Tautkan Terpilih ({selectedLinkableIds.length})</span>
                          </button>
                        )}
                      </div>

                      {placementReport.linkablePlacements.length === 0 ? (
                        <div className="p-8 text-center text-xs text-slate-500">
                          Semua tautan Master Siswa, DUDI &amp; Pendamping sudah cocok.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                          {placementReport.linkablePlacements.map((item) => {
                            const checked = selectedLinkableIds.includes(item.row.id);
                            return (
                              <label
                                key={item.row.id}
                                className="p-3 flex items-start gap-3 hover:bg-slate-50 cursor-pointer text-xs"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    toggleId(
                                      selectedLinkableIds,
                                      item.row.id,
                                      onChangeLinkableIds
                                    )
                                  }
                                  className="mt-1 w-4 h-4 rounded border-slate-300 text-emerald-600"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="font-semibold text-slate-900">
                                    {item.row.namaSiswa || '-'} ({item.row.nis || '-'}) ·{' '}
                                    {item.row.namaDudi || '-'}
                                  </div>
                                  <div className="text-[11px] text-emerald-700 mt-0.5">
                                    {item.changesSummary.join(' · ')}
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </>
          ) : mode === 'siswa' && siswaReport ? (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setSiswaTab('nis')}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    siswaTab === 'nis'
                      ? 'bg-rose-50 border-rose-300 text-rose-950'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-[11px] font-medium text-slate-500">
                    Kondisi 1: Duplikat NIS
                  </div>
                  <div className="text-lg font-bold tabular-nums mt-0.5">
                    {siswaReport.nisDuplicates.length} Grup
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSiswaTab('same_name')}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    siswaTab === 'same_name'
                      ? 'bg-amber-50 border-amber-300 text-amber-950'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-[11px] font-medium text-slate-500">
                    Kondisi 2: Nama Sama (NIS Beda)
                  </div>
                  <div className="text-lg font-bold tabular-nums mt-0.5">
                    {siswaReport.sameNameDiffNis.length} Grup
                  </div>
                </button>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs">
                    <div className="font-bold text-slate-900">
                      {siswaTab === 'nis'
                        ? `Duplikat Berdasarkan NIS (${siswaReport.nisDuplicates.length} grup)`
                        : `Nama Lengkap Kembar dengan NIS Berbeda (${siswaReport.sameNameDiffNis.length} grup)`}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {siswaTab === 'nis'
                        ? 'Pilih 1 baris induk untuk dipertahankan; baris duplikat dicentang otomatis untuk dihapus.'
                        : 'TIDAK dicentang otomatis agar 2 siswa berbeda yang bernama sama tidak terhapus salah.'}
                    </div>
                  </div>
                  {selectedSiswaDeleteIds.length > 0 && (
                    <button
                      type="button"
                      disabled={executing}
                      onClick={onDeleteSiswaDuplicates}
                      className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus Duplikat ({selectedSiswaDeleteIds.length})</span>
                    </button>
                  )}
                </div>

                {(siswaTab === 'nis' ? siswaReport.nisDuplicates : siswaReport.sameNameDiffNis)
                  .length === 0 ? (
                  <div className="p-10 text-center space-y-1.5">
                    <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                    <div className="text-xs font-bold text-slate-900">Tidak Ditemukan Duplikat</div>
                    <div className="text-[11px] text-slate-500">
                      Total {siswaReport.totalSiswa} data siswa sudah diperiksa.
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 max-h-96 overflow-y-auto">
                    {(siswaTab === 'nis'
                      ? siswaReport.nisDuplicates
                      : siswaReport.sameNameDiffNis
                    ).map((group) => {
                      const keepId = siswaKeepByGroup[group.groupKey] || group.recommendedKeepId;
                      const allGroupIds = group.entries.map((e) => e.row.id);
                      return (
                        <div key={group.groupKey} className="p-3.5 space-y-2">
                          <div>
                            <div className="text-xs font-bold text-slate-900">{group.title}</div>
                            <div className="text-[11px] text-slate-500">{group.subtitle}</div>
                          </div>
                          <div className="space-y-1.5">
                            {group.entries.map((entry) => {
                              const isKeep = entry.row.id === keepId;
                              const isSelectedDelete = selectedSiswaDeleteIds.includes(
                                entry.row.id
                              );
                              return (
                                <div
                                  key={entry.row.id}
                                  className={`p-2.5 rounded-lg border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                                    isKeep
                                      ? 'bg-emerald-50/70 border-emerald-200'
                                      : 'bg-slate-50 border-slate-200'
                                  }`}
                                >
                                  <div className="flex items-start gap-2.5 min-w-0">
                                    {isKeep ? (
                                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                                    ) : (
                                      <input
                                        type="checkbox"
                                        checked={isSelectedDelete}
                                        onChange={() =>
                                          toggleId(
                                            selectedSiswaDeleteIds,
                                            entry.row.id,
                                            onChangeSiswaDeleteIds
                                          )
                                        }
                                        aria-label={`Pilih hapus ${entry.row.nama}`}
                                        className="mt-0.5 w-4 h-4 rounded border-slate-300 text-rose-600"
                                      />
                                    )}
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                                        <span>{entry.row.nama || '-'}</span>
                                        <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                                          NIS: {entry.row.nis || '(Kosong)'}
                                        </span>
                                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                                          NIK: {entry.row.nik || '-'}
                                        </span>
                                      </div>
                                      <div className="text-[11px] text-slate-500 mt-0.5">
                                        Kelas: {entry.row.kelas || '-'} · Jurusan:{' '}
                                        {entry.row.jurusan || '-'} · Status:{' '}
                                        {entry.row.statusPKL || '-'} · Kelengkapan:{' '}
                                        {entry.completenessScore}/9
                                        {entry.hasActivePlacement && ' · Aktif PKL'}
                                      </div>
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    disabled={isKeep}
                                    onClick={() =>
                                      onSelectSiswaKeep(group.groupKey, entry.row.id, allGroupIds)
                                    }
                                    className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer ${
                                      isKeep
                                        ? 'bg-emerald-600 text-white cursor-default'
                                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                                    }`}
                                  >
                                    {isKeep ? 'Dipertahankan' : 'Jadikan Induk'}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : mode === 'dudi' && dudiReport ? (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs">
                  <div className="font-bold text-slate-900">
                    Duplikat Mitra DUDI ({dudiReport.duplicateGroups.length} grup dari{' '}
                    {dudiReport.totalDudi} data)
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Memilih &ldquo;Gabung &amp; Hapus Duplikat&rdquo; akan memindahkan seluruh siswa PKL,
                    pengajuan &amp; monitoring ke DUDI Induk terlebih dahulu.
                  </div>
                </div>
                {dudiReport.duplicateGroups.length > 0 && (
                  <button
                    type="button"
                    disabled={selectedDudiGroupKeys.length === 0 || executing}
                    onClick={onMergeDudiDuplicates}
                    className="h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <GitMerge className="w-3.5 h-3.5" />
                    <span>Gabung &amp; Hapus ({selectedDudiGroupKeys.length} Grup)</span>
                  </button>
                )}
              </div>

              {dudiReport.duplicateGroups.length === 0 ? (
                <div className="p-10 text-center space-y-1.5">
                  <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                  <div className="text-xs font-bold text-slate-900">Master DUDI Bersih</div>
                  <div className="text-[11px] text-slate-500">
                    Tidak ditemukan nama perusahaan DUDI yang ganda di {dudiReport.totalDudi} data.
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-slate-200 max-h-96 overflow-y-auto">
                  {dudiReport.duplicateGroups.map((group) => {
                    const keepId = dudiKeepByGroup[group.groupKey] || group.recommendedKeepId;
                    const groupSelected = selectedDudiGroupKeys.includes(group.groupKey);
                    return (
                      <div key={group.groupKey} className="p-3.5 space-y-2">
                        <label className="flex items-center gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={groupSelected}
                            onChange={() =>
                              toggleId(
                                selectedDudiGroupKeys,
                                group.groupKey,
                                onChangeSelectedDudiGroupKeys
                              )
                            }
                            className="w-4 h-4 rounded border-slate-300 text-blue-600"
                          />
                          <span className="text-xs font-bold text-slate-900">
                            {group.title} ({group.entries.length} entri)
                          </span>
                        </label>

                        <div className="space-y-1.5 pl-6">
                          {group.entries.map((entry) => {
                            const isKeep = entry.row.id === keepId;
                            return (
                              <div
                                key={entry.row.id}
                                className={`p-2.5 rounded-lg border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                                  isKeep
                                    ? 'bg-emerald-50/70 border-emerald-200'
                                    : 'bg-slate-50 border-slate-200'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                                    <span>{entry.row.namaDudi}</span>
                                    <span className="font-mono text-[11px] text-slate-500">
                                      ({entry.row.id})
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-600 mt-0.5">
                                    {entry.row.wilayahKota || '-'} · {entry.row.alamat || '-'} ·
                                    Pendamping: {entry.row.guruPendamping || '-'}
                                  </div>
                                  <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                                    Relasi: {entry.placementCount} Siswa PKL ·{' '}
                                    {entry.pengajuanCount} Pengajuan · {entry.monitoringCount}{' '}
                                    Monitoring · Kuota: {entry.row.kuotaMaksimal || 0}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  disabled={isKeep}
                                  onClick={() => onSelectDudiKeep(group.groupKey, entry.row.id)}
                                  className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer ${
                                    isKeep
                                      ? 'bg-emerald-600 text-white cursor-default'
                                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                                  }`}
                                >
                                  {isKeep ? 'DUDI Induk' : 'Pilih Jadi Induk'}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3 border-t border-slate-200 bg-white flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-slate-500">
            Seluruh penghapusan/perubahan membutuhkan konfirmasi tombol di atas.
          </span>
          <button
            type="button"
            onClick={onClose}
            disabled={executing}
            className="h-9 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
