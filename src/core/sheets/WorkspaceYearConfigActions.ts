import { ToastManager } from '../ToastManager';
import { normalizeMonitoringStageControl } from '../firebase/WorkspaceConfigStore';
import type { MonitoringStageControl } from '../types/schema';
import { normalizeGasUrl, safeFetchJson } from '../utils/safeFetchJson';

export interface AcademicYearConfig {
  year: string;
  label: string;
  spreadsheetId: string;
  spreadsheetName: string;
  spreadsheetUrl: string;
  formUrl?: string;
  formEditUrl?: string;
  driveFolderYearUrl?: string;
  isActive: boolean;
  createdAt?: string;
  totalSiswa?: number;
  totalDudi?: number;
}

export interface WorkspaceTemplateConfig {
  id: string;
  title: string;
  url: string;
  type: string;
  description: string;
}

export interface WorkspaceConfigMutableState {
  activeYear: string;
  spreadsheetId: string;
  spreadsheetName: string;
  spreadsheetUrl: string;
  gasDeployUrl: string;
  driveFolderUrl: string;
  isOnline: boolean;
  academicYears: AcademicYearConfig[];
  templates: WorkspaceTemplateConfig[];
  monitoringStageControl: MonitoringStageControl;
}

export interface WorkspaceConfigMutableHost {
  getState: () => WorkspaceConfigMutableState;
  setState: (
    patch: Partial<WorkspaceConfigMutableState & { lastTestedAt: string | null }>
  ) => void;
  persistToFirestoreAndNotify: () => Promise<void>;
  resolveAuthBearerToken: () => Promise<string | null>;
  pingGasConnection: (
    customGasUrl?: string,
    customSpreadsheetId?: string
  ) => Promise<{
    connected: boolean;
    title?: string;
    sheets?: string[];
    error?: string;
  }>;
}

export async function updateCentralLinksAction(
  host: WorkspaceConfigMutableHost,
  params: {
    spreadsheetId?: string;
    spreadsheetName?: string;
    spreadsheetUrl?: string;
    formUrl?: string;
    formEditUrl?: string;
    driveFolderUrl?: string;
  }
): Promise<boolean> {
  const toastId = ToastManager.getInstance().show(
    'Menyimpan ke Cloud Server...',
    'pending',
    'Memperbarui ID Database Server agar sinkron ke seluruh perangkat...'
  );

  try {
    const state = host.getState();
    let nextSpreadsheetId = state.spreadsheetId;
    let nextSpreadsheetName = state.spreadsheetName;
    let nextSpreadsheetUrl = state.spreadsheetUrl;
    let nextDriveFolderUrl = state.driveFolderUrl;
    let nextAcademicYears = state.academicYears;

    if (params.spreadsheetId !== undefined) {
      nextSpreadsheetId = params.spreadsheetId;
      nextSpreadsheetUrl =
        params.spreadsheetUrl ||
        (params.spreadsheetId ? `https://docs.google.com/spreadsheets/d/${params.spreadsheetId}` : '');
    }
    if (params.spreadsheetName !== undefined) {
      nextSpreadsheetName = params.spreadsheetName;
    }
    if (params.driveFolderUrl !== undefined) {
      nextDriveFolderUrl = params.driveFolderUrl;
    }

    const existingIdx = nextAcademicYears.findIndex((ay) => ay.year === state.activeYear);
    if (existingIdx !== -1) {
      nextAcademicYears = nextAcademicYears.map((ay) =>
        ay.year === state.activeYear
          ? {
              ...ay,
              ...(params.spreadsheetId ? { spreadsheetId: params.spreadsheetId } : {}),
              ...(params.spreadsheetName ? { spreadsheetName: params.spreadsheetName } : {}),
              ...(params.spreadsheetUrl
                ? { spreadsheetUrl: params.spreadsheetUrl }
                : params.spreadsheetId
                ? { spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${params.spreadsheetId}` }
                : {}),
              ...(params.formUrl !== undefined ? { formUrl: params.formUrl } : {}),
              ...(params.formEditUrl !== undefined ? { formEditUrl: params.formEditUrl } : {}),
              isActive: true,
            }
          : { ...ay, isActive: false }
      );
    } else if (nextSpreadsheetId) {
      nextAcademicYears = [
        {
          year: state.activeYear,
          label: `Tahun Ajaran ${state.activeYear} (Aktif)`,
          spreadsheetId: nextSpreadsheetId,
          spreadsheetName:
            nextSpreadsheetName || `Hubin_SMK_PGRI_2_Ponorogo_${state.activeYear.replace('/', '_')}`,
          spreadsheetUrl: nextSpreadsheetUrl,
          formUrl: params.formUrl || '',
          formEditUrl: params.formEditUrl || '',
          isActive: true,
          createdAt: new Date().toISOString(),
        },
        ...nextAcademicYears.map((ay) => ({ ...ay, isActive: false })),
      ];
    }

    host.setState({
      spreadsheetId: nextSpreadsheetId,
      spreadsheetName: nextSpreadsheetName,
      spreadsheetUrl: nextSpreadsheetUrl,
      driveFolderUrl: nextDriveFolderUrl,
      academicYears: nextAcademicYears,
    });

    await host.persistToFirestoreAndNotify();

    ToastManager.getInstance().update(
      toastId,
      'Konfigurasi Server Tersimpan!',
      'success',
      'Konfigurasi Database Cloud Server sinkron otomatis ke semua perangkat pengelola.'
    );
    return true;
  } catch (e: any) {
    ToastManager.getInstance().update(
      toastId,
      'Gagal Menyimpan Konfigurasi Server',
      'error',
      e?.message || 'Verifikasi Administrator diperlukan untuk mengubah konfigurasi server.'
    );
    return false;
  }
}

export async function switchAcademicYearAction(
  host: WorkspaceConfigMutableHost,
  year: string
): Promise<boolean> {
  const toastId = ToastManager.getInstance().show(
    'Mengganti Tahun Ajaran...',
    'pending',
    `Menghubungkan database ke Tahun Ajaran ${year}...`
  );

  try {
    const state = host.getState();
    const target = state.academicYears.find((ay) => ay.year === year);
    if (!target) {
      throw new Error(`Tahun ajaran ${year} belum terdaftar.`);
    }

    host.setState({
      activeYear: year,
      spreadsheetId: target.spreadsheetId,
      spreadsheetName: target.spreadsheetName,
      spreadsheetUrl: target.spreadsheetUrl,
      academicYears: state.academicYears.map((ay) => ({
        ...ay,
        isActive: ay.year === year,
      })),
    });

    await host.persistToFirestoreAndNotify();

    ToastManager.getInstance().update(
      toastId,
      `Tahun Ajaran Aktif: ${year}`,
      'success',
      `Cloud Server kini terhubung ke Database: ${target.spreadsheetName || `TA ${year}`}`
    );
    return true;
  } catch (err: any) {
    ToastManager.getInstance().update(
      toastId,
      'Gagal Mengganti Tahun Ajaran',
      'error',
      err?.message || 'Gagal menyimpan konfigurasi tahun ajaran ke server'
    );
    return false;
  }
}

export async function addNewAcademicYearAction(
  host: WorkspaceConfigMutableHost,
  year: string,
  spreadsheetId: string,
  spreadsheetUrl?: string,
  formUrl?: string,
  spreadsheetName?: string
): Promise<boolean> {
  const toastId = ToastManager.getInstance().show(
    'Mendaftarkan Tahun Ajaran Baru...',
    'pending',
    `Menyimpan konfigurasi Database Cloud Server TA ${year}...`
  );

  try {
    const state = host.getState();
    const cleanYear = year.trim();
    if (state.academicYears.find((ay) => ay.year === cleanYear)) {
      throw new Error(`Tahun ajaran ${cleanYear} sudah terdaftar.`);
    }

    const cleanId = spreadsheetId.trim();
    const newEntry: AcademicYearConfig = {
      year: cleanYear,
      label: `Tahun Ajaran ${cleanYear} (Aktif)`,
      spreadsheetId: cleanId,
      spreadsheetName:
        spreadsheetName || `Hubin_SMK_PGRI_2_Ponorogo_${cleanYear.replace('/', '_')}`,
      spreadsheetUrl: spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${cleanId}`,
      formUrl: formUrl || '',
      formEditUrl: '',
      driveFolderYearUrl: state.driveFolderUrl,
      isActive: true,
      createdAt: new Date().toISOString(),
    };

    host.setState({
      academicYears: [
        newEntry,
        ...state.academicYears.map((ay) => ({
          ...ay,
          isActive: false,
          label: ay.label.replace('(Aktif)', '(Arsip)'),
        })),
      ],
      activeYear: cleanYear,
      spreadsheetId: cleanId,
      spreadsheetName: newEntry.spreadsheetName,
      spreadsheetUrl: newEntry.spreadsheetUrl,
    });

    await host.persistToFirestoreAndNotify();

    ToastManager.getInstance().update(
      toastId,
      `Tahun Ajaran ${cleanYear} Tersimpan!`,
      'success',
      'Database Cloud Server baru terdaftar permanen & aktif di semua perangkat.'
    );
    return true;
  } catch (err: any) {
    ToastManager.getInstance().update(
      toastId,
      'Gagal Menambahkan Tahun Ajaran',
      'error',
      err?.message || 'Error menyimpan tahun ajaran'
    );
    return false;
  }
}

export async function createYearlySpreadsheetWithRolloverAction(
  host: WorkspaceConfigMutableHost,
  params: {
    year: string;
    copySheets: string[];
    targetSpreadsheetId?: string;
    spreadsheetTitle?: string;
    formUrl?: string;
    activateImmediately?: boolean;
  }
): Promise<{
  success: boolean;
  spreadsheetId?: string;
  spreadsheetName?: string;
  spreadsheetUrl?: string;
  driveFolderUrl?: string;
  seededCounts?: Record<string, number>;
  plantedFormulas?: number;
  error?: string;
}> {
  const state = host.getState();
  const cleanYear = params.year.trim();
  if (!/^[0-9]{4}\/[0-9]{4}$/.test(cleanYear)) {
    const msg = 'Format Tahun Ajaran wajib YYYY/YYYY (contoh: 2027/2028).';
    ToastManager.getInstance().show('Format Tahun Ajaran Salah', 'error', msg);
    return { success: false, error: msg };
  }
  if (state.academicYears.some((ay) => ay.year === cleanYear)) {
    const msg = `Tahun ajaran ${cleanYear} sudah terdaftar di Workspace.`;
    ToastManager.getInstance().show('Tahun Ajaran Sudah Ada', 'error', msg);
    return { success: false, error: msg };
  }

  const toastId = ToastManager.getInstance().show(
    `Menyiapkan Database TA ${cleanYear}...`,
    'pending',
    'Membuat Spreadsheet 12-sheet baru, menyalin master terpilih, dan menanam ARRAYFORMULA relasional...'
  );

  try {
    const bearerToken = await host.resolveAuthBearerToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (bearerToken) {
      headers.Authorization = `Bearer ${bearerToken}`;
    }

    const { ok, status, data: resJson } = await safeFetchJson('/api/admin/rollover-year', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        year: cleanYear,
        copySheets: params.copySheets,
        targetSpreadsheetId: params.targetSpreadsheetId?.trim() || undefined,
        spreadsheetTitle: params.spreadsheetTitle?.trim() || undefined,
      }),
    });

    if (!ok || !resJson?.success || !resJson?.spreadsheetId) {
      throw new Error(
        resJson?.message || `Gagal membuat Spreadsheet tahun ajaran baru (HTTP ${status}).`
      );
    }

    const latestState = host.getState();
    const activateNow = params.activateImmediately !== false;
    const newEntry: AcademicYearConfig = {
      year: cleanYear,
      label: activateNow
        ? `Tahun Ajaran ${cleanYear} (Aktif)`
        : `Tahun Ajaran ${cleanYear} (Siap)`,
      spreadsheetId: String(resJson.spreadsheetId),
      spreadsheetName:
        String(resJson.spreadsheetName || '') ||
        `Hubin_SMK_PGRI_2_Ponorogo_${cleanYear.replace('/', '_')}`,
      spreadsheetUrl:
        String(resJson.spreadsheetUrl || '') ||
        `https://docs.google.com/spreadsheets/d/${resJson.spreadsheetId}`,
      formUrl: params.formUrl?.trim() || '',
      formEditUrl: '',
      driveFolderYearUrl: String(resJson.driveFolderUrl || latestState.driveFolderUrl || ''),
      isActive: activateNow,
      createdAt: new Date().toISOString(),
    };

    const patch: Partial<WorkspaceConfigMutableState> = {};
    if (!latestState.driveFolderUrl && resJson.driveFolderUrl) {
      patch.driveFolderUrl = String(resJson.driveFolderUrl);
    }

    if (activateNow) {
      patch.academicYears = [
        newEntry,
        ...latestState.academicYears.map((ay) => ({
          ...ay,
          isActive: false,
          label: ay.label.replace('(Aktif)', '(Arsip)'),
        })),
      ];
      patch.activeYear = cleanYear;
      patch.spreadsheetId = newEntry.spreadsheetId;
      patch.spreadsheetName = newEntry.spreadsheetName;
      patch.spreadsheetUrl = newEntry.spreadsheetUrl;
    } else {
      patch.academicYears = [newEntry, ...latestState.academicYears];
    }

    host.setState(patch);
    await host.persistToFirestoreAndNotify();

    const copiedSummary = Object.entries(resJson.seededCounts || {})
      .map(([k, v]) => `${k}: ${v}`)
      .join(', ');

    ToastManager.getInstance().update(
      toastId,
      `Database TA ${cleanYear} Siap Digunakan!`,
      'success',
      copiedSummary
        ? `Master tersalin (${copiedSummary}) & ${resJson.plantedFormulas || 0} formula relasional aktif.`
        : `${resJson.plantedFormulas || 0} formula relasional & 12 tabel siap digunakan.`
    );

    return {
      success: true,
      spreadsheetId: newEntry.spreadsheetId,
      spreadsheetName: newEntry.spreadsheetName,
      spreadsheetUrl: newEntry.spreadsheetUrl,
      driveFolderUrl: newEntry.driveFolderYearUrl,
      seededCounts: resJson.seededCounts,
      plantedFormulas: resJson.plantedFormulas,
    };
  } catch (err: any) {
    const errMsg = err?.message || 'Gagal menyiapkan Spreadsheet Tahun Ajaran baru.';
    ToastManager.getInstance().update(toastId, `Gagal Roll-over TA ${cleanYear}`, 'error', errMsg);
    return { success: false, error: errMsg };
  }
}

export async function saveCentralConfigAction(
  host: WorkspaceConfigMutableHost,
  spreadsheetId: string,
  gasDeployUrl: string,
  driveFolderUrl?: string,
  spreadsheetName?: string
): Promise<boolean> {
  const toastId = ToastManager.getInstance().show(
    'Menyimpan Konfigurasi Server...',
    'pending',
    'Menyinkronkan pengaturan Database & Endpoint Cloud Server untuk semua perangkat...'
  );

  try {
    const state = host.getState();
    const nextSpreadsheetId = spreadsheetId.trim();
    const nextSpreadsheetUrl = nextSpreadsheetId
      ? `https://docs.google.com/spreadsheets/d/${nextSpreadsheetId}`
      : '';
    const nextSpreadsheetName =
      spreadsheetName !== undefined ? spreadsheetName : state.spreadsheetName;
    const nextGasDeployUrl = normalizeGasUrl(gasDeployUrl);
    const nextDriveFolderUrl =
      driveFolderUrl !== undefined ? driveFolderUrl.trim() : state.driveFolderUrl;

    const hasActive = state.academicYears.some((ay) => ay.year === state.activeYear);
    let nextAcademicYears = state.academicYears;
    if (hasActive) {
      nextAcademicYears = state.academicYears.map((ay) =>
        ay.year === state.activeYear
          ? {
              ...ay,
              spreadsheetId: nextSpreadsheetId,
              spreadsheetName: nextSpreadsheetName || ay.spreadsheetName,
              spreadsheetUrl: nextSpreadsheetUrl,
              isActive: true,
            }
          : { ...ay, isActive: false }
      );
    } else if (nextSpreadsheetId) {
      nextAcademicYears = [
        {
          year: state.activeYear,
          label: `Tahun Ajaran ${state.activeYear} (Aktif)`,
          spreadsheetId: nextSpreadsheetId,
          spreadsheetName:
            nextSpreadsheetName || `Hubin_SMK_PGRI_2_Ponorogo_${state.activeYear.replace('/', '_')}`,
          spreadsheetUrl: nextSpreadsheetUrl,
          isActive: true,
          createdAt: new Date().toISOString(),
        },
        ...state.academicYears,
      ];
    }

    host.setState({
      spreadsheetId: nextSpreadsheetId,
      spreadsheetUrl: nextSpreadsheetUrl,
      spreadsheetName: nextSpreadsheetName,
      gasDeployUrl: nextGasDeployUrl,
      driveFolderUrl: nextDriveFolderUrl,
      academicYears: nextAcademicYears,
    });

    await host.persistToFirestoreAndNotify();

    ToastManager.getInstance().update(
      toastId,
      'Konfigurasi Server Tersimpan!',
      'success',
      'Seluruh perangkat kini terhubung ke Database Cloud Server yang sama.'
    );
    return true;
  } catch (err: any) {
    ToastManager.getInstance().update(
      toastId,
      'Gagal Menyimpan Konfigurasi Server',
      'error',
      err?.message || 'Verifikasi Administrator diperlukan untuk menyimpan konfigurasi server.'
    );
    return false;
  }
}

export async function updateTemplatesAction(
  host: WorkspaceConfigMutableHost,
  templates: WorkspaceTemplateConfig[]
): Promise<boolean> {
  const toastId = ToastManager.getInstance().show(
    'Menyimpan Template Dokumen...',
    'pending',
    'Menyinkronkan template dokumen resmi ke Konfigurasi Server...'
  );

  try {
    host.setState({ templates });
    await host.persistToFirestoreAndNotify();

    ToastManager.getInstance().update(
      toastId,
      'Template Dokumen Tersimpan!',
      'success',
      'Seluruh ID template dokumen kini tersimpan permanen di Cloud Server untuk semua perangkat.'
    );
    return true;
  } catch (e: any) {
    ToastManager.getInstance().update(
      toastId,
      'Gagal Menyimpan Template',
      'error',
      e?.message || 'Verifikasi Administrator diperlukan.'
    );
    return false;
  }
}

export async function updateMonitoringStageControlAction(
  host: WorkspaceConfigMutableHost,
  control: MonitoringStageControl
): Promise<boolean> {
  const toastId = ToastManager.getInstance().show(
    'Menyimpan Pengaturan Tahap Monitoring...',
    'pending',
    'Menyinkronkan kebijakan kunci/buka tahap monitoring ke Cloud Server...'
  );

  try {
    const normalized = normalizeMonitoringStageControl(control);
    host.setState({ monitoringStageControl: normalized });
    await host.persistToFirestoreAndNotify();

    ToastManager.getInstance().update(
      toastId,
      'Pengaturan Tahap Monitoring Tersimpan!',
      'success',
      normalized.requireSequential
        ? `Mode Berurutan aktif (${normalized.unlockedStages.length} tahap terbuka).`
        : `Mode Transisi aktif (${normalized.unlockedStages.length} tahap bisa langsung diisi).`
    );
    return true;
  } catch (e: any) {
    ToastManager.getInstance().update(
      toastId,
      'Gagal Menyimpan Pengaturan Tahap',
      'error',
      e?.message || 'Verifikasi SuperAdmin Google diperlukan untuk menyimpan kebijakan monitoring.'
    );
    return false;
  }
}

export async function testConnectionAction(
  host: WorkspaceConfigMutableHost,
  customGasUrl?: string,
  customSpreadsheetId?: string
): Promise<{ success: boolean; message: string; title?: string; sheets?: string[] }> {
  const targetGas = normalizeGasUrl(customGasUrl ?? host.getState().gasDeployUrl);
  const toastId = ToastManager.getInstance().show(
    'Menguji Koneksi Cloud Server...',
    'pending',
    'Memeriksa koneksi ke endpoint Database Cloud Server...'
  );

  if (!targetGas) {
    ToastManager.getInstance().update(
      toastId,
      'Endpoint Server Belum Diisi',
      'error',
      'Masukkan URL Endpoint Server (/exec) pada Konfigurasi Server.'
    );
    return { success: false, message: 'URL Endpoint Server (/exec) belum diatur.' };
  }

  const pingRes = await host.pingGasConnection(targetGas, customSpreadsheetId);
  if (pingRes.connected) {
    const now = new Date().toLocaleTimeString('id-ID');
    host.setState({ lastTestedAt: now });
    const sheetCountNote =
      Array.isArray(pingRes.sheets) && pingRes.sheets.length > 0
        ? ` — ${pingRes.sheets.length} tabel server terdeteksi`
        : '';

    ToastManager.getInstance().update(
      toastId,
      'Koneksi Cloud Server Berhasil!',
      'success',
      `Terhubung ke "${pingRes.title || 'Database Cloud Server'}"${sheetCountNote} (${now})`
    );
    return {
      success: true,
      title: pingRes.title,
      sheets: pingRes.sheets,
      message: `Terhubung ke Cloud Server "${pingRes.title || 'Database Server'}"${sheetCountNote}.`,
    };
  }

  const msg =
    pingRes.error || 'Pastikan Endpoint Server disetel dengan akses "Anyone (Siapa saja)".';
  ToastManager.getInstance().update(toastId, 'Gagal Menghubungi Cloud Server', 'error', msg);
  return { success: false, message: msg };
}

export async function triggerAutoGenerateAllSheetsAndFormAction(
  host: WorkspaceConfigMutableHost,
  targetSpreadsheetId?: string
): Promise<{ success: boolean; message: string; formUrl?: string; spreadsheetUrl?: string }> {
  const state = host.getState();
  const sId = targetSpreadsheetId || state.spreadsheetId;
  const toastId = ToastManager.getInstance().show(
    'Inisialisasi Tabel Cloud Server...',
    'pending',
    `Menyiapkan struktur tabel terpisah untuk TA ${state.activeYear}...`
  );

  if (state.gasDeployUrl && state.isOnline) {
    try {
      const gasUrl = normalizeGasUrl(state.gasDeployUrl);
      const { ok, data: resJson } = await safeFetchJson(gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'SETUP_ALL_SHEETS_AND_FORM',
          spreadsheetId: sId,
          year: state.activeYear,
        }),
      });

      if (ok && !resJson?.error) {
        ToastManager.getInstance().update(
          toastId,
          'Struktur Cloud Server Siap!',
          'success',
          'Seluruh tabel server dan formulir pendaftaran berhasil disiapkan.'
        );
        return {
          success: true,
          message: 'Berhasil menyiapkan seluruh struktur tabel pada Database Cloud Server.',
          formUrl: resJson.formUrl,
          spreadsheetUrl:
            resJson.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${sId}`,
        };
      }
    } catch (err: any) {
      console.warn('GAS auto-generate fetch failed:', err);
    }
  }

  ToastManager.getInstance().update(
    toastId,
    'Gunakan Template Excel atau Skrip Inisialisasi',
    'info',
    'Unduh file Master Excel (.xlsx) atau jalankan skrip inisialisasi pada Konfigurasi Server.'
  );

  return {
    success: false,
    message:
      'Gunakan tab "Download File Master Excel (.xlsx)" atau jalankan skrip di tab "Skrip API Integrasi Server".',
    spreadsheetUrl: sId ? `https://docs.google.com/spreadsheets/d/${sId}` : undefined,
  };
}
