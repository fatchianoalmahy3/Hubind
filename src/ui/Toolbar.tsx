import React, { useState, useRef, useEffect } from 'react';
import {
  Search,
  Filter,
  RefreshCw,
  FileSpreadsheet,
  Plus,
  Layers,
  Sparkles,
  FileText,
  Code2,
  LayoutGrid,
  Table,
  Link2,
  MoreHorizontal,
  ChevronDown,
  X,
  BarChart3,
  Printer,
  Lock,
  Download,
  UserPlus,
  RotateCcw,
  ScanSearch,
} from 'lucide-react';

export interface ToolbarQuickFilter {
  key: string;
  label: string;
  value: string;
  options: Array<{ label: string; value: string }>;
}

interface ToolbarProps {
  search: string;
  onSearchChange: (q: string) => void;
  searchPlaceholder?: string;
  activeFilterCount: number;
  onOpenFilterModal: () => void;
  quickFilters?: ToolbarQuickFilter[];
  onQuickFilterChange?: (key: string, value: string) => void;
  onResetAllFilters?: () => void;
  hasActiveSearchOrFilter?: boolean;
  selectedCount: number;
  onOpenBulkModal: () => void;
  onSyncSpreadsheet: () => void;
  syncing: boolean;
  onOpenImportModal: () => void;
  onExportAllXlsx?: () => void;
  onOpenAddModal: () => void;
  onOpenDocsModal?: () => void;
  onOpenSimulatorModal?: () => void;
  onOpenGasModal?: () => void;
  onSyncRelations?: () => void;
  onOpenAuditSync?: () => void;
  auditSyncLabel?: string;
  auditSyncLoading?: boolean;
  onOpenMonitoringRecap?: () => void;
  onOpenMonitoringBundle?: () => void;
  onOpenStageControl?: () => void;
  onOpenBulkPlotting?: () => void;
  syncingRelations?: boolean;
  canAdd?: boolean;
  readOnly?: boolean;
  viewMode?: 'table' | 'card';
  onViewModeChange?: (mode: 'table' | 'card') => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  search,
  onSearchChange,
  searchPlaceholder,
  activeFilterCount,
  onOpenFilterModal,
  quickFilters,
  onQuickFilterChange,
  onResetAllFilters,
  hasActiveSearchOrFilter = false,
  selectedCount,
  onOpenBulkModal,
  onSyncSpreadsheet,
  syncing,
  onOpenImportModal,
  onExportAllXlsx,
  onOpenAddModal,
  onOpenDocsModal,
  onOpenSimulatorModal,
  onOpenGasModal,
  onSyncRelations,
  onOpenAuditSync,
  auditSyncLabel = 'Sinkronisasi',
  auditSyncLoading = false,
  onOpenMonitoringRecap,
  onOpenMonitoringBundle,
  onOpenStageControl,
  onOpenBulkPlotting,
  syncingRelations = false,
  canAdd = true,
  readOnly = false,
  viewMode = 'card',
  onViewModeChange,
}) => {
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const toolsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!toolsMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setToolsMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setToolsMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [toolsMenuOpen]);

  const hasQuickFilters = Boolean(quickFilters && quickFilters.length > 0 && onQuickFilterChange);

  const hasLeftWorkflowActions =
    selectedCount > 0 ||
    Boolean(onOpenBulkPlotting) ||
    Boolean(onOpenMonitoringBundle) ||
    Boolean(onOpenMonitoringRecap) ||
    Boolean(onOpenStageControl);

  const isAuditDuplicateCheck = auditSyncLabel.toLowerCase().includes('duplikat');

  const filterButton = (
    <button
      type="button"
      onClick={onOpenFilterModal}
      className={`relative h-9 w-9 px-0 sm:w-auto sm:px-3.5 text-xs font-semibold rounded-lg border transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
        activeFilterCount > 0
          ? 'bg-blue-50 border-blue-300 text-blue-700'
          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
      }`}
      title="Filter Data Lanjutan"
      aria-label="Filter Data Lanjutan"
    >
      <Filter className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
      <span className="hidden sm:inline">Filter</span>
      {activeFilterCount > 0 && (
        <span className="sm:ml-0.5 max-sm:absolute max-sm:-top-1.5 max-sm:-right-1.5 px-1.5 py-0.5 rounded-full sm:rounded bg-blue-600 text-white text-[10px] sm:text-[11px] font-bold leading-none tabular-nums">
          {activeFilterCount}
        </span>
      )}
    </button>
  );

  const resetButton =
    hasActiveSearchOrFilter && onResetAllFilters ? (
      <button
        type="button"
        onClick={onResetAllFilters}
        className="h-9 w-9 px-0 sm:w-auto sm:px-2.5 text-xs font-semibold rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
        title="Reset pencarian dan semua filter"
        aria-label="Reset pencarian dan filter"
      >
        <RotateCcw className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
        <span className="hidden sm:inline">Reset</span>
      </button>
    ) : null;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-2.5 sm:p-3 flex flex-col gap-2">
      {/* Row 1: Search Input + Desktop Filter + Segmented View Switcher */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder || 'Cari data...'}
            className="w-full h-9 pl-9 pr-8 bg-slate-50 border border-slate-200 rounded-lg text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 focus:bg-white transition-colors placeholder:text-slate-400"
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="w-7 h-7 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 absolute right-1 top-1/2 -translate-y-1/2 flex items-center justify-center cursor-pointer transition-colors"
              title="Bersihkan pencarian"
              aria-label="Bersihkan pencarian"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* When there are NO quick filters, keep Filter + Reset right on Row 1 */}
        {!hasQuickFilters && (
          <>
            {resetButton}
            {filterButton}
          </>
        )}

        {/* On Desktop (sm+), inline quick filters sit cleanly on Row 1 too if <= 2 */}
        {hasQuickFilters && (
          <div className="hidden sm:flex items-center gap-2 shrink-0">
            {quickFilters!.map((qf) => (
              <select
                key={qf.key}
                value={qf.value}
                onChange={(e) => onQuickFilterChange!(qf.key, e.target.value)}
                aria-label={`Filter cepat ${qf.label}`}
                className={`h-9 px-2.5 rounded-lg border text-xs font-medium transition-colors max-w-[175px] truncate cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500/30 ${
                  qf.value
                    ? 'bg-blue-50 border-blue-300 text-blue-800 font-semibold'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white'
                }`}
              >
                <option value="">Semua {qf.label}</option>
                {qf.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            ))}
            {resetButton}
            {filterButton}
          </div>
        )}

        {/* Segmented View Toggle (Uniform h-9; compact w-8 icon-only tabs on mobile) */}
        {onViewModeChange && (
          <div
            className="h-9 inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200 shrink-0"
            role="group"
            aria-label="Mode tampilan data"
          >
            <button
              type="button"
              onClick={() => onViewModeChange('table')}
              className={`h-full w-8 sm:w-auto sm:px-3 rounded-md text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Tampilan Tabel"
              aria-label="Tampilan Tabel"
            >
              <Table className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span className="hidden sm:inline">Tabel</span>
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('card')}
              className={`h-full w-8 sm:w-auto sm:px-3 rounded-md text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                viewMode === 'card'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Tampilan Kartu"
              aria-label="Tampilan Kartu"
            >
              <LayoutGrid className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span className="hidden sm:inline">Kartu</span>
            </button>
          </div>
        )}
      </div>

      {/* Row 2 (Smartphone Only when Quick Filters exist): Clean 1-row Quick Filter + Filter + Reset */}
      {hasQuickFilters && (
        <div className="flex sm:hidden items-center gap-1.5">
          <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto">
            {quickFilters!.map((qf) => (
              <select
                key={qf.key}
                value={qf.value}
                onChange={(e) => onQuickFilterChange!(qf.key, e.target.value)}
                aria-label={`Filter cepat ${qf.label}`}
                className={`h-9 flex-1 min-w-[110px] px-2.5 rounded-lg border text-xs font-medium transition-colors truncate cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500/30 ${
                  qf.value
                    ? 'bg-blue-50 border-blue-300 text-blue-800 font-semibold'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white'
                }`}
              >
                <option value="">Semua {qf.label}</option>
                {qf.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            ))}
          </div>
          {resetButton}
          {filterButton}
        </div>
      )}

      {/* Row 3: Standardized Action Bar (Uniform h-9; square w-9 h-9 icon-only on smartphone) */}
      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5 sm:gap-2">
        {hasLeftWorkflowActions ? (
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 overflow-x-auto">
            {selectedCount > 0 && (
              <button
                type="button"
                onClick={onOpenBulkModal}
                className="relative h-9 min-w-9 px-2 sm:px-3.5 text-xs font-semibold rounded-lg bg-slate-900 hover:bg-slate-800 text-white transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/40"
                title={`Aksi Massal (${selectedCount} dipilih)`}
                aria-label={`Aksi Massal (${selectedCount} dipilih)`}
              >
                <Layers className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
                <span className="sm:hidden text-[11px] font-bold">{selectedCount}</span>
                <span className="hidden sm:inline">Aksi Massal ({selectedCount})</span>
              </button>
            )}

            {onOpenBulkPlotting && (
              <button
                type="button"
                onClick={onOpenBulkPlotting}
                className="h-9 w-9 px-0 sm:w-auto sm:px-3.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
                title="Plotting Massal 1-Langkah: Pilih 1 DUDI dan beberapa siswa sekaligus"
                aria-label="Plotting Massal"
              >
                <UserPlus className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
                <span className="hidden sm:inline">Plotting Massal</span>
              </button>
            )}

            {onOpenMonitoringBundle && (
              <button
                type="button"
                onClick={onOpenMonitoringBundle}
                className="h-9 w-9 px-0 sm:w-auto sm:px-3.5 text-xs font-semibold rounded-lg bg-slate-900 hover:bg-slate-800 text-white transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/40"
                title="Cetak Paket Surat Tugas, Lembar Monitoring & Penilaian Kurmer (1-Langkah)"
                aria-label="Paket Cetak Berkas"
              >
                <Printer className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
                <span className="hidden sm:inline">Paket Cetak Berkas</span>
              </button>
            )}

            {onOpenMonitoringRecap && (
              <button
                type="button"
                onClick={onOpenMonitoringRecap}
                className="h-9 w-9 px-0 sm:w-auto sm:px-3.5 text-xs font-semibold rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
                title="Rekap Monitoring Per Jurusan & Info ke Kakomli"
                aria-label="Rekap dan Info Kakomli"
              >
                <BarChart3 className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-blue-600 shrink-0" />
                <span className="hidden sm:inline">Rekap &amp; Info Kakomli</span>
              </button>
            )}

            {onOpenStageControl && (
              <button
                type="button"
                onClick={onOpenStageControl}
                className="h-9 w-9 px-0 sm:w-auto sm:px-3.5 text-xs font-semibold rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
                title="Kunci atau Buka Tahapan Monitoring (Khusus SuperAdmin)"
                aria-label="Kunci Tahapan"
              >
                <Lock className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-amber-600 shrink-0" />
                <span className="hidden sm:inline">Kunci Tahapan</span>
              </button>
            )}
          </div>
        ) : (
          <div className="sm:hidden text-[11px] font-medium text-slate-400">
            Alat &amp; Sinkron
          </div>
        )}

        <div className="flex items-center gap-1.5 sm:gap-2 ml-auto shrink-0">
          {/* Direct Transition Sync / Duplicate Audit Button */}
          {!readOnly && onOpenAuditSync && (
            <button
              type="button"
              onClick={onOpenAuditSync}
              disabled={auditSyncLoading}
              className="h-9 w-9 px-0 sm:w-auto sm:px-3.5 text-xs font-semibold rounded-lg bg-blue-50 border border-blue-200 text-blue-700 hover:bg-blue-100 transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
              title={
                isAuditDuplicateCheck
                  ? `${auditSyncLabel} langsung dari data terbaru`
                  : 'Sinkronisasi & Audit Data Siswa PKL dengan Master Siswa, DUDI & Pendamping'
              }
              aria-label={auditSyncLabel}
            >
              {isAuditDuplicateCheck ? (
                <ScanSearch
                  className={`w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0 ${
                    auditSyncLoading ? 'animate-pulse' : ''
                  }`}
                />
              ) : (
                <Link2
                  className={`w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0 ${
                    auditSyncLoading ? 'animate-spin' : ''
                  }`}
                />
              )}
              <span className="hidden sm:inline">
                {auditSyncLoading ? 'Memindai...' : auditSyncLabel}
              </span>
            </button>
          )}

          {/* Secondary Action: Sync Active Cloud Table */}
          <button
            type="button"
            onClick={onSyncSpreadsheet}
            disabled={syncing}
            className="h-9 w-9 px-0 sm:w-auto sm:px-3.5 text-xs font-semibold rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            title="Muat ulang data terbaru dari Cloud Server"
            aria-label="Segarkan Data"
          >
            <RefreshCw
              className={`w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0 ${
                syncing ? 'animate-spin text-blue-600' : 'text-slate-500'
              }`}
            />
            <span className="hidden sm:inline">
              {syncing ? 'Menyinkronkan...' : 'Segarkan Data'}
            </span>
          </button>

          {/* Secondary Tools Overflow Dropdown */}
          <div className="relative shrink-0" ref={toolsMenuRef}>
            <button
              type="button"
              onClick={() => setToolsMenuOpen((prev) => !prev)}
              aria-expanded={toolsMenuOpen}
              aria-haspopup="menu"
              title="Alat Lainnya"
              aria-label="Alat Lainnya"
              className={`h-9 w-9 px-0 sm:w-auto sm:px-3.5 text-xs font-semibold rounded-lg border transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                toolsMenuOpen
                  ? 'bg-slate-100 border-slate-300 text-slate-900'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <MoreHorizontal className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-slate-500 shrink-0" />
              <span className="hidden sm:inline">Alat Lainnya</span>
              <ChevronDown
                className={`hidden sm:block w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
                  toolsMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {toolsMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-1.5 w-64 bg-white rounded-xl border border-slate-200 shadow-lg py-1.5 z-30"
              >
                {!readOnly && onSyncRelations && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={syncingRelations}
                    onClick={() => {
                      setToolsMenuOpen(false);
                      onSyncRelations();
                    }}
                    className="w-full min-h-10 px-3.5 py-2 text-left text-xs hover:bg-slate-50 flex items-center gap-2.5 text-slate-700 disabled:opacity-50 cursor-pointer"
                  >
                    <Link2
                      className={`w-4 h-4 text-blue-600 shrink-0 ${
                        syncingRelations ? 'animate-spin' : ''
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">
                        {syncingRelations ? 'Menghitung Relasi...' : 'Sinkronisasi Relasi Data'}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        Hitung ulang Siswa, DUDI, Guru &amp; Kelas
                      </div>
                    </div>
                  </button>
                )}

                {!readOnly && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      onOpenImportModal();
                    }}
                    className="w-full min-h-10 px-3.5 py-2 text-left text-xs hover:bg-slate-50 flex items-center gap-2.5 text-slate-700 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">Import Excel (.xlsx / .csv)</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        Unggah 1 sheet atau Workbook 6-Sheet
                      </div>
                    </div>
                  </button>
                )}

                {onExportAllXlsx && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      onExportAllXlsx();
                    }}
                    className="w-full min-h-10 px-3.5 py-2 text-left text-xs hover:bg-slate-50 flex items-center gap-2.5 text-slate-700 cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-blue-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">Export Data (.xlsx)</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        Unduh tabel tampil ke Excel (.xlsx)
                      </div>
                    </div>
                  </button>
                )}

                {onOpenDocsModal && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      onOpenDocsModal();
                    }}
                    className="w-full min-h-10 px-3.5 py-2 text-left text-xs hover:bg-slate-50 flex items-center gap-2.5 text-slate-700 cursor-pointer"
                  >
                    <FileText className="w-4 h-4 text-amber-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">Cetak Dokumen Massal</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        Surat pengajuan, izin, pengantaran &amp; sertifikat
                      </div>
                    </div>
                  </button>
                )}

                {(onOpenSimulatorModal || onOpenGasModal) && (
                  <div className="my-1 border-t border-slate-100" />
                )}

                {onOpenSimulatorModal && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      onOpenSimulatorModal();
                    }}
                    className="w-full min-h-10 px-3.5 py-2 text-left text-xs hover:bg-slate-50 flex items-center gap-2.5 text-slate-700 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-slate-500 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">Simulasi Portal Siswa</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        Uji alur dropdown Jurusan → Kelas → Siswa
                      </div>
                    </div>
                  </button>
                )}

                {onOpenGasModal && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      onOpenGasModal();
                    }}
                    className="w-full min-h-10 px-3.5 py-2 text-left text-xs hover:bg-slate-50 flex items-center gap-2.5 text-slate-700 cursor-pointer"
                  >
                    <Code2 className="w-4 h-4 text-slate-500 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">Integrasi API Server</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        Konfigurasi skrip konektor Cloud Server
                      </div>
                    </div>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Primary CTA: Desktop/Tablet only (Smartphone uses ergonomic Floating + FAB) */}
          {canAdd && (
            <button
              type="button"
              onClick={onOpenAddModal}
              className="hidden sm:inline-flex h-9 px-3.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>Tambah Data</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
