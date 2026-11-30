import React, { useCallback, useMemo } from 'react';
import { ModuleMetadata } from '../../core/types/metadata';
import { Guru } from '../../core/types/schema';
import { ToastManager } from '../../core/ToastManager';
import { generateJurusanCode } from '../../core/utils/autoIdHelpers';
import { normalizeRelationText } from '../../core/utils/relationHelpers';
import { GuruService } from '../../services/GuruService';
import { RelationSyncService } from '../../services/RelationSyncService';
import { ensureMasterKelasExists } from '../../services/SmartImportService';
import { ModuleConfirmConfig } from './moduleWorkflowRegistry';

interface UseModuleBulkActionsParams<T extends { id: string }> {
  metadata: ModuleMetadata<T>;
  isReadOnlyModule: boolean;
  filteredData: T[];
  selectedIds: string[];
  bulkDeleteRows: () => Promise<number>;
  bulkUpdateRows: (updates: Partial<T>) => Promise<number>;
  setConfirmModal: React.Dispatch<React.SetStateAction<ModuleConfirmConfig>>;
  onOpenDocsForStudent?: (
    studentData: any,
    selectedStudents?: any[],
    allStudents?: any[],
    sourceModuleId?: string
  ) => void;
}

export function useModuleBulkActions<T extends { id: string }>({
  metadata,
  isReadOnlyModule,
  filteredData,
  selectedIds,
  bulkDeleteRows,
  bulkUpdateRows,
  setConfirmModal,
  onOpenDocsForStudent,
}: UseModuleBulkActionsParams<T>) {
  const configuredActions = useMemo(
    () => new Set(metadata.features?.bulkActions || ['export', 'delete']),
    [metadata.features?.bulkActions]
  );

  const canBulkDelete = !isReadOnlyModule && configuredActions.has('delete');
  const canAssignTeacher = !isReadOnlyModule && configuredActions.has('assign_teacher');
  const canMoveKelas = !isReadOnlyModule && configuredActions.has('move_kelas');
  const canUpdatePlacementStatus =
    !isReadOnlyModule && configuredActions.has('placement_status');
  const canBulkPrint = configuredActions.has('print');

  const triggerBulkDelete = useCallback(async () => {
    setConfirmModal({
      isOpen: true,
      title: `Hapus ${selectedIds.length} Baris Data Terpilih?`,
      description:
        'Tindakan ini akan menghapus data terpilih secara permanen dari Database Cloud Server.',
      variant: 'danger',
      confirmText: 'Ya, Hapus Terpilih',
      onConfirm: async () => {
        const deletedCount = await bulkDeleteRows();
        if (deletedCount > 0) {
          void RelationSyncService.getInstance()
            .syncAfterMutation(metadata.id, 'delete')
            .catch(() => {});
        }
      },
    });
  }, [bulkDeleteRows, metadata.id, selectedIds.length, setConfirmModal]);

  const triggerBulkAssignTeacher = useCallback(
    async (teacherName: string) => {
      const count = selectedIds.length;
      const allGurus = await GuruService.getInstance().getAll().catch(() => [] as Guru[]);
      const matchedGuru = allGurus.find(
        (g) => normalizeRelationText(g.nama) === normalizeRelationText(teacherName)
      );
      const patch: Record<string, any> = {
        guruPendamping: matchedGuru?.nama || teacherName,
      };
      if (matchedGuru?.id) {
        patch.idGuruPendamping = matchedGuru.id;
      }
      const updated = await bulkUpdateRows(patch as Partial<T>);
      if (updated > 0) {
        void RelationSyncService.getInstance()
          .syncAfterMutation(metadata.id, 'update')
          .catch(() => {});
        ToastManager.getInstance().show(
          'Guru Pendamping Diperbarui Massal',
          'success',
          `${updated || count} data ditugaskan ke ${patch.guruPendamping}.`
        );
      }
    },
    [bulkUpdateRows, metadata.id, selectedIds.length]
  );

  const triggerBulkUpdateSiswaKelas = useCallback(
    async (kelasName: string, jurusanName?: string) => {
      const patch: Record<string, any> = { kelas: kelasName };
      if (jurusanName) {
        patch.jurusan = jurusanName;
        const code = generateJurusanCode(jurusanName);
        if (code) patch.idJurusan = code;
      }
      if (metadata.features?.autoSyncMasterKelas) {
        await ensureMasterKelasExists([patch]);
      }
      const updated = await bulkUpdateRows(patch as Partial<T>);
      if (updated > 0) {
        void RelationSyncService.getInstance()
          .syncAfterMutation(metadata.id, 'update')
          .catch(() => {});
        ToastManager.getInstance().show(
          'Kelas Siswa Diperbarui Massal',
          'success',
          `${updated} siswa dipindahkan ke kelas ${kelasName}.`
        );
      }
    },
    [bulkUpdateRows, metadata.features?.autoSyncMasterKelas, metadata.id]
  );

  const triggerBulkUpdatePlacementStatus = useCallback(
    async (statusPenempatan: string) => {
      const updated = await bulkUpdateRows({ statusPenempatan } as unknown as Partial<T>);
      if (updated > 0) {
        void RelationSyncService.getInstance()
          .syncAfterMutation(metadata.id, 'update')
          .catch(() => {});
        ToastManager.getInstance().show(
          'Status PKL Diperbarui Massal',
          'success',
          `${updated} penempatan diubah menjadi "${statusPenempatan}".`
        );
      }
    },
    [bulkUpdateRows, metadata.id]
  );

  const triggerBulkPrint = useCallback(() => {
    if (!onOpenDocsForStudent || selectedIds.length === 0) return;
    const selected = filteredData.filter((d) => selectedIds.includes(d.id));
    onOpenDocsForStudent(selected[0], selected, filteredData, metadata.id);
  }, [filteredData, metadata.id, onOpenDocsForStudent, selectedIds]);

  return {
    onBulkDelete: canBulkDelete ? triggerBulkDelete : undefined,
    onBulkAssignTeacher: canAssignTeacher ? triggerBulkAssignTeacher : undefined,
    onBulkUpdateSiswaKelas: canMoveKelas ? triggerBulkUpdateSiswaKelas : undefined,
    onBulkUpdatePlacementStatus: canUpdatePlacementStatus
      ? triggerBulkUpdatePlacementStatus
      : undefined,
    onBulkPrint:
      canBulkPrint && onOpenDocsForStudent && selectedIds.length > 0 ? triggerBulkPrint : undefined,
  };
}
