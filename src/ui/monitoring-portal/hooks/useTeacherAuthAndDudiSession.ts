import type { FormEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { ToastManager } from '../../../core/ToastManager';
import { PublicPortalClient } from '../../../core/PublicPortalClient';
import {
  DEFAULT_MONITORING_STAGE_CONTROL,
  type IssuedStageDetail,
  type MonitoringStageControl,
} from '../../../core/types/schema';
import { formatRangePair, parseRangePair } from '../../../core/utils/monitoringHelpers';
import { isDudiContactIncomplete } from '../types';
import {
  clearAllPortalDraftSessionKeys,
  NOTICE_ACK_KEY,
  PETUGAS_CACHE_KEY,
  PETUGAS_DUDI_CACHE_KEY,
  purgeLegacyMonitoringLocalStorage,
  readPortalSessionJson,
  removePortalSessionKey,
  writePortalSessionJson,
  type StoredPetugasDudiCache,
} from './portalSessionStorage';

export interface ApplyStudentsPayloadParams {
  students: any[];
  isBackgroundRefresh: boolean;
  control: MonitoringStageControl;
  issuedStages: number[];
  dudi: any;
  effectivePetugasId: string;
  initialStudentIndex?: number;
  initHariRange: { start: string; end: string };
  initJamRange: { start: string; end: string };
  initPemimpin: string;
  initPic: string;
  initTelp: string;
}

export interface TeacherSessionCallbacks {
  onBeforeOpenReset: () => void;
  onBeforeSelectDudiReset: () => void;
  onApplyStudentsPayload: (params: ApplyStudentsPayloadParams) => any[];
  onPopupContactVerified: () => void;
  onSelectStudentIndexSideEffect: () => void;
  onBackToDudiListReset: () => void;
  onLogoutReset: () => void;
}

export function useTeacherAuthAndDudiSession(
  isOpen: boolean,
  isOnline: boolean,
  callbacks: TeacherSessionCallbacks,
  onSuccess?: () => void
) {
  const callbacksRef = useRef<TeacherSessionCallbacks>(callbacks);
  callbacksRef.current = callbacks;

  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);

  // Step 1: Petugas & PIN verification
  const [petugasList, setPetugasList] = useState<any[]>([]);
  const [loadingPetugas, setLoadingPetugas] = useState(false);
  const [petugasLoadError, setPetugasLoadError] = useState('');
  const [selectedPetugasId, setSelectedPetugasId] = useState('');
  const [selectedPetugasNama, setSelectedPetugasNama] = useState('');
  const [selectedPetugasNip, setSelectedPetugasNip] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [isPinVerified, setIsPinVerified] = useState(false);
  const [showComplianceNotice, setShowComplianceNotice] = useState(false);
  const [verifyingPin, setVerifyingPin] = useState(false);
  const [pinError, setPinError] = useState('');

  // Step 2: Assigned DUDIs from Cloud Server
  const [assignedDudiList, setAssignedDudiList] = useState<any[]>([]);
  const [loadingDudi, setLoadingDudi] = useState(false);
  const [dudiError, setDudiError] = useState('');
  const [selectedDudi, setSelectedDudi] = useState<any>(null);

  // Step 3: DUDI students & contact info
  const [dudiStudents, setDudiStudents] = useState<any[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [studentsError, setStudentsError] = useState('');
  const [selectedStudentIndex, setSelectedStudentIndex] = useState(0);

  const [dudiPemimpin, setDudiPemimpin] = useState('');
  const [dudiPic, setDudiPic] = useState('');
  const [dudiTelp, setDudiTelp] = useState('');
  const [dudiHariMulai, setDudiHariMulai] = useState('');
  const [dudiHariSelesai, setDudiHariSelesai] = useState('');
  const [dudiJamMulai, setDudiJamMulai] = useState('');
  const [dudiJamSelesai, setDudiJamSelesai] = useState('');
  const [showDudiContactEditor, setShowDudiContactEditor] = useState(false);

  // Global SuperAdmin stage lock & transition policy + DUDI issued-letter status
  const [stageControl, setStageControl] = useState<MonitoringStageControl>(
    DEFAULT_MONITORING_STAGE_CONTROL
  );
  const [issuedStages, setIssuedStages] = useState<number[]>([]);
  const [issuedStageDetails, setIssuedStageDetails] = useState<Record<number, IssuedStageDetail>>(
    {}
  );

  // Mandatory incomplete DUDI contact + spelling confirmation popup
  const [dudiPopupOpen, setDudiPopupOpen] = useState(false);
  const [popupPemimpin, setPopupPemimpin] = useState('');
  const [popupPic, setPopupPic] = useState('');
  const [popupTelp, setPopupTelp] = useState('');
  const [popupHariMulai, setPopupHariMulai] = useState('');
  const [popupHariSelesai, setPopupHariSelesai] = useState('');
  const [popupJamMulai, setPopupJamMulai] = useState('');
  const [popupJamSelesai, setPopupJamSelesai] = useState('');
  const [popupSpellingConfirmed, setPopupSpellingConfirmed] = useState(false);
  const [popupError, setPopupError] = useState('');
  const [savingPopupContact, setSavingPopupContact] = useState(false);

  const activeTeacherKeyRef = useRef('');
  const activeDudiKeyRef = useRef('');

  const loadPetugasList = async () => {
    setLoadingPetugas(true);
    setPetugasLoadError('');
    try {
      const json = await PublicPortalClient.getPetugasList({
        onUpdate: (freshJson) => {
          if (freshJson?.success && Array.isArray(freshJson.data)) {
            setPetugasList(freshJson.data);
          }
        },
      });
      if (!json.success) {
        const errMsg = 'Gagal membaca daftar petugas dari Cloud Server.';
        setPetugasList([]);
        setPetugasLoadError(errMsg);
        ToastManager.getInstance().show('Gagal Memuat Daftar Petugas', 'error', errMsg);
        return;
      }

      const list = Array.isArray(json.data) ? json.data : [];
      setPetugasList(list);
    } catch (e: any) {
      const errMsg = e?.message || 'Tidak dapat terhubung ke Cloud Server.';
      setPetugasList([]);
      setPetugasLoadError(errMsg);
      ToastManager.getInstance().show('Gagal Memuat Daftar Petugas', 'error', errMsg);
    } finally {
      setLoadingPetugas(false);
    }
  };

  const loadAssignedDudi = async (teacherName: string, teacherId: string) => {
    const teacherKey = `${teacherId}::${teacherName}`;
    activeTeacherKeyRef.current = teacherKey;
    setLoadingDudi(true);
    setDudiError('');

    const prefetchTopDudiStudents = (list: any[]) => {
      list.slice(0, 2).forEach((dudi) => {
        if (dudi?.nama) {
          void PublicPortalClient.getDudiStudents(dudi.nama, dudi.id || '', teacherName, {
            petugasId: teacherId,
          }).catch(() => {});
        }
      });
    };

    try {
      const json = await PublicPortalClient.getPetugasDudi(teacherName, teacherId, {
        onUpdate: (freshJson) => {
          if (activeTeacherKeyRef.current !== teacherKey) return;
          if (freshJson?.success && Array.isArray(freshJson.data)) {
            setAssignedDudiList(freshJson.data);
            prefetchTopDudiStudents(freshJson.data);
          }
        },
      });
      if (activeTeacherKeyRef.current !== teacherKey) return;
      if (!json.success) {
        const errMsg = 'Gagal memuat daftar DUDI bimbingan dari Cloud Server.';
        setAssignedDudiList([]);
        setDudiError(errMsg);
        ToastManager.getInstance().show('Gagal Memuat DUDI Bimbingan', 'error', errMsg);
        return;
      }
      const list = Array.isArray(json.data) ? json.data : [];
      setAssignedDudiList(list);
      prefetchTopDudiStudents(list);
    } catch (e: any) {
      if (activeTeacherKeyRef.current !== teacherKey) return;
      const errMsg = e?.message || 'Gagal terhubung ke Cloud Server.';
      setAssignedDudiList([]);
      setDudiError(errMsg);
      ToastManager.getInstance().show('Gagal Memuat DUDI Bimbingan', 'error', errMsg);
    } finally {
      if (activeTeacherKeyRef.current === teacherKey) {
        setLoadingDudi(false);
      }
    }
  };

  const handleSelectDudi = async (
    dudi: any,
    options?: {
      initialStudentIndex?: number;
      petugasIdOverride?: string;
      petugasNamaOverride?: string;
    }
  ) => {
    const effectivePetugasId = options?.petugasIdOverride ?? selectedPetugasId;
    const effectivePetugasNama = options?.petugasNamaOverride ?? selectedPetugasNama;
    const dudiKey = `${dudi.id || ''}::${dudi.nama || ''}::${effectivePetugasNama}`;
    activeDudiKeyRef.current = dudiKey;

    const initPemimpin = dudi.namaPemimpin && dudi.namaPemimpin !== '-' ? dudi.namaPemimpin : '';
    const initPic = dudi.pic && dudi.pic !== '-' ? dudi.pic : '';
    const initTelp = dudi.kontak && dudi.kontak !== '-' ? dudi.kontak : '';
    const initHariRange = parseRangePair(dudi.hariKerja, '', '');
    const initJamRange = parseRangePair(dudi.jamKerja, '', '');

    writePortalSessionJson(PETUGAS_DUDI_CACHE_KEY, {
      petugasId: effectivePetugasId,
      petugasNama: effectivePetugasNama,
      dudi,
      selectedStudentIndex: options?.initialStudentIndex ?? 0,
      timestamp: Date.now(),
    });

    setSelectedDudi(dudi);
    setDudiPemimpin(initPemimpin);
    setDudiPic(initPic);
    setDudiTelp(initTelp);
    setDudiHariMulai(initHariRange.start);
    setDudiHariSelesai(initHariRange.end);
    setDudiJamMulai(initJamRange.start);
    setDudiJamSelesai(initJamRange.end);
    setShowDudiContactEditor(false);
    callbacksRef.current.onBeforeSelectDudiReset();
    setCurrentStep(3);
    setLoadingStudents(true);
    setStudentsError('');
    setDudiStudents([]);
    setSelectedStudentIndex(options?.initialStudentIndex ?? 0);
    setIssuedStages([]);
    setIssuedStageDetails({});

    if (isDudiContactIncomplete(initPemimpin, initPic, initTelp)) {
      setPopupPemimpin(initPemimpin);
      setPopupPic(initPic);
      setPopupTelp(initTelp);
      setPopupHariMulai(initHariRange.start);
      setPopupHariSelesai(initHariRange.end);
      setPopupJamMulai(initJamRange.start);
      setPopupJamSelesai(initJamRange.end);
      setPopupSpellingConfirmed(false);
      setPopupError('');
      setDudiPopupOpen(true);
    } else {
      setDudiPopupOpen(false);
    }

    let latestStageControl = stageControl;
    let latestIssuedStages: number[] = [];
    void PublicPortalClient.getMonitoringStageConfig(true)
      .then((cfg) => {
        if (activeDudiKeyRef.current === dudiKey) {
          latestStageControl = cfg;
          setStageControl(cfg);
        }
      })
      .catch(() => {});

    const applyStudentsWithNormalize = (
      students: any[],
      isBackgroundRefresh: boolean,
      controlOverride?: MonitoringStageControl,
      issuedStagesOverride?: number[]
    ) => {
      const normalized = callbacksRef.current.onApplyStudentsPayload({
        students,
        isBackgroundRefresh,
        control: controlOverride || latestStageControl,
        issuedStages: issuedStagesOverride ?? latestIssuedStages,
        dudi,
        effectivePetugasId,
        initialStudentIndex: options?.initialStudentIndex,
        initHariRange,
        initJamRange,
        initPemimpin,
        initPic,
        initTelp,
      });
      setDudiStudents(normalized);
    };

    try {
      const json: any = await PublicPortalClient.getDudiStudents(
        dudi.nama,
        dudi.id || '',
        effectivePetugasNama,
        {
          petugasId: effectivePetugasId,
          onUpdate: (freshJson: any) => {
            if (activeDudiKeyRef.current !== dudiKey) return;
            if (freshJson?.stageControl) {
              latestStageControl = freshJson.stageControl;
              setStageControl(freshJson.stageControl);
            }
            if (Array.isArray(freshJson?.issuedStages)) {
              latestIssuedStages = freshJson.issuedStages;
              setIssuedStages(freshJson.issuedStages);
            }
            if (freshJson?.issuedStageDetails && typeof freshJson.issuedStageDetails === 'object') {
              setIssuedStageDetails(freshJson.issuedStageDetails);
            }
            if (freshJson?.success && Array.isArray(freshJson.data)) {
              applyStudentsWithNormalize(
                freshJson.data,
                true,
                freshJson?.stageControl,
                Array.isArray(freshJson?.issuedStages) ? freshJson.issuedStages : undefined
              );
            }
          },
        }
      );
      if (activeDudiKeyRef.current !== dudiKey) return;
      if (json?.stageControl) {
        latestStageControl = json.stageControl;
        setStageControl(json.stageControl);
      }
      if (Array.isArray(json?.issuedStages)) {
        latestIssuedStages = json.issuedStages;
        setIssuedStages(json.issuedStages);
      }
      if (json?.issuedStageDetails && typeof json.issuedStageDetails === 'object') {
        setIssuedStageDetails(json.issuedStageDetails);
      }
      if (!json.success) {
        const errMsg = 'Gagal memuat daftar siswa dari Cloud Server.';
        setStudentsError(errMsg);
        ToastManager.getInstance().show('Gagal Memuat Daftar Siswa', 'error', errMsg);
        return;
      }

      const students = Array.isArray(json.data) ? json.data : [];
      applyStudentsWithNormalize(
        students,
        false,
        json?.stageControl,
        Array.isArray(json?.issuedStages) ? json.issuedStages : undefined
      );
    } catch (e: any) {
      if (activeDudiKeyRef.current !== dudiKey) return;
      const errMsg = e?.message || 'Gagal menghubungi Cloud Server.';
      setStudentsError(errMsg);
      ToastManager.getInstance().show('Gagal Memuat Siswa DUDI', 'error', errMsg);
    } finally {
      if (activeDudiKeyRef.current === dudiKey) {
        setLoadingStudents(false);
      }
    }
  };

  useEffect(() => {
    if (isOpen) {
      purgeLegacyMonitoringLocalStorage();
      setDudiPopupOpen(false);
      callbacksRef.current.onBeforeOpenReset();
      void loadPetugasList();
      PublicPortalClient.getMonitoringStageConfig(true)
        .then((cfg) => setStageControl(cfg))
        .catch(() => {});

      const parsed = readPortalSessionJson<{
        petugasId?: string;
        nama?: string;
        nip?: string;
      }>(PETUGAS_CACHE_KEY);

      if (parsed?.petugasId && parsed?.nama) {
        setSelectedPetugasId(parsed.petugasId);
        setSelectedPetugasNama(parsed.nama);
        setSelectedPetugasNip(parsed.nip || '');
        setIsPinVerified(true);
        if (sessionStorage.getItem(NOTICE_ACK_KEY) !== '1') {
          setShowComplianceNotice(true);
        }
        void loadAssignedDudi(parsed.nama, parsed.petugasId);

        const cachedDudi = readPortalSessionJson<StoredPetugasDudiCache>(PETUGAS_DUDI_CACHE_KEY);
        if (cachedDudi?.dudi && cachedDudi.petugasId === parsed.petugasId) {
          void handleSelectDudi(cachedDudi.dudi, {
            initialStudentIndex: cachedDudi.selectedStudentIndex,
            petugasIdOverride: parsed.petugasId,
            petugasNamaOverride: parsed.nama,
          });
        } else {
          setCurrentStep(2);
        }
      }
    }
  }, [isOpen]);

  const handleVerifyPin = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedPetugasId) {
      const msg = 'Pilih nama petugas dari daftar terlebih dahulu.';
      setPinError(msg);
      ToastManager.getInstance().show('Petugas Belum Dipilih', 'error', msg);
      return;
    }

    setVerifyingPin(true);
    setPinError('');
    const toastId = ToastManager.getInstance().show(
      'Memverifikasi Password Petugas...',
      'pending',
      `Mencocokkan identitas ${selectedPetugasNama || 'petugas'} dengan Cloud Server`
    );

    try {
      const json = await PublicPortalClient.verifyPetugasPin({
        petugas_id: selectedPetugasId,
        nama_petugas: selectedPetugasNama,
        pin: pinInput.trim(),
      });

      if (json.success) {
        const verified = json.verifiedPetugas || {
          id: selectedPetugasId,
          nama: selectedPetugasNama,
          nip: selectedPetugasNip,
        };
        setIsPinVerified(true);
        setPinInput('');
        sessionStorage.removeItem(NOTICE_ACK_KEY);
        removePortalSessionKey(PETUGAS_DUDI_CACHE_KEY);
        writePortalSessionJson(PETUGAS_CACHE_KEY, {
          petugasId: verified.id,
          nama: verified.nama,
          nip: verified.nip || selectedPetugasNip,
          token: json.sessionToken,
          timestamp: Date.now(),
        });

        ToastManager.getInstance().update(
          toastId,
          'Identitas Terverifikasi',
          'success',
          `Selamat datang, ${verified.nama}`
        );

        setCurrentStep(2);
        setShowComplianceNotice(true);
        setVerifyingPin(false);
        void loadAssignedDudi(verified.nama, verified.id);
      } else {
        const errMsg = json.message || 'Password Petugas tidak valid.';
        setPinError(errMsg);
        ToastManager.getInstance().update(toastId, 'Verifikasi Password Gagal', 'error', errMsg);
      }
    } catch (e: any) {
      const errMsg = e?.message || 'Gagal memverifikasi password. Periksa koneksi Anda.';
      setPinError(errMsg);
      ToastManager.getInstance().update(toastId, 'Verifikasi Password Gagal', 'error', errMsg);
    } finally {
      setVerifyingPin(false);
    }
  };

  const handleSaveDudiPopup = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedDudi) return;
    setPopupError('');

    const cleanPemimpin = popupPemimpin.trim();
    const cleanPic = popupPic.trim();
    const cleanTelp = popupTelp.trim();

    if (!cleanPemimpin || cleanPemimpin === '-') {
      setPopupError('Nama Pemimpin DUDI wajib diisi dengan lengkap.');
      return;
    }
    if (!cleanPic || cleanPic === '-') {
      setPopupError('Nama PIC / Pembimbing DUDI wajib diisi.');
      return;
    }
    if (cleanTelp.replace(/\D/g, '').length < 7) {
      setPopupError('No. Telp / WhatsApp DUDI wajib diisi minimal 7 digit angka.');
      return;
    }
    if (!popupSpellingConfirmed) {
      setPopupError('Harap centang konfirmasi kebenaran data dan ejaan sebelum melanjutkan.');
      return;
    }

    const hariRangeStr =
      popupHariMulai && popupHariSelesai ? formatRangePair(popupHariMulai, popupHariSelesai) : '';
    const jamRangeStr =
      popupJamMulai && popupJamSelesai ? formatRangePair(popupJamMulai, popupJamSelesai) : '';

    if (!isOnline) {
      setPopupError(
        'Koneksi internet terputus. Hubungkan internet terlebih dahulu agar data tersimpan di server.'
      );
      return;
    }

    setSavingPopupContact(true);
    try {
      const res = await PublicPortalClient.saveDudiContactVerification({
        dudi_id: selectedDudi.id || '',
        nama_dudi: selectedDudi.nama,
        alamat_dudi: selectedDudi.alamat || '',
        nama_pemimpin: cleanPemimpin,
        nama_pic: cleanPic,
        no_telp_dudi: cleanTelp,
        ...(hariRangeStr ? { hari_kerja: hariRangeStr } : {}),
        ...(jamRangeStr ? { jam_kerja: jamRangeStr } : {}),
        spelling_confirmed: true,
      });

      const resolvedHariStr = res.dudiContact?.hariKerja || hariRangeStr;
      const resolvedJamStr = res.dudiContact?.jamKerja || jamRangeStr;
      const updatedContact = {
        namaPemimpin: res.dudiContact?.namaPemimpin || cleanPemimpin,
        pic: res.dudiContact?.pic || cleanPic,
        kontak: res.dudiContact?.kontak || cleanTelp,
        ...(resolvedHariStr ? { hariKerja: resolvedHariStr } : {}),
        ...(resolvedJamStr ? { jamKerja: resolvedJamStr } : {}),
      };
      setDudiPemimpin(updatedContact.namaPemimpin);
      setDudiPic(updatedContact.pic);
      setDudiTelp(updatedContact.kontak);
      if (resolvedHariStr) {
        const parsedH = parseRangePair(resolvedHariStr, '', '');
        setDudiHariMulai(parsedH.start);
        setDudiHariSelesai(parsedH.end);
      }
      if (resolvedJamStr) {
        const parsedJ = parseRangePair(resolvedJamStr, '', '');
        setDudiJamMulai(parsedJ.start);
        setDudiJamSelesai(parsedJ.end);
      }
      setSelectedDudi((prev: any) => (prev ? { ...prev, ...updatedContact } : prev));
      setAssignedDudiList((prev) =>
        prev.map((d) =>
          d.nama === selectedDudi.nama || (d.id && d.id === selectedDudi.id)
            ? { ...d, ...updatedContact }
            : d
        )
      );
      setDudiPopupOpen(false);
      setShowDudiContactEditor(false);
      if (resolvedHariStr && resolvedJamStr) {
        callbacksRef.current.onPopupContactVerified();
      }
      if (onSuccess) onSuccess();
    } catch (err: any) {
      setPopupError(err?.message || 'Gagal menyimpan data kontak DUDI ke Cloud Server.');
    } finally {
      setSavingPopupContact(false);
    }
  };

  const handleAcknowledgeComplianceNotice = () => {
    try {
      sessionStorage.setItem(NOTICE_ACK_KEY, '1');
    } catch {
      // ignore
    }
    setShowComplianceNotice(false);
  };

  const selectStudentIndex = (idx: number) => {
    setSelectedStudentIndex(idx);
    callbacksRef.current.onSelectStudentIndexSideEffect();
    if (selectedDudi && selectedPetugasId) {
      writePortalSessionJson(PETUGAS_DUDI_CACHE_KEY, {
        petugasId: selectedPetugasId,
        petugasNama: selectedPetugasNama,
        dudi: selectedDudi,
        selectedStudentIndex: idx,
        timestamp: Date.now(),
      });
    }
  };

  const backToDudiList = () => {
    removePortalSessionKey(PETUGAS_DUDI_CACHE_KEY);
    setDudiPopupOpen(false);
    callbacksRef.current.onBackToDudiListReset();
    setSelectedDudi(null);
    setDudiStudents([]);
    setCurrentStep(2);
  };

  const handlePetugasLogout = () => {
    removePortalSessionKey(PETUGAS_CACHE_KEY);
    removePortalSessionKey(PETUGAS_DUDI_CACHE_KEY);
    clearAllPortalDraftSessionKeys();
    try {
      sessionStorage.removeItem(NOTICE_ACK_KEY);
    } catch {
      // ignore
    }
    setIsPinVerified(false);
    setShowComplianceNotice(false);
    setSelectedPetugasId('');
    setSelectedPetugasNama('');
    setSelectedPetugasNip('');
    setDudiPopupOpen(false);
    setSelectedDudi(null);
    setDudiStudents([]);
    setAssignedDudiList([]);
    setIssuedStages([]);
    setIssuedStageDetails({});
    callbacksRef.current.onLogoutReset();
    setCurrentStep(1);
    setPinInput('');
    ToastManager.getInstance().show(
      'Sesi Petugas Berakhir',
      'info',
      'Silakan pilih kembali nama petugas dan verifikasi password untuk melanjutkan.'
    );
  };

  return {
    currentStep,
    setCurrentStep,
    petugasList,
    loadingPetugas,
    petugasLoadError,
    selectedPetugasId,
    setSelectedPetugasId,
    selectedPetugasNama,
    setSelectedPetugasNama,
    selectedPetugasNip,
    setSelectedPetugasNip,
    pinInput,
    setPinInput,
    isPinVerified,
    showComplianceNotice,
    verifyingPin,
    pinError,
    setPinError,
    assignedDudiList,
    setAssignedDudiList,
    loadingDudi,
    dudiError,
    selectedDudi,
    setSelectedDudi,
    dudiStudents,
    setDudiStudents,
    loadingStudents,
    studentsError,
    selectedStudentIndex,
    setSelectedStudentIndexRaw: setSelectedStudentIndex,
    selectStudentIndex,
    dudiPemimpin,
    setDudiPemimpin,
    dudiPic,
    setDudiPic,
    dudiTelp,
    setDudiTelp,
    dudiHariMulai,
    setDudiHariMulai,
    dudiHariSelesai,
    setDudiHariSelesai,
    dudiJamMulai,
    setDudiJamMulai,
    dudiJamSelesai,
    setDudiJamSelesai,
    showDudiContactEditor,
    setShowDudiContactEditor,
    stageControl,
    issuedStages,
    issuedStageDetails,
    dudiPopupOpen,
    setDudiPopupOpen,
    popupPemimpin,
    setPopupPemimpin,
    popupPic,
    setPopupPic,
    popupTelp,
    setPopupTelp,
    popupHariMulai,
    setPopupHariMulai,
    popupHariSelesai,
    setPopupHariSelesai,
    popupJamMulai,
    setPopupJamMulai,
    popupJamSelesai,
    setPopupJamSelesai,
    popupSpellingConfirmed,
    setPopupSpellingConfirmed,
    popupError,
    setPopupError,
    savingPopupContact,
    activeDudiKeyRef,
    loadPetugasList,
    handleVerifyPin,
    handleSelectDudi,
    backToDudiList,
    handleSaveDudiPopup,
    handleAcknowledgeComplianceNotice,
    handlePetugasLogout,
  };
}
