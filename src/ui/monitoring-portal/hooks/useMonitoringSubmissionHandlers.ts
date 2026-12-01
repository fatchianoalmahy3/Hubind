import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { useMemo, useState } from 'react';
import { PublicPortalClient } from '../../../core/PublicPortalClient';
import type { MonitoringStageControl } from '../../../core/types/schema';
import { getTodayWibIsoDate } from '../../../core/utils/dateHelpers';
import {
  calculateEqualWeightedAverage,
  EMPTY_KONDISI_BENGKEL,
  formatRangePair,
  getPredikatFromScore,
  getStageValueByNumber,
  pickRecommendedStageForControl,
  resolveMonitoringStagePolicy,
  type ResolvedMonitoringStagePolicy,
} from '../../../core/utils/monitoringHelpers';
import type {
  IncompleteBatchStudentItem,
  PendingBatchValidationPopup,
} from '../BatchValidationPopupModal';
import {
  DEFAULT_DRAFT,
  getStudentKey,
  isDudiContactIncomplete,
  type GradeScoresDraft,
  type MonitoringSaveReceipt,
  type StudentStageDraft,
  type WithdrawalSharedDraft,
  type WorkshopStageDraft,
} from '../types';

export interface UseMonitoringSubmissionHandlersParams {
  isOnline: boolean;
  selectedDudi: any;
  setSelectedDudi: Dispatch<SetStateAction<any>>;
  setAssignedDudiList: Dispatch<SetStateAction<any[]>>;
  selectedPetugasId: string;
  selectedPetugasNama: string;
  dudiStudents: any[];
  setDudiStudents: Dispatch<SetStateAction<any[]>>;
  selectedStudentIndex: number;
  setSelectedStudentIndexRaw: Dispatch<SetStateAction<number>>;
  activeStudent: any;
  activeStudentKey: string;
  activeStudentPolicy: ResolvedMonitoringStagePolicy;
  dudiStagePolicy: ResolvedMonitoringStagePolicy;
  activeStageNum: number;
  isStageGlobalUnlocked: boolean;
  isStageLetterIssued: boolean;
  stageControl: MonitoringStageControl;
  issuedStages: number[];
  draftsByKey: Record<string, StudentStageDraft>;
  activeDraft: StudentStageDraft;
  activeWorkshopDraft: WorkshopStageDraft;
  withdrawalDraft: WithdrawalSharedDraft;
  editableBatchStudentsWithKey: Array<{ stu: any; idx: number; stuKey: string }>;
  batchSelectedKeys: string[];
  setBatchSelectedKeysByStage: Dispatch<SetStateAction<Record<number, string[]>>>;
  setSelectedDudiStage: Dispatch<SetStateAction<number | null>>;
  setEditUnlockedKeys: Dispatch<SetStateAction<Record<string, boolean>>>;
  setActiveFocusStudentKey: Dispatch<SetStateAction<string | null>>;
  setPendingBatchValidationPopup: Dispatch<SetStateAction<PendingBatchValidationPopup | null>>;
  isStudentEditableAtStage: (stu: any, stuKey: string, stageNum: number) => boolean;
  getStageEditLockKey: (stageNum: number, stuKey: string) => string;
  activeDudiKeyRef: MutableRefObject<string>;
  dudiPemimpin: string;
  dudiPic: string;
  dudiTelp: string;
  dudiHariMulai: string;
  dudiHariSelesai: string;
  dudiJamMulai: string;
  dudiJamSelesai: string;
  showDudiContactEditor: boolean;
  setShowDudiContactEditor: Dispatch<SetStateAction<boolean>>;
  deliveryTtdByKey: Record<string, string>;
  deliveryCatatan: string;
  deliveryContactConfirmed: boolean;
  deliverySelectedKeys: string[];
  openIncompleteDudiContactPopup: () => void;
  setFormError: Dispatch<SetStateAction<string>>;
  reportValidationError: (msg: string) => void;
  onSuccess?: () => void;
}

export function useMonitoringSubmissionHandlers(params: UseMonitoringSubmissionHandlersParams) {
  const {
    isOnline,
    selectedDudi,
    setSelectedDudi,
    setAssignedDudiList,
    selectedPetugasId,
    selectedPetugasNama,
    dudiStudents,
    setDudiStudents,
    selectedStudentIndex,
    setSelectedStudentIndexRaw,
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
    dudiPemimpin,
    dudiPic,
    dudiTelp,
    dudiHariMulai,
    dudiHariSelesai,
    dudiJamMulai,
    dudiJamSelesai,
    showDudiContactEditor,
    setShowDudiContactEditor,
    deliveryTtdByKey,
    deliveryCatatan,
    deliveryContactConfirmed,
    deliverySelectedKeys,
    openIncompleteDudiContactPopup,
    setFormError,
    reportValidationError,
    onSuccess,
  } = params;

  const [editingGradeByStudent, setEditingGradeByStudent] = useState<Record<string, boolean>>({});
  const [gradeEditDrafts, setGradeEditDrafts] = useState<Record<string, GradeScoresDraft>>({});
  const [savingGradeEdit, setSavingGradeEdit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saveReceipt, setSaveReceipt] = useState<MonitoringSaveReceipt | null>(null);

  const alreadyHasGrade = Boolean(activeStudent?.hasSubmittedGrades);
  const isEditingGrade = Boolean(activeStudentKey && editingGradeByStudent[activeStudentKey]);
  const canInputGradeThisStage = !alreadyHasGrade && activeStageNum >= activeStudentPolicy.gradeStage;
  const showGradeInputs = canInputGradeThisStage && activeDraft.nilaiPklMuncul === true;

  const activeGradeEditDraft: GradeScoresDraft = (activeStudentKey &&
    gradeEditDrafts[activeStudentKey]) || {
    nilaiK3lh: Number(activeStudent?.submittedGradeSummary?.k3lh ?? 0) || 0,
    nilaiSoftskill: Number(activeStudent?.submittedGradeSummary?.softskill ?? 0) || 0,
    nilaiKompetensiTeknis: Number(activeStudent?.submittedGradeSummary?.teknis ?? 0) || 0,
    nilaiAlurBisnis: Number(activeStudent?.submittedGradeSummary?.alurBisnis ?? 0) || 0,
  };

  const rataRataEditNilai = useMemo(() => {
    return calculateEqualWeightedAverage(
      activeGradeEditDraft.nilaiK3lh,
      activeGradeEditDraft.nilaiSoftskill,
      activeGradeEditDraft.nilaiKompetensiTeknis,
      activeGradeEditDraft.nilaiAlurBisnis
    );
  }, [
    activeGradeEditDraft.nilaiK3lh,
    activeGradeEditDraft.nilaiSoftskill,
    activeGradeEditDraft.nilaiKompetensiTeknis,
    activeGradeEditDraft.nilaiAlurBisnis,
  ]);

  const predikatEditNilai = useMemo(
    () => getPredikatFromScore(rataRataEditNilai),
    [rataRataEditNilai]
  );

  const rataRataNilai = useMemo(() => {
    return calculateEqualWeightedAverage(
      activeDraft.nilaiK3lh,
      activeDraft.nilaiSoftskill,
      activeDraft.nilaiKompetensiTeknis,
      activeDraft.nilaiAlurBisnis
    );
  }, [
    activeDraft.nilaiK3lh,
    activeDraft.nilaiSoftskill,
    activeDraft.nilaiKompetensiTeknis,
    activeDraft.nilaiAlurBisnis,
  ]);

  const predikatNilai = useMemo(() => getPredikatFromScore(rataRataNilai), [rataRataNilai]);

  const startEditGradeFor = (stu: any, stuKey: string) => {
    if (!stu || !stuKey || !isStudentEditableAtStage(stu, stuKey, activeStageNum)) return;
    const g = stu.submittedGradeSummary;
    const fallbackAvg = Number(g?.rataRata ?? 0) || 0;
    setGradeEditDrafts((prev) => ({
      ...prev,
      [stuKey]: {
        nilaiK3lh: Number(g?.k3lh ?? fallbackAvg) || 0,
        nilaiSoftskill: Number(g?.softskill ?? fallbackAvg) || 0,
        nilaiKompetensiTeknis: Number(g?.teknis ?? fallbackAvg) || 0,
        nilaiAlurBisnis: Number(g?.alurBisnis ?? fallbackAvg) || 0,
      },
    }));
    setEditingGradeByStudent((prev) => ({ ...prev, [stuKey]: true }));
    setFormError('');
  };

  const startEditGrade = () => {
    if (activeStudent && activeStudentKey) {
      startEditGradeFor(activeStudent, activeStudentKey);
    }
  };

  const cancelEditGradeFor = (stuKey: string) => {
    if (!stuKey) return;
    setEditingGradeByStudent((prev) => ({ ...prev, [stuKey]: false }));
    setFormError('');
  };

  const cancelEditGrade = () => {
    cancelEditGradeFor(activeStudentKey);
  };

  const updateGradeEditDraftFor = (
    stuKey: string,
    base: GradeScoresDraft,
    patch: Partial<GradeScoresDraft>
  ) => {
    if (!stuKey) return;
    setFormError('');
    setGradeEditDrafts((prev) => ({
      ...prev,
      [stuKey]: {
        ...(prev[stuKey] || base),
        ...patch,
      },
    }));
  };

  const updateGradeEditDraft = (patch: Partial<GradeScoresDraft>) => {
    updateGradeEditDraftFor(activeStudentKey, activeGradeEditDraft, patch);
  };

  const handleSaveEditedGradesFor = async (stu: any, idx: number, stuKey: string) => {
    if (!stu || !stuKey || !selectedDudi || !isStudentEditableAtStage(stu, stuKey, activeStageNum)) {
      return;
    }
    const g = stu.submittedGradeSummary;
    const draftScores = gradeEditDrafts[stuKey] || {
      nilaiK3lh: Number(g?.k3lh ?? 0) || 0,
      nilaiSoftskill: Number(g?.softskill ?? 0) || 0,
      nilaiKompetensiTeknis: Number(g?.teknis ?? 0) || 0,
      nilaiAlurBisnis: Number(g?.alurBisnis ?? 0) || 0,
    };
    const scores = [
      draftScores.nilaiK3lh,
      draftScores.nilaiSoftskill,
      draftScores.nilaiKompetensiTeknis,
      draftScores.nilaiAlurBisnis,
    ];
    if (scores.some((s) => !Number.isFinite(s) || s < 1 || s > 100)) {
      reportValidationError(
        `Keempat kategori nilai PKL (${stu.nama}) wajib diisi antara 1 – 100.`
      );
      return;
    }
    if (!isOnline) {
      reportValidationError(
        'Koneksi internet terputus. Data nilai belum tersimpan di server. Hubungkan internet lalu kirim ulang.'
      );
      return;
    }
    setSavingGradeEdit(true);
    setFormError('');
    try {
      const stageLabel = getStageValueByNumber(activeStageNum);
      const res = await PublicPortalClient.updateMonitoringGrades({
        monitoring_id: stu.submittedGradeSummary?.monitoringId,
        id_penempatan: stu.idPenempatan || stu.id,
        nis: stu.nis,
        nama_siswa: stu.nama,
        kelas: stu.kelas || '-',
        jurusan: stu.jurusan || '',
        dudi_id: selectedDudi.id || '',
        nama_dudi: selectedDudi.nama,
        alamat_dudi: selectedDudi.alamat || '',
        guru_id: selectedPetugasId || '',
        guru_pembimbing: selectedPetugasNama,
        tahap_monitoring: stu.submittedGradeSummary?.tahapDiinput || stageLabel,
        tanggal: getTodayWibIsoDate(),
        nilai_k3lh: draftScores.nilaiK3lh,
        nilai_softskill: draftScores.nilaiSoftskill,
        nilai_kompetensi_teknis: draftScores.nilaiKompetensiTeknis,
        nilai_alur_bisnis: draftScores.nilaiAlurBisnis,
      });

      if (res.success) {
        setDudiStudents((prev) =>
          prev.map((s, sIdx) =>
            sIdx === idx
              ? {
                  ...s,
                  hasSubmittedGrades: true,
                  submittedGradeSummary: res.gradeSummary,
                }
              : s
          )
        );
        setEditingGradeByStudent((prev) => ({ ...prev, [stuKey]: false }));
        if (onSuccess) onSuccess();
      } else {
        reportValidationError(res.message || 'Gagal menyimpan perubahan nilai ke Cloud Server.');
      }
    } catch (e: any) {
      reportValidationError(e?.message || 'Gagal memperbarui nilai ke Cloud Server.');
    } finally {
      setSavingGradeEdit(false);
    }
  };

  const handleSaveEditedGrades = async () => {
    if (activeStudent && activeStudentKey) {
      await handleSaveEditedGradesFor(activeStudent, selectedStudentIndex, activeStudentKey);
    }
  };

  const handleSaveDeliveryValidation = async () => {
    if (!selectedDudi) return;
    setFormError('');

    if (!isStageGlobalUnlocked) {
      reportValidationError(
        stageControl.lockedReason
          ? `Tahap 1 sedang dikunci oleh SuperAdmin (${stageControl.lockedReason}).`
          : 'Tahap 1 sedang dikunci oleh SuperAdmin dan hanya dapat dilihat (Read-Only).'
      );
      return;
    }

    if (!isStageLetterIssued) {
      reportValidationError(
        `Surat ${getStageValueByNumber(1)} untuk DUDI "${selectedDudi?.nama || 'ini'}" belum diterbitkan Admin Hubin di Pusat Dokumen.`
      );
      return;
    }

    const cleanPemimpin = dudiPemimpin.trim();
    const cleanPic = dudiPic.trim();
    const cleanTelp = dudiTelp.trim();
    if (
      !cleanPemimpin ||
      cleanPemimpin === '-' ||
      !cleanPic ||
      cleanPic === '-' ||
      cleanTelp.replace(/\D/g, '').length < 7
    ) {
      reportValidationError(
        'Nama Pemimpin DUDI, Nama PIC / Pembimbing DUDI, dan No. Telp / WhatsApp DUDI (min. 7 digit) wajib dilengkapi.'
      );
      return;
    }

    if (!dudiHariMulai || !dudiHariSelesai || !dudiJamMulai || !dudiJamSelesai) {
      reportValidationError(
        'Jadwal Hari Kerja dan Jam Kerja DUDI (Rentang) wajib dilengkapi saat Pengantaran.'
      );
      return;
    }

    if (!deliveryContactConfirmed) {
      reportValidationError(
        'Harap centang konfirmasi bahwa data Petugas DUDI & Jadwal Kerja di atas sudah benar.'
      );
      return;
    }

    const selectedStudentsWithKey = dudiStudents
      .map((stu, idx) => ({ stu, key: getStudentKey(stu, idx) }))
      .filter(({ key }) => deliverySelectedKeys.includes(key));

    if (selectedStudentsWithKey.length === 0) {
      reportValidationError('Pilih minimal 1 siswa yang diantar pada DUDI ini.');
      return;
    }

    const requireStudentSignature = stageControl.requireStudentSignature === false;
    if (requireStudentSignature) {
      const missingTtdStudent = selectedStudentsWithKey.find(
        ({ key }) => !deliveryTtdByKey[key] || !deliveryTtdByKey[key].startsWith('svgpath:')
      );
      if (missingTtdStudent) {
        reportValidationError(
          `Tanda Tangan Siswa (${missingTtdStudent.stu.nama}) wajib diisi sebagai bukti pengantaran.`
        );
        return;
      }
    }

    if (!isOnline) {
      reportValidationError(
        'Koneksi internet terputus. Data pengantaran belum tersimpan di server. Hubungkan internet lalu kirim ulang.'
      );
      return;
    }

    const hariKerjaStr = formatRangePair(dudiHariMulai, dudiHariSelesai);
    const jamKerjaStr = formatRangePair(dudiJamMulai, dudiJamSelesai);
    const stageLabel = getStageValueByNumber(1);
    const todayWib = getTodayWibIsoDate();

    setSubmitting(true);
    try {
      const res = await PublicPortalClient.submitDeliveryValidation({
        dudi_id: selectedDudi.id || '',
        nama_dudi: selectedDudi.nama,
        alamat_dudi: selectedDudi.alamat || '',
        guru_id: selectedPetugasId || '',
        guru_pembimbing: selectedPetugasNama,
        tanggal: todayWib,
        nama_pemimpin: cleanPemimpin,
        nama_pic: cleanPic,
        no_telp_dudi: cleanTelp,
        hari_kerja: hariKerjaStr,
        jam_kerja: jamKerjaStr,
        spelling_confirmed: true,
        catatan_pengantaran: deliveryCatatan.trim(),
        students: selectedStudentsWithKey.map(({ stu, key }) => ({
          id_penempatan: stu.idPenempatan || stu.id,
          nis: stu.nis,
          nama_siswa: stu.nama,
          kelas: stu.kelas || '-',
          jurusan: stu.jurusan || '',
          ttd_siswa: deliveryTtdByKey[key] || '',
        })),
      });

      if (res.success && res.verifiedInSpreadsheet !== false) {
        const updatedContact = {
          namaPemimpin: res.dudiContact?.namaPemimpin || cleanPemimpin,
          pic: res.dudiContact?.pic || cleanPic,
          kontak: res.dudiContact?.kontak || cleanTelp,
          hariKerja: res.dudiContact?.hariKerja || hariKerjaStr,
          jamKerja: res.dudiContact?.jamKerja || jamKerjaStr,
        };
        setSelectedDudi((prev: any) => (prev ? { ...prev, ...updatedContact } : prev));
        setAssignedDudiList((prev) =>
          prev.map((d) =>
            d.nama === selectedDudi.nama || (d.id && d.id === selectedDudi.id)
              ? { ...d, ...updatedContact }
              : d
          )
        );
        setShowDudiContactEditor(false);

        const deliveredKeySet = new Set(selectedStudentsWithKey.map((x) => x.key));
        const resultByNis = new Map((res.results || []).map((r) => [r.nis, r]));

        setDudiStudents((prev) =>
          prev.map((stu, idx) => {
            const key = getStudentKey(stu, idx);
            if (!deliveredKeySet.has(key)) return stu;
            const prevCompleted: number[] = Array.isArray(stu.completedStages)
              ? stu.completedStages
              : [];
            const nextCompleted = Array.from(new Set([...prevCompleted, 1])).sort((a, b) => a - b);
            const matchedRes = resultByNis.get(stu.nis);
            const savedMonId =
              matchedRes?.idMonitoring ||
              stu.stageLogs?.[1]?.monitoringId ||
              `MON-${Date.now()}-${idx}`;
            const savedStuTtd = deliveryTtdByKey[key] || matchedRes?.ttdSiswa || '';
            const nextStageLogs = {
              ...(stu.stageLogs || {}),
              [1]: {
                monitoringId: savedMonId,
                stageNum: 1,
                tahap: stageLabel,
                sakit: 0,
                izin: 0,
                alpha: 0,
                bukuLaporan: '',
                aktivitasDp: '',
                aktivitasMt: '',
                aktivitasKrt: '',
                kompetensiList: [],
                kondisiBengkel: { ...EMPTY_KONDISI_BENGKEL },
                ttdSiswa: savedStuTtd,
                catatan: deliveryCatatan.trim(),
                tanggal: todayWib,
                status: 'Terlaksana',
              },
            };
            const nextRec = pickRecommendedStageForControl(
              nextCompleted,
              stageControl,
              issuedStages,
              nextStageLogs,
              stu.jurusan
            );

            return {
              ...stu,
              completedStages: nextCompleted,
              recommendedStage: nextRec,
              stageLogs: nextStageLogs,
            };
          })
        );

        if (activeDudiKeyRef.current) {
          const deliveryLockKey = `delivery::${activeDudiKeyRef.current}`;
          setEditUnlockedKeys((prev) => {
            if (!prev[deliveryLockKey]) return prev;
            const next = { ...prev };
            delete next[deliveryLockKey];
            return next;
          });
        }

        if (onSuccess) onSuccess();

        const firstRes = res.results?.[0];
        const firstStudentPolicy =
          dudiStudents[0]?.stagePolicy ||
          resolveMonitoringStagePolicy(stageControl, dudiStudents[0]?.jurusan);
        const nextStageAfterDelivery = firstStudentPolicy.enabledStages.find((n: number) => n > 1) ?? 2;
        const canContinueNextStage =
          firstStudentPolicy.unlockedStages.includes(nextStageAfterDelivery) &&
          (stageControl.requireIssuedLetter === false || issuedStages.includes(nextStageAfterDelivery));

        setSaveReceipt({
          idMonitoring: firstRes?.idMonitoring || `MON-${Date.now()}`,
          studentName:
            selectedStudentsWithKey.length === 1
              ? selectedStudentsWithKey[0].stu.nama
              : `${selectedStudentsWithKey.length} Siswa (${selectedDudi.nama})`,
          studentNis: selectedStudentsWithKey[0]?.stu?.nis || '-',
          dudiName: selectedDudi.nama,
          stageNum: 1,
          stageLabel,
          sakit: 0,
          izin: 0,
          alpha: 0,
          bukuLaporan: '',
          ttdSigned: requireStudentSignature,
          isDeliveryBatch: true,
          deliveredStudents: selectedStudentsWithKey.map(({ stu }) => ({
            nama: stu.nama,
            nis: stu.nis,
          })),
          dudiPemimpin: updatedContact.namaPemimpin,
          dudiPic: updatedContact.pic,
          dudiKontak: updatedContact.kontak,
          verifiedInSpreadsheet: true,
          sheetRowNumber: res.sheetRowNumber,
          savedAt: res.savedAt || new Date().toISOString(),
          nextStudentIndex: canContinueNextStage ? 0 : undefined,
          nextStudentName: canContinueNextStage
            ? `Lanjut ke ${getStageValueByNumber(nextStageAfterDelivery)}`
            : undefined,
        });
      } else {
        reportValidationError(res.message || 'Gagal menyimpan validasi pengantaran ke Cloud Server.');
      }
    } catch (e: any) {
      reportValidationError(e?.message || 'Periksa koneksi internet dan layanan Cloud Server.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveBatchSupervision = async (options?: { allowPartialUnchecked?: boolean }) => {
    if (!selectedDudi) return;
    setFormError('');

    if (!isStageGlobalUnlocked) {
      reportValidationError(
        stageControl.lockedReason
          ? `Tahap ${activeStageNum} sedang dikunci oleh SuperAdmin (${stageControl.lockedReason}).`
          : `Tahap ${activeStageNum} sedang dikunci oleh SuperAdmin dan hanya dapat dilihat (Read-Only).`
      );
      return;
    }

    if (!isStageLetterIssued) {
      reportValidationError(
        `Surat ${getStageValueByNumber(activeStageNum)} untuk DUDI "${selectedDudi?.nama || 'ini'}" belum diterbitkan Admin Hubin di Pusat Dokumen.`
      );
      return;
    }

    if (isDudiContactIncomplete(dudiPemimpin, dudiPic, dudiTelp)) {
      openIncompleteDudiContactPopup();
      return;
    }

    const isWithdrawalStage = activeStageNum === 8;
    let filledKompetensi: string[] = [];

    // Validate Blok 1 (1x Per DUDI)
    if (isWithdrawalStage) {
      if (!withdrawalDraft.serahTerimaConfirmed) {
        reportValidationError(
          'Harap centang konfirmasi serah terima & penarikan siswa dengan pihak DUDI.'
        );
        return;
      }
      if (!withdrawalDraft.rekomendasiKemitraan) {
        reportValidationError(
          'Harap pilih status Rekomendasi Kemitraan DUDI untuk angkatan berikutnya.'
        );
        return;
      }
    } else {
      filledKompetensi = activeWorkshopDraft.kompetensiList
        .map((k) => k.trim())
        .filter(Boolean);
      if (filledKompetensi.length < 2) {
        reportValidationError(
          'Harap isikan minimal 2 baris Kompetensi yang didapat pada bagian Bengkel DUDI.'
        );
        return;
      }

      const kb = activeWorkshopDraft.kondisiBengkel;
      if (!kb.volumePekerjaan || !kb.relevansiPekerjaan || !kb.kenyamanan || !kb.kelayakan) {
        reportValidationError(
          'Harap lengkapi seluruh pilihan Kondisi & Kelayakan Bengkel terlebih dahulu.'
        );
        return;
      }
    }

    const stageLabel = getStageValueByNumber(activeStageNum);
    const requireStudentSignature = stageControl.requireStudentSignature === false;

    const getMissingLabels = (stu: any, stuKey: string): string[] => {
      const stuDraft: StudentStageDraft =
        draftsByKey[`${stuKey}::${activeStageNum}`] || DEFAULT_DRAFT;
      const stuPol: ResolvedMonitoringStagePolicy =
        stu.stagePolicy || resolveMonitoringStagePolicy(stageControl, stu.jurusan);
      const missing: string[] = [];

      if (
        requireStudentSignature &&
        (!stuDraft.ttdSiswa || !stuDraft.ttdSiswa.startsWith('svgpath:'))
      ) {
        missing.push('Tanda Tangan Siswa');
      }

      if (isWithdrawalStage) {
        if (!stuDraft.jurnalStatus || !stuDraft.sertifikatStatus) {
          missing.push('Kelengkapan Berkas Akhir');
        }
        if (!stu.hasSubmittedGrades) {
          const scores = [
            stuDraft.nilaiK3lh,
            stuDraft.nilaiSoftskill,
            stuDraft.nilaiKompetensiTeknis,
            stuDraft.nilaiAlurBisnis,
          ];
          if (scores.some((s) => !Number.isFinite(s) || s < 1 || s > 100)) {
            missing.push('Nilai Final PKL (1–100)');
          }
        }
        return missing;
      }

      if (!stuDraft.bukuLaporan) {
        missing.push('Buku Laporan');
      }
      if (!stuDraft.aktivitasDp || !stuDraft.aktivitasMt || !stuDraft.aktivitasKrt) {
        missing.push('Aktivitas & Sikap');
      }
      const stuHasGrade = Boolean(stu.hasSubmittedGrades);
      const stuCanGrade = !stuHasGrade && activeStageNum >= stuPol.gradeStage;
      if (
        activeStageNum === stuPol.gradeStage &&
        !stuHasGrade &&
        stuDraft.nilaiPklMuncul === null
      ) {
        missing.push('Status Nilai PKL');
      } else if (stuCanGrade && stuDraft.nilaiPklMuncul === true) {
        const scores = [
          stuDraft.nilaiK3lh,
          stuDraft.nilaiSoftskill,
          stuDraft.nilaiKompetensiTeknis,
          stuDraft.nilaiAlurBisnis,
        ];
        if (scores.some((s) => !Number.isFinite(s) || s < 1 || s > 100)) {
          missing.push('Nilai PKL (1–100)');
        }
      }
      return missing;
    };

    const selectedBatchItems = editableBatchStudentsWithKey.filter(({ stuKey }) =>
      batchSelectedKeys.includes(stuKey)
    );
    const incompleteCheckedItems: IncompleteBatchStudentItem[] = [];
    let readyCheckedCount = 0;

    for (const { stu, stuKey } of selectedBatchItems) {
      const missingLabels = getMissingLabels(stu, stuKey);
      if (missingLabels.length > 0) {
        incompleteCheckedItems.push({
          stuKey,
          nama: stu.nama,
          nis: stu.nis,
          kelas: stu.kelas || '-',
          missingLabels,
          isUncheckedPending: false,
        });
      } else {
        readyCheckedCount++;
      }
    }

    const uncheckedPendingItems: IncompleteBatchStudentItem[] = [];
    for (const { stu, stuKey } of editableBatchStudentsWithKey) {
      if (batchSelectedKeys.includes(stuKey)) continue;
      const comp: number[] = Array.isArray(stu.completedStages) ? stu.completedStages : [];
      if (comp.includes(activeStageNum)) continue;
      const missingLabels = getMissingLabels(stu, stuKey);
      uncheckedPendingItems.push({
        stuKey,
        nama: stu.nama,
        nis: stu.nis,
        kelas: stu.kelas || '-',
        missingLabels: missingLabels.length > 0 ? missingLabels : ['Belum dipilih & diisi'],
        isUncheckedPending: true,
      });
    }

    if (incompleteCheckedItems.length > 0) {
      setPendingBatchValidationPopup({
        stageNum: activeStageNum,
        stageLabel,
        hasIncompleteChecked: true,
        items: [...incompleteCheckedItems, ...uncheckedPendingItems],
        readyCount: readyCheckedCount,
      });
      return;
    }

    if (selectedBatchItems.length === 0) {
      if (uncheckedPendingItems.length > 0) {
        setPendingBatchValidationPopup({
          stageNum: activeStageNum,
          stageLabel,
          hasIncompleteChecked: false,
          items: uncheckedPendingItems,
          readyCount: 0,
        });
        return;
      }
      reportValidationError('Pilih minimal 1 siswa yang akan disimpan untuk tahap monitoring ini.');
      return;
    }

    if (!options?.allowPartialUnchecked && uncheckedPendingItems.length > 0) {
      setPendingBatchValidationPopup({
        stageNum: activeStageNum,
        stageLabel,
        hasIncompleteChecked: false,
        items: uncheckedPendingItems,
        readyCount: readyCheckedCount,
      });
      return;
    }

    if (!isOnline) {
      reportValidationError(
        'Koneksi internet terputus. Data monitoring belum tersimpan di server. Hubungkan internet lalu tekan Simpan lagi.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const shouldSendDudiContact = showDudiContactEditor;
      const hariKerjaStr = formatRangePair(dudiHariMulai, dudiHariSelesai);
      const jamKerjaStr = formatRangePair(dudiJamMulai, dudiJamSelesai);
      const todayWib = getTodayWibIsoDate();

      const studentPayloads = selectedBatchItems.map(({ stu, stuKey }) => {
        const stuDraft: StudentStageDraft =
          draftsByKey[`${stuKey}::${activeStageNum}`] || DEFAULT_DRAFT;
        const stuPol: ResolvedMonitoringStagePolicy =
          stu.stagePolicy || resolveMonitoringStagePolicy(stageControl, stu.jurusan);
        const shouldSubmitGrades = isWithdrawalStage
          ? !stu.hasSubmittedGrades
          : !stu.hasSubmittedGrades &&
            activeStageNum >= stuPol.gradeStage &&
            stuDraft.nilaiPklMuncul === true;
        const avg = shouldSubmitGrades
          ? calculateEqualWeightedAverage(
              stuDraft.nilaiK3lh,
              stuDraft.nilaiSoftskill,
              stuDraft.nilaiKompetensiTeknis,
              stuDraft.nilaiAlurBisnis
            )
          : 0;
        const existingStageLog = stu.stageLogs?.[activeStageNum];

        return {
          existing_monitoring_id: existingStageLog?.monitoringId,
          id_penempatan: stu.idPenempatan || stu.id,
          nis: stu.nis,
          nama_siswa: stu.nama,
          kelas: stu.kelas || '-',
          jurusan: stu.jurusan || '',
          sakit: isWithdrawalStage ? 0 : stuDraft.sakit,
          izin: isWithdrawalStage ? 0 : stuDraft.izin,
          alpha: isWithdrawalStage ? 0 : stuDraft.alpha,
          buku_laporan: isWithdrawalStage ? '' : stuDraft.bukuLaporan,
          aktivitas_dp: isWithdrawalStage ? '' : stuDraft.aktivitasDp,
          aktivitas_mt: isWithdrawalStage ? '' : stuDraft.aktivitasMt,
          aktivitas_krt: isWithdrawalStage ? '' : stuDraft.aktivitasKrt,
          ...(isWithdrawalStage
            ? {
                jurnal_status: stuDraft.jurnalStatus,
                sertifikat_status: stuDraft.sertifikatStatus,
              }
            : {}),
          ttd_siswa: stuDraft.ttdSiswa,
          nilai_pkl_muncul: shouldSubmitGrades,
          nilai_k3lh: shouldSubmitGrades ? stuDraft.nilaiK3lh : undefined,
          nilai_softskill: shouldSubmitGrades ? stuDraft.nilaiSoftskill : undefined,
          nilai_kompetensi_teknis: shouldSubmitGrades ? stuDraft.nilaiKompetensiTeknis : undefined,
          nilai_alur_bisnis: shouldSubmitGrades ? stuDraft.nilaiAlurBisnis : undefined,
          nilai_rata_rata: shouldSubmitGrades ? avg : undefined,
          predikat: shouldSubmitGrades ? getPredikatFromScore(avg) : undefined,
          catatan_perkembangan: stuDraft.catatanPerkembangan,
        };
      });

      const res = await PublicPortalClient.submitMonitoringBatch({
        dudi_id: selectedDudi.id || '',
        nama_dudi: selectedDudi.nama,
        alamat_dudi: selectedDudi.alamat || '',
        guru_id: selectedPetugasId || '',
        guru_pembimbing: selectedPetugasNama,
        tahap_monitoring: stageLabel,
        tanggal: todayWib,
        kompetensi_siswa: isWithdrawalStage ? [] : filledKompetensi,
        kondisi_bengkel: isWithdrawalStage
          ? { ...EMPTY_KONDISI_BENGKEL }
          : activeWorkshopDraft.kondisiBengkel,
        ...(isWithdrawalStage
          ? {
              penarikan_confirmed: withdrawalDraft.serahTerimaConfirmed,
              rekomendasi_kemitraan: withdrawalDraft.rekomendasiKemitraan,
            }
          : {}),
        ...(shouldSendDudiContact
          ? {
              dudi_contact_submitted: true,
              nama_pemimpin: dudiPemimpin.trim(),
              nama_pic: dudiPic.trim(),
              no_telp_dudi: dudiTelp.trim(),
              ...(hariKerjaStr ? { hari_kerja: hariKerjaStr } : {}),
              ...(jamKerjaStr ? { jam_kerja: jamKerjaStr } : {}),
            }
          : {}),
        students: studentPayloads,
      });

      if (res.success && res.verifiedInSpreadsheet !== false) {
        if (res.dudiContact) {
          const updatedContact = {
            namaPemimpin: res.dudiContact.namaPemimpin || dudiPemimpin.trim(),
            pic: res.dudiContact.pic || dudiPic.trim() || '-',
            kontak: res.dudiContact.kontak || dudiTelp.trim() || '-',
            ...(res.dudiContact.hariKerja || hariKerjaStr
              ? { hariKerja: res.dudiContact.hariKerja || hariKerjaStr }
              : {}),
            ...(res.dudiContact.jamKerja || jamKerjaStr
              ? { jamKerja: res.dudiContact.jamKerja || jamKerjaStr }
              : {}),
          };
          setSelectedDudi((prev: any) => (prev ? { ...prev, ...updatedContact } : prev));
          setAssignedDudiList((prev) =>
            prev.map((d) =>
              d.nama === selectedDudi.nama || (d.id && d.id === selectedDudi.id)
                ? { ...d, ...updatedContact }
                : d
            )
          );
          setShowDudiContactEditor(false);
        }

        const savedKeySet = new Set(selectedBatchItems.map((x) => x.stuKey));
        const resByNis = new Map((res.results || []).map((r) => [r.nis, r]));
        const lockKeysToClear: string[] = [];

        setDudiStudents((prev) =>
          prev.map((stu, idx) => {
            const stuKey = getStudentKey(stu, idx);
            if (!savedKeySet.has(stuKey)) return stu;
            const stuDraft: StudentStageDraft =
              draftsByKey[`${stuKey}::${activeStageNum}`] || DEFAULT_DRAFT;
            const matchedRes = resByNis.get(stu.nis);
            const savedMonId =
              matchedRes?.idMonitoring ||
              stu.stageLogs?.[activeStageNum]?.monitoringId ||
              `MON-${Date.now()}-${idx}`;

            const lockK = getStageEditLockKey(activeStageNum, stuKey);
            if (lockK) lockKeysToClear.push(lockK);

            const prevCompleted: number[] = Array.isArray(stu.completedStages)
              ? stu.completedStages
              : [];
            const nextCompleted = Array.from(new Set([...prevCompleted, activeStageNum])).sort(
              (a, b) => a - b
            );
            const nextStageLogs = {
              ...(stu.stageLogs || {}),
              [activeStageNum]: {
                monitoringId: savedMonId,
                stageNum: activeStageNum,
                tahap: stageLabel,
                sakit: isWithdrawalStage ? 0 : stuDraft.sakit,
                izin: isWithdrawalStage ? 0 : stuDraft.izin,
                alpha: isWithdrawalStage ? 0 : stuDraft.alpha,
                bukuLaporan: isWithdrawalStage ? '' : stuDraft.bukuLaporan,
                aktivitasDp: isWithdrawalStage ? '' : stuDraft.aktivitasDp,
                aktivitasMt: isWithdrawalStage ? '' : stuDraft.aktivitasMt,
                aktivitasKrt: isWithdrawalStage ? '' : stuDraft.aktivitasKrt,
                kompetensiList: isWithdrawalStage ? [] : filledKompetensi,
                kondisiBengkel: isWithdrawalStage
                  ? { ...EMPTY_KONDISI_BENGKEL }
                  : { ...activeWorkshopDraft.kondisiBengkel },
                ...(isWithdrawalStage
                  ? {
                      penarikanMeta: {
                        serahTerimaConfirmed: withdrawalDraft.serahTerimaConfirmed,
                        rekomendasiKemitraan: withdrawalDraft.rekomendasiKemitraan || undefined,
                        jurnalStatus: stuDraft.jurnalStatus || undefined,
                        sertifikatStatus: stuDraft.sertifikatStatus || undefined,
                      },
                    }
                  : {}),
                ttdSiswa: stuDraft.ttdSiswa,
                catatan: stuDraft.catatanPerkembangan,
                tanggal: todayWib,
                status: 'Terlaksana',
              },
            };
            const nextRec = pickRecommendedStageForControl(
              nextCompleted,
              stageControl,
              issuedStages,
              nextStageLogs,
              stu.jurusan
            );

            const hasGradeInRes = Boolean(matchedRes?.gradeSummary);

            return {
              ...stu,
              ...(isWithdrawalStage
                ? {
                    statusPenempatan: 'Selesai PKL',
                    statusPKL: 'Selesai PKL',
                  }
                : {}),
              completedStages: nextCompleted,
              recommendedStage: nextRec,
              hasSubmittedGrades: stu.hasSubmittedGrades || hasGradeInRes,
              submittedGradeSummary: matchedRes?.gradeSummary || stu.submittedGradeSummary,
              stageLogs: nextStageLogs,
            };
          })
        );

        if (lockKeysToClear.length > 0) {
          setEditUnlockedKeys((prev) => {
            const next = { ...prev };
            let changed = false;
            lockKeysToClear.forEach((lk) => {
              if (next[lk]) {
                delete next[lk];
                changed = true;
              }
            });
            return changed ? next : prev;
          });
        }

        // Uncheck newly saved students from current stage selection
        setBatchSelectedKeysByStage((prev) => ({
          ...prev,
          [activeStageNum]: (prev[activeStageNum] || []).filter((k) => !savedKeySet.has(k)),
        }));

        if (onSuccess) onSuccess();

        const nextStageCandidate = dudiStagePolicy.enabledStages.find((n) => n > activeStageNum);
        const canContinueNextStage =
          nextStageCandidate !== undefined &&
          dudiStagePolicy.unlockedStages.includes(nextStageCandidate) &&
          (stageControl.requireIssuedLetter === false || issuedStages.includes(nextStageCandidate));

        setSaveReceipt({
          idMonitoring: res.results?.[0]?.idMonitoring || `MON-${Date.now()}`,
          studentName:
            selectedBatchItems.length === 1
              ? selectedBatchItems[0].stu.nama
              : `${selectedBatchItems.length} Siswa (${selectedDudi.nama})`,
          studentNis: selectedBatchItems[0]?.stu?.nis || '-',
          dudiName: selectedDudi.nama,
          stageNum: activeStageNum,
          stageLabel,
          sakit: studentPayloads[0]?.sakit ?? 0,
          izin: studentPayloads[0]?.izin ?? 0,
          alpha: studentPayloads[0]?.alpha ?? 0,
          bukuLaporan: studentPayloads[0]?.buku_laporan || '',
          ttdSigned: requireStudentSignature,
          isMonitoringBatch: !isWithdrawalStage,
          isWithdrawalBatch: isWithdrawalStage,
          statusSelesaiUpdatedCount: res.statusSelesaiUpdatedCount,
          savedStudents: (res.results || []).map((r) => ({
            nama: r.namaSiswa,
            nis: r.nis,
            sakit: r.sakit,
            izin: r.izin,
            alpha: r.alpha,
            bukuLaporan: r.bukuLaporan,
            jurnalStatus: r.jurnalStatus,
            sertifikatStatus: r.sertifikatStatus,
            gradeAvg: r.gradeAvg,
            gradePredikat: r.gradePredikat,
          })),
          verifiedInSpreadsheet: true,
          sheetRowNumber: res.sheetRowNumber,
          savedAt: res.savedAt || new Date().toISOString(),
          nextStageNum: canContinueNextStage ? nextStageCandidate : undefined,
          nextStudentName: canContinueNextStage
            ? `Lanjut ke ${getStageValueByNumber(nextStageCandidate!)}`
            : undefined,
        });
      } else {
        reportValidationError(res.message || 'Gagal menyimpan data batch ke Cloud Server.');
      }
    } catch (e: any) {
      reportValidationError(e?.message || 'Periksa koneksi internet dan layanan Cloud Server.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveSupervision = async () => {
    if (!selectedDudi) return;
    if (activeStageNum === 1) {
      await handleSaveDeliveryValidation();
      return;
    }
    await handleSaveBatchSupervision();
  };

  const proceedSavePartialFromPopup = () => {
    setPendingBatchValidationPopup(null);
    void handleSaveBatchSupervision({ allowPartialUnchecked: true });
  };

  const handleContinueAfterSave = (
    action: 'next' | 'stay' | 'close',
    closePortal?: () => void
  ) => {
    const nextIdx = saveReceipt?.nextStudentIndex;
    const nextStageNum = saveReceipt?.nextStageNum;
    const isDeliveryBatch = Boolean(saveReceipt?.isDeliveryBatch);
    const isMonitoringBatch = Boolean(saveReceipt?.isMonitoringBatch);
    setSaveReceipt(null);
    setActiveFocusStudentKey(null);
    setPendingBatchValidationPopup(null);
    if (action === 'next') {
      if (isDeliveryBatch) {
        const nextStage = dudiStagePolicy.enabledStages.find((n: number) => n > 1) ?? 2;
        setSelectedDudiStage(nextStage);
        setSelectedStudentIndexRaw(0);
        setFormError('');
      } else if (isMonitoringBatch && nextStageNum !== undefined) {
        setSelectedDudiStage(nextStageNum);
        setFormError('');
      } else if (nextIdx !== undefined) {
        setSelectedStudentIndexRaw(nextIdx);
        setFormError('');
      }
    } else if (action === 'close' && closePortal) {
      closePortal();
    }
  };

  return {
    editingGradeByStudent,
    setEditingGradeByStudent,
    gradeEditDrafts,
    setGradeEditDrafts,
    savingGradeEdit,
    submitting,
    saveReceipt,
    setSaveReceipt,
    alreadyHasGrade,
    isEditingGrade,
    canInputGradeThisStage,
    showGradeInputs,
    activeGradeEditDraft,
    rataRataEditNilai,
    predikatEditNilai,
    rataRataNilai,
    predikatNilai,
    startEditGrade,
    startEditGradeFor,
    cancelEditGrade,
    cancelEditGradeFor,
    updateGradeEditDraft,
    updateGradeEditDraftFor,
    handleSaveEditedGrades,
    handleSaveEditedGradesFor,
    handleSaveSupervision,
    proceedSavePartialFromPopup,
    handleContinueAfterSave,
  };
}
