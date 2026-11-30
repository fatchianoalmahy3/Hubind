import { useMemo } from 'react';
import {
  BarChart3,
  Code2,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  Link2,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  ScanSearch,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { FilterState, ModuleMetadata, StatCardConfig } from '../../core/types/metadata';
import { DataAuditMode } from '../../hooks/useDataAudit';
import {
  ToolbarActionItem,
  ToolbarOverflowAction,
  ToolbarQuickFilter,
} from '../Toolbar';

interface UseModuleToolbarConfigParams<T extends { id: string }> {
  metadata: ModuleMetadata<T>;
  unfilteredData: T[];
  filteredData: T[];
  filter: FilterState;
  selectedIds: string[];
  isSuperAdmin: boolean;
  isReadOnlyModule: boolean;
  supportsBulkPlotting: boolean;
  supportsMonitoringRecap: boolean;
  supportsRelationSync: boolean;
  supportsStageControl: boolean;
  syncing: boolean;
  syncingRelations: boolean;
  auditLoading: boolean;
  auditMode: DataAuditMode;
  onFilterChange: (nextFilter: FilterState) => void;
  onOpenBulkModal: () => void;
  onOpenBulkPlotting: () => void;
  onOpenMonitoringBundle?: () => void;
  onOpenMonitoringRecap: () => void;
  onOpenStageControl: () => void;
  onRunAudit: (mode: DataAuditMode) => void;
  onSyncSheet: () => void;
  onSyncRelations: () => void;
  onOpenImportModal: () => void;
  onExportAllXlsx: () => void;
  onOpenDocsForStudent?: (
    studentData: any,
    selectedStudents?: any[],
    allStudents?: any[],
    sourceModuleId?: string
  ) => void;
  onOpenSimulator?: () => void;
  onOpenGas?: () => void;
  onOpenAddModal: () => void;
}

export function useModuleToolbarConfig<T extends { id: string }>({
  metadata,
  unfilteredData,
  filteredData,
  filter,
  selectedIds,
  isSuperAdmin,
  isReadOnlyModule,
  supportsBulkPlotting,
  supportsMonitoringRecap,
  supportsRelationSync,
  supportsStageControl,
  syncing,
  syncingRelations,
  auditLoading,
  auditMode,
  onFilterChange,
  onOpenBulkModal,
  onOpenBulkPlotting,
  onOpenMonitoringBundle,
  onOpenMonitoringRecap,
  onOpenStageControl,
  onRunAudit,
  onSyncSheet,
  onSyncRelations,
  onOpenImportModal,
  onExportAllXlsx,
  onOpenDocsForStudent,
  onOpenSimulator,
  onOpenGas,
  onOpenAddModal,
}: UseModuleToolbarConfigParams<T>) {
  const quickFilters = useMemo<ToolbarQuickFilter[]>(() => {
    const filterable = metadata.fields.filter((f) => f.isFilterable).slice(0, 3);
    return filterable
      .map((field) => {
        const key = String(field.key);
        const optionMap = new Map<string, { label: string; value: string }>();

        if (field.options && field.options.length > 0) {
          for (const opt of field.options) {
            const valStr = String(opt.value).trim();
            if (valStr && !optionMap.has(valStr.toLowerCase())) {
              optionMap.set(valStr.toLowerCase(), { label: opt.label, value: valStr });
            }
          }
        }

        for (const row of unfilteredData) {
          const raw = String((row as any)?.[key] ?? '').trim();
          if (!raw || raw === '-') continue;
          const lower = raw.toLowerCase();
          if (!optionMap.has(lower)) {
            optionMap.set(lower, { label: raw, value: raw });
          }
        }

        const options = Array.from(optionMap.values());
        if (!field.options || field.options.length === 0) {
          options.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
        }

        const rawFilterVal = filter[key];
        const value = Array.isArray(rawFilterVal) ? '' : String(rawFilterVal ?? '');

        return {
          key,
          label: field.label,
          value,
          options,
        };
      })
      .filter((qf) => qf.options.length > 0);
  }, [metadata.fields, unfilteredData, filter]);

  const handleQuickFilterChange = (key: string, value: string) => {
    const nextFilter = { ...filter };
    if (!value || value === 'ALL') {
      delete nextFilter[key];
    } else {
      nextFilter[key] = value;
    }
    onFilterChange(nextFilter);
  };

  const handleStatCardClick = (card: StatCardConfig) => {
    if (!card.statFilter) return;
    const { key, value } = card.statFilter;
    const current = filter[key];
    const isSame = Array.isArray(value)
      ? Array.isArray(current) &&
        current.length === value.length &&
        value.every((v, i) => String(current[i]).toLowerCase() === String(v).toLowerCase())
      : !Array.isArray(current) &&
        current !== undefined &&
        String(current).toLowerCase() === String(value).toLowerCase();

    const nextFilter = { ...filter };
    if (isSame) {
      delete nextFilter[key];
    } else {
      nextFilter[key] = value;
    }
    onFilterChange(nextFilter);
  };

  const searchPlaceholder = useMemo(() => {
    const hints = metadata.fields
      .filter((f) => f.isSearchable !== false && f.key !== 'id')
      .slice(0, 3)
      .map((f) => f.label.toLowerCase());
    return hints.length > 0
      ? `Cari ${metadata.title} (${hints.join(', ')})...`
      : `Cari ${metadata.title}...`;
  }, [metadata.fields, metadata.title]);

  const leftActions: ToolbarActionItem[] = [];
  if (selectedIds.length > 0) {
    leftActions.push({
      id: 'bulk_actions',
      label: `Aksi Massal (${selectedIds.length})`,
      mobileLabel: selectedIds.length,
      icon: Layers,
      onClick: onOpenBulkModal,
      title: `Aksi Massal (${selectedIds.length} dipilih)`,
    });
  }
  if (supportsBulkPlotting) {
    leftActions.push({
      id: 'bulk_plotting',
      label: 'Plotting Massal',
      icon: UserPlus,
      variant: 'success',
      onClick: onOpenBulkPlotting,
      title: 'Plotting Massal 1-Langkah: Pilih 1 DUDI dan beberapa siswa sekaligus',
    });
  }
  if (onOpenMonitoringBundle) {
    leftActions.push({
      id: 'monitoring_bundle',
      label: 'Paket Cetak Berkas',
      icon: Printer,
      variant: 'dark',
      onClick: onOpenMonitoringBundle,
      title: 'Cetak Paket Surat Tugas, Lembar Monitoring & Penilaian Kurmer (1-Langkah)',
    });
  }
  if (supportsMonitoringRecap) {
    leftActions.push({
      id: 'monitoring_recap',
      label: 'Rekap & Info Kakomli',
      icon: BarChart3,
      iconClassName: 'text-blue-600',
      variant: 'secondary',
      onClick: onOpenMonitoringRecap,
      title: 'Rekap Monitoring Per Jurusan & Info ke Kakomli',
    });
  }
  if (supportsStageControl) {
    leftActions.push({
      id: 'stage_control',
      label: 'Kunci Tahapan',
      icon: Lock,
      iconClassName: 'text-amber-600',
      variant: 'secondary',
      onClick: onOpenStageControl,
      title: 'Kunci atau Buka Tahapan Monitoring (Khusus SuperAdmin)',
    });
  }

  const auditConfig = !isReadOnlyModule ? metadata.features?.auditSync : undefined;
  const rightActions: ToolbarActionItem[] = [];
  if (auditConfig) {
    const isDuplicateCheck = auditConfig.mode !== 'siswa_pkl';
    rightActions.push({
      id: 'audit_sync',
      label: auditConfig.label,
      loadingLabel: 'Memindai...',
      icon: isDuplicateCheck ? ScanSearch : Link2,
      variant: 'blueSoft',
      loading: auditLoading && auditMode === auditConfig.mode,
      spinIconWhenLoading: true,
      onClick: () => onRunAudit(auditConfig.mode),
      title:
        auditConfig.title ||
        `${auditConfig.label} langsung dari data terbaru`,
    });
  }
  rightActions.push({
    id: 'sync_sheet',
    label: 'Segarkan Data',
    loadingLabel: 'Menyinkronkan...',
    icon: RefreshCw,
    iconClassName: syncing ? 'text-blue-600' : 'text-slate-500',
    variant: 'secondary',
    loading: syncing,
    spinIconWhenLoading: true,
    onClick: onSyncSheet,
    title: 'Muat ulang data terbaru dari Cloud Server',
  });

  const overflowActions: ToolbarOverflowAction[] = [];
  if (!isReadOnlyModule && supportsRelationSync) {
    overflowActions.push({
      id: 'sync_relations',
      label: syncingRelations ? 'Menghitung Relasi...' : 'Sinkronisasi Relasi Data',
      description: 'Hitung ulang Siswa, DUDI, Guru & Kelas',
      icon: Link2,
      iconClassName: 'text-blue-600',
      disabled: syncingRelations,
      spinIconWhenDisabled: true,
      onClick: onSyncRelations,
    });
  }
  if (!isReadOnlyModule) {
    overflowActions.push({
      id: 'import_excel',
      label: 'Import Excel (.xlsx / .csv)',
      description: 'Unggah 1 sheet atau Workbook 6-Sheet',
      icon: FileSpreadsheet,
      iconClassName: 'text-emerald-600',
      onClick: onOpenImportModal,
    });
  }
  if (filteredData.length > 0) {
    overflowActions.push({
      id: 'export_xlsx',
      label: 'Export Data (.xlsx)',
      description: 'Unduh tabel tampil ke Excel (.xlsx)',
      icon: Download,
      iconClassName: 'text-blue-600',
      onClick: onExportAllXlsx,
    });
  }
  if (onOpenDocsForStudent) {
    overflowActions.push({
      id: 'print_docs_mass',
      label: 'Cetak Dokumen Massal',
      description: 'Surat pengajuan, izin, pengantaran & sertifikat',
      icon: FileText,
      iconClassName: 'text-amber-600',
      onClick: () => {
        const selected = filteredData.filter((d) => selectedIds.includes(d.id));
        const active = selected.length > 0 ? selected[0] : filteredData[0] || null;
        onOpenDocsForStudent(active, selected, filteredData, metadata.id);
      },
    });
  }
  if (isSuperAdmin && onOpenSimulator) {
    overflowActions.push({
      id: 'student_simulator',
      label: 'Simulasi Portal Siswa',
      description: 'Uji alur dropdown Jurusan → Kelas → Siswa',
      icon: Sparkles,
      dividerBefore: overflowActions.length > 0,
      onClick: onOpenSimulator,
    });
  }
  if (isSuperAdmin && onOpenGas) {
    overflowActions.push({
      id: 'gas_config',
      label: 'Integrasi API Server',
      description: 'Konfigurasi skrip konektor Cloud Server',
      icon: Code2,
      dividerBefore: !(isSuperAdmin && onOpenSimulator) && overflowActions.length > 0,
      onClick: onOpenGas,
    });
  }

  const primaryAction: ToolbarActionItem | null = !isReadOnlyModule
    ? {
        id: 'add_row',
        label: 'Tambah Data',
        icon: Plus,
        variant: 'primary',
        hideOnMobile: true,
        onClick: onOpenAddModal,
      }
    : null;

  return {
    quickFilters,
    searchPlaceholder,
    leftActions,
    rightActions,
    overflowActions,
    primaryAction,
    handleQuickFilterChange,
    handleStatCardClick,
  };
}
