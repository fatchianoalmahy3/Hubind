import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { GoogleSheetClient } from '../../core/GoogleSheetClient';
import { PublicPortalClient } from '../../core/PublicPortalClient';
import { ToastManager } from '../../core/ToastManager';
import {
  getStoredAdminSession,
  type AdminSessionUser,
} from '../../core/auth/LocalAccountAuthService';
import { DudiService } from '../../services/DudiService';
import { GuruService } from '../../services/GuruService';
import { PengajuanService } from '../../services/PengajuanService';
import { SiswaPklService } from '../../services/SiswaPklService';
import { SiswaService } from '../../services/SiswaService';
import { MonitoringService } from '../../services/MonitoringService';
import type {
  Dudi,
  Guru,
  LogPenerbitanSurat,
  Pengajuan,
  PenempatanPKL,
  Siswa,
  Monitoring,
  UserRole,
} from '../../core/types/schema';
import { formatIndonesianDate, getTodayWibIsoDate } from '../../core/utils/dateHelpers';
import { getCanonicalNisDigits, normalizeRelationText } from '../../core/utils/relationHelpers';
import {
  extractIssuedStageNumber,
  getStageValueByNumber,
  isIssuedLetterStatusActive,
} from '../../core/utils/monitoringHelpers';
import type { PreviewZoomMode } from '../ResizablePaperPreview';
import {
  DOC_META,
  extractGoogleDocId,
  type DocumentHubKey,
} from './documentHubConfig';
import {
  buildBatchSuratTugasPages,
  buildBundleDudiItems,
  buildBundlePrintPages,
  buildFilteredItems,
  buildFilterMeta,
  buildSuratTugasAudit,
  filterBundleDudiItems,
} from './documentDataBuilders';

export interface IssuedTargetDraft {
  dudiId: string;
  namaDudi: string;
  tahap: number;
  jenisDokumen: string;
  nomorSurat: string;
  tanggalTerbit: string;
  guruPendamping: string;
}

interface UseDocumentHubDataParams {
  activeDocKey: DocumentHubKey;
  userRole?: UserRole;
  currentUser?: AdminSessionUser | null;
}

export function useDocumentHubData({
  activeDocKey,
  userRole,
  currentUser,
}: UseDocumentHubDataParams) {
  const client = GoogleSheetClient.getInstance();
  const activeYear = client.getActiveYear();
  const templates = client.getTemplates();
  const stageControl = client.getMonitoringStageControl();
  const storedSessionUser = getStoredAdminSession()?.user || null;
  const effectiveRole = userRole || currentUser?.role || storedSessionUser?.role;
  const canManageIssuedStatus = Boolean(
    effectiveRole && ['SuperAdmin', 'Hubin', 'Pokja'].includes(effectiveRole)
  );
  const actorDisplayName =
    currentUser?.name ||
    currentUser?.username ||
    storedSessionUser?.name ||
    storedSessionUser?.username ||
    'Admin Hubin';

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Live Spreadsheet datasets
  const [dudiList, setDudiList] = useState<Dudi[]>([]);
  const [guruList, setGuruList] = useState<Guru[]>([]);
  const [pengajuanList, setPengajuanList] = useState<Pengajuan[]>([]);
  const [penempatanList, setPenempatanList] = useState<PenempatanPKL[]>([]);
  const [siswaList, setSiswaList] = useState<Siswa[]>([]);
  const [monitoringList, setMonitoringList] = useState<Monitoring[]>([]);

  // Active selection ID & print settings
  const [selectedId, setSelectedId] = useState<string>('');
  const [checkedItemIds, setCheckedItemIds] = useState<Record<string, boolean>>({});
  const [multiPreviewIdx, setMultiPreviewIdx] = useState<number>(0);
  const [guruFilter, setGuruFilter] = useState<string>('ALL');
  const [jurusanFilter, setJurusanFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>(() =>
    activeDocKey === 'doc_paket_monitoring' ? 'SIAP' : 'ALL'
  );
  const [subFilter, setSubFilter] = useState<string>('ALL');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [isMobilePickerModalOpen, setIsMobilePickerModalOpen] = useState<boolean>(false);
  const [paperSize, setPaperSize] = useState<'A4' | 'F4'>('A4');
  const [previewZoomMode, setPreviewZoomMode] = useState<PreviewZoomMode>('auto');
  const [nomorSurat, setNomorSurat] = useState(DOC_META[activeDocKey].defaultNoSurat);
  const [tanggalSurat, setTanggalSurat] = useState(() =>
    formatIndonesianDate(getTodayWibIsoDate())
  );
  const [kepalaSekolah, setKepalaSekolah] = useState(() => {
    try {
      return localStorage.getItem('hubin_kepala_sekolah') || '';
    } catch {
      return '';
    }
  });
  const [syncingKepalaSekolah, setSyncingKepalaSekolah] = useState(false);
  const [cloudKepalaSekolah, setCloudKepalaSekolah] = useState('');
  const [includeGroupPeers, setIncludeGroupPeers] = useState(true);
  const [suratTugasStageNum, setSuratTugasStageNum] = useState<number>(1);
  const [selectedSuratTugasDudi, setSelectedSuratTugasDudi] = useState<string>('ALL_UNLOCKED');

  // Bundle 1-Step Print states (doc_paket_monitoring)
  const [bundleStageNum, setBundleStageNum] = useState<number>(2);
  const [bundleGuruFilter, setBundleGuruFilter] = useState<string>('ALL');
  const [bundleIncludeSt, setBundleIncludeSt] = useState<boolean>(true);
  const [bundleIncludeMon, setBundleIncludeMon] = useState<boolean>(true);
  const [bundleIncludeNilai, setBundleIncludeNilai] = useState<boolean>(false);
  const [checkedBundleKeys, setCheckedBundleKeys] = useState<Record<string, boolean>>({});
  const [bundlePreviewIdx, setBundlePreviewIdx] = useState<number>(0);
  const [generatingDocsPdf, setGeneratingDocsPdf] = useState<boolean>(false);
  const [isParamModalOpen, setIsParamModalOpen] = useState<boolean>(false);
  const [generatedBundlePdf, setGeneratedBundlePdf] = useState<{
    pdfUrl: string;
    fileName: string;
    totalSheets: number;
  } | null>(null);
  const [issuedLetters, setIssuedLetters] = useState<LogPenerbitanSurat[]>([]);
  const [issuingBusy, setIssuingBusy] = useState<boolean>(false);
  const [pendingIssueTargets, setPendingIssueTargets] = useState<IssuedTargetDraft[] | null>(null);
  const [pendingRevokeTargets, setPendingRevokeTargets] = useState<IssuedTargetDraft[] | null>(null);

  const meta = DOC_META[activeDocKey];
  const templateConfig = templates.find((t) => t.id === activeDocKey);

  const refreshIssuedLetters = async (forceRefresh = false) => {
    const rows = await PublicPortalClient.getIssuedLetters(forceRefresh).catch(
      () => [] as LogPenerbitanSurat[]
    );
    setIssuedLetters(rows);
  };

  const loadDataForDoc = async (forceReload = false) => {
    setLoading(true);
    setError(null);
    void refreshIssuedLetters(forceReload);
    try {
      const bootstrapped = forceReload
        ? await client.bootstrapAdminTables(true).catch(() => false)
        : false;
      const shouldFallbackReload = forceReload && !bootstrapped;

      if (activeDocKey === 'doc_mou') {
        const svc = DudiService.getInstance();
        if (shouldFallbackReload) await svc.reloadFromSpreadsheet();
        const rows = await svc.getAll();
        setDudiList(rows);
        setSelectedId((prev) => (rows.some((r) => r.id === prev) ? prev : rows[0]?.id || ''));
      } else if (activeDocKey === 'doc_surat_tugas' || activeDocKey === 'doc_paket_monitoring') {
        const gSvc = GuruService.getInstance();
        const pSvc = SiswaPklService.getInstance();
        const mSvc = MonitoringService.getInstance();
        const dSvc = DudiService.getInstance();
        const sSvc = SiswaService.getInstance();
        if (shouldFallbackReload) {
          await Promise.all([
            gSvc.reloadFromSpreadsheet(),
            pSvc.reloadFromSpreadsheet(),
            mSvc.reloadFromSpreadsheet(),
            dSvc.reloadFromSpreadsheet(),
            sSvc.reloadFromSpreadsheet(),
          ]);
        }
        const [gRows, pRows, mRows, dRows, sRows] = await Promise.all([
          gSvc.getAll(),
          pSvc.getAll(),
          mSvc.getAll().catch(() => []),
          dSvc.getAll().catch(() => []),
          sSvc.getAll().catch(() => []),
        ]);
        setGuruList(gRows);
        setPenempatanList(pRows);
        setMonitoringList(mRows);
        setDudiList(dRows);
        setSiswaList(sRows);
        setSelectedId((prev) => (gRows.some((r) => r.id === prev) ? prev : gRows[0]?.id || ''));
      } else if (activeDocKey === 'doc_pengajuan') {
        const svc = PengajuanService.getInstance();
        const dSvc = DudiService.getInstance();
        const sSvc = SiswaService.getInstance();
        if (shouldFallbackReload) {
          await Promise.all([
            svc.reloadFromSpreadsheet(),
            dSvc.reloadFromSpreadsheet(),
            sSvc.reloadFromSpreadsheet(),
          ]);
        }
        const [rows, dRows, sRows] = await Promise.all([
          svc.getAll(),
          dSvc.getAll().catch(() => []),
          sSvc.getAll().catch(() => []),
        ]);
        setPengajuanList(rows);
        setDudiList(dRows);
        setSiswaList(sRows);
        setSelectedId((prev) => (rows.some((r) => r.id === prev) ? prev : rows[0]?.id || ''));
      } else {
        const gSvc = GuruService.getInstance();
        const pSvc = SiswaPklService.getInstance();
        const dSvc = DudiService.getInstance();
        const mSvc = MonitoringService.getInstance();
        const reqSvc = PengajuanService.getInstance();
        const sSvc = SiswaService.getInstance();
        if (shouldFallbackReload) {
          await Promise.all([
            gSvc.reloadFromSpreadsheet(),
            pSvc.reloadFromSpreadsheet(),
            dSvc.reloadFromSpreadsheet(),
            mSvc.reloadFromSpreadsheet(),
            reqSvc.reloadFromSpreadsheet(),
            sSvc.reloadFromSpreadsheet(),
          ]);
        }
        const [gRows, pRows, dRows, mRows, reqRows, sRows] = await Promise.all([
          gSvc.getAll().catch(() => []),
          pSvc.getAll(),
          dSvc.getAll().catch(() => []),
          mSvc.getAll().catch(() => []),
          reqSvc.getAll().catch(() => []),
          sSvc.getAll().catch(() => []),
        ]);
        setGuruList(gRows);
        setPenempatanList(pRows);
        setDudiList(dRows);
        setMonitoringList(mRows);
        setPengajuanList(reqRows);
        setSiswaList(sRows);
        setSelectedId((prev) => (pRows.some((r) => r.id === prev) ? prev : pRows[0]?.id || ''));
      }
    } catch (e: any) {
      setError(e?.message || 'Gagal memuat data dari Cloud Server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setNomorSurat(DOC_META[activeDocKey].defaultNoSurat);
    setSearchQuery('');
    setCheckedItemIds({});
    setMultiPreviewIdx(0);
    setGuruFilter('ALL');
    setJurusanFilter('ALL');
    setStatusFilter(activeDocKey === 'doc_paket_monitoring' ? 'SIAP' : 'ALL');
    setSubFilter('ALL');
    setIsMobilePickerModalOpen(false);
    setSelectedSuratTugasDudi('ALL_UNLOCKED');
    setGeneratedBundlePdf(null);
    void loadDataForDoc(false);
  }, [activeDocKey]);

  useEffect(() => {
    if (activeDocKey === 'doc_surat_tugas') {
      setSelectedSuratTugasDudi('ALL_UNLOCKED');
    }
  }, [activeDocKey, selectedId]);

  useEffect(() => {
    let cancelled = false;
    PublicPortalClient.getDocumentSigners()
      .then((res) => {
        if (cancelled || !res?.kepalaSekolah) return;
        const cloudName = res.kepalaSekolah.trim();
        setCloudKepalaSekolah(cloudName);
        setKepalaSekolah((prev) => {
          if (prev.trim()) return prev;
          try {
            localStorage.setItem('hubin_kepala_sekolah', cloudName);
          } catch {
            // ignore
          }
          return cloudName;
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveKepalaSekolahToCloud = async () => {
    const clean = kepalaSekolah.trim();
    try {
      localStorage.setItem('hubin_kepala_sekolah', clean);
    } catch {
      // ignore
    }
    if (!clean || clean === cloudKepalaSekolah) return;
    setSyncingKepalaSekolah(true);
    try {
      const res = await PublicPortalClient.saveDocumentSignerKepalaSekolah(clean);
      if (res.success) {
        setCloudKepalaSekolah(res.kepalaSekolah);
      }
    } catch {
      // Tetap tersimpan di localStorage bila fallback offline/tidak diizinkan
    } finally {
      setSyncingKepalaSekolah(false);
    }
  };

  const handleChangeBundleStage = (nextStage: number) => {
    setBundleStageNum(nextStage);
    setBundleIncludeSt(true);
    setBundleIncludeMon(true);
    setBundleIncludeNilai(nextStage >= 5);
    setGeneratedBundlePdf(null);
    setBundlePreviewIdx(0);
  };

  const resetAllFilters = () => {
    setSearchQuery('');
    setJurusanFilter('ALL');
    setStatusFilter(activeDocKey === 'doc_paket_monitoring' ? 'SIAP' : 'ALL');
    setSubFilter('ALL');
    setGuruFilter('ALL');
    setBundleGuruFilter('ALL');
    setMultiPreviewIdx(0);
  };

  const siswaByNis = useMemo(() => {
    const map = new Map<string, Siswa>();
    for (const s of siswaList) {
      const d = getCanonicalNisDigits(s.nis);
      if (d) map.set(d, s);
    }
    return map;
  }, [siswaList]);

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const allBundleDudiItems = useMemo(
    () =>
      buildBundleDudiItems({
        activeDocKey,
        penempatanList,
        guruList,
        dudiList,
        monitoringList,
        siswaByNis,
        bundleGuruFilter,
        jurusanFilter,
        statusFilter,
        bundleStageNum,
        requireSequential: stageControl.requireSequential,
      }),
    [
      activeDocKey,
      penempatanList,
      guruList,
      dudiList,
      monitoringList,
      siswaByNis,
      bundleGuruFilter,
      jurusanFilter,
      statusFilter,
      bundleStageNum,
      stageControl.requireSequential,
    ]
  );

  const bundleDudiItems = useMemo(
    () => filterBundleDudiItems(allBundleDudiItems, deferredSearchQuery),
    [allBundleDudiItems, deferredSearchQuery]
  );

  useEffect(() => {
    if (activeDocKey !== 'doc_paket_monitoring') return;
    const nextMap: Record<string, boolean> = {};
    for (const item of allBundleDudiItems) {
      nextMap[item.bundleKey] = !item.isLocked;
    }
    setCheckedBundleKeys(nextMap);
    setBundlePreviewIdx(0);
  }, [activeDocKey, allBundleDudiItems]);

  const selectedBundles = useMemo(
    () => bundleDudiItems.filter((item) => !item.isLocked && checkedBundleKeys[item.bundleKey]),
    [bundleDudiItems, checkedBundleKeys]
  );

  const bundlePrintPages = useMemo(
    () =>
      buildBundlePrintPages({
        activeDocKey,
        selectedBundles,
        bundleIncludeSt,
        bundleIncludeMon,
        bundleIncludeNilai,
      }),
    [activeDocKey, selectedBundles, bundleIncludeSt, bundleIncludeMon, bundleIncludeNilai]
  );

  const filterMeta = useMemo(
    () =>
      buildFilterMeta({
        activeDocKey,
        dudiList,
        pengajuanList,
        penempatanList,
        siswaByNis,
        guruList,
      }),
    [activeDocKey, dudiList, pengajuanList, penempatanList, siswaByNis, guruList]
  );

  const filteredItems = useMemo(
    () =>
      buildFilteredItems({
        activeDocKey,
        searchQuery: deferredSearchQuery,
        guruFilter,
        jurusanFilter,
        statusFilter,
        subFilter,
        guruList,
        dudiList,
        pengajuanList,
        penempatanList,
        siswaByNis,
      }),
    [
      activeDocKey,
      deferredSearchQuery,
      guruFilter,
      jurusanFilter,
      statusFilter,
      subFilter,
      guruList,
      dudiList,
      pengajuanList,
      penempatanList,
      siswaByNis,
    ]
  );

  const activeItem = useMemo(
    () => filteredItems.find((i) => i.id === selectedId) || filteredItems[0] || null,
    [filteredItems, selectedId]
  );

  const activeRecord = activeItem?.raw || null;

  const checkedItems = useMemo(
    () => filteredItems.filter((item) => Boolean(checkedItemIds[item.id])),
    [filteredItems, checkedItemIds]
  );

  const isMultiCheckedMode = activeDocKey !== 'doc_paket_monitoring' && checkedItems.length > 0;

  const suratTugasAudit = useMemo(
    () =>
      buildSuratTugasAudit({
        activeDocKey,
        activeRecord,
        penempatanList,
        dudiList,
        monitoringList,
        siswaByNis,
        suratTugasStageNum,
        selectedSuratTugasDudi,
        requireSequential: stageControl.requireSequential,
      }),
    [
      activeDocKey,
      activeRecord,
      penempatanList,
      dudiList,
      monitoringList,
      siswaByNis,
      suratTugasStageNum,
      selectedSuratTugasDudi,
      stageControl.requireSequential,
    ]
  );

  const batchSuratTugasPages = useMemo(
    () =>
      buildBatchSuratTugasPages({
        activeDocKey,
        isMultiCheckedMode,
        checkedItems,
        penempatanList,
        monitoringList,
        dudiList,
        siswaByNis,
        suratTugasStageNum,
        requireSequential: stageControl.requireSequential,
      }),
    [
      activeDocKey,
      isMultiCheckedMode,
      checkedItems,
      penempatanList,
      monitoringList,
      dudiList,
      siswaByNis,
      suratTugasStageNum,
      stageControl.requireSequential,
    ]
  );

  const activeIssuedByKey = useMemo(() => {
    const latest = new Map<string, LogPenerbitanSurat>();
    for (const row of issuedLetters) {
      const tahapNum =
        extractIssuedStageNumber(row.tahap) || extractIssuedStageNumber(row.namaTahap);
      if (tahapNum < 1 || tahapNum > 8) continue;
      const cleanId = String(row.idDudi || '').trim().toLowerCase();
      const cleanName = normalizeRelationText(row.namaDudi);
      if (cleanId) latest.set(`${tahapNum}::id:${cleanId}`, row);
      if (cleanName) latest.set(`${tahapNum}::name:${cleanName}`, row);
    }
    return latest;
  }, [issuedLetters]);

  const findActiveIssuedRecord = (
    dudiId: string | undefined,
    namaDudi: string,
    tahap: number
  ): LogPenerbitanSurat | undefined => {
    const cleanId = String(dudiId || '').trim().toLowerCase();
    const cleanName = normalizeRelationText(namaDudi);
    const row =
      (cleanId ? activeIssuedByKey.get(`${tahap}::id:${cleanId}`) : undefined) ||
      (cleanName ? activeIssuedByKey.get(`${tahap}::name:${cleanName}`) : undefined);
    if (!row || !isIssuedLetterStatusActive(row.statusTerbit)) return undefined;
    return row;
  };

  const isTargetIssued = (dudiId: string | undefined, namaDudi: string, tahap: number) =>
    Boolean(findActiveIssuedRecord(dudiId, namaDudi, tahap));

  const resolveDudiIdForTarget = (rawId?: string, rawName?: string): string => {
    const cleanId = String(rawId || '').trim();
    if (cleanId) return cleanId;
    const normName = normalizeRelationText(rawName);
    if (!normName) return '';
    return dudiList.find((d) => normalizeRelationText(d.namaDudi) === normName)?.id || '';
  };

  const currentSupervisionTargets = useMemo<IssuedTargetDraft[]>(() => {
    const todayIso = getTodayWibIsoDate();
    const rawTargets: IssuedTargetDraft[] = [];

    if (activeDocKey === 'doc_paket_monitoring') {
      selectedBundles.forEach((b) => {
        rawTargets.push({
          dudiId: resolveDudiIdForTarget(b.dudiId, b.namaDudi),
          namaDudi: b.namaDudi,
          tahap: bundleStageNum,
          jenisDokumen: 'Paket Cetak Monitoring',
          nomorSurat,
          tanggalTerbit: todayIso,
          guruPendamping: b.guruNama || '',
        });
      });
    } else if (activeDocKey === 'doc_surat_tugas') {
      if (isMultiCheckedMode) {
        batchSuratTugasPages.forEach((pg) => {
          rawTargets.push({
            dudiId: resolveDudiIdForTarget(pg.dudiId, pg.namaDudi),
            namaDudi: pg.namaDudi,
            tahap: suratTugasStageNum,
            jenisDokumen: 'Surat Tugas 07.08',
            nomorSurat,
            tanggalTerbit: todayIso,
            guruPendamping: pg.guru.nama || '',
          });
        });
      } else if (activeRecord && !suratTugasAudit.isPrintBlocked) {
        const guru = activeRecord as Guru;
        const activeGroups =
          selectedSuratTugasDudi === 'ALL_UNLOCKED'
            ? suratTugasAudit.unlockedGroups
            : suratTugasAudit.unlockedGroups.filter((g) => g.key === selectedSuratTugasDudi);
        activeGroups.forEach((grp) => {
          rawTargets.push({
            dudiId: resolveDudiIdForTarget(grp.dudiId, grp.namaDudi),
            namaDudi: grp.namaDudi,
            tahap: suratTugasStageNum,
            jenisDokumen: 'Surat Tugas 07.08',
            nomorSurat,
            tanggalTerbit: todayIso,
            guruPendamping: guru.nama || '',
          });
        });
      }
    } else if (
      activeDocKey === 'doc_monitoring' ||
      activeDocKey === 'doc_pengantaran' ||
      activeDocKey === 'doc_penarikan'
    ) {
      const targetTahap =
        activeDocKey === 'doc_pengantaran'
          ? 1
          : activeDocKey === 'doc_penarikan'
          ? 8
          : suratTugasStageNum;
      const jenisLabel =
        activeDocKey === 'doc_pengantaran'
          ? 'Surat Pengantaran'
          : activeDocKey === 'doc_penarikan'
          ? 'Surat Penarikan'
          : 'Lembar Monitoring 07.01';
      const items = isMultiCheckedMode ? checkedItems : activeItem ? [activeItem] : [];
      items.forEach((it) => {
        const rawPlacement = it.raw as PenempatanPKL | undefined;
        rawTargets.push({
          dudiId: resolveDudiIdForTarget(it.dudiId || rawPlacement?.idDudi, it.title),
          namaDudi: it.title,
          tahap: targetTahap,
          jenisDokumen: jenisLabel,
          nomorSurat,
          tanggalTerbit: todayIso,
          guruPendamping: rawPlacement?.guruPendamping || '',
        });
      });
    }

    const deduped = new Map<string, IssuedTargetDraft>();
    for (const t of rawTargets) {
      if (!t.namaDudi && !t.dudiId) continue;
      const dKey = (t.dudiId || normalizeRelationText(t.namaDudi)).toLowerCase();
      const mapKey = `${t.tahap}::${dKey}`;
      if (!deduped.has(mapKey)) {
        deduped.set(mapKey, t);
      }
    }
    return Array.from(deduped.values());
  }, [
    activeDocKey,
    selectedBundles,
    bundleStageNum,
    isMultiCheckedMode,
    batchSuratTugasPages,
    suratTugasStageNum,
    activeRecord,
    suratTugasAudit.isPrintBlocked,
    suratTugasAudit.unlockedGroups,
    selectedSuratTugasDudi,
    checkedItems,
    activeItem,
    nomorSurat,
    dudiList,
  ]);

  const unissuedCurrentTargets = useMemo(
    () =>
      currentSupervisionTargets.filter(
        (t) => !findActiveIssuedRecord(t.dudiId, t.namaDudi, t.tahap)
      ),
    [currentSupervisionTargets, activeIssuedByKey]
  );

  const allCurrentTargetsIssued =
    currentSupervisionTargets.length > 0 && unissuedCurrentTargets.length === 0;

  const stTemplateId = extractGoogleDocId(templates.find((t) => t.id === 'doc_surat_tugas')?.url);
  const monTemplateId = extractGoogleDocId(templates.find((t) => t.id === 'doc_monitoring')?.url);
  const nilaiTemplateId = extractGoogleDocId(templates.find((t) => t.id === 'doc_nilai')?.url);

  const missingBundleTemplates: string[] = [];
  if (bundleIncludeSt && !stTemplateId) missingBundleTemplates.push('Surat Tugas');
  if (bundleIncludeMon && !monTemplateId) missingBundleTemplates.push('Lembar Monitoring');
  if (bundleIncludeNilai && !nilaiTemplateId) missingBundleTemplates.push('Lembar Penilaian PKL');

  const promptIssueAfterPrint = () => {
    if (canManageIssuedStatus && unissuedCurrentTargets.length > 0) {
      setPendingIssueTargets(unissuedCurrentTargets);
    }
  };

  const handleConfirmMarkIssued = async (targets: IssuedTargetDraft[]) => {
    if (!targets.length || issuingBusy) return;
    setIssuingBusy(true);
    try {
      const res = await PublicPortalClient.markIssuedLetters(
        targets.map((t) => ({
          ...t,
          diterbitkanOleh: actorDisplayName,
        }))
      );
      await refreshIssuedLetters(true);
      setPendingIssueTargets(null);
      ToastManager.getInstance().show(
        'Status Surat Terbit Disimpan',
        'success',
        `${res.count} DUDI (${targets
          .map((t) => `Tahap ${t.tahap}`)
          .filter((v, i, a) => a.indexOf(v) === i)
          .join(', ')}) telah ditandai Sudah Terbit untuk Portal Monitoring.`
      );
    } catch (err: any) {
      ToastManager.getInstance().show(
        'Gagal Menandai Surat Terbit',
        'error',
        err?.message || 'Terjadi kesalahan saat menyimpan status terbit ke Cloud Server.'
      );
    } finally {
      setIssuingBusy(false);
    }
  };

  const handleConfirmRevokeIssued = async (targets: IssuedTargetDraft[]) => {
    if (!targets.length || issuingBusy) return;
    setIssuingBusy(true);
    try {
      for (const t of targets) {
        const existing = findActiveIssuedRecord(t.dudiId, t.namaDudi, t.tahap);
        await PublicPortalClient.revokeIssuedLetter({
          idTerbit: existing?.idTerbit || existing?.id,
          dudiId: t.dudiId,
          namaDudi: t.namaDudi,
          tahap: t.tahap,
          actorName: actorDisplayName,
        });
      }
      await refreshIssuedLetters(true);
      setPendingRevokeTargets(null);
      ToastManager.getInstance().show(
        'Status Terbit Dibatalkan',
        'info',
        `Status penerbitan surat untuk ${targets.length} DUDI telah dibatalkan.`
      );
    } catch (err: any) {
      ToastManager.getInstance().show(
        'Gagal Membatalkan Status Terbit',
        'error',
        err?.message || 'Terjadi kesalahan saat memperbarui status penerbitan surat.'
      );
    } finally {
      setIssuingBusy(false);
    }
  };

  const handlePrint = () => {
    if (activeDocKey === 'doc_paket_monitoring') {
      if (bundlePrintPages.length === 0) return;
      window.print();
      promptIssueAfterPrint();
      return;
    }
    if (isMultiCheckedMode) {
      if (activeDocKey === 'doc_surat_tugas') {
        if (batchSuratTugasPages.length === 0) return;
        window.print();
        promptIssueAfterPrint();
        return;
      }
      if (checkedItems.length === 0) return;
      window.print();
      promptIssueAfterPrint();
      return;
    }
    if (!activeRecord || suratTugasAudit.isPrintBlocked) return;
    window.print();
    promptIssueAfterPrint();
  };

  const handleGenerateDocsPdfBundle = async () => {
    if (selectedBundles.length === 0 || generatingDocsPdf) return;
    setGeneratingDocsPdf(true);
    setGeneratedBundlePdf(null);
    try {
      const res = await PublicPortalClient.generateMonitoringBundlePdf({
        templateIds: {
          suratTugas: stTemplateId,
          monitoring: monTemplateId,
          nilai: nilaiTemplateId,
        },
        includeDocs: {
          suratTugas: bundleIncludeSt,
          monitoring: bundleIncludeMon,
          nilai: bundleIncludeNilai,
        },
        meta: {
          tahapNum: bundleStageNum,
          tahapLabel: getStageValueByNumber(bundleStageNum),
          tahunAjaran: activeYear,
          nomorSurat,
          tanggalSurat,
          kepalaSekolah,
        },
        bundles: selectedBundles.map((b) => ({
          dudiId: b.dudiId,
          namaDudi: b.namaDudi,
          alamatDudi: b.alamatDudi,
          pemimpinDudi: b.pemimpinDudi,
          noTelpDudi: b.noTelpDudi,
          namaGuru: b.guruNama,
          nipGuru: b.guruNip,
          jabatanGuru: b.guruJabatan,
          students: b.students,
        })),
      });
      setGeneratedBundlePdf({
        pdfUrl: res.pdfUrl,
        fileName: res.fileName,
        totalSheets: res.totalSheets,
      });
      void refreshIssuedLetters(true);
    } catch {
      // ToastManager shows clear message
    } finally {
      setGeneratingDocsPdf(false);
    }
  };

  const batchDocCount =
    activeDocKey === 'doc_paket_monitoring'
      ? bundlePrintPages.length
      : isMultiCheckedMode
      ? activeDocKey === 'doc_surat_tugas'
        ? batchSuratTugasPages.length
        : checkedItems.length
      : 0;

  const canPrintNow =
    activeDocKey === 'doc_paket_monitoring'
      ? bundlePrintPages.length > 0
      : isMultiCheckedMode
      ? batchDocCount > 0
      : Boolean(activeRecord && !suratTugasAudit.isPrintBlocked);

  const isSuratTugasBlocked =
    activeDocKey === 'doc_surat_tugas' && !isMultiCheckedMode && suratTugasAudit.isPrintBlocked;

  const printCtaLabel = isSuratTugasBlocked
    ? 'Surat Tugas Terkunci'
    : activeDocKey === 'doc_paket_monitoring'
    ? `Cetak Paket (${bundlePrintPages.length} Lbr)`
    : isMultiCheckedMode
    ? `Cetak Massal (${batchDocCount} Lbr)`
    : `Cetak 1 Dok (${paperSize})`;

  return {
    activeYear,
    meta,
    templateConfig,
    canManageIssuedStatus,
    loading,
    error,
    searchQuery,
    setSearchQuery,
    dudiList,
    guruList,
    pengajuanList,
    penempatanList,
    monitoringList,
    siswaByNis,
    selectedId,
    setSelectedId,
    checkedItemIds,
    setCheckedItemIds,
    multiPreviewIdx,
    setMultiPreviewIdx,
    guruFilter,
    setGuruFilter,
    jurusanFilter,
    setJurusanFilter,
    statusFilter,
    setStatusFilter,
    subFilter,
    setSubFilter,
    isSidebarCollapsed,
    setIsSidebarCollapsed,
    isMobilePickerModalOpen,
    setIsMobilePickerModalOpen,
    paperSize,
    setPaperSize,
    previewZoomMode,
    setPreviewZoomMode,
    nomorSurat,
    setNomorSurat,
    tanggalSurat,
    setTanggalSurat,
    kepalaSekolah,
    setKepalaSekolah,
    syncingKepalaSekolah,
    includeGroupPeers,
    setIncludeGroupPeers,
    suratTugasStageNum,
    setSuratTugasStageNum,
    selectedSuratTugasDudi,
    setSelectedSuratTugasDudi,
    bundleStageNum,
    bundleGuruFilter,
    setBundleGuruFilter,
    bundleIncludeSt,
    setBundleIncludeSt,
    bundleIncludeMon,
    setBundleIncludeMon,
    bundleIncludeNilai,
    setBundleIncludeNilai,
    checkedBundleKeys,
    setCheckedBundleKeys,
    bundlePreviewIdx,
    setBundlePreviewIdx,
    generatingDocsPdf,
    isParamModalOpen,
    setIsParamModalOpen,
    generatedBundlePdf,
    issuingBusy,
    pendingIssueTargets,
    setPendingIssueTargets,
    pendingRevokeTargets,
    setPendingRevokeTargets,
    bundleDudiItems,
    selectedBundles,
    bundlePrintPages,
    filterMeta,
    filteredItems,
    activeItem,
    activeRecord,
    checkedItems,
    isMultiCheckedMode,
    suratTugasAudit,
    batchSuratTugasPages,
    isTargetIssued,
    currentSupervisionTargets,
    unissuedCurrentTargets,
    allCurrentTargetsIssued,
    missingBundleTemplates,
    batchDocCount,
    canPrintNow,
    isSuratTugasBlocked,
    printCtaLabel,
    loadDataForDoc,
    handleSaveKepalaSekolahToCloud,
    handleChangeBundleStage,
    resetAllFilters,
    handleConfirmMarkIssued,
    handleConfirmRevokeIssued,
    handlePrint,
    handleGenerateDocsPdfBundle,
  };
}
