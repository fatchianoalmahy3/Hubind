import { useEffect, useMemo, useRef, useState } from 'react';
import { ToastManager } from '../../core/ToastManager';
import { useUnloadGuard } from '../../hooks/useUnloadGuard';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import {
  getPreviousEnabledStage,
  getStageValueByNumber,
  isStageFullyVerified,
  pickRecommendedStageForControl,
  resolveMonitoringStagePolicy,
  type ResolvedMonitoringStagePolicy,
} from '../../core/utils/monitoringHelpers';
import {
  DEFAULT_DRAFT,
  DEFAULT_WITHDRAWAL_DRAFT,
  DEFAULT_WORKSHOP_DRAFT,
  getStudentKey,
  isDudiContactIncomplete,
  type StudentStageDraft,
  type WithdrawalSharedDraft,
  type WorkshopStageDraft,
} from './types';
import type { PendingStageEditConfirm } from './StageEditConfirmModal';
import type { PendingBatchValidationPopup } from './BatchValidationPopupModal';
import {
  buildDraftSessionKey,
  hasFilledWithdrawalData,
  hasFilledWorkshopData,
  hasUnsavedStudentDraftContent,
  normalizeWorkshopDraft,
  readPortalSessionJson,
  writePortalSessionJson,
  type StoredDudiDraftCache,
} from './hooks/portalSessionStorage';
import {
  useTeacherAuthAndDudiSession,
  type ApplyStudentsPayloadParams,
} from './hooks/useTeacherAuthAndDudiSession';
import { useMonitoringSubmissionHandlers } from './hooks/useMonitoringSubmissionHandlers';

export function useTeacherMonitoring(isOpen: boolean, onSuccess?: () => void) {
  const isOnline = useOnlineStatus();

  // Drafts, stage selection & UI guard states coordinated across steps
  const [selectedDudiStage, setSelectedDudiStage] = useState<number | null>(null);
  const [stageByStudent, setStageByStudent] = useState<Record<string, number>>({});
  const [draftsByKey, setDraftsByKey] = useState<Record<string, StudentStageDraft>>({});
  const [workshopDraftsByStage, setWorkshopDraftsByStage] = useState<
    Record<number, WorkshopStageDraft>
  >({});
  const [withdrawalDraft, setWithdrawalDraft] = useState<WithdrawalSharedDraft>(
    DEFAULT_WITHDRAWAL_DRAFT
  );
  const [batchSelectedKeysByStage, setBatchSelectedKeysByStage] = useState<
    Record<number, string[]>
  >({});
  const [formError, setFormError] = useState('');
  const [formErrorTrigger, setFormErrorTrigger] = useState(0);

  // Stage 1 (Pengantaran): 1x per DUDI validation state with per-student TTD
  const [deliveryTtdByKey, setDeliveryTtdByKey] = useState<Record<string, string>>({});
  const [deliveryCatatan, setDeliveryCatatan] = useState('');
  const [deliveryContactConfirmed, setDeliveryContactConfirmed] = useState(false);
  const [deliverySelectedKeys, setDeliverySelectedKeys] = useState<string[]>([]);

  // Protected Edit State for already-submitted monitoring stages (1-8)
  const [editUnlockedKeys, setEditUnlockedKeys] = useState<Record<string, boolean>>({});
  const [pendingEditConfirm, setPendingEditConfirm] = useState<PendingStageEditConfirm | null>(null);
  const [activeFocusStudentKey, setActiveFocusStudentKey] = useState<string | null>(null);
  const [pendingBatchValidationPopup, setPendingBatchValidationPopup] =
    useState<PendingBatchValidationPopup | null>(null);

  // Submission UI reset bridge (updated after submission hook renders)
  const submissionResetRef = useRef<{
    clearReceipt: () => void;
    clearGrades: () => void;
  }>({
    clearReceipt: () => {},
    clearGrades: () => {},
  });

  const reportValidationError = (msg: string) => {
    setFormError(msg);
    setFormErrorTrigger((n) => n + 1);
    ToastManager.getInstance().show('Periksa Kembali Isian Form', 'error', msg);
  };

  const applyStudentsPayload = ({
    students,
    isBackgroundRefresh,
    control: effectiveControl,
    issuedStages: effectiveIssuedStages,
    dudi,
    effectivePetugasId,
    initialStudentIndex,
    initHariRange,
    initJamRange,
    initPemimpin,
    initPic,
    initTelp,
  }: ApplyStudentsPayloadParams): any[] => {
    const initStages: Record<string, number> = {};
    const initDrafts: Record<string, StudentStageDraft> = {};
    const initWorkshops: Record<number, WorkshopStageDraft> = {};
    const initWithdrawal: WithdrawalSharedDraft = { ...DEFAULT_WITHDRAWAL_DRAFT };

    students.forEach((stu: any, idx: number) => {
      const stuKey = getStudentKey(stu, idx);
      const recStage = pickRecommendedStageForControl(
        Array.isArray(stu.completedStages) ? stu.completedStages : [],
        effectiveControl,
        effectiveIssuedStages,
        stu.stageLogs,
        stu.jurusan
      );
      initStages[stuKey] = recStage;

      if (stu.stageLogs && typeof stu.stageLogs === 'object') {
        Object.entries(stu.stageLogs).forEach(([stageStr, log]: [string, any]) => {
          const stNum = Number(stageStr);
          const draftKey = `${stuKey}::${stageStr}`;
          initDrafts[draftKey] = {
            ...DEFAULT_DRAFT,
            sakit: Number(log?.sakit ?? 0) || 0,
            izin: Number(log?.izin ?? 0) || 0,
            alpha: Number(log?.alpha ?? 0) || 0,
            bukuLaporan: log?.bukuLaporan || '',
            aktivitasDp: log?.aktivitasDp || '',
            aktivitasMt: log?.aktivitasMt || '',
            aktivitasKrt: log?.aktivitasKrt || '',
            jurnalStatus: log?.penarikanMeta?.jurnalStatus || '',
            sertifikatStatus: log?.penarikanMeta?.sertifikatStatus || '',
            ttdSiswa: String(log?.ttdSiswa || ''),
            catatanPerkembangan: String(log?.catatan || ''),
          };

          if (stNum === 8 && log?.penarikanMeta) {
            if (!initWithdrawal.serahTerimaConfirmed && log.penarikanMeta.serahTerimaConfirmed) {
              initWithdrawal.serahTerimaConfirmed = true;
            }
            if (
              !initWithdrawal.rekomendasiKemitraan &&
              log.penarikanMeta.rekomendasiKemitraan
            ) {
              initWithdrawal.rekomendasiKemitraan = log.penarikanMeta.rekomendasiKemitraan;
            }
          }

          const candidateWorkshop = normalizeWorkshopDraft({
            kompetensiList: Array.isArray(log?.kompetensiList) ? log.kompetensiList : [],
            kondisiBengkel: log?.kondisiBengkel,
          });
          if (stNum >= 1 && stNum <= 8 && hasFilledWorkshopData(candidateWorkshop)) {
            const curr = initWorkshops[stNum];
            if (!curr || !hasFilledWorkshopData(curr)) {
              initWorkshops[stNum] = candidateWorkshop;
            } else {
              const currKompCount = curr.kompetensiList.filter((k) => k.trim()).length;
              const candKompCount = candidateWorkshop.kompetensiList.filter((k) => k.trim()).length;
              initWorkshops[stNum] = {
                kompetensiList:
                  candKompCount > currKompCount
                    ? candidateWorkshop.kompetensiList
                    : curr.kompetensiList,
                kondisiBengkel: {
                  volumePekerjaan:
                    curr.kondisiBengkel.volumePekerjaan ||
                    candidateWorkshop.kondisiBengkel.volumePekerjaan,
                  relevansiPekerjaan:
                    curr.kondisiBengkel.relevansiPekerjaan ||
                    candidateWorkshop.kondisiBengkel.relevansiPekerjaan,
                  kenyamanan:
                    curr.kondisiBengkel.kenyamanan ||
                    candidateWorkshop.kondisiBengkel.kenyamanan,
                  kelayakan:
                    curr.kondisiBengkel.kelayakan ||
                    candidateWorkshop.kondisiBengkel.kelayakan,
                },
              };
            }
          }
        });
      }
    });

    const normalizedStudents = students.map((stu: any, idx: number) => {
      const stuKey = getStudentKey(stu, idx);
      const stuPolicy =
        stu.stagePolicy || resolveMonitoringStagePolicy(effectiveControl, stu.jurusan);
      return {
        ...stu,
        stagePolicy: stuPolicy,
        recommendedStage: initStages[stuKey] ?? stu.recommendedStage ?? 1,
      };
    });

    const initBatchSelectedByStage: Record<number, string[]> = {};
    for (let stNum = 2; stNum <= 8; stNum++) {
      const isLetterIssued =
        effectiveControl.requireIssuedLetter === false || effectiveIssuedStages.includes(stNum);
      const eligiblePendingKeys: string[] = [];
      normalizedStudents.forEach((stu: any, idx: number) => {
        const stuKey = getStudentKey(stu, idx);
        const stuPolicy = stu.stagePolicy;
        if (!stuPolicy.enabledStages.includes(stNum)) return;
        if (!stuPolicy.unlockedStages.includes(stNum)) return;
        if (!isLetterIssued) return;
        const comp: number[] = Array.isArray(stu.completedStages) ? stu.completedStages : [];
        if (comp.includes(stNum)) return;
        const prevSt = getPreviousEnabledStage(stuPolicy.enabledStages, stNum);
        if (effectiveControl.requireSequential && prevSt !== null && !comp.includes(prevSt)) {
          return;
        }
        eligiblePendingKeys.push(stuKey);
      });
      initBatchSelectedByStage[stNum] = eligiblePendingKeys;
    }

    if (isBackgroundRefresh) {
      setStageByStudent((prev) => ({ ...initStages, ...prev }));
      setDraftsByKey((prev) => ({ ...initDrafts, ...prev }));
      setWorkshopDraftsByStage((prev) => ({ ...initWorkshops, ...prev }));
      setWithdrawalDraft((prev) => (hasFilledWithdrawalData(prev) ? prev : initWithdrawal));
      setBatchSelectedKeysByStage((prev) => ({ ...initBatchSelectedByStage, ...prev }));
    } else {
      const draftSessionKey = buildDraftSessionKey(effectivePetugasId, dudi);
      const savedDraftCache = readPortalSessionJson<StoredDudiDraftCache>(draftSessionKey);

      const completedKeySet = new Set<string>();
      students.forEach((stu: any, idx: number) => {
        const sKey = getStudentKey(stu, idx);
        const compList = Array.isArray(stu.completedStages) ? stu.completedStages : [];
        compList.forEach((stNum: number) => completedKeySet.add(`${sKey}::${stNum}`));
      });

      const mergedDrafts: Record<string, StudentStageDraft> = { ...initDrafts };
      if (savedDraftCache?.draftsByKey && typeof savedDraftCache.draftsByKey === 'object') {
        Object.entries(savedDraftCache.draftsByKey).forEach(([k, val]) => {
          if (!completedKeySet.has(k) && hasUnsavedStudentDraftContent(val)) {
            mergedDrafts[k] = { ...DEFAULT_DRAFT, ...val };
          }
        });
      }

      const mergedWorkshops: Record<number, WorkshopStageDraft> = { ...initWorkshops };
      if (
        savedDraftCache?.workshopDraftsByStage &&
        typeof savedDraftCache.workshopDraftsByStage === 'object'
      ) {
        Object.entries(savedDraftCache.workshopDraftsByStage).forEach(([stStr, wVal]) => {
          const stNum = Number(stStr);
          const normalized = normalizeWorkshopDraft(wVal);
          if (
            stNum >= 1 &&
            stNum <= 8 &&
            !hasFilledWorkshopData(mergedWorkshops[stNum]) &&
            hasFilledWorkshopData(normalized)
          ) {
            mergedWorkshops[stNum] = normalized;
          }
        });
      }

      const mergedWithdrawal: WithdrawalSharedDraft = hasFilledWithdrawalData(initWithdrawal)
        ? initWithdrawal
        : hasFilledWithdrawalData(savedDraftCache?.withdrawalDraft)
        ? {
            ...DEFAULT_WITHDRAWAL_DRAFT,
            ...savedDraftCache!.withdrawalDraft,
          }
        : { ...DEFAULT_WITHDRAWAL_DRAFT };

      const mergedBatchByStage: Record<number, string[]> = { ...initBatchSelectedByStage };
      if (
        savedDraftCache?.batchSelectedKeysByStage &&
        typeof savedDraftCache.batchSelectedKeysByStage === 'object'
      ) {
        Object.entries(savedDraftCache.batchSelectedKeysByStage).forEach(([stStr, cachedKeys]) => {
          const stNum = Number(stStr);
          const eligibleSet = new Set(initBatchSelectedByStage[stNum] || []);
          if (stNum >= 2 && stNum <= 8 && Array.isArray(cachedKeys) && eligibleSet.size > 0) {
            const filtered = cachedKeys.filter((k) => eligibleSet.has(k));
            if (filtered.length > 0) {
              mergedBatchByStage[stNum] = filtered;
            }
          }
        });
      }

      setStageByStudent(initStages);
      setDraftsByKey(mergedDrafts);
      setWorkshopDraftsByStage(mergedWorkshops);
      setWithdrawalDraft(mergedWithdrawal);
      setBatchSelectedKeysByStage(mergedBatchByStage);

      const firstPendingIdx = students.findIndex((stu, idx) => {
        const recStage = initStages[getStudentKey(stu, idx)] || 1;
        const completed = Array.isArray(stu.completedStages) ? stu.completedStages : [];
        return !completed.includes(recStage);
      });
      const firstAwaitingIdx =
        firstPendingIdx >= 0
          ? firstPendingIdx
          : students.findIndex((stu, idx) => {
              const recStage = initStages[getStudentKey(stu, idx)] || 1;
              return !isStageFullyVerified(stu?.stageLogs?.[recStage]?.status);
            });
      const hasExplicitInitialIdx =
        typeof initialStudentIndex === 'number' &&
        initialStudentIndex >= 0 &&
        initialStudentIndex < students.length;
      const resolvedIdx = hasExplicitInitialIdx
        ? (initialStudentIndex as number)
        : firstAwaitingIdx >= 0
        ? firstAwaitingIdx
        : 0;
      session.setSelectedStudentIndexRaw(resolvedIdx);

      // Pick default DUDI-level stage (prefer first open pending stage across students)
      const allEnabledUnion = Array.from(
        new Set(
          normalizedStudents.flatMap(
            (s: any) => s.stagePolicy?.enabledStages || [1, 2, 3, 4, 5, 6, 7, 8]
          )
        )
      ).sort((a, b) => a - b);
      const firstOpenPendingStage = allEnabledUnion.find((stNum) => {
        const isLetterOk =
          effectiveControl.requireIssuedLetter === false || effectiveIssuedStages.includes(stNum);
        if (!isLetterOk) return false;
        return normalizedStudents.some((stu: any) => {
          const pol = stu.stagePolicy;
          if (!pol.enabledStages.includes(stNum) || !pol.unlockedStages.includes(stNum)) return false;
          const comp: number[] = Array.isArray(stu.completedStages) ? stu.completedStages : [];
          if (comp.includes(stNum)) return false;
          const prevSt = getPreviousEnabledStage(pol.enabledStages, stNum);
          return !(effectiveControl.requireSequential && prevSt !== null && !comp.includes(prevSt));
        });
      });
      const fallbackStu = normalizedStudents[resolvedIdx];
      const fallbackRec =
        (fallbackStu && initStages[getStudentKey(fallbackStu, resolvedIdx)]) ||
        allEnabledUnion[0] ||
        1;
      setSelectedDudiStage(firstOpenPendingStage ?? fallbackRec);

      // Initialize Stage 1 (Pengantaran) per-student TTD, Note & Student selection
      const allKeys = students.map((stu, idx) => getStudentKey(stu, idx));
      const allKeysSet = new Set(allKeys);
      const pendingDeliveryKeys = students
        .map((stu, idx) => ({ stu, key: getStudentKey(stu, idx) }))
        .filter(
          ({ stu }) => !(Array.isArray(stu.completedStages) && stu.completedStages.includes(1))
        )
        .map(({ key }) => key);
      const defaultDeliveryKeys = pendingDeliveryKeys.length > 0 ? pendingDeliveryKeys : allKeys;
      const allStage1Done =
        students.length > 0 &&
        students.every(
          (stu) => Array.isArray(stu.completedStages) && stu.completedStages.includes(1)
        );

      const cachedDeliveryKeys = Array.isArray(savedDraftCache?.deliverySelectedKeys)
        ? savedDraftCache!.deliverySelectedKeys.filter((k) => allKeysSet.has(k))
        : [];
      setDeliverySelectedKeys(
        !allStage1Done && cachedDeliveryKeys.length > 0
          ? cachedDeliveryKeys
          : defaultDeliveryKeys
      );

      const initTtdByKey: Record<string, string> = {};
      students.forEach((stu, idx) => {
        const key = getStudentKey(stu, idx);
        const serverTtd = String(stu?.stageLogs?.[1]?.ttdSiswa || '');
        const cachedTtd =
          !allStage1Done && savedDraftCache?.deliveryTtdByKey?.[key]
            ? String(savedDraftCache.deliveryTtdByKey[key])
            : '';
        initTtdByKey[key] = serverTtd || cachedTtd;
      });
      setDeliveryTtdByKey(initTtdByKey);

      const savedStage1NoteLog = students
        .map((stu) => stu?.stageLogs?.[1])
        .find((log) => Boolean(log && log.catatan));
      const serverNote = String(savedStage1NoteLog?.catatan || '');
      const cachedNote = !allStage1Done ? String(savedDraftCache?.deliveryCatatan || '') : '';
      setDeliveryCatatan(serverNote || cachedNote);

      const bioHasSchedule = Boolean(
        initHariRange.start && initHariRange.end && initJamRange.start && initJamRange.end
      );
      setDeliveryContactConfirmed(
        (allStage1Done || Boolean(savedDraftCache?.deliveryContactConfirmed)) &&
          !isDudiContactIncomplete(initPemimpin, initPic, initTelp) &&
          bioHasSchedule
      );
    }

    return normalizedStudents;
  };

  const session = useTeacherAuthAndDudiSession(
    isOpen,
    isOnline,
    {
      onBeforeOpenReset: () => {
        submissionResetRef.current.clearReceipt();
        setPendingEditConfirm(null);
      },
      onBeforeSelectDudiReset: () => {
        setDeliveryTtdByKey({});
        setDeliveryCatatan('');
        setDeliveryContactConfirmed(false);
        setDeliverySelectedKeys([]);
        submissionResetRef.current.clearReceipt();
        setEditUnlockedKeys({});
        setPendingEditConfirm(null);
        setActiveFocusStudentKey(null);
        setPendingBatchValidationPopup(null);
        setFormError('');
        setSelectedDudiStage(null);
        setStageByStudent({});
        setDraftsByKey({});
        setWorkshopDraftsByStage({});
        setWithdrawalDraft(DEFAULT_WITHDRAWAL_DRAFT);
        setBatchSelectedKeysByStage({});
        submissionResetRef.current.clearGrades();
      },
      onApplyStudentsPayload: applyStudentsPayload,
      onPopupContactVerified: () => setDeliveryContactConfirmed(true),
      onSelectStudentIndexSideEffect: () => setFormError(''),
      onBackToDudiListReset: () => {
        setPendingEditConfirm(null);
        setPendingBatchValidationPopup(null);
        setActiveFocusStudentKey(null);
        setEditUnlockedKeys({});
        setFormError('');
      },
      onLogoutReset: () => {
        submissionResetRef.current.clearReceipt();
        setPendingEditConfirm(null);
        setPendingBatchValidationPopup(null);
        setActiveFocusStudentKey(null);
        setEditUnlockedKeys({});
        setSelectedDudiStage(null);
        setStageByStudent({});
        setDraftsByKey({});
        setWithdrawalDraft(DEFAULT_WITHDRAWAL_DRAFT);
        setBatchSelectedKeysByStage({});
        submissionResetRef.current.clearGrades();
      },
    },
    onSuccess
  );

  const {
    dudiStudents,
    selectedStudentIndex,
    selectedDudi,
    selectedPetugasId,
    stageControl,
    issuedStages,
    activeDudiKeyRef,
  } = session;

  const getStageEditLockKey = (stageNum: number, stuKey: string): string => {
    if (stageNum === 1) {
      return activeDudiKeyRef.current ? `delivery::${activeDudiKeyRef.current}` : '';
    }
    return stuKey ? `${stuKey}::${stageNum}` : '';
  };

  const dudiStagePolicy: ResolvedMonitoringStagePolicy = useMemo(() => {
    if (dudiStudents.length === 0) {
      return resolveMonitoringStagePolicy(stageControl);
    }
    const enabledSet = new Set<number>();
    const unlockedSet = new Set<number>();
    let minGradeStage = 8;
    let isCustom = false;
    let firstJurCode = '';
    dudiStudents.forEach((stu) => {
      const pol: ResolvedMonitoringStagePolicy =
        stu.stagePolicy || resolveMonitoringStagePolicy(stageControl, stu.jurusan);
      pol.enabledStages.forEach((n) => enabledSet.add(n));
      pol.unlockedStages.forEach((n) => unlockedSet.add(n));
      if (pol.gradeStage < minGradeStage) minGradeStage = pol.gradeStage;
      if (pol.isCustomJurusanPolicy) {
        isCustom = true;
        if (!firstJurCode && pol.jurusanCode) firstJurCode = pol.jurusanCode;
      }
    });
    const enabledStages = Array.from(enabledSet).sort((a, b) => a - b);
    const unlockedStages = enabledStages.filter((n) => unlockedSet.has(n));
    return {
      ...resolveMonitoringStagePolicy(stageControl),
      enabledStages: enabledStages.length > 0 ? enabledStages : [1, 2, 3, 4, 5, 6, 7, 8],
      unlockedStages,
      totalStages: enabledStages.length || 8,
      gradeStage: minGradeStage,
      isCustomJurusanPolicy: isCustom,
      jurusanCode: firstJurCode || '',
    };
  }, [dudiStudents, stageControl]);

  const activeStudent = dudiStudents[selectedStudentIndex] || null;
  const activeStudentKey = activeStudent ? getStudentKey(activeStudent, selectedStudentIndex) : '';
  const activeStudentPolicy: ResolvedMonitoringStagePolicy = useMemo(
    () =>
      activeStudent?.stagePolicy ||
      resolveMonitoringStagePolicy(stageControl, activeStudent?.jurusan),
    [activeStudent, stageControl]
  );

  const activeStageNum =
    selectedDudiStage ??
    (activeStudent
      ? stageByStudent[activeStudentKey] ||
        pickRecommendedStageForControl(
          Array.isArray(activeStudent.completedStages) ? activeStudent.completedStages : [],
          stageControl,
          issuedStages,
          activeStudent.stageLogs,
          activeStudent.jurusan
        )
      : 1);

  const isStageLetterIssued =
    stageControl.requireIssuedLetter === false || issuedStages.includes(activeStageNum);

  const isStudentEditableAtStage = (stu: any, stuKey: string, stageNum: number): boolean => {
    const pol: ResolvedMonitoringStagePolicy =
      stu?.stagePolicy || resolveMonitoringStagePolicy(stageControl, stu?.jurusan);
    if (!pol.enabledStages.includes(stageNum)) return false;
    if (!pol.unlockedStages.includes(stageNum)) return false;
    const letterOk = stageControl.requireIssuedLetter === false || issuedStages.includes(stageNum);
    if (!letterOk) return false;
    const comp: number[] = Array.isArray(stu?.completedStages) ? stu.completedStages : [];
    const prevSt = getPreviousEnabledStage(pol.enabledStages, stageNum);
    if (stageControl.requireSequential && prevSt !== null && !comp.includes(prevSt)) {
      return false;
    }
    const isCompleted = comp.includes(stageNum);
    const lockKey = `${stuKey}::${stageNum}`;
    return !isCompleted || Boolean(editUnlockedKeys[lockKey]);
  };

  const editableBatchStudentsWithKey = useMemo(() => {
    if (activeStageNum === 1) return [];
    return dudiStudents
      .map((stu, idx) => ({ stu, idx, stuKey: getStudentKey(stu, idx) }))
      .filter(({ stu, stuKey }) => isStudentEditableAtStage(stu, stuKey, activeStageNum));
  }, [dudiStudents, activeStageNum, stageControl, issuedStages, editUnlockedKeys]);

  const batchSelectedKeys = useMemo(() => {
    if (activeStageNum === 1) return [];
    const editableSet = new Set(editableBatchStudentsWithKey.map((x) => x.stuKey));
    const current = batchSelectedKeysByStage[activeStageNum];
    if (Array.isArray(current)) {
      return current.filter((k) => editableSet.has(k));
    }
    return editableBatchStudentsWithKey
      .filter(
        ({ stu }) =>
          !(Array.isArray(stu.completedStages) && stu.completedStages.includes(activeStageNum))
      )
      .map((x) => x.stuKey);
  }, [activeStageNum, batchSelectedKeysByStage, editableBatchStudentsWithKey]);

  const isStageEnabledForStudent = dudiStagePolicy.enabledStages.includes(activeStageNum);
  const isStageGlobalUnlocked =
    isStageEnabledForStudent && dudiStagePolicy.unlockedStages.includes(activeStageNum);

  const isStage1Completed =
    dudiStudents.length > 0 &&
    dudiStudents.every((s) => Array.isArray(s.completedStages) && s.completedStages.includes(1));
  const deliveryLockKey = getStageEditLockKey(1, '');
  const isDeliveryEditUnlocked = Boolean(deliveryLockKey && editUnlockedKeys[deliveryLockKey]);

  const isAllCompletedForStage =
    activeStageNum === 1
      ? isStage1Completed
      : dudiStudents.length > 0 &&
        dudiStudents.every(
          (s) => Array.isArray(s.completedStages) && s.completedStages.includes(activeStageNum)
        );

  const isStageCompleted = activeStageNum === 1 ? isStage1Completed : isAllCompletedForStage;
  const isCompletedReadOnly =
    activeStageNum === 1
      ? isStageGlobalUnlocked && isStageLetterIssued && isStage1Completed && !isDeliveryEditUnlocked
      : isStageGlobalUnlocked &&
        isStageLetterIssued &&
        editableBatchStudentsWithKey.length === 0 &&
        isAllCompletedForStage;
  const isStageReadOnly =
    activeStageNum === 1
      ? !isStageGlobalUnlocked || !isStageLetterIssued || isCompletedReadOnly
      : !isStageGlobalUnlocked ||
        !isStageLetterIssued ||
        editableBatchStudentsWithKey.length === 0;

  const activeDraftKey = activeStudent ? `${activeStudentKey}::${activeStageNum}` : '';
  const activeDraft: StudentStageDraft =
    (activeDraftKey && draftsByKey[activeDraftKey]) || DEFAULT_DRAFT;
  const activeWorkshopDraft: WorkshopStageDraft =
    workshopDraftsByStage[activeStageNum] || DEFAULT_WORKSHOP_DRAFT;

  const submission = useMonitoringSubmissionHandlers({
    isOnline,
    selectedDudi,
    setSelectedDudi: session.setSelectedDudi,
    setAssignedDudiList: session.setAssignedDudiList,
    selectedPetugasId,
    selectedPetugasNama: session.selectedPetugasNama,
    dudiStudents,
    setDudiStudents: session.setDudiStudents,
    selectedStudentIndex,
    setSelectedStudentIndexRaw: session.setSelectedStudentIndexRaw,
    activeStudent,
    activeStudentKey,
    activeStudentPolicy,
    dudiStagePolicy,
    activeStageNum,
    isStageGlobalUnlocked,
    isStageLetterIssued,
    stageControl,
    issuedStages,
    draftsByKey,
    activeDraft,
    activeWorkshopDraft,
    withdrawalDraft,
    editableBatchStudentsWithKey,
    batchSelectedKeys,
    setBatchSelectedKeysByStage,
    setSelectedDudiStage,
    setEditUnlockedKeys,
    setActiveFocusStudentKey,
    setPendingBatchValidationPopup,
    isStudentEditableAtStage,
    getStageEditLockKey,
    activeDudiKeyRef,
    dudiPemimpin: session.dudiPemimpin,
    dudiPic: session.dudiPic,
    dudiTelp: session.dudiTelp,
    dudiHariMulai: session.dudiHariMulai,
    dudiHariSelesai: session.dudiHariSelesai,
    dudiJamMulai: session.dudiJamMulai,
    dudiJamSelesai: session.dudiJamSelesai,
    showDudiContactEditor: session.showDudiContactEditor,
    setShowDudiContactEditor: session.setShowDudiContactEditor,
    deliveryTtdByKey,
    deliveryCatatan,
    deliveryContactConfirmed,
    deliverySelectedKeys,
    openIncompleteDudiContactPopup: () => {
      session.setPopupPemimpin(session.dudiPemimpin);
      session.setPopupPic(session.dudiPic);
      session.setPopupTelp(session.dudiTelp);
      session.setPopupHariMulai(session.dudiHariMulai);
      session.setPopupHariSelesai(session.dudiHariSelesai);
      session.setPopupJamMulai(session.dudiJamMulai);
      session.setPopupJamSelesai(session.dudiJamSelesai);
      session.setPopupSpellingConfirmed(false);
      session.setPopupError(
        'Data Pemimpin, PIC, dan No. Telp DUDI harus dilengkapi dan dikonfirmasi ejaannya terlebih dahulu.'
      );
      session.setDudiPopupOpen(true);
    },
    setFormError,
    reportValidationError,
    onSuccess,
  });

  submissionResetRef.current = {
    clearReceipt: () => submission.setSaveReceipt(null),
    clearGrades: () => {
      submission.setEditingGradeByStudent({});
      submission.setGradeEditDrafts({});
    },
  };

  useUnloadGuard(submission.submitting || submission.savingGradeEdit || session.savingPopupContact);

  // Draft mutation helpers
  const updateStudentDraftFor = (stuKey: string, patch: Partial<StudentStageDraft>) => {
    if (!stuKey) return;
    const stuIdx = dudiStudents.findIndex((s, i) => getStudentKey(s, i) === stuKey);
    const stu = stuIdx >= 0 ? dudiStudents[stuIdx] : null;
    if (!stu || !isStudentEditableAtStage(stu, stuKey, activeStageNum)) return;
    const draftKey = `${stuKey}::${activeStageNum}`;
    setFormError('');
    setDraftsByKey((prev) => ({
      ...prev,
      [draftKey]: {
        ...(prev[draftKey] || DEFAULT_DRAFT),
        ...patch,
      },
    }));
  };

  const updateActiveDraft = (patch: Partial<StudentStageDraft>) => {
    if (!activeStudentKey) return;
    updateStudentDraftFor(activeStudentKey, patch);
  };

  const updateActiveWorkshopDraft = (patch: Partial<WorkshopStageDraft>) => {
    if (!selectedDudi || isStageReadOnly) return;
    setFormError('');
    setWorkshopDraftsByStage((prev) => {
      const base = prev[activeStageNum] || DEFAULT_WORKSHOP_DRAFT;
      const nextWorkshop = normalizeWorkshopDraft({
        ...base,
        ...patch,
      });
      return {
        ...prev,
        [activeStageNum]: nextWorkshop,
      };
    });
  };

  const prevEnabledStageForCopy = getPreviousEnabledStage(
    dudiStagePolicy.enabledStages,
    activeStageNum
  );
  const prevStageWorkshop =
    prevEnabledStageForCopy !== null ? workshopDraftsByStage[prevEnabledStageForCopy] : undefined;
  const canCopyWorkshopFromPrevStage =
    !isStageReadOnly && prevEnabledStageForCopy !== null && hasFilledWorkshopData(prevStageWorkshop);

  const copyWorkshopFromPrevStage = () => {
    if (!canCopyWorkshopFromPrevStage || !prevStageWorkshop) return;
    updateActiveWorkshopDraft({
      kompetensiList: [...prevStageWorkshop.kompetensiList],
      kondisiBengkel: { ...prevStageWorkshop.kondisiBengkel },
    });
  };

  const markAllBengkelBaik = () => {
    updateActiveWorkshopDraft({
      kondisiBengkel: {
        volumePekerjaan: 'Baik',
        relevansiPekerjaan: 'Baik',
        kenyamanan: 'Baik',
        kelayakan: 'Baik',
      },
    });
  };

  const updateWithdrawalDraft = (patch: Partial<WithdrawalSharedDraft>) => {
    if (!selectedDudi || isStageReadOnly) return;
    setFormError('');
    setWithdrawalDraft((prev) => ({
      ...prev,
      ...patch,
    }));
  };

  const applyStandardStudentChecklistFor = (stuKey: string) => {
    if (activeStageNum === 8) {
      updateStudentDraftFor(stuKey, {
        jurnalStatus: 'Sudah Disahkan',
        sertifikatStatus: 'Sudah Diterima',
      });
      return;
    }
    updateStudentDraftFor(stuKey, {
      bukuLaporan: 'SDH',
      aktivitasDp: 'Baik',
      aktivitasMt: 'Baik',
      aktivitasKrt: 'Baik',
    });
  };

  const applyStandardStudentChecklist = () => {
    if (activeStudentKey) {
      applyStandardStudentChecklistFor(activeStudentKey);
    }
  };

  const toggleBatchStudentKey = (stuKey: string) => {
    if (activeStageNum === 1) return;
    setFormError('');
    setBatchSelectedKeysByStage((prev) => {
      const curr = prev[activeStageNum] ?? batchSelectedKeys;
      const next = curr.includes(stuKey) ? curr.filter((k) => k !== stuKey) : [...curr, stuKey];
      return {
        ...prev,
        [activeStageNum]: next,
      };
    });
  };

  const selectAllPendingBatchStudents = () => {
    if (activeStageNum === 1) return;
    setFormError('');
    setBatchSelectedKeysByStage((prev) => ({
      ...prev,
      [activeStageNum]: editableBatchStudentsWithKey.map((x) => x.stuKey),
    }));
  };

  const clearBatchStudentSelection = () => {
    if (activeStageNum === 1) return;
    setFormError('');
    setBatchSelectedKeysByStage((prev) => ({
      ...prev,
      [activeStageNum]: [],
    }));
  };

  const applyBatchStandardDefaults = () => {
    if (activeStageNum === 1 || editableBatchStudentsWithKey.length === 0) return;
    setFormError('');
    const targetKeys =
      batchSelectedKeys.length > 0
        ? batchSelectedKeys
        : editableBatchStudentsWithKey.map((x) => x.stuKey);
    if (batchSelectedKeys.length === 0) {
      setBatchSelectedKeysByStage((prev) => ({
        ...prev,
        [activeStageNum]: targetKeys,
      }));
    }
    const isWithdrawalStage = activeStageNum === 8;
    setDraftsByKey((prev) => {
      const next = { ...prev };
      targetKeys.forEach((stuKey) => {
        const draftKey = `${stuKey}::${activeStageNum}`;
        next[draftKey] = {
          ...(next[draftKey] || DEFAULT_DRAFT),
          ...(isWithdrawalStage
            ? {
                jurnalStatus: 'Sudah Disahkan',
                sertifikatStatus: 'Sudah Diterima',
              }
            : {
                bukuLaporan: 'SDH',
                aktivitasDp: 'Baik',
                aktivitasMt: 'Baik',
                aktivitasKrt: 'Baik',
              }),
        };
      });
      return next;
    });
    ToastManager.getInstance().show(
      isWithdrawalStage ? 'Berkas Akhir Massal Diterapkan' : 'Checklist Massal Diterapkan',
      'success',
      isWithdrawalStage
        ? `${targetKeys.length} siswa diisi Jurnal: Sudah Disahkan & Sertifikat: Sudah Diterima.`
        : `${targetKeys.length} siswa diisi Buku Laporan: Sudah Dikerjakan & Sikap: Baik.`
    );
  };

  const updateDeliveryStudentTtd = (stuKey: string, nextTtd: string) => {
    if (isStageReadOnly || !stuKey) return;
    setFormError('');
    setDeliveryTtdByKey((prev) => ({ ...prev, [stuKey]: nextTtd }));
  };

  const updateDeliveryCatatan = (nextNote: string) => {
    if (isStageReadOnly) return;
    setFormError('');
    setDeliveryCatatan(nextNote);
  };

  const toggleDeliveryStudentKey = (stuKey: string) => {
    if (isStageReadOnly) return;
    setFormError('');
    setDeliverySelectedKeys((prev) =>
      prev.includes(stuKey) ? prev.filter((k) => k !== stuKey) : [...prev, stuKey]
    );
  };

  const buildEditConfirmPayload = (
    stageNum: number,
    targetStu?: any,
    targetStuKey?: string
  ): PendingStageEditConfirm => {
    const resolvedStu = targetStu || activeStudent;
    const resolvedKey = targetStuKey || activeStudentKey;
    const lockKey = getStageEditLockKey(stageNum, resolvedKey);
    const savedDate =
      stageNum === 1
        ? dudiStudents.find((s) => s.stageLogs?.[1]?.tanggal)?.stageLogs?.[1]?.tanggal
        : resolvedStu?.stageLogs?.[stageNum]?.tanggal;
    return {
      mode: stageNum === 1 ? 'delivery' : 'stage',
      stageNum,
      stageLabel: getStageValueByNumber(stageNum),
      targetName:
        stageNum === 1
          ? `${dudiStudents.length} Siswa · ${selectedDudi?.nama || 'DUDI'}`
          : resolvedStu?.nama || 'Siswa',
      lockKey,
      studentKey: stageNum === 1 ? undefined : resolvedKey,
      savedDate,
    };
  };

  const setStudentStage = (stageNum: number) => {
    if (!dudiStagePolicy.enabledStages.includes(stageNum)) {
      reportValidationError(
        `${getStageValueByNumber(stageNum)} tidak termasuk tahapan aktif untuk siswa di DUDI ini.`
      );
      return;
    }

    const isGlobalUnlocked = dudiStagePolicy.unlockedStages.includes(stageNum);
    const isLetterIssued =
      stageControl.requireIssuedLetter === false || issuedStages.includes(stageNum);
    const anyStudentCompleted =
      stageNum === 1
        ? isStage1Completed
        : dudiStudents.some(
            (stu) => Array.isArray(stu.completedStages) && stu.completedStages.includes(stageNum)
          );

    if (!isGlobalUnlocked && !anyStudentCompleted) {
      reportValidationError(
        stageControl.lockedReason
          ? `Tahap ${stageNum} sedang dikunci oleh SuperAdmin (${stageControl.lockedReason}).`
          : `Tahap ${stageNum} sedang dikunci sementara oleh SuperAdmin.`
      );
      return;
    }

    if (!isLetterIssued && !anyStudentCompleted) {
      reportValidationError(
        `Surat ${getStageValueByNumber(stageNum)} untuk DUDI "${selectedDudi?.nama || 'ini'}" belum diterbitkan Admin Hubin di Pusat Dokumen.`
      );
      return;
    }

    if (stageNum > 1 && stageControl.requireSequential && !anyStudentCompleted) {
      const anyEligible = dudiStudents.some((stu, idx) =>
        isStudentEditableAtStage(stu, getStudentKey(stu, idx), stageNum)
      );
      if (!anyEligible) {
        const prevSt = getPreviousEnabledStage(dudiStagePolicy.enabledStages, stageNum);
        const prevLabel = prevSt !== null ? getStageValueByNumber(prevSt) : `Tahap ${stageNum - 1}`;
        reportValidationError(
          `Tahap ${stageNum} masih terkunci. Harap isi dan simpan ${prevLabel} terlebih dahulu.`
        );
        return;
      }
    }

    if (
      stageNum === 1 &&
      isGlobalUnlocked &&
      isLetterIssued &&
      isStage1Completed &&
      !isDeliveryEditUnlocked
    ) {
      setFormError('');
      setPendingEditConfirm(buildEditConfirmPayload(1));
      return;
    }

    setFormError('');
    setActiveFocusStudentKey(null);
    setPendingBatchValidationPopup(null);
    setSelectedDudiStage(stageNum);
  };

  const requestUnlockCurrentStageEdit = () => {
    if (!isCompletedReadOnly) return;
    setFormError('');
    setPendingEditConfirm(buildEditConfirmPayload(activeStageNum));
  };

  const requestUnlockStudentStageEdit = (stu: any, idx: number) => {
    const stuKey = getStudentKey(stu, idx);
    if (!stuKey) return;
    setFormError('');
    setPendingEditConfirm(buildEditConfirmPayload(activeStageNum, stu, stuKey));
  };

  const confirmStageViewReadOnly = () => {
    if (!pendingEditConfirm) {
      setPendingEditConfirm(null);
      return;
    }
    const targetStage = pendingEditConfirm.stageNum;
    const unlockedStuKey = pendingEditConfirm.studentKey;
    setPendingEditConfirm(null);
    setFormError('');
    setSelectedDudiStage(targetStage);
    if (targetStage >= 2 && unlockedStuKey) {
      setActiveFocusStudentKey(unlockedStuKey);
    }
  };

  const confirmStageEditUnlock = () => {
    if (!pendingEditConfirm) {
      setPendingEditConfirm(null);
      return;
    }
    const { stageNum: targetStage, lockKey, studentKey: unlockedStuKey } = pendingEditConfirm;
    if (lockKey) {
      setEditUnlockedKeys((prev) => ({ ...prev, [lockKey]: true }));
    }
    if (targetStage >= 2 && unlockedStuKey) {
      setBatchSelectedKeysByStage((prev) => {
        const curr = prev[targetStage] || [];
        if (curr.includes(unlockedStuKey)) return prev;
        return {
          ...prev,
          [targetStage]: [...curr, unlockedStuKey],
        };
      });
      setActiveFocusStudentKey(unlockedStuKey);
    }
    setPendingEditConfirm(null);
    setFormError('');
    setSelectedDudiStage(targetStage);
  };

  const cancelStageEditConfirm = () => {
    setPendingEditConfirm(null);
  };

  const openStudentFocus = (stuKey: string) => {
    if (!stuKey) return;
    setFormError('');
    setActiveFocusStudentKey(stuKey);
  };

  const openStudentFocusByIndex = (studentIdx: number) => {
    session.selectStudentIndex(studentIdx);
    const targetStu = dudiStudents[studentIdx];
    if (targetStu && activeStageNum >= 2) {
      setActiveFocusStudentKey(getStudentKey(targetStu, studentIdx));
    }
  };

  const closeStudentFocus = () => {
    setActiveFocusStudentKey(null);
  };

  const redirectFromValidationPopup = (stuKey: string) => {
    setPendingBatchValidationPopup(null);
    setFormError('');
    if (!stuKey) return;
    const isEditableTarget = editableBatchStudentsWithKey.some((x) => x.stuKey === stuKey);
    if (isEditableTarget) {
      setBatchSelectedKeysByStage((prev) => {
        const curr = prev[activeStageNum] ?? batchSelectedKeys;
        if (curr.includes(stuKey)) return prev;
        return {
          ...prev,
          [activeStageNum]: [...curr, stuKey],
        };
      });
    }
    setActiveFocusStudentKey(stuKey);
  };

  const dismissBatchValidationPopup = () => {
    setPendingBatchValidationPopup(null);
  };

  // Debounced session draft backup (tab-scoped, clears when tab closes or on logout)
  useEffect(() => {
    if (!session.isPinVerified || !selectedDudi || !selectedPetugasId || session.loadingStudents) {
      return;
    }
    const timer = window.setTimeout(() => {
      const draftKey = buildDraftSessionKey(selectedPetugasId, selectedDudi);
      const completedKeySet = new Set<string>();
      dudiStudents.forEach((stu: any, idx: number) => {
        const sKey = getStudentKey(stu, idx);
        const compList = Array.isArray(stu.completedStages) ? stu.completedStages : [];
        compList.forEach((stNum: number) => completedKeySet.add(`${sKey}::${stNum}`));
      });

      const dirtyDrafts: Record<string, StudentStageDraft> = {};
      Object.entries(draftsByKey).forEach(([k, val]) => {
        if (!completedKeySet.has(k) && hasUnsavedStudentDraftContent(val)) {
          dirtyDrafts[k] = val;
        }
      });

      const dirtyWorkshops: Record<number, WorkshopStageDraft> = {};
      Object.entries(workshopDraftsByStage).forEach(([stStr, wVal]) => {
        if (hasFilledWorkshopData(wVal)) {
          dirtyWorkshops[Number(stStr)] = wVal;
        }
      });

      writePortalSessionJson(draftKey, {
        timestamp: Date.now(),
        draftsByKey: dirtyDrafts,
        workshopDraftsByStage: dirtyWorkshops,
        ...(hasFilledWithdrawalData(withdrawalDraft) ? { withdrawalDraft } : {}),
        batchSelectedKeysByStage,
        deliveryTtdByKey,
        deliveryCatatan,
        deliveryContactConfirmed,
        deliverySelectedKeys,
      } satisfies StoredDudiDraftCache);
    }, 250);

    return () => window.clearTimeout(timer);
  }, [
    session.isPinVerified,
    selectedDudi,
    selectedPetugasId,
    session.loadingStudents,
    dudiStudents,
    draftsByKey,
    workshopDraftsByStage,
    withdrawalDraft,
    batchSelectedKeysByStage,
    deliveryTtdByKey,
    deliveryCatatan,
    deliveryContactConfirmed,
    deliverySelectedKeys,
  ]);

  return {
    isOnline,
    currentStep: session.currentStep,
    setCurrentStep: session.setCurrentStep,
    petugasList: session.petugasList,
    loadingPetugas: session.loadingPetugas,
    petugasLoadError: session.petugasLoadError,
    selectedPetugasId,
    setSelectedPetugasId: session.setSelectedPetugasId,
    selectedPetugasNama: session.selectedPetugasNama,
    setSelectedPetugasNama: session.setSelectedPetugasNama,
    selectedPetugasNip: session.selectedPetugasNip,
    setSelectedPetugasNip: session.setSelectedPetugasNip,
    draftsByKey,
    pinInput: session.pinInput,
    setPinInput: session.setPinInput,
    isPinVerified: session.isPinVerified,
    showComplianceNotice: session.showComplianceNotice,
    verifyingPin: session.verifyingPin,
    pinError: session.pinError,
    setPinError: session.setPinError,
    assignedDudiList: session.assignedDudiList,
    loadingDudi: session.loadingDudi,
    dudiError: session.dudiError,
    selectedDudi,
    setSelectedDudi: session.setSelectedDudi,
    dudiStudents,
    setDudiStudents: session.setDudiStudents,
    loadingStudents: session.loadingStudents,
    studentsError: session.studentsError,
    selectedStudentIndex,
    setSelectedStudentIndex: session.selectStudentIndex,
    savingGradeEdit: submission.savingGradeEdit,
    submitting: submission.submitting,
    formError,
    formErrorTrigger,
    saveReceipt: submission.saveReceipt,
    setFormError,
    dudiPemimpin: session.dudiPemimpin,
    setDudiPemimpin: session.setDudiPemimpin,
    dudiPic: session.dudiPic,
    setDudiPic: session.setDudiPic,
    dudiTelp: session.dudiTelp,
    setDudiTelp: session.setDudiTelp,
    dudiHariMulai: session.dudiHariMulai,
    setDudiHariMulai: session.setDudiHariMulai,
    dudiHariSelesai: session.dudiHariSelesai,
    setDudiHariSelesai: session.setDudiHariSelesai,
    dudiJamMulai: session.dudiJamMulai,
    setDudiJamMulai: session.setDudiJamMulai,
    dudiJamSelesai: session.dudiJamSelesai,
    setDudiJamSelesai: session.setDudiJamSelesai,
    showDudiContactEditor: session.showDudiContactEditor,
    setShowDudiContactEditor: session.setShowDudiContactEditor,
    deliveryTtdByKey,
    deliveryCatatan,
    deliveryContactConfirmed,
    setDeliveryContactConfirmed,
    deliverySelectedKeys,
    updateDeliveryStudentTtd,
    updateDeliveryCatatan,
    toggleDeliveryStudentKey,
    stageControl,
    issuedStages,
    issuedStageDetails: session.issuedStageDetails,
    dudiPopupOpen: session.dudiPopupOpen,
    setDudiPopupOpen: session.setDudiPopupOpen,
    popupPemimpin: session.popupPemimpin,
    setPopupPemimpin: session.setPopupPemimpin,
    popupPic: session.popupPic,
    setPopupPic: session.setPopupPic,
    popupTelp: session.popupTelp,
    setPopupTelp: session.setPopupTelp,
    popupHariMulai: session.popupHariMulai,
    setPopupHariMulai: session.setPopupHariMulai,
    popupHariSelesai: session.popupHariSelesai,
    setPopupHariSelesai: session.setPopupHariSelesai,
    popupJamMulai: session.popupJamMulai,
    setPopupJamMulai: session.setPopupJamMulai,
    popupJamSelesai: session.popupJamSelesai,
    setPopupJamSelesai: session.setPopupJamSelesai,
    popupSpellingConfirmed: session.popupSpellingConfirmed,
    setPopupSpellingConfirmed: session.setPopupSpellingConfirmed,
    popupError: session.popupError,
    setPopupError: session.setPopupError,
    savingPopupContact: session.savingPopupContact,
    activeStudent,
    activeStudentPolicy,
    dudiStagePolicy,
    activeStageNum,
    isStageReadOnly,
    isCompletedReadOnly,
    isStageLetterIssued,
    isStageCompleted,
    pendingEditConfirm,
    pendingBatchValidationPopup,
    activeFocusStudentKey,
    editUnlockedKeys,
    batchSelectedKeys,
    editingGradeByStudent: submission.editingGradeByStudent,
    gradeEditDrafts: submission.gradeEditDrafts,
    requestUnlockCurrentStageEdit,
    requestUnlockStudentStageEdit,
    confirmStageViewReadOnly,
    confirmStageEditUnlock,
    cancelStageEditConfirm,
    openStudentFocus,
    openStudentFocusByIndex,
    closeStudentFocus,
    redirectFromValidationPopup,
    proceedSavePartialFromPopup: submission.proceedSavePartialFromPopup,
    dismissBatchValidationPopup,
    activeDraft,
    activeWorkshopDraft,
    withdrawalDraft,
    alreadyHasGrade: submission.alreadyHasGrade,
    isEditingGrade: submission.isEditingGrade,
    canInputGradeThisStage: submission.canInputGradeThisStage,
    showGradeInputs: submission.showGradeInputs,
    canCopyWorkshopFromPrevStage,
    activeGradeEditDraft: submission.activeGradeEditDraft,
    rataRataEditNilai: submission.rataRataEditNilai,
    predikatEditNilai: submission.predikatEditNilai,
    rataRataNilai: submission.rataRataNilai,
    predikatNilai: submission.predikatNilai,
    loadPetugasList: session.loadPetugasList,
    handleVerifyPin: session.handleVerifyPin,
    handleSelectDudi: session.handleSelectDudi,
    backToDudiList: session.backToDudiList,
    handleSaveDudiPopup: session.handleSaveDudiPopup,
    updateActiveDraft,
    updateStudentDraftFor,
    updateActiveWorkshopDraft,
    updateWithdrawalDraft,
    copyWorkshopFromPrevStage,
    markAllBengkelBaik,
    applyStandardStudentChecklist,
    applyStandardStudentChecklistFor,
    toggleBatchStudentKey,
    selectAllPendingBatchStudents,
    clearBatchStudentSelection,
    applyBatchStandardDefaults,
    setStudentStage,
    startEditGrade: submission.startEditGrade,
    startEditGradeFor: submission.startEditGradeFor,
    cancelEditGrade: submission.cancelEditGrade,
    cancelEditGradeFor: submission.cancelEditGradeFor,
    updateGradeEditDraft: submission.updateGradeEditDraft,
    updateGradeEditDraftFor: submission.updateGradeEditDraftFor,
    handleSaveEditedGrades: submission.handleSaveEditedGrades,
    handleSaveEditedGradesFor: submission.handleSaveEditedGradesFor,
    handleSaveSupervision: submission.handleSaveSupervision,
    handleContinueAfterSave: submission.handleContinueAfterSave,
    handleAcknowledgeComplianceNotice: session.handleAcknowledgeComplianceNotice,
    handlePetugasLogout: session.handlePetugasLogout,
  };
}
