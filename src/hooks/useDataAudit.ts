import { useCallback, useState } from 'react';
import { ToastManager } from '../core/ToastManager';
import { CanonicalPlacementStatus } from '../core/utils/relationHelpers';
import {
  DataAuditService,
  DudiDuplicateAuditReport,
  PlacementAuditReport,
  SiswaDuplicateAuditReport,
} from '../services/DataAuditService';

export type DataAuditMode = 'siswa_pkl' | 'siswa' | 'dudi';

export function useDataAudit(onCompleted: () => Promise<void>) {
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<DataAuditMode>('siswa_pkl');
  const [loading, setLoading] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [placementReport, setPlacementReport] = useState<PlacementAuditReport | null>(null);
  const [siswaReport, setSiswaReport] = useState<SiswaDuplicateAuditReport | null>(null);
  const [dudiReport, setDudiReport] = useState<DudiDuplicateAuditReport | null>(null);

  // User confirmations / interactive selections
  const [selectedOrphanIds, setSelectedOrphanIds] = useState<string[]>([]);
  const [selectedDupPlacementIds, setSelectedDupPlacementIds] = useState<string[]>([]);
  const [statusOverrides, setStatusOverrides] = useState<Record<string, CanonicalPlacementStatus>>({});
  const [selectedLinkableIds, setSelectedLinkableIds] = useState<string[]>([]);

  const [siswaKeepByGroup, setSiswaKeepByGroup] = useState<Record<string, string>>({});
  const [selectedSiswaDeleteIds, setSelectedSiswaDeleteIds] = useState<string[]>([]);

  const [dudiKeepByGroup, setDudiKeepByGroup] = useState<Record<string, string>>({});
  const [selectedDudiGroupKeys, setSelectedDudiGroupKeys] = useState<string[]>([]);

  const hydrateSelectionFromReports = useCallback(
    (
      nextMode: DataAuditMode,
      pltRep: PlacementAuditReport | null,
      sisRep: SiswaDuplicateAuditReport | null,
      dudRep: DudiDuplicateAuditReport | null
    ) => {
      if (nextMode === 'siswa_pkl' && pltRep) {
        setSelectedOrphanIds(pltRep.orphanPlacements.map((o) => o.row.id));
        const dupDeletes: string[] = [];
        for (const g of pltRep.duplicatePlacements) {
          for (const r of g.rows) {
            if (r.id !== g.recommendedKeepId) dupDeletes.push(r.id);
          }
        }
        setSelectedDupPlacementIds(dupDeletes);

        const nextStatusMap: Record<string, CanonicalPlacementStatus> = {};
        for (const item of pltRep.nonStandardStatuses) {
          nextStatusMap[item.row.id] = item.suggestedStatus;
        }
        setStatusOverrides(nextStatusMap);
        setSelectedLinkableIds(pltRep.linkablePlacements.map((l) => l.row.id));
      }

      if (nextMode === 'siswa' && sisRep) {
        const keepMap: Record<string, string> = {};
        const deleteIds: string[] = [];
        for (const g of sisRep.nisDuplicates) {
          keepMap[g.groupKey] = g.recommendedKeepId;
          for (const entry of g.entries) {
            if (entry.row.id !== g.recommendedKeepId) {
              deleteIds.push(entry.row.id);
            }
          }
        }
        // Nama Kembar (NIS berbeda) TIDAK otomatis dicentang — hanya untuk verifikasi manual
        for (const g of sisRep.sameNameDiffNis) {
          keepMap[g.groupKey] = g.recommendedKeepId;
        }
        setSiswaKeepByGroup(keepMap);
        setSelectedSiswaDeleteIds(deleteIds);
      }

      if (nextMode === 'dudi' && dudRep) {
        const keepMap: Record<string, string> = {};
        for (const g of dudRep.duplicateGroups) {
          keepMap[g.groupKey] = g.recommendedKeepId;
        }
        setDudiKeepByGroup(keepMap);
        setSelectedDudiGroupKeys(dudRep.duplicateGroups.map((g) => g.groupKey));
      }
    },
    []
  );

  const runAudit = useCallback(
    async (targetMode: DataAuditMode) => {
      setMode(targetMode);
      setIsOpen(true);
      setLoading(true);
      setError(null);

      try {
        const service = DataAuditService.getInstance();
        if (targetMode === 'siswa_pkl') {
          const rep = await service.syncAndAuditPlacements();
          setPlacementReport(rep);
          hydrateSelectionFromReports('siswa_pkl', rep, null, null);
          await onCompleted();
        } else if (targetMode === 'siswa') {
          const rep = await service.auditMasterSiswa();
          setSiswaReport(rep);
          hydrateSelectionFromReports('siswa', null, rep, null);
          await onCompleted();
        } else {
          const rep = await service.auditMasterDudi();
          setDudiReport(rep);
          hydrateSelectionFromReports('dudi', null, null, rep);
          await onCompleted();
        }
      } catch (err: any) {
        setError(err?.message || 'Gagal menjalankan audit & sinkronisasi Cloud Server.');
      } finally {
        setLoading(false);
      }
    },
    [hydrateSelectionFromReports, onCompleted]
  );

  const handleDeleteOrphanPlacements = async () => {
    if (selectedOrphanIds.length === 0) return;
    setExecuting(true);
    const toastId = ToastManager.getInstance().show(
      `Menghapus ${selectedOrphanIds.length} Baris Orphan...`,
      'pending',
      'Membersihkan penempatan yang siswanya sudah tidak ada di Master Siswa'
    );
    try {
      const deleted = await DataAuditService.getInstance().applyPlacementDeletes(selectedOrphanIds);
      ToastManager.getInstance().update(
        toastId,
        `${deleted} Baris Dihapus Permanen`,
        'success',
        'Data Siswa PKL telah disinkronkan dengan Master Siswa terbaru.'
      );
      await runAudit('siswa_pkl');
    } catch (err: any) {
      ToastManager.getInstance().update(
        toastId,
        'Gagal Menghapus Baris Orphan',
        'error',
        err?.message || 'Terjadi kesalahan saat menghapus.'
      );
    } finally {
      setExecuting(false);
    }
  };

  const handleDeleteDuplicatePlacements = async () => {
    if (selectedDupPlacementIds.length === 0) return;
    setExecuting(true);
    const toastId = ToastManager.getInstance().show(
      `Menghapus ${selectedDupPlacementIds.length} Penempatan Ganda...`,
      'pending',
      'Menyisakan 1 penempatan paling lengkap per siswa aktif'
    );
    try {
      const deleted = await DataAuditService.getInstance().applyPlacementDeletes(selectedDupPlacementIds);
      ToastManager.getInstance().update(
        toastId,
        `${deleted} Penempatan Duplikat Dihapus`,
        'success',
        'Penempatan ganda berhasil dibersihkan.'
      );
      await runAudit('siswa_pkl');
    } catch (err: any) {
      ToastManager.getInstance().update(
        toastId,
        'Gagal Menghapus Duplikat Penempatan',
        'error',
        err?.message || 'Terjadi kesalahan.'
      );
    } finally {
      setExecuting(false);
    }
  };

  const handleNormalizePlacementStatuses = async () => {
    if (!placementReport || placementReport.nonStandardStatuses.length === 0) return;
    setExecuting(true);
    const patches = placementReport.nonStandardStatuses.map((item) => ({
      id: item.row.id,
      updates: {
        statusPenempatan: statusOverrides[item.row.id] || item.suggestedStatus,
      },
    }));
    const toastId = ToastManager.getInstance().show(
      `Menstandardisasi ${patches.length} Status PKL...`,
      'pending',
      'Menyesuaikan label status agar kartu statistik & filter akurat'
    );
    try {
      const updated = await DataAuditService.getInstance().applyPlacementPatches(patches);
      ToastManager.getInstance().update(
        toastId,
        `${updated} Status PKL Distandarisasi`,
        'success',
        'Kartu statistik dan filter cepat kini selaras.'
      );
      await runAudit('siswa_pkl');
    } catch (err: any) {
      ToastManager.getInstance().update(
        toastId,
        'Gagal Normalisasi Status',
        'error',
        err?.message || 'Periksa koneksi Cloud Server.'
      );
    } finally {
      setExecuting(false);
    }
  };

  const handleApplyLinkablePatches = async () => {
    if (!placementReport || selectedLinkableIds.length === 0) return;
    const selectedSet = new Set(selectedLinkableIds);
    const patches = placementReport.linkablePlacements
      .filter((item) => selectedSet.has(item.row.id))
      .map((item) => ({ id: item.row.id, updates: item.updates }));
    if (patches.length === 0) return;

    setExecuting(true);
    const toastId = ToastManager.getInstance().show(
      `Menautkan ${patches.length} Relasi Data...`,
      'pending',
      'Memperbarui tautan NIS, Nama Siswa, Master DUDI & Guru Pendamping'
    );
    try {
      const updated = await DataAuditService.getInstance().applyPlacementPatches(patches);
      ToastManager.getInstance().update(
        toastId,
        `${updated} Relasi Penempatan Tertaut`,
        'success',
        'Data Siswa PKL kini terintegrasi dengan Master Siswa & Master DUDI.'
      );
      await runAudit('siswa_pkl');
    } catch (err: any) {
      ToastManager.getInstance().update(
        toastId,
        'Gagal Menautkan Relasi',
        'error',
        err?.message || 'Periksa koneksi Cloud Server.'
      );
    } finally {
      setExecuting(false);
    }
  };

  const handleDeleteSiswaDuplicates = async () => {
    if (selectedSiswaDeleteIds.length === 0) return;
    setExecuting(true);
    const toastId = ToastManager.getInstance().show(
      `Menghapus ${selectedSiswaDeleteIds.length} Duplikat Siswa...`,
      'pending',
      'Menghapus baris ganda dari Master Siswa di Cloud Server'
    );
    try {
      const deleted = await DataAuditService.getInstance().applySiswaDuplicateDeletes(
        selectedSiswaDeleteIds
      );
      ToastManager.getInstance().update(
        toastId,
        `${deleted} Duplikat Siswa Dihapus`,
        'success',
        'Master Siswa bersih tanpa mengubah siswa lain.'
      );
      await runAudit('siswa');
    } catch (err: any) {
      ToastManager.getInstance().update(
        toastId,
        'Gagal Menghapus Duplikat Siswa',
        'error',
        err?.message || 'Sebagian baris mungkin masih terhubung ke penempatan aktif.'
      );
    } finally {
      setExecuting(false);
    }
  };

  const handleMergeDudiDuplicates = async () => {
    if (!dudiReport || selectedDudiGroupKeys.length === 0) return;
    const keySet = new Set(selectedDudiGroupKeys);
    const groupsToMerge = dudiReport.duplicateGroups
      .filter((g) => keySet.has(g.groupKey))
      .map((g) => {
        const keepId = dudiKeepByGroup[g.groupKey] || g.recommendedKeepId;
        const keepEntry = g.entries.find((e) => e.row.id === keepId) || g.entries[0];
        const removeDudis = g.entries
          .filter((e) => e.row.id !== keepEntry.row.id)
          .map((e) => e.row);
        return { keepDudi: keepEntry.row, removeDudis };
      })
      .filter((g) => g.removeDudis.length > 0);

    if (groupsToMerge.length === 0) return;

    setExecuting(true);
    const totalRemove = groupsToMerge.reduce((s, g) => s + g.removeDudis.length, 0);
    const toastId = ToastManager.getInstance().show(
      `Menggabungkan ${groupsToMerge.length} Grup DUDI (${totalRemove} duplikat)...`,
      'pending',
      'Memindahkan seluruh siswa PKL & pengajuan ke DUDI Induk sebelum menghapus duplikat'
    );
    try {
      const res = await DataAuditService.getInstance().mergeAndDeleteDuplicateDudis(groupsToMerge);
      ToastManager.getInstance().update(
        toastId,
        `${res.deletedDudis} Duplikat DUDI Digabung`,
        'success',
        res.repointedRows > 0
          ? `${res.repointedRows} relasi Pengajuan/PKL/Monitoring dipindahkan ke DUDI Induk.`
          : 'Master DUDI berhasil dirapikan.'
      );
      await runAudit('dudi');
    } catch (err: any) {
      ToastManager.getInstance().update(
        toastId,
        'Gagal Menggabungkan DUDI',
        'error',
        err?.message || 'Periksa relasi DUDI dan koneksi Cloud Server.'
      );
    } finally {
      setExecuting(false);
    }
  };

  return {
    isOpen,
    setIsOpen,
    mode,
    loading,
    executing,
    error,
    placementReport,
    siswaReport,
    dudiReport,
    selectedOrphanIds,
    setSelectedOrphanIds,
    selectedDupPlacementIds,
    setSelectedDupPlacementIds,
    statusOverrides,
    setStatusOverrides,
    selectedLinkableIds,
    setSelectedLinkableIds,
    siswaKeepByGroup,
    setSiswaKeepByGroup,
    selectedSiswaDeleteIds,
    setSelectedSiswaDeleteIds,
    dudiKeepByGroup,
    setDudiKeepByGroup,
    selectedDudiGroupKeys,
    setSelectedDudiGroupKeys,
    runAudit,
    handleDeleteOrphanPlacements,
    handleDeleteDuplicatePlacements,
    handleNormalizePlacementStatuses,
    handleApplyLinkablePatches,
    handleDeleteSiswaDuplicates,
    handleMergeDudiDuplicates,
  };
}
