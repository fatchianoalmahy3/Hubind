import { GoogleDriveSheetService } from '../GoogleDriveSheetService';
import type {
  Jurusan,
  MonitoringStageControl,
  PenarikanJurnalStatus,
  PenarikanKemitraanRating,
  PenarikanSertifikatStatus,
} from '../types/schema';
import { getTodayWibIsoDate, normalizeToIsoDate } from '../utils/dateHelpers';
import { stripNisSymbols } from '../utils/nisHelpers';
import { normalizeStr, pickField } from '../utils/rowFieldHelpers';
import {
  parseKompetensiList,
  parseKondisiBengkel,
  serializeFormat0701Tag,
  serializeKompetensiList,
  serializeKondisiBengkel,
  serializePenarikanTag,
  stripStructuredTagsFromNote,
} from './format0701Parser';
import { calculateEqualWeightedAverage, getPredikatFromScore } from './gradeParser';
import {
  extractStageNumber,
  getPreviousEnabledStage,
  getStageValueByNumber,
  resolveIssuedStagesForDudi,
  resolveMonitoringStagePolicy,
} from './stagePolicy';
import { buildStudentMonitoringSummary } from './studentSummaryBuilder';

export class MonitoringWorkflowError extends Error {
  readonly statusCode: number;
  readonly code?: string;

  constructor(statusCode: number, message: string, code?: string) {
    super(message);
    this.name = 'MonitoringWorkflowError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface MonitoringWriteReceipt {
  verified: boolean;
  sheetRowNumber?: number;
  savedAt?: string;
}

export interface SyncDudiContactWorkflowInput {
  dudiId?: string;
  namaDudi?: string;
  alamatDudi?: string;
  pemimpin: string;
  pic: string;
  telp: string;
  hariKerja?: string;
  jamKerja?: string;
  allowPartialFallback: boolean;
}

export interface UpsertGradeWorkflowInput {
  cleanNis: string;
  idPenempatan: string;
  idDudi?: string;
  namaSiswa: string;
  jurusan: string;
  kelas: string;
  namaDudi: string;
  k3lh: number;
  softskill: number;
  teknis: number;
  alurBisnis: number;
  avgScore: number;
  tglVal: string;
  statusPenempatan?: string;
}

export interface MonitoringWorkflowAdapter {
  getStageControl: () => Promise<MonitoringStageControl>;
  fetchBatchSheets: (sheets: string[], freshSheets: string[]) => Promise<Record<string, any[]>>;
  fetchLiveSheet: (sheetName: string, forceRefresh?: boolean) => Promise<any[]>;
  writeSingleMonitoring: (
    action: 'CREATE' | 'UPDATE',
    row: Record<string, any>
  ) => Promise<MonitoringWriteReceipt>;
  writeMonitoringBatch: (params: {
    rowsToCreate: any[];
    rowsToUpdate: any[];
    orderedWrites: Array<{ action: 'CREATE' | 'UPDATE'; row: Record<string, any>; index: number }>;
  }) => Promise<{
    lastReceipt: MonitoringWriteReceipt;
    receiptByIndex: Record<number, MonitoringWriteReceipt>;
  }>;
  syncDudiContact: (input: SyncDudiContactWorkflowInput) => Promise<boolean>;
  upsertNilaiDanSertifikat: (input: UpsertGradeWorkflowInput) => Promise<boolean>;
  syncStudentsCompletedPklStatus: (params: {
    nisList: string[];
    placementIds: string[];
  }) => Promise<number>;
  runSideEffectsConcurrently?: boolean;
}

function buildJurusanCatalog(rows: any[]): Jurusan[] {
  return (Array.isArray(rows) ? rows : []).map((j: any) => ({
    id: pickField(j, 'ID', 'id'),
    kode: pickField(j, 'Kode_Jurusan', 'Kode', 'kode', 'kodeJurusan'),
    nama: pickField(j, 'Nama_Jurusan', 'Nama', 'nama', 'namaJurusan'),
    namaKakomli: '',
    kontakWA: '',
    kuotaSiswa: 0,
    totalTerdaftar: 0,
  }));
}

async function resolveDudiIdFallback(
  adapter: MonitoringWorkflowAdapter,
  currentId: string,
  namaDudi: string
): Promise<string> {
  if (currentId || !namaDudi) return currentId;
  const dudiRows = await adapter.fetchLiveSheet('Master_DUDI', false).catch(() => [] as any[]);
  const targetDudiNorm = normalizeStr(namaDudi);
  const matchedDudi = dudiRows.find(
    (d: any) => normalizeStr(pickField(d, 'Nama_DUDI', 'namaDudi')) === targetDudiNorm
  );
  return matchedDudi ? pickField(matchedDudi, 'ID', 'id') || currentId : currentId;
}

function findMatchingMonitoringRow(
  monRows: any[],
  stageNum: number,
  cleanNis: string,
  idPenempatan: string,
  existingMonId?: string
): any | undefined {
  return monRows.find((r: any) => {
    const rMonId = pickField(r, 'ID_Monitoring', 'idMonitoring', 'id');
    if (existingMonId && rMonId === existingMonId) return true;
    const rStage = extractStageNumber(pickField(r, 'Tahap', 'tahap'));
    if (rStage !== stageNum) return false;
    const rNisRaw = pickField(r, 'NIS', 'nis');
    const rNisDigits = stripNisSymbols(rNisRaw) || rNisRaw;
    const rPlt = pickField(r, 'ID_Penempatan', 'idPenempatan');
    return Boolean(
      (cleanNis && rNisDigits === cleanNis) || (idPenempatan && rPlt === idPenempatan)
    );
  });
}

function generateMonitoringId(): string {
  return `MON-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
}

function buildDudiContactSummary(input: {
  pemimpin: string;
  pic: string;
  telp: string;
  hariKerja?: string;
  jamKerja?: string;
}) {
  if (!input.pemimpin && !input.pic && !input.telp && !input.hariKerja && !input.jamKerja) {
    return undefined;
  }
  return {
    namaPemimpin: input.pemimpin,
    pic: input.pic,
    kontak: input.telp,
    ...(input.hariKerja ? { hariKerja: input.hariKerja } : {}),
    ...(input.jamKerja ? { jamKerja: input.jamKerja } : {}),
  };
}

export async function executeSubmitMonitoringWorkflow(
  payload: any,
  adapter: MonitoringWorkflowAdapter
) {
  if (!payload?.nis || !payload?.nama_siswa || !payload?.tahap_monitoring) {
    throw new MonitoringWorkflowError(400, 'NIS, Nama Siswa, dan Tahap Monitoring wajib diisi.');
  }

  const cleanNis = stripNisSymbols(payload.nis) || String(payload.nis).trim();
  const inputIdPenempatan = String(payload.id_penempatan || '').trim();
  let existingMonId = String(payload.existing_monitoring_id || '').trim();
  const tglVal = normalizeToIsoDate(payload.tanggal) || getTodayWibIsoDate();

  const bukuLaporan = String(payload.buku_laporan || '').trim().toUpperCase();
  const aktivitasDp = String(payload.aktivitas_dp || '').trim();
  const aktivitasMt = String(payload.aktivitas_mt || '').trim();
  const aktivitasKrt = String(payload.aktivitas_krt || '').trim();
  const kompetensiArr = parseKompetensiList(payload.kompetensi_siswa);
  const kompetensiSerialized = serializeKompetensiList(kompetensiArr);
  const kondisiCheck = parseKondisiBengkel(payload.kondisi_bengkel);
  const kondisiSerialized = serializeKondisiBengkel(kondisiCheck);
  const ttdSiswaRaw = String(payload.ttd_siswa || '').trim();
  const safeTtdSiswa = ttdSiswaRaw.startsWith('svgpath:') ? ttdSiswaRaw : '';

  const cleanUserNote = stripStructuredTagsFromNote(payload.catatan_perkembangan);
  const f0701Tag = serializeFormat0701Tag({
    bukuLaporan,
    dp: aktivitasDp,
    mt: aktivitasMt,
    krt: aktivitasKrt,
    kompetensiList: kompetensiArr,
    kondisiBengkel: kondisiCheck,
  });
  const noteCombined = [cleanUserNote, f0701Tag].filter(Boolean).join(' ').trim();

  const stageStr = String(payload.tahap_monitoring);
  const stageNum = extractStageNumber(stageStr);
  if (stageNum < 1 || stageNum > 8) {
    throw new MonitoringWorkflowError(
      400,
      'Tahap Monitoring tidak valid (harus Tahap 1 sampai Tahap 8).'
    );
  }

  const stageControl = await adapter.getStageControl();
  const hasPerJurusan = Boolean(
    stageControl.perJurusan && Object.keys(stageControl.perJurusan).length > 0
  );
  const sheetsToFetch = [
    ...(stageControl.requireIssuedLetter !== false ? ['Log_Penerbitan_Surat'] : []),
    ...(hasPerJurusan ? ['Master_Jurusan'] : []),
    'Monitoring_5_Tahap',
  ];
  const precheckSheets = await adapter
    .fetchBatchSheets(sheetsToFetch, ['Log_Penerbitan_Surat', 'Monitoring_5_Tahap'])
    .catch(() => ({} as Record<string, any[]>));

  const jurusanCatalog = buildJurusanCatalog(precheckSheets['Master_Jurusan'] || []);
  const studentPolicy = resolveMonitoringStagePolicy(
    stageControl,
    String(payload.jurusan || ''),
    jurusanCatalog
  );

  if (!studentPolicy.enabledStages.includes(stageNum)) {
    throw new MonitoringWorkflowError(
      403,
      `${stageStr} tidak termasuk tahapan monitoring aktif untuk jurusan ${
        studentPolicy.jurusanCode || String(payload.jurusan || 'ini')
      }.`,
      'STAGE_DISABLED_FOR_JURUSAN'
    );
  }

  if (!studentPolicy.unlockedStages.includes(stageNum)) {
    throw new MonitoringWorkflowError(
      403,
      stageControl.lockedReason
        ? `${stageStr} sedang dikunci oleh SuperAdmin (${stageControl.lockedReason}).`
        : `${stageStr} sedang dikunci sementara oleh SuperAdmin. Riwayat yang sudah tersimpan hanya dapat dilihat (Read-Only).`,
      'STAGE_GLOBALLY_LOCKED'
    );
  }

  if (stageControl.requireIssuedLetter !== false) {
    const { issuedStages } = resolveIssuedStagesForDudi(
      precheckSheets['Log_Penerbitan_Surat'] || [],
      String(payload.dudi_id || ''),
      String(payload.nama_dudi || '')
    );
    if (!issuedStages.includes(stageNum)) {
      throw new MonitoringWorkflowError(
        403,
        `Surat ${stageStr} untuk DUDI "${String(payload.nama_dudi || 'ini').trim()}" belum diterbitkan Admin Hubin di Pusat Dokumen. Harap konfirmasi penerbitan surat terlebih dahulu.`,
        'LETTER_NOT_ISSUED'
      );
    }
  }

  const monRows = precheckSheets['Monitoring_5_Tahap'] || [];
  const prevEnabledStage = getPreviousEnabledStage(studentPolicy.enabledStages, stageNum);
  if (studentPolicy.requireSequential && prevEnabledStage !== null) {
    const summary = buildStudentMonitoringSummary(
      {
        nis: cleanNis,
        nama: String(payload.nama_siswa || ''),
        idPenempatan: inputIdPenempatan,
        dudi_name: String(payload.nama_dudi || ''),
      },
      monRows,
      []
    );
    if (!summary.completedStages.includes(prevEnabledStage)) {
      const prevStageLabel = getStageValueByNumber(prevEnabledStage);
      throw new MonitoringWorkflowError(
        400,
        `${stageStr} masih terkunci. Harap isi dan simpan ${prevStageLabel} untuk ${payload.nama_siswa} terlebih dahulu.`,
        'STAGE_LOCKED'
      );
    }
  }

  const matchedExistingRow = findMatchingMonitoringRow(
    monRows,
    stageNum,
    cleanNis,
    inputIdPenempatan,
    existingMonId
  );
  if (matchedExistingRow) {
    existingMonId =
      pickField(matchedExistingRow, 'ID_Monitoring', 'idMonitoring', 'id') || existingMonId;
  }

  const isUpdate = Boolean(existingMonId);
  const idMonitoring = existingMonId || generateMonitoringId();

  const inputPemimpin = String(payload.nama_pemimpin || '').trim();
  const inputPic = String(payload.nama_pic || '').trim();
  const inputTelpDudi = String(payload.no_telp_dudi || '').trim();
  const inputHariKerja = String(payload.hari_kerja || '').trim();
  const inputJamKerja = String(payload.jam_kerja || '').trim();
  const inputTelpDigits = inputTelpDudi.replace(/\D/g, '');
  if (stageNum === 1 || payload.dudi_contact_submitted) {
    if (
      !inputPemimpin ||
      inputPemimpin === '-' ||
      !inputPic ||
      inputPic === '-' ||
      inputTelpDigits.length < 7
    ) {
      throw new MonitoringWorkflowError(
        400,
        'Nama Pemimpin DUDI, Nama PIC/Pendamping, dan No. Telp/WhatsApp DUDI wajib diisi lengkap.',
        'DUDI_CONTACT_REQUIRED'
      );
    }
    if (payload.dudi_contact_submitted && payload.spelling_confirmed !== true) {
      throw new MonitoringWorkflowError(
        400,
        'Harap centang konfirmasi kebenaran data dan ejaan sebelum menyimpan.',
        'SPELLING_CONFIRMATION_REQUIRED'
      );
    }
  }

  const sakit = Math.max(0, Math.round(Number(payload.sakit ?? 0) || 0));
  const izin = Math.max(0, Math.round(Number(payload.izin ?? 0) || 0));
  const alpha = Math.max(0, Math.round(Number(payload.alpha ?? 0) || 0));
  const nilaiMuncul = Boolean(payload.nilai_pkl_muncul);

  let k3lh = 0;
  let softskill = 0;
  let teknis = 0;
  let alurBisnis = 0;
  let avgScore = 0;
  if (nilaiMuncul) {
    k3lh = Math.min(100, Math.max(0, Number(payload.nilai_k3lh ?? 0) || 0));
    softskill = Math.min(100, Math.max(0, Number(payload.nilai_softskill ?? 0) || 0));
    teknis = Math.min(100, Math.max(0, Number(payload.nilai_kompetensi_teknis ?? 0) || 0));
    alurBisnis = Math.min(100, Math.max(0, Number(payload.nilai_alur_bisnis ?? 0) || 0));
    avgScore = calculateEqualWeightedAverage(k3lh, softskill, teknis, alurBisnis);
  }

  const resolvedDudiId = await resolveDudiIdFallback(
    adapter,
    String(payload.dudi_id || '').trim(),
    String(payload.nama_dudi || '')
  );

  const idPenempatan = String(payload.id_penempatan || `PLT-${cleanNis}`);
  const sheetRow: Record<string, any> = {
    id: idMonitoring,
    ID_Monitoring: idMonitoring,
    idMonitoring,
    ID_Penempatan: idPenempatan,
    idPenempatan,
    ID_DUDI: resolvedDudiId,
    idDudi: resolvedDudiId,
    DUDI_Tujuan: String(payload.nama_dudi || ''),
    dudiTujuan: String(payload.nama_dudi || ''),
    Alamat_DUDI: String(payload.alamat_dudi || ''),
    alamatDudi: String(payload.alamat_dudi || ''),
    NIS: cleanNis,
    nis: cleanNis,
    Nama_Siswa: String(payload.nama_siswa || ''),
    namaSiswa: String(payload.nama_siswa || ''),
    Jurusan: String(payload.jurusan || ''),
    jurusan: String(payload.jurusan || ''),
    ID_Guru_Pendamping: String(payload.guru_id || ''),
    idGuruPendamping: String(payload.guru_id || ''),
    Guru_Pendamping: String(payload.guru_pembimbing || ''),
    guruPendamping: String(payload.guru_pembimbing || ''),
    Tahap: stageStr,
    tahap: stageStr,
    Tanggal_Kunjungan: tglVal,
    tanggalKunjungan: tglVal,
    Sakit: sakit,
    sakit,
    Izin: izin,
    izin,
    Alpha: alpha,
    alpha,
    Nilai_PKL_Muncul: nilaiMuncul ? 'Ya' : 'Belum',
    nilaiPklMuncul: nilaiMuncul,
    Nilai_K3LH: nilaiMuncul ? k3lh : '',
    nilaiK3lh: nilaiMuncul ? k3lh : '',
    Nilai_Softskills: nilaiMuncul ? softskill : '',
    Nilai_Softskill: nilaiMuncul ? softskill : '',
    nilaiSoftskill: nilaiMuncul ? softskill : '',
    Nilai_Hardskills: nilaiMuncul ? teknis : '',
    Nilai_Kompetensi_Teknis: nilaiMuncul ? teknis : '',
    nilaiKompetensiTeknis: nilaiMuncul ? teknis : '',
    Nilai_Alur_Bisnis_Dunia_Kerja: nilaiMuncul ? alurBisnis : '',
    Nilai_Alur_Bisnis: nilaiMuncul ? alurBisnis : '',
    nilaiAlurBisnis: nilaiMuncul ? alurBisnis : '',
    Nilai_rata_rata: nilaiMuncul ? avgScore : '',
    Nilai_Rata_Rata: nilaiMuncul ? avgScore : '',
    nilaiRataRata: nilaiMuncul ? avgScore : '',
    Catatan_Kunjungan: noteCombined,
    catatanKunjungan: noteCombined,
    Buku_Laporan: bukuLaporan,
    bukuLaporan,
    Aktivitas_DP: aktivitasDp,
    aktivitasDp,
    Aktivitas_MT: aktivitasMt,
    aktivitasMt,
    Aktivitas_KRT: aktivitasKrt,
    aktivitasKrt,
    Kompetensi_Didapat: kompetensiSerialized,
    kompetensiDidapat: kompetensiSerialized,
    Kondisi_Bengkel: kondisiSerialized,
    kondisiBengkel: kondisiSerialized,
    TTD_Siswa: safeTtdSiswa,
    ttdSiswa: safeTtdSiswa,
    Foto_Bukti_Drive: '',
    fotoBuktiUrl: '',
    Nilai_DUDI_Terkumpul: nilaiMuncul && avgScore > 0 ? 'Ya' : 'Belum',
    nilaiDudiTerkumpul: nilaiMuncul && avgScore > 0,
    Blangko_Sertifikat_Bawa: stageNum >= studentPolicy.gradeStage ? 'Ya' : 'Belum',
    blangkoSertifikatBawa: stageNum >= studentPolicy.gradeStage,
    Status_Tahap: 'Terlaksana',
    statusTahap: 'Terlaksana',
  };

  const persistedMonitoring = GoogleDriveSheetService.getInstance().stripFormulaManagedFields(
    'Monitoring_5_Tahap',
    matchedExistingRow?._sheetRowNumber
      ? { ...sheetRow, _sheetRowNumber: matchedExistingRow._sheetRowNumber }
      : sheetRow
  );
  const writeReceipt = await adapter.writeSingleMonitoring(
    isUpdate ? 'UPDATE' : 'CREATE',
    persistedMonitoring
  );

  let dudiContactSynced = false;
  let gradeSynced = false;
  const sideEffects: Array<() => Promise<void>> = [];

  if (inputPemimpin || inputPic || inputTelpDudi || inputHariKerja || inputJamKerja) {
    sideEffects.push(async () => {
      try {
        dudiContactSynced = await adapter.syncDudiContact({
          dudiId: resolvedDudiId || payload.dudi_id,
          namaDudi: payload.nama_dudi,
          alamatDudi: payload.alamat_dudi,
          pemimpin: inputPemimpin,
          pic: inputPic,
          telp: inputTelpDudi,
          hariKerja: inputHariKerja || undefined,
          jamKerja: inputJamKerja || undefined,
          allowPartialFallback: true,
        });
      } catch {
        // Non-blocking sync warning
      }
    });
  }

  if (nilaiMuncul && avgScore > 0) {
    sideEffects.push(async () => {
      try {
        gradeSynced = await adapter.upsertNilaiDanSertifikat({
          cleanNis,
          idPenempatan,
          idDudi: resolvedDudiId,
          namaSiswa: String(payload.nama_siswa || ''),
          jurusan: String(payload.jurusan || ''),
          kelas: String(payload.kelas || '-'),
          namaDudi: String(payload.nama_dudi || ''),
          k3lh,
          softskill,
          teknis,
          alurBisnis,
          avgScore,
          tglVal,
        });
      } catch {
        // Non-blocking sync warning
      }
    });
  }

  if (sideEffects.length > 0) {
    if (adapter.runSideEffectsConcurrently) {
      await Promise.all(sideEffects.map((fn) => fn()));
    } else {
      for (const fn of sideEffects) await fn();
    }
  }

  if (!writeReceipt.verified) {
    throw new MonitoringWorkflowError(
      502,
      'Data belum terverifikasi tersimpan di server. Silakan kirim ulang.',
      'SERVER_VERIFICATION_FAILED'
    );
  }

  return {
    success: true,
    verifiedInSpreadsheet: Boolean(writeReceipt.verified),
    sheetRowNumber: writeReceipt.sheetRowNumber,
    savedAt: writeReceipt.savedAt,
    gradeSynced,
    dudiContactSynced,
    dudiContact: buildDudiContactSummary({
      pemimpin: inputPemimpin,
      pic: inputPic,
      telp: inputTelpDudi,
      hariKerja: inputHariKerja,
      jamKerja: inputJamKerja,
    }),
    message: `Data ${stageStr} berhasil ${isUpdate ? 'diperbarui' : 'disimpan'} ke Cloud Server.`,
    monitoring: sheetRow,
  };
}

export async function executeSubmitMonitoringBatchWorkflow(
  payload: any,
  adapter: MonitoringWorkflowAdapter
) {
  const targetDudiId = String(payload?.dudi_id || '').trim();
  const targetDudiNama = String(payload?.nama_dudi || '').trim();
  const stageStrInput = String(payload?.tahap_monitoring || '').trim();
  const stageNum = extractStageNumber(stageStrInput);
  const tglVal = normalizeToIsoDate(payload?.tanggal) || getTodayWibIsoDate();
  const rawStudents = Array.isArray(payload?.students) ? payload.students : [];

  if (!targetDudiId && !targetDudiNama) {
    throw new MonitoringWorkflowError(400, 'Identitas DUDI wajib disertakan.');
  }
  if (stageNum < 2 || stageNum > 8) {
    throw new MonitoringWorkflowError(400, 'Batch monitoring hanya berlaku untuk Tahap 2 sampai Tahap 8.');
  }
  const stageStr = stageStrInput || getStageValueByNumber(stageNum);
  const isWithdrawalStage = stageNum === 8;

  const validStudents = rawStudents.filter(
    (s: any) => s && (String(s.nis || '').trim() || String(s.nama_siswa || '').trim())
  );
  if (validStudents.length === 0) {
    throw new MonitoringWorkflowError(400, 'Pilih minimal 1 siswa yang akan disimpan pada tahap ini.');
  }

  let kompetensiArr: string[] = [];
  let kompetensiSerialized = '';
  let kondisiCheck = parseKondisiBengkel(null);
  let kondisiSerialized = '';
  let penarikanConfirmed = false;
  let rekomendasiKemitraan: PenarikanKemitraanRating | '' = '';

  if (isWithdrawalStage) {
    penarikanConfirmed = payload?.penarikan_confirmed === true;
    if (!penarikanConfirmed) {
      throw new MonitoringWorkflowError(
        400,
        'Harap centang konfirmasi serah terima & penarikan siswa dengan pihak DUDI.'
      );
    }
    const rawRek = String(payload?.rekomendasi_kemitraan || '').trim();
    if (rawRek !== 'Bersedia' && rawRek !== 'Evaluasi' && rawRek !== 'Tidak Bersedia') {
      throw new MonitoringWorkflowError(
        400,
        'Harap pilih status Rekomendasi Kemitraan DUDI untuk angkatan berikutnya.'
      );
    }
    rekomendasiKemitraan = rawRek;
  } else {
    kompetensiArr = parseKompetensiList(payload?.kompetensi_siswa);
    if (kompetensiArr.length < 2) {
      throw new MonitoringWorkflowError(
        400,
        'Harap isikan minimal 2 baris Kompetensi yang didapat pada Blok Bengkel DUDI.'
      );
    }
    kompetensiSerialized = serializeKompetensiList(kompetensiArr);
    kondisiCheck = parseKondisiBengkel(payload?.kondisi_bengkel);
    if (
      !kondisiCheck.volumePekerjaan ||
      !kondisiCheck.relevansiPekerjaan ||
      !kondisiCheck.kenyamanan ||
      !kondisiCheck.kelayakan
    ) {
      throw new MonitoringWorkflowError(400, 'Harap lengkapi seluruh kondisi & kelayakan bengkel DUDI.');
    }
    kondisiSerialized = serializeKondisiBengkel(kondisiCheck);
  }

  const inputPemimpin = String(payload?.nama_pemimpin || '').trim();
  const inputPic = String(payload?.nama_pic || '').trim();
  const inputTelpDudi = String(payload?.no_telp_dudi || '').trim();
  const inputHariKerja = String(payload?.hari_kerja || '').trim();
  const inputJamKerja = String(payload?.jam_kerja || '').trim();
  const inputTelpDigits = inputTelpDudi.replace(/\D/g, '');
  if (payload?.dudi_contact_submitted) {
    if (
      !inputPemimpin ||
      inputPemimpin === '-' ||
      !inputPic ||
      inputPic === '-' ||
      inputTelpDigits.length < 7
    ) {
      throw new MonitoringWorkflowError(
        400,
        'Nama Pemimpin DUDI, Nama PIC/Pendamping, dan No. Telp/WhatsApp DUDI wajib diisi lengkap.',
        'DUDI_CONTACT_REQUIRED'
      );
    }
  }

  const stageControl = await adapter.getStageControl();
  const hasPerJurusan = Boolean(
    stageControl.perJurusan && Object.keys(stageControl.perJurusan).length > 0
  );
  const sheetsToFetch = [
    ...(stageControl.requireIssuedLetter !== false ? ['Log_Penerbitan_Surat'] : []),
    ...(hasPerJurusan ? ['Master_Jurusan'] : []),
    ...(isWithdrawalStage ? ['data_plotting'] : []),
    'Monitoring_5_Tahap',
  ];
  const freshList = [
    'Log_Penerbitan_Surat',
    'Monitoring_5_Tahap',
    ...(isWithdrawalStage ? ['data_plotting'] : []),
  ];
  const precheckSheets = await adapter
    .fetchBatchSheets(sheetsToFetch, freshList)
    .catch(() => ({} as Record<string, any[]>));

  if (stageControl.requireIssuedLetter !== false) {
    const { issuedStages } = resolveIssuedStagesForDudi(
      precheckSheets['Log_Penerbitan_Surat'] || [],
      targetDudiId,
      targetDudiNama
    );
    if (!issuedStages.includes(stageNum)) {
      throw new MonitoringWorkflowError(
        403,
        `Surat ${stageStr} untuk DUDI "${targetDudiNama || 'ini'}" belum diterbitkan Admin Hubin di Pusat Dokumen.`,
        'LETTER_NOT_ISSUED'
      );
    }
  }

  const jurusanCatalog = buildJurusanCatalog(precheckSheets['Master_Jurusan'] || []);
  const monRows = precheckSheets['Monitoring_5_Tahap'] || [];
  const plottingRows = precheckSheets['data_plotting'] || [];
  const resolvedDudiId = await resolveDudiIdFallback(adapter, targetDudiId, targetDudiNama);

  const sheetService = GoogleDriveSheetService.getInstance();
  const rowsToCreate: any[] = [];
  const rowsToUpdate: any[] = [];
  const orderedWrites: Array<{ action: 'CREATE' | 'UPDATE'; row: Record<string, any>; index: number }> = [];
  const gradesToSync: UpsertGradeWorkflowInput[] = [];
  const results: Array<{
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
  }> = [];

  for (let stuIdx = 0; stuIdx < validStudents.length; stuIdx += 1) {
    const stu = validStudents[stuIdx];
    const cleanNis = stripNisSymbols(stu.nis) || String(stu.nis || '').trim();
    const namaSiswa = String(stu.nama_siswa || '').trim();
    const inputIdPenempatan = String(stu.id_penempatan || `PLT-${cleanNis}`).trim();
    let existingMonId = String(stu.existing_monitoring_id || '').trim();

    const studentPolicy = resolveMonitoringStagePolicy(
      stageControl,
      String(stu.jurusan || ''),
      jurusanCatalog
    );
    if (!studentPolicy.enabledStages.includes(stageNum)) {
      throw new MonitoringWorkflowError(
        403,
        `${stageStr} tidak termasuk tahapan aktif untuk ${namaSiswa || cleanNis}.`,
        'STAGE_DISABLED_FOR_JURUSAN'
      );
    }
    if (!studentPolicy.unlockedStages.includes(stageNum)) {
      throw new MonitoringWorkflowError(
        403,
        stageControl.lockedReason
          ? `${stageStr} sedang dikunci oleh SuperAdmin (${stageControl.lockedReason}).`
          : `${stageStr} sedang dikunci sementara oleh SuperAdmin.`,
        'STAGE_GLOBALLY_LOCKED'
      );
    }

    const prevEnabledStage = getPreviousEnabledStage(studentPolicy.enabledStages, stageNum);
    const needStuSummary =
      (studentPolicy.requireSequential && prevEnabledStage !== null) || isWithdrawalStage;
    const stuSummary = needStuSummary
      ? buildStudentMonitoringSummary(
          {
            nis: cleanNis,
            nama: namaSiswa,
            idPenempatan: inputIdPenempatan,
            dudi_name: targetDudiNama,
          },
          monRows,
          isWithdrawalStage ? plottingRows : []
        )
      : null;

    if (studentPolicy.requireSequential && prevEnabledStage !== null && stuSummary) {
      if (!stuSummary.completedStages.includes(prevEnabledStage)) {
        const prevStageLabel = getStageValueByNumber(prevEnabledStage);
        throw new MonitoringWorkflowError(
          400,
          `${stageStr} masih terkunci untuk ${namaSiswa}. Harap selesaikan ${prevStageLabel} terlebih dahulu.`,
          'STAGE_LOCKED'
        );
      }
    }

    let bukuLaporan = '';
    let aktivitasDp = '';
    let aktivitasMt = '';
    let aktivitasKrt = '';
    let jurnalStatus: PenarikanJurnalStatus | '' = '';
    let sertifikatStatus: PenarikanSertifikatStatus | '' = '';

    if (isWithdrawalStage) {
      const rawJurnal = String(stu.jurnal_status || '').trim();
      if (rawJurnal !== 'Sudah Disahkan' && rawJurnal !== 'Belum Lengkap') {
        throw new MonitoringWorkflowError(
          400,
          `Harap pilih status Buku Jurnal / Laporan PKL untuk ${namaSiswa}.`
        );
      }
      jurnalStatus = rawJurnal;

      const rawSertifikat = String(stu.sertifikat_status || '').trim();
      if (
        rawSertifikat !== 'Sudah Diterima' &&
        rawSertifikat !== 'Diproses Sekolah' &&
        rawSertifikat !== 'Belum Ada'
      ) {
        throw new MonitoringWorkflowError(
          400,
          `Harap pilih status Sertifikat / Surat Keterangan PKL untuk ${namaSiswa}.`
        );
      }
      sertifikatStatus = rawSertifikat;
    } else {
      bukuLaporan = String(stu.buku_laporan || '').trim().toUpperCase();
      if (!['BLM', 'SDH', 'TDK'].includes(bukuLaporan)) {
        throw new MonitoringWorkflowError(
          400,
          `Harap pilih status Buku Laporan (Belum Selesai, Sudah Dikerjakan, atau Tidak Mengerjakan) untuk ${namaSiswa}.`
        );
      }
      aktivitasDp = String(stu.aktivitas_dp || '').trim();
      aktivitasMt = String(stu.aktivitas_mt || '').trim();
      aktivitasKrt = String(stu.aktivitas_krt || '').trim();
      if (!aktivitasDp || !aktivitasMt || !aktivitasKrt) {
        throw new MonitoringWorkflowError(
          400,
          `Harap lengkapi ceklist Kedisiplinan, Motivasi, dan Kreativitas untuk ${namaSiswa}.`
        );
      }
    }

    const ttdSiswaRaw = String(stu.ttd_siswa || '').trim();
    const safeTtdSiswa = ttdSiswaRaw.startsWith('svgpath:') ? ttdSiswaRaw : '';
    if (stageControl.requireStudentSignature === true && !safeTtdSiswa) {
      throw new MonitoringWorkflowError(400, `Tanda Tangan Siswa wajib diisi untuk ${namaSiswa}.`);
    }

    const sakit = isWithdrawalStage ? 0 : Math.max(0, Math.round(Number(stu.sakit ?? 0) || 0));
    const izin = isWithdrawalStage ? 0 : Math.max(0, Math.round(Number(stu.izin ?? 0) || 0));
    const alpha = isWithdrawalStage ? 0 : Math.max(0, Math.round(Number(stu.alpha ?? 0) || 0));
    const hasPayloadScores = Boolean(stu.nilai_pkl_muncul);
    const existingSavedGrade = stuSummary?.hasSubmittedGrades ? stuSummary.submittedGradeSummary : null;
    const nilaiMuncul = isWithdrawalStage ? !existingSavedGrade || hasPayloadScores : hasPayloadScores;

    let k3lh = 0;
    let softskill = 0;
    let teknis = 0;
    let alurBisnis = 0;
    let avgScore = 0;
    if (nilaiMuncul) {
      k3lh = Math.min(100, Math.max(0, Number(stu.nilai_k3lh ?? 0) || 0));
      softskill = Math.min(100, Math.max(0, Number(stu.nilai_softskill ?? 0) || 0));
      teknis = Math.min(100, Math.max(0, Number(stu.nilai_kompetensi_teknis ?? 0) || 0));
      alurBisnis = Math.min(100, Math.max(0, Number(stu.nilai_alur_bisnis ?? 0) || 0));
      if ([k3lh, softskill, teknis, alurBisnis].some((v) => !Number.isFinite(v) || v < 1 || v > 100)) {
        throw new MonitoringWorkflowError(
          400,
          isWithdrawalStage
            ? `Nilai Final PKL (1–100) untuk ${namaSiswa} wajib diisi lengkap sebelum penarikan.`
            : `Keempat nilai PKL (1–100) untuk ${namaSiswa} wajib diisi lengkap.`
        );
      }
      avgScore = calculateEqualWeightedAverage(k3lh, softskill, teknis, alurBisnis);
    }

    const cleanUserNote = stripStructuredTagsFromNote(stu.catatan_perkembangan);
    const structuredTag = isWithdrawalStage
      ? serializePenarikanTag({
          serahTerimaConfirmed: penarikanConfirmed,
          rekomendasiKemitraan,
          jurnalStatus,
          sertifikatStatus,
        })
      : serializeFormat0701Tag({
          bukuLaporan,
          dp: aktivitasDp,
          mt: aktivitasMt,
          krt: aktivitasKrt,
          kompetensiList: kompetensiArr,
          kondisiBengkel: kondisiCheck,
        });
    const noteCombined = [cleanUserNote, structuredTag].filter(Boolean).join(' ').trim();

    const matchedExistingRow = findMatchingMonitoringRow(
      monRows,
      stageNum,
      cleanNis,
      inputIdPenempatan,
      existingMonId
    );
    if (matchedExistingRow) {
      existingMonId =
        pickField(matchedExistingRow, 'ID_Monitoring', 'idMonitoring', 'id') || existingMonId;
    }

    const isUpdate = Boolean(existingMonId);
    const idMonitoring = existingMonId || generateMonitoringId();

    const sheetRow: Record<string, any> = {
      id: idMonitoring,
      ID_Monitoring: idMonitoring,
      idMonitoring,
      ID_Penempatan: inputIdPenempatan,
      idPenempatan: inputIdPenempatan,
      ID_DUDI: resolvedDudiId,
      idDudi: resolvedDudiId,
      DUDI_Tujuan: targetDudiNama,
      dudiTujuan: targetDudiNama,
      Alamat_DUDI: String(payload?.alamat_dudi || ''),
      alamatDudi: String(payload?.alamat_dudi || ''),
      NIS: cleanNis,
      nis: cleanNis,
      Nama_Siswa: namaSiswa,
      namaSiswa,
      Jurusan: String(stu.jurusan || ''),
      jurusan: String(stu.jurusan || ''),
      ID_Guru_Pendamping: String(payload?.guru_id || ''),
      idGuruPendamping: String(payload?.guru_id || ''),
      Guru_Pendamping: String(payload?.guru_pembimbing || ''),
      guruPendamping: String(payload?.guru_pembimbing || ''),
      Tahap: stageStr,
      tahap: stageStr,
      Tanggal_Kunjungan: tglVal,
      tanggalKunjungan: tglVal,
      Sakit: sakit,
      sakit,
      Izin: izin,
      izin,
      Alpha: alpha,
      alpha,
      Nilai_PKL_Muncul: nilaiMuncul ? 'Ya' : 'Belum',
      nilaiPklMuncul: nilaiMuncul,
      Nilai_K3LH: nilaiMuncul ? k3lh : '',
      nilaiK3lh: nilaiMuncul ? k3lh : '',
      Nilai_Softskills: nilaiMuncul ? softskill : '',
      Nilai_Softskill: nilaiMuncul ? softskill : '',
      nilaiSoftskill: nilaiMuncul ? softskill : '',
      Nilai_Hardskills: nilaiMuncul ? teknis : '',
      Nilai_Kompetensi_Teknis: nilaiMuncul ? teknis : '',
      nilaiKompetensiTeknis: nilaiMuncul ? teknis : '',
      Nilai_Alur_Bisnis_Dunia_Kerja: nilaiMuncul ? alurBisnis : '',
      Nilai_Alur_Bisnis: nilaiMuncul ? alurBisnis : '',
      nilaiAlurBisnis: nilaiMuncul ? alurBisnis : '',
      Nilai_rata_rata: nilaiMuncul ? avgScore : '',
      Nilai_Rata_Rata: nilaiMuncul ? avgScore : '',
      nilaiRataRata: nilaiMuncul ? avgScore : '',
      Catatan_Kunjungan: noteCombined,
      catatanKunjungan: noteCombined,
      Buku_Laporan: bukuLaporan,
      bukuLaporan,
      Aktivitas_DP: aktivitasDp,
      aktivitasDp,
      Aktivitas_MT: aktivitasMt,
      aktivitasMt,
      Aktivitas_KRT: aktivitasKrt,
      aktivitasKrt,
      Kompetensi_Didapat: kompetensiSerialized,
      kompetensiDidapat: kompetensiSerialized,
      Kondisi_Bengkel: kondisiSerialized,
      kondisiBengkel: kondisiSerialized,
      TTD_Siswa: safeTtdSiswa,
      ttdSiswa: safeTtdSiswa,
      Foto_Bukti_Drive: '',
      fotoBuktiUrl: '',
      Nilai_DUDI_Terkumpul: nilaiMuncul && avgScore > 0 ? 'Ya' : existingSavedGrade ? 'Ya' : 'Belum',
      nilaiDudiTerkumpul: Boolean((nilaiMuncul && avgScore > 0) || existingSavedGrade),
      Blangko_Sertifikat_Bawa: isWithdrawalStage
        ? sertifikatStatus === 'Sudah Diterima'
          ? 'Ya'
          : 'Belum'
        : stageNum >= studentPolicy.gradeStage
        ? 'Ya'
        : 'Belum',
      blangkoSertifikatBawa: isWithdrawalStage
        ? sertifikatStatus === 'Sudah Diterima'
        : stageNum >= studentPolicy.gradeStage,
      Status_Tahap: 'Terlaksana',
      statusTahap: 'Terlaksana',
    };

    const persistedRow = sheetService.stripFormulaManagedFields(
      'Monitoring_5_Tahap',
      matchedExistingRow?._sheetRowNumber
        ? { ...sheetRow, _sheetRowNumber: matchedExistingRow._sheetRowNumber }
        : sheetRow
    );
    const writeAction = isUpdate ? 'UPDATE' : 'CREATE';
    if (isUpdate) {
      rowsToUpdate.push(persistedRow);
    } else {
      rowsToCreate.push(persistedRow);
    }
    orderedWrites.push({ action: writeAction, row: persistedRow, index: stuIdx });

    if (nilaiMuncul && avgScore > 0) {
      gradesToSync.push({
        cleanNis,
        idPenempatan: inputIdPenempatan,
        idDudi: resolvedDudiId,
        namaSiswa,
        jurusan: String(stu.jurusan || ''),
        kelas: String(stu.kelas || '-'),
        namaDudi: targetDudiNama,
        k3lh,
        softskill,
        teknis,
        alurBisnis,
        avgScore,
        tglVal,
        ...(isWithdrawalStage ? { statusPenempatan: 'Selesai PKL' } : {}),
      });
    }

    const effectiveReceiptAvg =
      nilaiMuncul && avgScore > 0 ? avgScore : existingSavedGrade?.rataRata;
    const effectiveReceiptSummary =
      nilaiMuncul && avgScore > 0
        ? {
            monitoringId: idMonitoring,
            k3lh,
            softskill,
            teknis,
            alurBisnis,
            rataRata: avgScore,
            tahapDiinput: stageStr,
            tanggal: tglVal,
          }
        : existingSavedGrade && existingSavedGrade.rataRata > 0
        ? {
            monitoringId: existingSavedGrade.monitoringId || idMonitoring,
            k3lh: Number(existingSavedGrade.k3lh ?? 0),
            softskill: Number(existingSavedGrade.softskill ?? 0),
            teknis: Number(existingSavedGrade.teknis ?? 0),
            alurBisnis: Number(existingSavedGrade.alurBisnis ?? 0),
            rataRata: existingSavedGrade.rataRata,
            tahapDiinput: existingSavedGrade.tahapDiinput || stageStr,
            tanggal: existingSavedGrade.tanggal || tglVal,
          }
        : undefined;

    results.push({
      nis: cleanNis,
      namaSiswa,
      idPenempatan: inputIdPenempatan,
      idMonitoring,
      tanggal: tglVal,
      sakit,
      izin,
      alpha,
      bukuLaporan,
      aktivitasDp,
      aktivitasMt,
      aktivitasKrt,
      ...(isWithdrawalStage ? { jurnalStatus, sertifikatStatus } : {}),
      ttdSiswa: safeTtdSiswa,
      catatan: cleanUserNote,
      status: 'Terlaksana',
      ...(effectiveReceiptAvg && effectiveReceiptAvg > 0
        ? {
            gradeAvg: effectiveReceiptAvg,
            gradePredikat: getPredikatFromScore(effectiveReceiptAvg),
            ...(effectiveReceiptSummary ? { gradeSummary: effectiveReceiptSummary } : {}),
          }
        : {}),
    });
  }

  const { lastReceipt } = await adapter.writeMonitoringBatch({
    rowsToCreate,
    rowsToUpdate,
    orderedWrites,
  });

  if (!lastReceipt.verified) {
    throw new MonitoringWorkflowError(
      502,
      'Data batch monitoring belum terverifikasi tersimpan di server. Silakan kirim ulang.',
      'SERVER_VERIFICATION_FAILED'
    );
  }

  let dudiContactSynced = false;
  if (inputPemimpin || inputPic || inputTelpDudi || inputHariKerja || inputJamKerja) {
    dudiContactSynced = await adapter
      .syncDudiContact({
        dudiId: resolvedDudiId || targetDudiId,
        namaDudi: targetDudiNama,
        alamatDudi: payload?.alamat_dudi,
        pemimpin: inputPemimpin,
        pic: inputPic,
        telp: inputTelpDudi,
        hariKerja: inputHariKerja || undefined,
        jamKerja: inputJamKerja || undefined,
        allowPartialFallback: true,
      })
      .catch(() => false);
  }

  let gradeSyncedCount = 0;
  for (const gradeItem of gradesToSync) {
    try {
      const synced = await adapter.upsertNilaiDanSertifikat(gradeItem);
      if (synced) gradeSyncedCount += 1;
    } catch {
      // Non-blocking sync warning
    }
  }

  let statusSelesaiUpdatedCount = 0;
  if (isWithdrawalStage) {
    statusSelesaiUpdatedCount = await adapter
      .syncStudentsCompletedPklStatus({
        nisList: results.map((r) => r.nis),
        placementIds: results.map((r) => r.idPenempatan),
      })
      .catch(() => 0);
  }

  return {
    success: true,
    verifiedInSpreadsheet: Boolean(lastReceipt.verified),
    sheetRowNumber: lastReceipt.sheetRowNumber,
    savedAt: lastReceipt.savedAt || new Date().toISOString(),
    savedCount: results.length,
    gradeSyncedCount,
    statusSelesaiUpdatedCount,
    dudiContactSynced,
    dudiContact: buildDudiContactSummary({
      pemimpin: inputPemimpin,
      pic: inputPic,
      telp: inputTelpDudi,
      hariKerja: inputHariKerja,
      jamKerja: inputJamKerja,
    }),
    results,
    message: isWithdrawalStage
      ? `Penarikan ${results.length} siswa tersimpan di Cloud Server & status diperbarui ke Selesai PKL.`
      : `Data ${stageStr} berhasil disimpan ke Cloud Server untuk ${results.length} siswa.`,
  };
}

export async function executeSubmitDeliveryValidationWorkflow(
  payload: any,
  adapter: MonitoringWorkflowAdapter
) {
  const targetDudiId = String(payload?.dudi_id || '').trim();
  const targetDudiNama = String(payload?.nama_dudi || '').trim();
  const inputPemimpin = String(payload?.nama_pemimpin || '').trim();
  const inputPic = String(payload?.nama_pic || '').trim();
  const inputTelpDudi = String(payload?.no_telp_dudi || '').trim();
  const inputHariKerja = String(payload?.hari_kerja || '').trim();
  const inputJamKerja = String(payload?.jam_kerja || '').trim();
  const inputTelpDigits = inputTelpDudi.replace(/\D/g, '');
  const fallbackTtdRaw = String(payload?.ttd_siswa || payload?.ttd_dudi || '').trim();
  const cleanNote = stripStructuredTagsFromNote(
    payload?.catatan_pengantaran ?? payload?.catatan_perkembangan
  );
  const tglVal = normalizeToIsoDate(payload?.tanggal) || getTodayWibIsoDate();
  const rawStudents = Array.isArray(payload?.students) ? payload.students : [];

  if (!targetDudiId && !targetDudiNama) {
    throw new MonitoringWorkflowError(400, 'Identitas DUDI wajib disertakan.');
  }
  if (
    !inputPemimpin ||
    inputPemimpin === '-' ||
    !inputPic ||
    inputPic === '-' ||
    inputTelpDigits.length < 7
  ) {
    throw new MonitoringWorkflowError(
      400,
      'Nama Pemimpin DUDI, Nama PIC / Pembimbing DUDI, dan No. Telp / WhatsApp DUDI wajib diisi lengkap.',
      'DUDI_CONTACT_REQUIRED'
    );
  }
  if (!inputHariKerja || !inputJamKerja) {
    throw new MonitoringWorkflowError(
      400,
      'Hari Kerja dan Jam Kerja DUDI wajib dilengkapi saat Pengantaran.',
      'DUDI_SCHEDULE_REQUIRED'
    );
  }
  if (payload?.spelling_confirmed !== true) {
    throw new MonitoringWorkflowError(
      400,
      'Harap centang konfirmasi validasi petugas & jadwal DUDI terlebih dahulu.',
      'SPELLING_CONFIRMATION_REQUIRED'
    );
  }
  const validStudents = rawStudents.filter(
    (s: any) => s && (String(s.nis || '').trim() || String(s.nama_siswa || '').trim())
  );
  if (validStudents.length === 0) {
    throw new MonitoringWorkflowError(400, 'Pilih minimal 1 siswa yang diantar untuk DUDI ini.');
  }
  for (const stu of validStudents) {
    const stuTtdRaw = String(stu.ttd_siswa || fallbackTtdRaw).trim();
    if (!stuTtdRaw.startsWith('svgpath:')) {
      throw new MonitoringWorkflowError(
        400,
        `Tanda Tangan Siswa (${String(stu.nama_siswa || stu.nis || 'terpilih').trim()}) wajib diisi sebagai bukti pengantaran.`,
        'DELIVERY_TTD_REQUIRED'
      );
    }
  }

  const stageStr = getStageValueByNumber(1);
  const stageControl = await adapter.getStageControl();
  if (!stageControl.unlockedStages.includes(1)) {
    throw new MonitoringWorkflowError(
      403,
      stageControl.lockedReason
        ? `${stageStr} sedang dikunci oleh SuperAdmin (${stageControl.lockedReason}).`
        : `${stageStr} sedang dikunci sementara oleh SuperAdmin.`,
      'STAGE_GLOBALLY_LOCKED'
    );
  }

  const deliveryBatchSheets =
    stageControl.requireIssuedLetter !== false
      ? ['Log_Penerbitan_Surat', 'Monitoring_5_Tahap']
      : ['Monitoring_5_Tahap'];
  const deliverySheets = await adapter
    .fetchBatchSheets(deliveryBatchSheets, deliveryBatchSheets)
    .catch(() => ({} as Record<string, any[]>));

  if (stageControl.requireIssuedLetter !== false) {
    const { issuedStages } = resolveIssuedStagesForDudi(
      deliverySheets['Log_Penerbitan_Surat'] || [],
      targetDudiId,
      targetDudiNama
    );
    if (!issuedStages.includes(1)) {
      throw new MonitoringWorkflowError(
        403,
        `Surat ${stageStr} untuk DUDI "${targetDudiNama || 'ini'}" belum diterbitkan Admin Hubin di Pusat Dokumen.`,
        'LETTER_NOT_ISSUED'
      );
    }
  }

  const resolvedDudiId = await resolveDudiIdFallback(adapter, targetDudiId, targetDudiNama);
  const monRows = deliverySheets['Monitoring_5_Tahap'] || [];
  const sheetService = GoogleDriveSheetService.getInstance();

  const rowsToCreate: any[] = [];
  const rowsToUpdate: any[] = [];
  const orderedWrites: Array<{ action: 'CREATE' | 'UPDATE'; row: Record<string, any>; index: number }> = [];
  const results: Array<{
    nis: string;
    namaSiswa: string;
    idPenempatan: string;
    idMonitoring: string;
    tanggal: string;
    ttdSiswa: string;
    catatan: string;
    status: string;
    sheetRowNumber?: number;
  }> = [];

  for (let idx = 0; idx < validStudents.length; idx += 1) {
    const stu = validStudents[idx];
    const cleanNis = stripNisSymbols(stu.nis) || String(stu.nis || '').trim();
    const inputIdPenempatan = String(stu.id_penempatan || `PLT-${cleanNis}`).trim();
    const stuTtdRaw = String(stu.ttd_siswa || fallbackTtdRaw).trim();
    const safeStuTtd = stuTtdRaw.startsWith('svgpath:') ? stuTtdRaw : '';
    const matchedExistingRow = findMatchingMonitoringRow(monRows, 1, cleanNis, inputIdPenempatan);
    const existingMonId = matchedExistingRow
      ? pickField(matchedExistingRow, 'ID_Monitoring', 'idMonitoring', 'id')
      : '';
    const isUpdate = Boolean(existingMonId);
    const idMonitoring = existingMonId || generateMonitoringId();

    const sheetRow: Record<string, any> = {
      id: idMonitoring,
      ID_Monitoring: idMonitoring,
      idMonitoring,
      ID_Penempatan: inputIdPenempatan,
      idPenempatan: inputIdPenempatan,
      ID_DUDI: resolvedDudiId,
      idDudi: resolvedDudiId,
      DUDI_Tujuan: targetDudiNama,
      dudiTujuan: targetDudiNama,
      Alamat_DUDI: String(payload?.alamat_dudi || ''),
      alamatDudi: String(payload?.alamat_dudi || ''),
      NIS: cleanNis,
      nis: cleanNis,
      Nama_Siswa: String(stu.nama_siswa || ''),
      namaSiswa: String(stu.nama_siswa || ''),
      Jurusan: String(stu.jurusan || ''),
      jurusan: String(stu.jurusan || ''),
      ID_Guru_Pendamping: String(payload?.guru_id || ''),
      idGuruPendamping: String(payload?.guru_id || ''),
      Guru_Pendamping: String(payload?.guru_pembimbing || ''),
      guruPendamping: String(payload?.guru_pembimbing || ''),
      Tahap: stageStr,
      tahap: stageStr,
      Tanggal_Kunjungan: tglVal,
      tanggalKunjungan: tglVal,
      Sakit: 0,
      sakit: 0,
      Izin: 0,
      izin: 0,
      Alpha: 0,
      alpha: 0,
      Nilai_PKL_Muncul: 'Belum',
      nilaiPklMuncul: false,
      Catatan_Kunjungan: cleanNote,
      catatanKunjungan: cleanNote,
      Buku_Laporan: '',
      bukuLaporan: '',
      Aktivitas_DP: '',
      aktivitasDp: '',
      Aktivitas_MT: '',
      aktivitasMt: '',
      Aktivitas_KRT: '',
      aktivitasKrt: '',
      Kompetensi_Didapat: '',
      kompetensiDidapat: '',
      Kondisi_Bengkel: '',
      kondisiBengkel: '',
      TTD_Siswa: safeStuTtd,
      ttdSiswa: safeStuTtd,
      Foto_Bukti_Drive: '',
      fotoBuktiUrl: '',
      Nilai_DUDI_Terkumpul: 'Belum',
      nilaiDudiTerkumpul: false,
      Blangko_Sertifikat_Bawa: 'Belum',
      blangkoSertifikatBawa: false,
      Status_Tahap: 'Terlaksana',
      statusTahap: 'Terlaksana',
    };

    const persistedRow = sheetService.stripFormulaManagedFields(
      'Monitoring_5_Tahap',
      matchedExistingRow?._sheetRowNumber
        ? { ...sheetRow, _sheetRowNumber: matchedExistingRow._sheetRowNumber }
        : sheetRow
    );
    const writeAction = isUpdate ? 'UPDATE' : 'CREATE';
    if (isUpdate) {
      rowsToUpdate.push(persistedRow);
    } else {
      rowsToCreate.push(persistedRow);
    }
    orderedWrites.push({ action: writeAction, row: persistedRow, index: idx });

    results.push({
      nis: cleanNis,
      namaSiswa: String(stu.nama_siswa || ''),
      idPenempatan: inputIdPenempatan,
      idMonitoring,
      tanggal: tglVal,
      ttdSiswa: safeStuTtd,
      catatan: cleanNote,
      status: 'Terlaksana',
      sheetRowNumber: matchedExistingRow?._sheetRowNumber,
    });
  }

  let writeResult: {
    lastReceipt: MonitoringWriteReceipt;
    receiptByIndex: Record<number, MonitoringWriteReceipt>;
  } = { lastReceipt: { verified: false }, receiptByIndex: {} };
  let dudiContactSynced = false;

  const runDudiSync = () =>
    adapter
      .syncDudiContact({
        dudiId: resolvedDudiId || targetDudiId,
        namaDudi: targetDudiNama,
        alamatDudi: payload?.alamat_dudi,
        pemimpin: inputPemimpin,
        pic: inputPic,
        telp: inputTelpDudi,
        hariKerja: inputHariKerja,
        jamKerja: inputJamKerja,
        allowPartialFallback: false,
      })
      .catch(() => false);

  if (adapter.runSideEffectsConcurrently) {
    const [batchRes, synced] = await Promise.all([
      adapter.writeMonitoringBatch({ rowsToCreate, rowsToUpdate, orderedWrites }),
      runDudiSync(),
    ]);
    writeResult = batchRes;
    dudiContactSynced = Boolean(synced);
  } else {
    dudiContactSynced = await runDudiSync();
    writeResult = await adapter.writeMonitoringBatch({ rowsToCreate, rowsToUpdate, orderedWrites });
  }

  results.forEach((r, idx) => {
    const rowReceipt = writeResult.receiptByIndex[idx];
    if (rowReceipt?.sheetRowNumber !== undefined) {
      r.sheetRowNumber = rowReceipt.sheetRowNumber;
    }
  });

  if (!writeResult.lastReceipt.verified) {
    throw new MonitoringWorkflowError(
      502,
      'Data pengantaran belum terverifikasi tersimpan di server. Silakan kirim ulang.',
      'SERVER_VERIFICATION_FAILED'
    );
  }

  return {
    success: true,
    verifiedInSpreadsheet: Boolean(writeResult.lastReceipt.verified),
    sheetRowNumber: writeResult.lastReceipt.sheetRowNumber,
    savedAt: writeResult.lastReceipt.savedAt || new Date().toISOString(),
    dudiContactSynced,
    dudiContact: {
      namaPemimpin: inputPemimpin,
      pic: inputPic,
      kontak: inputTelpDudi,
      hariKerja: inputHariKerja,
      jamKerja: inputJamKerja,
    },
    savedCount: results.length,
    results,
    message: `Validasi petugas DUDI & ${stageStr} berhasil disimpan untuk ${results.length} siswa.`,
  };
}

export async function executeUpdateMonitoringGradesWorkflow(
  payload: {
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
  },
  adapter: MonitoringWorkflowAdapter
) {
  const nis = stripNisSymbols(payload.nis) || String(payload.nis || '').trim();
  const namaSiswa = String(payload.nama_siswa || '').trim();
  const idPenempatan = String(payload.id_penempatan || (nis ? `PLT-${nis}` : '')).trim();
  if (!nis || !namaSiswa) {
    throw new MonitoringWorkflowError(400, 'NIS dan Nama Siswa wajib diisi untuk mengubah nilai.');
  }

  const k3lh = Math.min(100, Math.max(0, Number(payload.nilai_k3lh ?? 0) || 0));
  const softskill = Math.min(100, Math.max(0, Number(payload.nilai_softskill ?? 0) || 0));
  const teknis = Math.min(100, Math.max(0, Number(payload.nilai_kompetensi_teknis ?? 0) || 0));
  const alurBisnis = Math.min(100, Math.max(0, Number(payload.nilai_alur_bisnis ?? 0) || 0));
  const avgScore = calculateEqualWeightedAverage(k3lh, softskill, teknis, alurBisnis);
  const predikat = getPredikatFromScore(avgScore);
  const tglVal = normalizeToIsoDate(payload.tanggal) || getTodayWibIsoDate();

  const monRows = await adapter.fetchLiveSheet('Monitoring_5_Tahap', true).catch(() => [] as any[]);
  const targetMonId = String(payload.monitoring_id || '').trim();
  const matchedRows = monRows.filter((r: any) => {
    const rMonId = pickField(r, 'ID_Monitoring', 'idMonitoring', 'id');
    const rNis = pickField(r, 'NIS', 'nis');
    const rNisDigits = stripNisSymbols(rNis);
    const rPlt = pickField(r, 'ID_Penempatan', 'idPenempatan');
    if (targetMonId && rMonId === targetMonId) return true;
    if (nis && (rNisDigits === nis || rNis === nis)) return true;
    if (idPenempatan && rPlt === idPenempatan) return true;
    return false;
  });

  const targetRow =
    (targetMonId
      ? matchedRows.find((r: any) => pickField(r, 'ID_Monitoring', 'idMonitoring', 'id') === targetMonId)
      : undefined) ||
    [...matchedRows].reverse().find((r: any) => {
      const flag = normalizeStr(pickField(r, 'Nilai_DUDI_Terkumpul', 'nilaiDudiTerkumpul'));
      const avg = Number(r.Nilai_rata_rata ?? r.Nilai_Rata_Rata ?? r.nilaiRataRata ?? 0);
      return flag === 'ya' || flag === 'true' || avg > 0;
    }) ||
    matchedRows[matchedRows.length - 1];

  let resolvedMonId = targetMonId;
  let resolvedStage = String(payload.tahap_monitoring || getStageValueByNumber(5));
  let resolvedDudiId = String(payload.dudi_id || '').trim();
  if (!resolvedDudiId && targetRow) {
    resolvedDudiId = pickField(targetRow, 'ID_DUDI', 'idDudi');
  }
  resolvedDudiId = await resolveDudiIdFallback(
    adapter,
    resolvedDudiId,
    String(payload.nama_dudi || '')
  );

  const sheetSvc = GoogleDriveSheetService.getInstance();
  if (targetRow) {
    resolvedMonId = pickField(targetRow, 'ID_Monitoring', 'idMonitoring', 'id');
    resolvedStage = pickField(targetRow, 'Tahap', 'tahap') || resolvedStage;
    const rawNote = String(targetRow.Catatan_Kunjungan ?? targetRow.catatanKunjungan ?? '');
    const existingF0701 = rawNote.match(/\[F0701:[^\]]+\]/i);
    const cleanNoteBase = stripStructuredTagsFromNote(rawNote);
    const cleanNote = [cleanNoteBase, existingF0701 ? existingF0701[0] : ''].filter(Boolean).join(' ').trim();

    await adapter.writeSingleMonitoring(
      'UPDATE',
      sheetSvc.stripFormulaManagedFields('Monitoring_5_Tahap', {
        id: resolvedMonId,
        ID_Monitoring: resolvedMonId,
        idMonitoring: resolvedMonId,
        _sheetRowNumber: targetRow._sheetRowNumber,
        ID_Penempatan: pickField(targetRow, 'ID_Penempatan', 'idPenempatan') || idPenempatan,
        ID_DUDI: resolvedDudiId,
        ID_Guru_Pendamping:
          pickField(targetRow, 'ID_Guru_Pendamping', 'idGuruPendamping') || String(payload.guru_id || ''),
        Nilai_PKL_Muncul: 'Ya',
        nilaiPklMuncul: true,
        Nilai_K3LH: k3lh,
        nilaiK3lh: k3lh,
        Nilai_Softskills: softskill,
        Nilai_Softskill: softskill,
        nilaiSoftskill: softskill,
        Nilai_Hardskills: teknis,
        Nilai_Kompetensi_Teknis: teknis,
        nilaiKompetensiTeknis: teknis,
        Nilai_Alur_Bisnis_Dunia_Kerja: alurBisnis,
        Nilai_Alur_Bisnis: alurBisnis,
        nilaiAlurBisnis: alurBisnis,
        Nilai_DUDI_Terkumpul: 'Ya',
        nilaiDudiTerkumpul: true,
        Catatan_Kunjungan: cleanNote,
        catatanKunjungan: cleanNote,
      })
    );
  } else {
    resolvedMonId = generateMonitoringId();
    const stageNum = extractStageNumber(resolvedStage) || 5;
    await adapter.writeSingleMonitoring(
      'CREATE',
      sheetSvc.stripFormulaManagedFields('Monitoring_5_Tahap', {
        id: resolvedMonId,
        ID_Monitoring: resolvedMonId,
        idMonitoring: resolvedMonId,
        ID_Penempatan: idPenempatan,
        idPenempatan,
        ID_DUDI: resolvedDudiId,
        NIS: nis,
        ID_Guru_Pendamping: String(payload.guru_id || ''),
        Tahap: resolvedStage,
        Tanggal_Kunjungan: tglVal,
        Sakit: 0,
        Izin: 0,
        Alpha: 0,
        Nilai_PKL_Muncul: 'Ya',
        Nilai_K3LH: k3lh,
        Nilai_Softskills: softskill,
        Nilai_Softskill: softskill,
        Nilai_Hardskills: teknis,
        Nilai_Kompetensi_Teknis: teknis,
        Nilai_Alur_Bisnis_Dunia_Kerja: alurBisnis,
        Nilai_Alur_Bisnis: alurBisnis,
        Catatan_Kunjungan: '',
        Nilai_DUDI_Terkumpul: 'Ya',
        Blangko_Sertifikat_Bawa: stageNum >= 5 ? 'Ya' : 'Belum',
        Status_Tahap: 'Terlaksana',
      })
    );
  }

  let nilaiSynced = false;
  try {
    nilaiSynced = await adapter.upsertNilaiDanSertifikat({
      cleanNis: nis,
      idPenempatan,
      idDudi: resolvedDudiId,
      namaSiswa,
      jurusan: String(payload.jurusan || ''),
      kelas: String(payload.kelas || '-'),
      namaDudi: String(payload.nama_dudi || ''),
      k3lh,
      softskill,
      teknis,
      alurBisnis,
      avgScore,
      tglVal,
    });
  } catch {
    // Non-blocking sync warning
  }

  return {
    success: true,
    nilaiSynced,
    message: `Perubahan nilai PKL ${namaSiswa} (${avgScore}) berhasil disimpan ke Cloud Server.`,
    gradeSummary: {
      monitoringId: resolvedMonId,
      k3lh,
      softskill,
      teknis,
      alurBisnis,
      rataRata: avgScore,
      predikat,
      tahapDiinput: resolvedStage,
      tanggal: tglVal,
    },
  };
}
