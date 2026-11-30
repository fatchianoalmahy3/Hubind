import { GoogleSheetClient } from './GoogleSheetClient';
import { ToastManager } from './ToastManager';
import { type IssuedStageDetail, type MonitoringStageControl } from './types/schema';
import { extractStageNumber } from './monitoring/stagePolicy';
import { normalizeMonitoringStageControl } from './firebase/WorkspaceConfigStore';
import { normalizeStr } from './utils/rowFieldHelpers';
import { stripNisSymbols } from './utils/nisHelpers';
import { IndexedDbSheetCache } from './cache/IndexedDbSheetCache';
import { safeFetchJson } from './utils/safeFetchJson';
import {
  callPublicEndpoint,
  clearDirectSheetCache,
  ensureHydratedConfig,
} from './portal/portalTransport';
import {
  executeSwrCachedPublicList,
  invalidatePublicTeacherCaches,
  PUBLIC_SWR_SOFT_TTL_MS,
  PUBLIC_TEACHER_SWR_TTL_MS,
} from './portal/portalSwrCache';
import {
  directFetchDudiList,
  directFetchDudiStudents,
  directFetchPetugasDudi,
  directFetchPetugasList,
  directLookupStudentByNis,
  directSaveDudiContactVerification,
  directSubmitApplication,
  directSubmitDeliveryValidation,
  directSubmitMonitoring,
  directSubmitMonitoringBatch,
  directUpdateMonitoringGrades,
  directVerifyPetugasPin,
} from './portal/portalGasFallback';
import { portalDocumentClient } from './portal/portalDocumentClient';

export const PublicPortalClient = {
  ...portalDocumentClient,

  async getConfigSummary(): Promise<{
    success: boolean;
    activeYear: string;
    isConfigured: boolean;
    hasGasUrl: boolean;
    spreadsheetName: string;
  }> {
    try {
      const { ok, data } = await safeFetchJson('/api/public/config-summary');
      if (ok && data?.success) {
        return data;
      }
    } catch {
      // Static SPA host -> fall back cleanly to Firestore config
    }

    const cfg = await ensureHydratedConfig();
    return {
      success: true,
      activeYear: cfg.activeYear,
      isConfigured: Boolean(cfg.spreadsheetId),
      hasGasUrl: Boolean(cfg.gasDeployUrl),
      spreadsheetName: cfg.spreadsheetName,
    };
  },

  async getDudiList(options?: {
    forceRefresh?: boolean;
    onUpdate?: (res: { success: boolean; total: number; data: any[] }) => void;
  }): Promise<{ success: boolean; total: number; data: any[] }> {
    const cfg = await ensureHydratedConfig();
    const idbKey = IndexedDbSheetCache.buildKey(
      cfg.spreadsheetId || 'public',
      cfg.activeYear || 'active',
      'public::dudi-list'
    );

    return executeSwrCachedPublicList({
      idbKey,
      inflightPrefix: 'dudi',
      softTtlMs: PUBLIC_SWR_SOFT_TTL_MS,
      forceRefresh: options?.forceRefresh,
      apiUrl: options?.forceRefresh
        ? `/api/public/dudi-list?fresh=1&_ts=${Date.now()}`
        : '/api/public/dudi-list',
      directFetcher: () => directFetchDudiList(Boolean(options?.forceRefresh)),
      onUpdate: options?.onUpdate,
    });
  },

  async lookupStudentByNis(nis: string): Promise<{
    success: boolean;
    found: boolean;
    message?: string;
    student?: any;
  }> {
    const rawSearchNis = nis.trim();
    const searchNisDigits = stripNisSymbols(rawSearchNis);
    const lookupKey = searchNisDigits || rawSearchNis;
    return callPublicEndpoint(
      () => safeFetchJson(`/api/public/student-lookup/${encodeURIComponent(lookupKey)}`),
      () => directLookupStudentByNis(nis)
    );
  },

  async submitApplication(payload: any): Promise<{
    success: boolean;
    verifiedInSpreadsheet?: boolean;
    sheetRowNumber?: number;
    savedAt?: string;
    deduplicated?: boolean;
    message: string;
    application: any;
  }> {
    const toastId = ToastManager.getInstance().show(
      'Menyimpan Pengajuan ke Cloud Server...',
      'pending',
      `Mengirim data pengajuan PKL ${payload?.nama || ''} ke Cloud Server`
    );

    try {
      const result = await callPublicEndpoint(
        () =>
          safeFetchJson('/api/public/submit-application', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }),
        () => directSubmitApplication(payload)
      );

      const isVerified = Boolean(result?.success) && result?.verifiedInSpreadsheet !== false;
      if (isVerified) {
        GoogleSheetClient.getInstance().invalidateClientSheetCache('Data_Pengajuan_PKL');
        GoogleSheetClient.getInstance().invalidateClientSheetCache('Master_DUDI');
        invalidatePublicTeacherCaches(false);
        ToastManager.getInstance().update(
          toastId,
          'Data Tersimpan di Server!',
          'success',
          `Pengajuan PKL ${payload.nama} (${result.application?.id || ''}) telah terverifikasi tersimpan di server.`
        );
      } else {
        ToastManager.getInstance().update(
          toastId,
          'Gagal Menyimpan Pengajuan',
          'error',
          result?.message || 'Data belum terverifikasi tersimpan di server. Silakan coba lagi.'
        );
        return {
          ...result,
          success: false,
          message:
            result?.message || 'Data belum terverifikasi tersimpan di server. Silakan coba lagi.',
        };
      }
      return result;
    } catch (err: any) {
      ToastManager.getInstance().update(
        toastId,
        'Gagal Menyimpan Pengajuan',
        'error',
        err?.message || 'Periksa koneksi internet Anda atau hubungi Admin Hubin.'
      );
      throw err;
    }
  },

  invalidateCaches(): void {
    clearDirectSheetCache();
    invalidatePublicTeacherCaches(true);
  },

  async getMonitoringStageConfig(forceRefresh = false): Promise<MonitoringStageControl> {
    try {
      const url = forceRefresh
        ? `/api/public/monitoring-stage-config?fresh=1&_ts=${Date.now()}`
        : '/api/public/monitoring-stage-config';
      const { ok, data } = await safeFetchJson(url, {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (ok && data?.success && data?.data) {
        return normalizeMonitoringStageControl(data.data);
      }
    } catch {
      // Fallback to Firestore client SDK below
    }

    const client = GoogleSheetClient.getInstance();
    if (!client.getConfig().isFirestoreHydrated || forceRefresh) {
      await client.initFromFirestore().catch(() => {});
    }
    return client.getMonitoringStageControl();
  },

  async saveDudiContactVerification(payload: {
    dudi_id: string;
    nama_dudi: string;
    alamat_dudi?: string;
    nama_pemimpin: string;
    nama_pic: string;
    no_telp_dudi: string;
    hari_kerja?: string;
    jam_kerja?: string;
    spelling_confirmed: boolean;
  }): Promise<{
    success: boolean;
    message: string;
    dudiContact: { namaPemimpin: string; pic: string; kontak: string; hariKerja?: string; jamKerja?: string };
  }> {
    const inputPemimpin = String(payload.nama_pemimpin || '').trim();
    const inputPic = String(payload.nama_pic || '').trim();
    const inputTelp = String(payload.no_telp_dudi || '').trim();
    if (
      !inputPemimpin ||
      inputPemimpin === '-' ||
      !inputPic ||
      inputPic === '-' ||
      inputTelp.replace(/\D/g, '').length < 7
    ) {
      throw new Error(
        'Nama Pemimpin DUDI, Nama PIC / Pembimbing DUDI, dan No. Telp / WhatsApp DUDI wajib diisi lengkap.'
      );
    }
    if (!payload.spelling_confirmed) {
      throw new Error('Harap centang konfirmasi kebenaran data dan ejaan sebelum menyimpan.');
    }

    const toastId = ToastManager.getInstance().show(
      'Menyimpan Data Pimpinan & Kontak DUDI...',
      'pending',
      `Menyinkronkan kontak resmi ${payload.nama_dudi} ke Database Cloud Server`
    );

    try {
      const res = await callPublicEndpoint(
        () =>
          safeFetchJson('/api/public/update-dudi-contact', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }),
        () => directSaveDudiContactVerification(payload)
      );

      GoogleSheetClient.getInstance().invalidateClientSheetCache('Master_DUDI');
      GoogleSheetClient.getInstance().invalidateClientSheetCache('Data_Pengajuan_PKL');
      invalidatePublicTeacherCaches(false);
      ToastManager.getInstance().update(
        toastId,
        'Data Kontak DUDI Tersimpan!',
        'success',
        `${payload.nama_dudi} · Pimpinan: ${inputPemimpin}`
      );
      return res;
    } catch (err: any) {
      ToastManager.getInstance().update(
        toastId,
        'Gagal Menyimpan Data DUDI',
        'error',
        err?.message || 'Periksa kembali kelengkapan dan konfirmasi ejaan data DUDI.'
      );
      throw err;
    }
  },

  async getPetugasList(options?: {
    forceRefresh?: boolean;
    onUpdate?: (res: { success: boolean; total: number; data: any[] }) => void;
  }): Promise<{ success: boolean; total: number; data: any[] }> {
    const cfg = await ensureHydratedConfig();
    const idbKey = IndexedDbSheetCache.buildKey(
      cfg.spreadsheetId || 'public',
      cfg.activeYear || 'active',
      'public::petugas-list'
    );

    return executeSwrCachedPublicList({
      idbKey,
      inflightPrefix: 'petugas',
      softTtlMs: PUBLIC_SWR_SOFT_TTL_MS,
      forceRefresh: options?.forceRefresh,
      trackKey: true,
      apiUrl: options?.forceRefresh
        ? `/api/public/petugas-list?fresh=1&_ts=${Date.now()}`
        : '/api/public/petugas-list',
      directFetcher: () => directFetchPetugasList(Boolean(options?.forceRefresh)),
      onUpdate: options?.onUpdate,
    });
  },

  prefetchPublicPortal(target: 'student' | 'teacher'): void {
    if (target === 'student') {
      void this.getDudiList().catch(() => {});
    } else {
      void this.getPetugasList().catch(() => {});
    }
  },

  async verifyPetugasPin(params: {
    petugas_id: string;
    nama_petugas: string;
    pin: string;
  }): Promise<{
    success: boolean;
    message: string;
    sessionToken?: string;
    verifiedPetugas?: { id: string; nama: string; nip: string; verifiedAt: string };
  }> {
    return callPublicEndpoint(
      () =>
        safeFetchJson('/api/public/verify-petugas-pin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        }),
      () => directVerifyPetugasPin(params)
    );
  },

  async getPetugasDudi(
    petugasNama: string,
    petugasId: string,
    options?: {
      forceRefresh?: boolean;
      onUpdate?: (res: { success: boolean; total: number; data: any[] }) => void;
    }
  ): Promise<{ success: boolean; total: number; data: any[] }> {
    const cfg = GoogleSheetClient.getInstance().getConfig();
    const teacherKey = `${String(petugasId || '').trim()}::${normalizeStr(petugasNama)}`;
    const idbKey = IndexedDbSheetCache.buildKey(
      cfg.spreadsheetId || 'public',
      cfg.activeYear || 'active',
      `public::petugas-dudi::${teacherKey}`
    );

    return executeSwrCachedPublicList({
      idbKey,
      inflightPrefix: 'petugas_dudi',
      softTtlMs: PUBLIC_TEACHER_SWR_TTL_MS,
      forceRefresh: options?.forceRefresh,
      trackKey: true,
      useSyncIdbHit: true,
      apiUrl: `/api/public/petugas-dudi?petugasNama=${encodeURIComponent(
        petugasNama
      )}&petugasId=${encodeURIComponent(petugasId)}`,
      directFetcher: () => directFetchPetugasDudi(petugasNama, petugasId),
      onUpdate: options?.onUpdate,
    });
  },

  async getDudiStudents(
    dudiNama: string,
    dudiId: string,
    petugasNama: string,
    options?: {
      petugasId?: string;
      forceRefresh?: boolean;
      onUpdate?: (res: {
        success: boolean;
        total: number;
        data: any[];
        stageControl?: MonitoringStageControl;
        issuedStages?: number[];
        issuedStageDetails?: Record<number, IssuedStageDetail>;
      }) => void;
    }
  ): Promise<{
    success: boolean;
    total: number;
    data: any[];
    stageControl?: MonitoringStageControl;
    issuedStages?: number[];
    issuedStageDetails?: Record<number, IssuedStageDetail>;
  }> {
    const cfg = GoogleSheetClient.getInstance().getConfig();
    const petugasId = String(options?.petugasId || '').trim();
    const dudiKey = `${String(dudiId || '').trim()}::${normalizeStr(dudiNama)}::${petugasId}::${normalizeStr(petugasNama)}`;
    const idbKey = IndexedDbSheetCache.buildKey(
      cfg.spreadsheetId || 'public',
      cfg.activeYear || 'active',
      `public::dudi-students::${dudiKey}`
    );

    return executeSwrCachedPublicList<{
      stageControl?: MonitoringStageControl;
      issuedStages?: number[];
      issuedStageDetails?: Record<number, IssuedStageDetail>;
    }>({
      idbKey,
      inflightPrefix: 'dudi_students',
      softTtlMs: PUBLIC_TEACHER_SWR_TTL_MS,
      forceRefresh: options?.forceRefresh,
      trackKey: true,
      useSyncIdbHit: true,
      apiUrl: `/api/public/dudi-students?dudiNama=${encodeURIComponent(
        dudiNama
      )}&dudiId=${encodeURIComponent(dudiId || '')}&petugasNama=${encodeURIComponent(
        petugasNama
      )}&petugasId=${encodeURIComponent(petugasId)}${
        options?.forceRefresh ? `&fresh=1&_ts=${Date.now()}` : ''
      }`,
      directFetcher: () => directFetchDudiStudents(dudiNama, dudiId, petugasNama, petugasId),
      onUpdate: options?.onUpdate,
    });
  },

  async submitMonitoring(payload: any): Promise<{
    success: boolean;
    verifiedInSpreadsheet?: boolean;
    sheetRowNumber?: number;
    savedAt?: string;
    gradeSynced?: boolean;
    dudiContactSynced?: boolean;
    dudiContact?: { namaPemimpin: string; pic: string; kontak: string; hariKerja?: string; jamKerja?: string };
    message: string;
    monitoring: any;
  }> {
    const toastId = ToastManager.getInstance().show(
      'Menyimpan Monitoring ke Cloud Server...',
      'pending',
      `Menyimpan ${payload?.tahap_monitoring || 'Monitoring'} untuk ${payload?.nama_siswa || 'Siswa'} ke Cloud Server`
    );

    try {
      const res = await callPublicEndpoint(
        () =>
          safeFetchJson('/api/public/submit-monitoring', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }),
        () => directSubmitMonitoring(payload)
      );

      const verifiedFlag: boolean | undefined = res?.verifiedInSpreadsheet;
      const isVerified = Boolean(res?.success) && verifiedFlag !== false;
      if (isVerified) {
        GoogleSheetClient.getInstance().invalidateClientSheetCache('Monitoring_5_Tahap');
        if (res.gradeSynced) {
          GoogleSheetClient.getInstance().invalidateClientSheetCache('data_plotting');
        }
        if (res.dudiContactSynced) {
          GoogleSheetClient.getInstance().invalidateClientSheetCache('Master_DUDI');
          GoogleSheetClient.getInstance().invalidateClientSheetCache('Data_Pengajuan_PKL');
        }
        invalidatePublicTeacherCaches();
        const nilaiSuffix = res.gradeSynced
          ? ` · Nilai DUDI (${
              res.monitoring?.Nilai_rata_rata ??
              res.monitoring?.Nilai_Rata_Rata ??
              payload.nilai_rata_rata
            }) tersinkron`
          : '';
        ToastManager.getInstance().update(
          toastId,
          res.gradeSynced
            ? 'Monitoring & Nilai Tersimpan di Server!'
            : 'Data Tersimpan di Server!',
          'success',
          `${payload.nama_siswa} · ${payload.tahap_monitoring} (S:${payload.sakit ?? 0} I:${
            payload.izin ?? 0
          } A:${payload.alpha ?? 0})${nilaiSuffix}`
        );
      } else {
        const failMsg =
          res?.message || 'Data belum terverifikasi tersimpan di server. Silakan kirim ulang.';
        ToastManager.getInstance().update(
          toastId,
          'Data Belum Tersimpan di Server',
          'error',
          failMsg
        );
        return {
          ...res,
          success: false,
          message: failMsg,
        };
      }

      return res;
    } catch (err: any) {
      ToastManager.getInstance().update(
        toastId,
        'Gagal Menyimpan Monitoring',
        'error',
        err?.message || 'Periksa koneksi internet Anda atau hubungi Admin Hubin.'
      );
      throw err;
    }
  },

  async submitMonitoringBatch(payload: any): Promise<{
    success: boolean;
    verifiedInSpreadsheet?: boolean;
    sheetRowNumber?: number;
    savedAt?: string;
    savedCount: number;
    gradeSyncedCount?: number;
    statusSelesaiUpdatedCount?: number;
    dudiContactSynced?: boolean;
    dudiContact?: {
      namaPemimpin: string;
      pic: string;
      kontak: string;
      hariKerja?: string;
      jamKerja?: string;
    };
    results: Array<{
      nis: string;
      namaSiswa: string;
      idPenempatan: string;
      idMonitoring: string;
      tanggal: string;
      sakit: number;
      izin: number;
      alpha: number;
      bukuLaporan: string;
      aktivitasDp: string;
      aktivitasMt: string;
      aktivitasKrt: string;
      jurnalStatus?: string;
      sertifikatStatus?: string;
      ttdSiswa: string;
      catatan: string;
      status: string;
      gradeAvg?: number;
      gradePredikat?: string;
      gradeSummary?: {
        monitoringId: string;
        k3lh: number;
        softskill: number;
        teknis: number;
        alurBisnis: number;
        rataRata: number;
        tahapDiinput: string;
        tanggal: string;
      };
    }>;
    message: string;
  }> {
    const studentCount = Array.isArray(payload?.students) ? payload.students.length : 1;
    const isWithdrawalBatch = extractStageNumber(payload?.tahap_monitoring) === 8;
    const toastId = ToastManager.getInstance().show(
      isWithdrawalBatch
        ? 'Menyimpan Penarikan Siswa ke Cloud Server...'
        : 'Menyimpan Batch Monitoring ke Cloud Server...',
      'pending',
      `Menyimpan ${payload?.tahap_monitoring || 'Monitoring'} untuk ${studentCount} siswa (${payload?.nama_dudi || 'DUDI'})`
    );

    try {
      const res = await callPublicEndpoint(
        () =>
          safeFetchJson('/api/public/submit-monitoring-batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }),
        () => directSubmitMonitoringBatch(payload)
      );

      const verifiedFlag: boolean | undefined = res?.verifiedInSpreadsheet;
      const isVerified = Boolean(res?.success) && verifiedFlag !== false;
      if (isVerified) {
        GoogleSheetClient.getInstance().invalidateClientSheetCache('Monitoring_5_Tahap');
        if ((res.gradeSyncedCount ?? 0) > 0 || isWithdrawalBatch || (res.statusSelesaiUpdatedCount ?? 0) > 0) {
          GoogleSheetClient.getInstance().invalidateClientSheetCache('data_plotting');
        }
        if (isWithdrawalBatch || (res.statusSelesaiUpdatedCount ?? 0) > 0) {
          GoogleSheetClient.getInstance().invalidateClientSheetCache('Master_Siswa_XI');
          GoogleSheetClient.getInstance().invalidateClientSheetCache('Master_Siswa');
        }
        if (res.dudiContactSynced) {
          GoogleSheetClient.getInstance().invalidateClientSheetCache('Master_DUDI');
          GoogleSheetClient.getInstance().invalidateClientSheetCache('Data_Pengajuan_PKL');
        }
        invalidatePublicTeacherCaches();
        const gradeSuffix =
          (res.gradeSyncedCount ?? 0) > 0
            ? ` · ${res.gradeSyncedCount} nilai tersinkron`
            : '';
        const statusSuffix = isWithdrawalBatch ? ' · Status → Selesai PKL' : '';
        ToastManager.getInstance().update(
          toastId,
          isWithdrawalBatch
            ? 'Penarikan & Status Selesai PKL Tersimpan!'
            : 'Batch Monitoring Tersimpan di Server!',
          'success',
          `${payload?.nama_dudi || 'DUDI'} · ${res.savedCount || studentCount} siswa (${payload?.tahap_monitoring || ''})${gradeSuffix}${statusSuffix}`
        );
      } else {
        const failMsg =
          res?.message || 'Data batch belum terverifikasi tersimpan di server. Silakan kirim ulang.';
        ToastManager.getInstance().update(
          toastId,
          'Data Belum Tersimpan di Server',
          'error',
          failMsg
        );
        return {
          ...res,
          success: false,
          message: failMsg,
        };
      }

      return res;
    } catch (err: any) {
      ToastManager.getInstance().update(
        toastId,
        'Gagal Menyimpan Batch Monitoring',
        'error',
        err?.message || 'Periksa koneksi internet Anda atau hubungi Admin Hubin.'
      );
      throw err;
    }
  },

  async submitDeliveryValidation(payload: any): Promise<{
    success: boolean;
    verifiedInSpreadsheet?: boolean;
    sheetRowNumber?: number;
    savedAt?: string;
    dudiContactSynced?: boolean;
    dudiContact?: {
      namaPemimpin: string;
      pic: string;
      kontak: string;
      hariKerja?: string;
      jamKerja?: string;
    };
    savedCount: number;
    results: Array<{
      nis: string;
      namaSiswa: string;
      idPenempatan: string;
      idMonitoring: string;
      tanggal: string;
      ttdSiswa: string;
      catatan: string;
      status: string;
      sheetRowNumber?: number;
    }>;
    message: string;
  }> {
    const studentCount = Array.isArray(payload?.students) ? payload.students.length : 1;
    const toastId = ToastManager.getInstance().show(
      'Menyimpan Validasi & Pengantaran DUDI...',
      'pending',
      `Menyinkronkan data petugas ${payload?.nama_dudi || 'DUDI'} & ${studentCount} siswa ke Cloud Server`
    );

    try {
      const res = await callPublicEndpoint(
        () =>
          safeFetchJson('/api/public/submit-delivery', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }),
        () => directSubmitDeliveryValidation(payload)
      );

      const verifiedFlag: boolean | undefined = res?.verifiedInSpreadsheet;
      const isVerified = Boolean(res?.success) && verifiedFlag !== false;
      if (isVerified) {
        GoogleSheetClient.getInstance().invalidateClientSheetCache('Monitoring_5_Tahap');
        GoogleSheetClient.getInstance().invalidateClientSheetCache('Master_DUDI');
        GoogleSheetClient.getInstance().invalidateClientSheetCache('Data_Pengajuan_PKL');
        invalidatePublicTeacherCaches();
        ToastManager.getInstance().update(
          toastId,
          'Data Pengantaran Tersimpan di Server!',
          'success',
          `${payload?.nama_dudi || 'DUDI'} · ${res.savedCount || studentCount} siswa terverifikasi tersimpan di server`
        );
      } else {
        const failMsg =
          res?.message || 'Data pengantaran belum terverifikasi tersimpan di server. Silakan kirim ulang.';
        ToastManager.getInstance().update(
          toastId,
          'Data Belum Tersimpan di Server',
          'error',
          failMsg
        );
        return {
          ...res,
          success: false,
          message: failMsg,
        };
      }

      return res;
    } catch (err: any) {
      ToastManager.getInstance().update(
        toastId,
        'Gagal Menyimpan Pengantaran',
        'error',
        err?.message || 'Periksa koneksi internet Anda atau hubungi Admin Hubin.'
      );
      throw err;
    }
  },

  async updateMonitoringGrades(payload: {
    monitoring_id?: string;
    id_penempatan?: string;
    nis: string;
    nama_siswa: string;
    kelas?: string;
    jurusan?: string;
    dudi_id?: string;
    nama_dudi?: string;
    alamat_dudi?: string;
    guru_id?: string;
    guru_pembimbing?: string;
    tahap_monitoring?: string;
    tanggal?: string;
    nilai_k3lh: number;
    nilai_softskill: number;
    nilai_kompetensi_teknis: number;
    nilai_alur_bisnis: number;
  }): Promise<{
    success: boolean;
    nilaiSynced?: boolean;
    message: string;
    gradeSummary: {
      monitoringId?: string;
      k3lh: number;
      softskill: number;
      teknis: number;
      alurBisnis: number;
      rataRata: number;
      predikat: string;
      tahapDiinput?: string;
      tanggal?: string;
    };
  }> {
    const toastId = ToastManager.getInstance().show(
      'Menyimpan Perubahan Nilai ke Cloud Server...',
      'pending',
      `Memperbarui nilai PKL ${payload.nama_siswa} di Cloud Server`
    );

    try {
      const res = await callPublicEndpoint(
        () =>
          safeFetchJson('/api/public/update-grades', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }),
        () => directUpdateMonitoringGrades(payload)
      );

      if (res?.success) {
        GoogleSheetClient.getInstance().invalidateClientSheetCache('Monitoring_5_Tahap');
        if (res.nilaiSynced) {
          GoogleSheetClient.getInstance().invalidateClientSheetCache('data_plotting');
        }
        invalidatePublicTeacherCaches();
        ToastManager.getInstance().update(
          toastId,
          'Perubahan Nilai Tersimpan di Cloud Server!',
          'success',
          `${payload.nama_siswa}: Rata-rata ${res.gradeSummary?.rataRata ?? ''} (${
            res.gradeSummary?.predikat ?? ''
          })`
        );
        if (res.nilaiSynced) {
          ToastManager.getInstance().show(
            'Rekap Nilai Diperbarui di Server!',
            'success',
            `Nilai DUDI terbaru untuk ${payload.nama_siswa} (${res.gradeSummary?.rataRata}) telah disinkronkan ke Cloud Server.`
          );
        }
      } else {
        ToastManager.getInstance().update(
          toastId,
          'Gagal Memperbarui Nilai',
          'error',
          res?.message || 'Gagal menyimpan perubahan nilai ke Cloud Server.'
        );
      }

      return res;
    } catch (err: any) {
      ToastManager.getInstance().update(
        toastId,
        'Gagal Memperbarui Nilai',
        'error',
        err?.message || 'Periksa koneksi internet Anda atau hubungi Admin Hubin.'
      );
      throw err;
    }
  },
};
