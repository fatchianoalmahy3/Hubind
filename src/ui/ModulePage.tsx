import React, { useState } from 'react';
import { AlertTriangle, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import type { AdminSessionUser } from '../core/auth/LocalAccountAuthService';
import { FilterState, ModuleMetadata } from '../core/types/metadata';
import { BaseRepository } from '../core/BaseRepository';
import { useDataGrid } from '../hooks/useDataGrid';
import { useDataAudit } from '../hooks/useDataAudit';
import { useKakomliScope } from '../hooks/useKakomliScope';
import { UserRole } from '../core/types/schema';
import { getModuleEntry, isModuleReadOnlyForRole } from '../core/moduleRegistry';
import { SertifikatService } from '../services/SertifikatService';
import { RelationSyncService } from '../services/RelationSyncService';
import {
  ensureMasterKelasExists,
  executeBatchWorkbookImport,
  executeSmartModuleImport,
} from '../services/SmartImportService';
import { ToastManager } from '../core/ToastManager';
import { StatCards } from './StatCards';
import { Toolbar } from './Toolbar';
import { AppButton, PageHeader } from './shared';
import { DynamicDataGrid } from './DynamicDataGrid';
import { DynamicFormModal } from './DynamicFormModal';
import { DynamicFilterModal } from './DynamicFilterModal';
import { BulkActionModal } from './BulkActionModal';
import {
  BatchWorkbookSheetPayload,
  ImportCommitOptions,
  ImportExcelModal,
} from './ImportExcelModal';
import { ImageCropperModal } from './ImageCropperModal';
import { AppleConfirmModal } from './AppleConfirmModal';
import { MonitoringRecapModal } from './MonitoringRecapModal';
import { MonitoringStageControlModal } from './MonitoringStageControlModal';
import { BulkPlottingModal } from './module-page/BulkPlottingModal';
import { DataAuditModal } from './module-page/DataAuditModal';
import { ModuleActionModal } from './module-page/ModuleActionModal';
import { PerizinanWaModal } from './module-page/PerizinanWaModal';
import { deduplicateImportRows, exportRowsToXlsx } from './module-page/moduleImportExport';
import {
  applyModulePreSubmitTransforms,
  extractGradeSyncScores,
  ModuleConfirmConfig,
} from './module-page/moduleWorkflowRegistry';
import { useModuleWorkflows } from './module-page/useModuleWorkflows';
import { useModuleBulkActions } from './module-page/useModuleBulkActions';
import { useModuleToolbarConfig } from './module-page/useModuleToolbarConfig';

const VIEW_MODE_PREF_KEY = 'hubin_pref_view_mode';

function resolveInitialViewMode(): 'table' | 'card' {
  if (typeof window === 'undefined') return 'table';
  try {
    const saved = window.localStorage.getItem(VIEW_MODE_PREF_KEY);
    if (saved === 'table' || saved === 'card') return saved;
    return window.innerWidth >= 768 ? 'table' : 'card';
  } catch {
    return 'table';
  }
}

interface ModulePageProps<T extends { id: string }> {
  metadata: ModuleMetadata<T>;
  repository: BaseRepository<T>;
  userRole: UserRole;
  currentUser?: AdminSessionUser | null;
  initialFilter?: FilterState;
  initialSearch?: string;
  initialQueryNonce?: number;
  onNavigateModuleWithFilter?: (
    targetModuleId: string,
    opts?: { filter?: FilterState; search?: string }
  ) => void;
  onOpenDocsForStudent?: (
    studentData: any,
    selectedStudents?: any[],
    allStudents?: any[],
    sourceModuleId?: string
  ) => void;
  onOpenSimulator?: () => void;
  onOpenGas?: () => void;
  onOpenSheetConfig?: () => void;
  onOpenMonitoringBundle?: () => void;
}

export function ModulePage<T extends { id: string }>({
  metadata,
  repository,
  userRole,
  currentUser = null,
  initialFilter,
  initialSearch,
  initialQueryNonce,
  onNavigateModuleWithFilter,
  onOpenDocsForStudent,
  onOpenSimulator,
  onOpenGas,
  onOpenSheetConfig,
  onOpenMonitoringBundle,
}: ModulePageProps<T>) {
  const moduleEntry = getModuleEntry(metadata.id);
  const features = metadata.features || {};

  const { isKakomliScopedModule, matchedKakomliJurusans, kakomliRowPredicate } =
    useKakomliScope<T>({
      userRole,
      currentUser,
      enabled: Boolean(moduleEntry?.kakomliJurusanScoped),
      matchMode: features.kakomliScopeMatchMode,
    });

  const {
    data,
    filteredData,
    unfilteredData,
    total,
    loading,
    revalidating,
    loadError,
    page,
    pageSize,
    setPage,
    setPageSize,
    sort,
    handleSort,
    filter,
    handleFilterChange,
    resetFilter,
    search,
    handleSearch,
    selectedIds,
    toggleSelectRow,
    toggleSelectAll,
    deleteRow,
    bulkDeleteRows,
    bulkUpdateRows,
    syncWithSpreadsheet,
    syncing,
    refresh,
  } = useDataGrid<T>(repository, {
    rowPredicate: kakomliRowPredicate,
    initialFilter,
    initialSearch,
    initialQueryNonce,
  });

  // Modal & View states
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<T | null>(null);
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [viewMode, setViewModeState] = useState<'table' | 'card'>(resolveInitialViewMode);

  const handleViewModeChange = (mode: 'table' | 'card') => {
    setViewModeState(mode);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(VIEW_MODE_PREF_KEY, mode);
      } catch {
        // ignore storage quota errors
      }
    }
  };

  const [confirmModal, setConfirmModal] = useState<ModuleConfirmConfig>({
    isOpen: false,
    title: '',
    description: '',
    variant: 'primary',
    confirmText: 'Konfirmasi',
    onConfirm: async () => {},
  });
  const [confirmLoading, setConfirmLoading] = useState(false);

  const [cropperState, setCropperState] = useState<{
    isOpen: boolean;
    currentImage: string;
    onDone: (url: string) => void;
  }>({
    isOpen: false,
    currentImage: '',
    onDone: () => {},
  });

  const [allExistingRows, setAllExistingRows] = useState<T[]>([]);
  const [isMonitoringRecapOpen, setIsMonitoringRecapOpen] = useState(false);
  const [isStageControlOpen, setIsStageControlOpen] = useState(false);
  const [isBulkPlottingOpen, setIsBulkPlottingOpen] = useState(false);

  const isSuperAdmin = userRole === 'SuperAdmin';
  const isReadOnlyModule = isModuleReadOnlyForRole(metadata.id, userRole);
  const supportsBulkPlotting =
    Boolean(features.bulkPlotting) &&
    (userRole === 'SuperAdmin' || userRole === 'Hubin' || userRole === 'Pokja');
  const supportsStageControl = Boolean(features.stageControl) && isSuperAdmin;
  const auditConfig = !isReadOnlyModule ? features.auditSync : undefined;

  const {
    guruList,
    dudiList,
    syncingRelations,
    actionModal,
    setActionModal,
    waModal,
    setWaModal,
    customRowActions,
    supportsRelationSync,
    supportsMonitoringRecap,
    handleSyncRelations,
    handleCustomAction,
    handleActionModalSubmit,
    handleBulkApprove,
  } = useModuleWorkflows<T>({
    moduleId: metadata.id,
    userRole,
    filteredData,
    selectedIds,
    refresh,
    setConfirmModal,
    onOpenDocsForStudent,
    onNavigateModuleWithFilter,
  });

  const dataAudit = useDataAudit(async () => {
    await refresh();
  });

  const bulkActions = useModuleBulkActions<T>({
    metadata,
    isReadOnlyModule,
    filteredData,
    selectedIds,
    bulkDeleteRows,
    bulkUpdateRows,
    setConfirmModal,
    onOpenDocsForStudent,
  });

  const hydrateExistingRowsInstant = () => {
    repository.tryHydrateSync();
    const syncRows =
      repository.querySync({}, { column: null, direction: 'asc' }, 1, 5000, '').filteredData || [];
    setAllExistingRows(syncRows.length > 0 ? syncRows : data);
    if (syncRows.length === 0) {
      void repository
        .getAll()
        .then((fullList) => {
          setAllExistingRows(fullList);
        })
        .catch(() => {});
    }
  };

  const handleOpenAddModal = () => {
    hydrateExistingRowsInstant();
    setIsAddModalOpen(true);
  };

  const handleOpenEditModal = (row: T) => {
    hydrateExistingRowsInstant();
    setEditingRow(row);
  };

  const handleCreateSubmit = async (values: T) => {
    const { nextValues, shouldSyncSertifikatGrades } = applyModulePreSubmitTransforms(
      metadata.id,
      values
    );
    if (shouldSyncSertifikatGrades) {
      try {
        await SertifikatService.getInstance().syncGradesViaMonitoring(
          nextValues,
          extractGradeSyncScores(nextValues),
          { silentToast: true }
        );
      } catch (err: any) {
        ToastManager.getInstance().show(
          'Gagal Menyinkronkan Nilai ke Cloud Server',
          'error',
          err?.message || 'Terjadi kendala saat menyimpan komponen nilai.'
        );
        throw err;
      }
    }
    if (features.autoSyncMasterKelas) {
      await ensureMasterKelasExists([nextValues]);
    }
    const created = await repository.create(nextValues);
    setPage(1);
    const nextName = String(
      (created as any)?.nama ||
        (created as any)?.namaDudi ||
        (created as any)?.namaKelas ||
        ''
    ).trim();
    void RelationSyncService.getInstance()
      .syncAfterMutation(metadata.id, 'create', {
        mutatedId: created?.id,
        nextName: nextName || undefined,
        nextNis: (created as any)?.nis ? String((created as any).nis) : undefined,
        nextCode: (created as any)?.kode ? String((created as any).kode) : undefined,
      })
      .catch(() => {});
  };

  const handleEditSubmit = async (values: T) => {
    if (!editingRow) return;
    const prevRow = editingRow as any;
    const targetId = editingRow.id;
    const previousName = String(
      prevRow?.nama || prevRow?.namaDudi || prevRow?.namaKelas || ''
    ).trim();
    const { nextValues, shouldSyncSertifikatGrades } = applyModulePreSubmitTransforms(
      metadata.id,
      values,
      prevRow
    );

    if (shouldSyncSertifikatGrades) {
      try {
        await SertifikatService.getInstance().syncGradesViaMonitoring(
          { ...prevRow, ...nextValues },
          extractGradeSyncScores(nextValues),
          { silentToast: true }
        );
      } catch (err: any) {
        ToastManager.getInstance().show(
          'Gagal Menyinkronkan Nilai ke Cloud Server',
          'error',
          err?.message || 'Terjadi kendala saat memperbarui komponen nilai.'
        );
        throw err;
      }
    }
    if (features.autoSyncMasterKelas) {
      await ensureMasterKelasExists([nextValues]);
    }
    const updated = await repository.update(targetId, nextValues);
    setEditingRow(null);
    const nextName = String(
      (updated as any)?.nama ||
        (updated as any)?.namaDudi ||
        (updated as any)?.namaKelas ||
        (nextValues as any)?.nama ||
        (nextValues as any)?.namaDudi ||
        (nextValues as any)?.namaKelas ||
        ''
    ).trim();
    const nextNisRaw = (updated as any)?.nis ?? (nextValues as any)?.nis;
    const nextCodeRaw = (updated as any)?.kode ?? (nextValues as any)?.kode;
    void RelationSyncService.getInstance()
      .syncAfterMutation(metadata.id, 'update', {
        mutatedId: targetId,
        previousName: previousName || undefined,
        nextName: nextName || undefined,
        previousNis: prevRow?.nis ? String(prevRow.nis) : undefined,
        nextNis: nextNisRaw ? String(nextNisRaw) : undefined,
        previousCode: prevRow?.kode ? String(prevRow.kode) : undefined,
        nextCode: nextCodeRaw ? String(nextCodeRaw) : undefined,
      })
      .catch(() => {});
  };

  const handleDeleteRow = (row: T) => {
    setConfirmModal({
      isOpen: true,
      title: 'Hapus Baris dari Cloud Server?',
      description:
        'Apakah Anda yakin ingin menghapus data baris ini? Perubahan akan langsung disinkronkan ke Database Cloud Server.',
      variant: 'danger',
      confirmText: 'Ya, Hapus Data',
      onConfirm: async () => {
        await deleteRow(row.id);
        void RelationSyncService.getInstance()
          .syncAfterMutation(metadata.id, 'delete', { mutatedId: row.id })
          .catch(() => {});
      },
    });
  };

  const handleExportSelected = () => {
    const selectedRows = filteredData.filter((d) => selectedIds.includes(d.id));
    void exportRowsToXlsx({
      rows: selectedRows,
      fields: metadata.fields,
      moduleId: metadata.id,
      moduleTitle: metadata.title,
      tableName: metadata.tableName,
    });
  };

  const handleExportAllXlsx = () => {
    if (filteredData.length === 0) return;
    void exportRowsToXlsx({
      rows: filteredData,
      fields: metadata.fields,
      moduleId: metadata.id,
      moduleTitle: metadata.title,
      tableName: metadata.tableName,
    });
  };

  const activeFilterCount = Object.keys(filter).length;

  const toolbarConfig = useModuleToolbarConfig<T>({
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
    auditLoading: dataAudit.loading,
    auditMode: dataAudit.mode,
    onFilterChange: handleFilterChange,
    onOpenBulkModal: () => setIsBulkModalOpen(true),
    onOpenBulkPlotting: () => setIsBulkPlottingOpen(true),
    onOpenMonitoringBundle,
    onOpenMonitoringRecap: () => setIsMonitoringRecapOpen(true),
    onOpenStageControl: () => setIsStageControlOpen(true),
    onRunAudit: (mode) => dataAudit.runAudit(mode),
    onSyncSheet: () => syncWithSpreadsheet(metadata.tableName),
    onSyncRelations: handleSyncRelations,
    onOpenImportModal: () => setIsImportModalOpen(true),
    onExportAllXlsx: handleExportAllXlsx,
    onOpenDocsForStudent,
    onOpenSimulator,
    onOpenGas,
    onOpenAddModal: handleOpenAddModal,
  });

  return (
    <div className="space-y-4 pb-20 sm:pb-4">
      <PageHeader
        title={metadata.title}
        subtitle={metadata.subtitle}
        badge={isReadOnlyModule ? 'Mode Baca-Saja' : undefined}
      />

      {isKakomliScopedModule && matchedKakomliJurusans.length > 0 && (
        <div className="px-3.5 py-2.5 rounded-xl bg-indigo-50/80 border border-indigo-200 flex flex-wrap items-center gap-2 text-xs text-indigo-950">
          <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
          <span className="font-semibold">
            Lingkup Jurusan Ampuan ({matchedKakomliJurusans.length}):
          </span>
          <span className="text-indigo-800">
            {matchedKakomliJurusans.map((j) => `${j.kode || '-'} (${j.nama})`).join(', ')}
          </span>
        </div>
      )}

      {loadError && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-rose-900">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">Gagal Memuat Data {metadata.title}</div>
              <div className="text-rose-700 mt-0.5">{loadError}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <AppButton
              variant="danger"
              icon={RefreshCw}
              loading={syncing}
              spinIconWhenLoading
              onClick={() => syncWithSpreadsheet(metadata.tableName)}
            >
              Muat Ulang
            </AppButton>
            {isSuperAdmin && onOpenSheetConfig && (
              <AppButton variant="roseSoft" onClick={onOpenSheetConfig}>
                Konfigurasi Server
              </AppButton>
            )}
          </div>
        </div>
      )}

      <StatCards
        configs={metadata.statCards}
        data={unfilteredData}
        loading={loading && unfilteredData.length === 0}
        activeFilter={filter}
        onCardClick={toolbarConfig.handleStatCardClick}
      />

      <Toolbar
        search={search}
        onSearchChange={handleSearch}
        searchPlaceholder={toolbarConfig.searchPlaceholder}
        activeFilterCount={activeFilterCount}
        onOpenFilterModal={() => setIsFilterModalOpen(true)}
        quickFilters={toolbarConfig.quickFilters}
        onQuickFilterChange={toolbarConfig.handleQuickFilterChange}
        onResetAllFilters={resetFilter}
        hasActiveSearchOrFilter={activeFilterCount > 0 || search.trim() !== ''}
        leftActions={toolbarConfig.leftActions}
        rightActions={toolbarConfig.rightActions}
        overflowActions={toolbarConfig.overflowActions}
        primaryAction={toolbarConfig.primaryAction}
        viewMode={viewMode}
        onViewModeChange={handleViewModeChange}
      />

      <DynamicDataGrid
        fields={metadata.fields}
        data={data}
        total={total}
        loading={loading}
        revalidating={revalidating || syncing || syncingRelations}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        sort={sort}
        onSort={handleSort}
        selectedIds={selectedIds}
        onToggleSelectRow={toggleSelectRow}
        onToggleSelectAll={toggleSelectAll}
        onEdit={handleOpenEditModal}
        onDelete={handleDeleteRow}
        onCustomAction={handleCustomAction}
        customRowActions={customRowActions}
        readOnly={isReadOnlyModule}
        viewMode={viewMode}
        onViewModeChange={handleViewModeChange}
      />

      <AppleConfirmModal
        isOpen={confirmModal.isOpen}
        loading={confirmLoading}
        onClose={() => !confirmLoading && setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
        onConfirm={async () => {
          if (confirmLoading) return;
          setConfirmLoading(true);
          try {
            await confirmModal.onConfirm();
            setConfirmModal((prev) => ({ ...prev, isOpen: false }));
          } catch (err: any) {
            ToastManager.getInstance().show(
              confirmModal.variant === 'danger'
                ? 'Gagal Menghapus Data'
                : 'Gagal Menyimpan ke Cloud Server',
              'error',
              err?.message || 'Periksa koneksi Cloud Server dan coba beberapa saat lagi.'
            );
            setConfirmModal((prev) => ({ ...prev, isOpen: false }));
          } finally {
            setConfirmLoading(false);
          }
        }}
        title={confirmModal.title}
        description={confirmModal.description}
        sheetName={isSuperAdmin ? metadata.tableName : ''}
        variant={confirmModal.variant}
        confirmText={confirmModal.confirmText}
      />

      {isAddModalOpen && (
        <DynamicFormModal
          isOpen={true}
          onClose={() => setIsAddModalOpen(false)}
          title={`Tambah Data ${metadata.title}`}
          fields={metadata.fields}
          moduleMetadata={metadata}
          existingRows={allExistingRows.length > 0 ? allExistingRows : data}
          moduleId={metadata.id}
          tableName={metadata.tableName}
          onSubmit={handleCreateSubmit}
          onOpenImageCropper={(current, onDone) =>
            setCropperState({ isOpen: true, currentImage: current, onDone })
          }
        />
      )}

      {editingRow && (
        <DynamicFormModal
          isOpen={true}
          onClose={() => setEditingRow(null)}
          title={`Edit Data ${metadata.title}`}
          fields={metadata.fields}
          moduleMetadata={metadata}
          initialData={editingRow}
          existingRows={allExistingRows.length > 0 ? allExistingRows : data}
          moduleId={metadata.id}
          tableName={metadata.tableName}
          onSubmit={handleEditSubmit}
          onOpenImageCropper={(current, onDone) =>
            setCropperState({ isOpen: true, currentImage: current, onDone })
          }
        />
      )}

      <DynamicFilterModal
        isOpen={isFilterModalOpen}
        onClose={() => setIsFilterModalOpen(false)}
        fields={metadata.fields}
        currentFilter={filter}
        onApplyFilter={handleFilterChange}
        onResetFilter={resetFilter}
      />

      <BulkActionModal
        isOpen={isBulkModalOpen}
        onClose={() => setIsBulkModalOpen(false)}
        selectedCount={selectedIds.length}
        onBulkDelete={bulkActions.onBulkDelete}
        onBulkApprove={handleBulkApprove}
        onBulkAssignTeacher={bulkActions.onBulkAssignTeacher}
        onBulkUpdateSiswaKelas={bulkActions.onBulkUpdateSiswaKelas}
        onBulkUpdatePlacementStatus={bulkActions.onBulkUpdatePlacementStatus}
        onBulkPrint={bulkActions.onBulkPrint}
        onExportSelected={handleExportSelected}
        moduleTitle={metadata.title}
      />

      <ImportExcelModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        fields={metadata.fields}
        moduleId={metadata.id}
        tableName={metadata.tableName}
        moduleTitle={metadata.title}
        onImport={async (newRows, onProgress) => {
          const existingAll = await repository.getAll().catch(() => data);
          const { rowsToImport } = deduplicateImportRows({
            moduleId: metadata.id,
            newRows,
            existingAll,
          });
          if (rowsToImport.length === 0) return 0;
          const count = await repository.importRows(rowsToImport, { onProgress });
          setPage(1);
          void RelationSyncService.getInstance()
            .syncAfterMutation(metadata.id, 'import')
            .catch(() => {});
          return count;
        }}
        onImportWithOptions={async (newRows, options, onProgress) => {
          const res = await executeSmartModuleImport({
            moduleId: metadata.id,
            tableName: metadata.tableName,
            repository,
            rawRows: newRows,
            options,
            onProgress,
          });
          if (res.created > 0 || res.updated > 0) {
            setPage(1);
            const parts: string[] = [];
            if (res.created > 0) parts.push(`${res.created} baru`);
            if (res.updated > 0) parts.push(`${res.updated} diperbarui`);
            if (res.createdGuru && res.createdGuru > 0) {
              parts.push(`${res.createdGuru} guru baru didaftarkan`);
            }
            if (res.createdKelas && res.createdKelas > 0) {
              parts.push(`${res.createdKelas} kelas baru disinkronkan ke Master Kelas`);
            }
            if (res.skipped > 0) parts.push(`${res.skipped} dilewati`);
            ToastManager.getInstance().show(
              `Import ${metadata.title} Berhasil`,
              'success',
              parts.join(' · ')
            );
            void RelationSyncService.getInstance()
              .syncAfterMutation(metadata.id, 'import')
              .catch(() => {});
            refresh();
          }
          return res;
        }}
        onBatchImportWorkbook={async (
          sheets: BatchWorkbookSheetPayload[],
          options: ImportCommitOptions,
          onProgress
        ) => {
          const summary = await executeBatchWorkbookImport({
            sheets,
            options,
            onProgress,
          });
          if (summary.totalCreated > 0 || summary.totalUpdated > 0) {
            setPage(1);
            ToastManager.getInstance().show(
              `Batch Workbook (${sheets.length} Sheet) Selesai`,
              'success',
              `${summary.totalCreated} baris baru, ${summary.totalUpdated} diperbarui${
                summary.createdGuru > 0 ? `, ${summary.createdGuru} guru baru` : ''
              }${summary.totalSkipped > 0 ? `, ${summary.totalSkipped} dilewati` : ''}.`
            );
            void RelationSyncService.getInstance()
              .syncAfterMutation('all', 'import')
              .catch(() => {});
            refresh();
          }
          return summary;
        }}
      />

      <ImageCropperModal
        isOpen={cropperState.isOpen}
        onClose={() => setCropperState((prev) => ({ ...prev, isOpen: false }))}
        currentImage={cropperState.currentImage}
        onSave={(dataUrl) => cropperState.onDone(dataUrl)}
      />

      <ModuleActionModal
        state={actionModal}
        setState={setActionModal}
        dudiList={dudiList}
        guruList={guruList}
        onSubmit={handleActionModalSubmit}
      />

      <PerizinanWaModal state={waModal} setState={setWaModal} onRefresh={refresh} />

      {isMonitoringRecapOpen && (
        <MonitoringRecapModal
          isOpen={isMonitoringRecapOpen}
          onClose={() => setIsMonitoringRecapOpen(false)}
        />
      )}

      {supportsStageControl && isStageControlOpen && (
        <MonitoringStageControlModal
          isOpen={isStageControlOpen}
          onClose={() => setIsStageControlOpen(false)}
        />
      )}

      {supportsBulkPlotting && (
        <BulkPlottingModal
          isOpen={isBulkPlottingOpen}
          onClose={() => setIsBulkPlottingOpen(false)}
          onSuccess={async () => {
            setPage(1);
            await refresh();
          }}
        />
      )}

      {auditConfig && (
        <DataAuditModal
          isOpen={dataAudit.isOpen}
          onClose={() => !dataAudit.executing && dataAudit.setIsOpen(false)}
          mode={dataAudit.mode}
          loading={dataAudit.loading}
          executing={dataAudit.executing}
          error={dataAudit.error}
          placementReport={dataAudit.placementReport}
          siswaReport={dataAudit.siswaReport}
          dudiReport={dataAudit.dudiReport}
          selectedOrphanIds={dataAudit.selectedOrphanIds}
          onChangeOrphanIds={dataAudit.setSelectedOrphanIds}
          selectedDupPlacementIds={dataAudit.selectedDupPlacementIds}
          onChangeDupPlacementIds={dataAudit.setSelectedDupPlacementIds}
          statusOverrides={dataAudit.statusOverrides}
          onChangeStatusOverride={(rowId, status) =>
            dataAudit.setStatusOverrides((prev) => ({ ...prev, [rowId]: status }))
          }
          selectedLinkableIds={dataAudit.selectedLinkableIds}
          onChangeLinkableIds={dataAudit.setSelectedLinkableIds}
          siswaKeepByGroup={dataAudit.siswaKeepByGroup}
          onSelectSiswaKeep={(groupKey, keepId, allIds) => {
            dataAudit.setSiswaKeepByGroup((prev) => ({ ...prev, [groupKey]: keepId }));
            dataAudit.setSelectedSiswaDeleteIds((prev) => {
              const outside = prev.filter((id) => !allIds.includes(id));
              return [...outside, ...allIds.filter((id) => id !== keepId)];
            });
          }}
          selectedSiswaDeleteIds={dataAudit.selectedSiswaDeleteIds}
          onChangeSiswaDeleteIds={dataAudit.setSelectedSiswaDeleteIds}
          dudiKeepByGroup={dataAudit.dudiKeepByGroup}
          onSelectDudiKeep={(groupKey, keepId) =>
            dataAudit.setDudiKeepByGroup((prev) => ({ ...prev, [groupKey]: keepId }))
          }
          selectedDudiGroupKeys={dataAudit.selectedDudiGroupKeys}
          onChangeSelectedDudiGroupKeys={dataAudit.setSelectedDudiGroupKeys}
          onRescan={() => dataAudit.runAudit(dataAudit.mode)}
          onDeleteOrphans={dataAudit.handleDeleteOrphanPlacements}
          onDeleteDupPlacements={dataAudit.handleDeleteDuplicatePlacements}
          onNormalizeStatuses={dataAudit.handleNormalizePlacementStatuses}
          onApplyLinkable={dataAudit.handleApplyLinkablePatches}
          onDeleteSiswaDuplicates={dataAudit.handleDeleteSiswaDuplicates}
          onMergeDudiDuplicates={dataAudit.handleMergeDudiDuplicates}
        />
      )}

      {!isReadOnlyModule && (
        <button
          type="button"
          onClick={handleOpenAddModal}
          className="sm:hidden fixed bottom-5 right-4 z-30 w-13 h-13 rounded-2xl bg-blue-600 hover:bg-blue-700 active:scale-95 text-white shadow-lg shadow-blue-600/30 flex items-center justify-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
          title={`Tambah Data ${metadata.title}`}
          aria-label={`Tambah Data ${metadata.title}`}
        >
          <Plus className="w-6 h-6 stroke-[2.25]" />
        </button>
      )}
    </div>
  );
}
