import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { GoogleDriveSheetService } from '../../../src/core/GoogleDriveSheetService';
import { getTodayWibIsoDate, normalizeToIsoDate } from '../../../src/core/utils/dateHelpers';
import {
  buildStudentMonitoringSummary,
  calculateEqualWeightedAverage,
  extractStageNumber,
  getPredikatFromScore,
  getPreviousEnabledStage,
  getStageValueByNumber,
  parseKompetensiList,
  parseKondisiBengkel,
  resolveIssuedStagesForDudi,
  resolveMonitoringStagePolicy,
  serializeFormat0701Tag,
  serializeKompetensiList,
  serializeKondisiBengkel,
  serializePenarikanTag,
  stripStructuredTagsFromNote,
} from '../../../src/core/utils/monitoringHelpers';
import type {
  PenarikanJurnalStatus,
  PenarikanKemitraanRating,
  PenarikanSertifikatStatus,
} from '../../../src/core/types/schema';
import {
  aggregatePetugasDudiGroups,
  buildDudiStudentsWithSummary,
  mapPublicPetugasRows,
} from '../../../src/core/portal/portalTransformers';
import { stripNisSymbols } from '../../../src/core/utils/nisHelpers';
import { normalizeStr, pickField } from '../../../src/core/utils/rowFieldHelpers';
import {
  getFirestoreWorkspaceConfig,
  isServerlessRuntime,
  normalizeServerMonitoringStageControl,
} from '../../config/runtimeConfig';
import {
  syncDudiContactToMasterAndPengajuan,
  syncStudentsCompletedPklStatus,
  upsertNilaiDanSertifikat,
} from '../../services/monitoringDomainService';
import {
  fetchBatchSheetsViaGas,
  fetchLiveSheetViaGas,
  fetchMasterSiswaRows,
  writeLiveSheetViaGas,
} from '../../services/sheetsTransport';
import {
  computeWeakEtag,
  handlePortalError,
  isEtagMatched,
  setPublicSwrCacheHeaders,
} from '../../utils/httpHelpers';

function constantTimeMatch(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function registerPublicTeacherMonitoringRoutes(app: Express): void {
  // Public Petugas List directly from Master_Guru_Pendamping (with ETag 304)
  app.get('/api/public/petugas-list', async (req: Request, res: Response) => {
    try {
      const fresh = String(req.query.fresh || '') === '1';
      const { rows, config } = await fetchLiveSheetViaGas('Master_Guru_Pendamping', fresh);
      const mapped = mapPublicPetugasRows(rows);

      if (!isServerlessRuntime) {
        void fetchBatchSheetsViaGas(
          ['data_plotting', 'Master_DUDI'],
          new Set(['data_plotting', 'Master_DUDI'])
        ).catch(() => {});
      }

      const etag = computeWeakEtag({ s: config.spreadsheetId, y: config.activeYear, k: 'public_petugas', mapped });
      res.setHeader('ETag', etag);
      setPublicSwrCacheHeaders(res, fresh, 15, 60);
      if (!fresh && isEtagMatched(req, etag)) {
        return res.status(304).end();
      }

      res.json({ success: true, total: mapped.length, etag, data: mapped });
    } catch (err: any) {
      handlePortalError(res, err);
    }
  });

  // Public Monitoring Stage Control Configuration
  app.get('/api/public/monitoring-stage-config', async (req: Request, res: Response) => {
    try {
      const fresh = String(req.query.fresh || '') === '1';
      const config = await getFirestoreWorkspaceConfig(fresh);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        success: true,
        data: normalizeServerMonitoringStageControl(config.monitoringStageControl),
      });
    } catch (err: any) {
      handlePortalError(res, err);
    }
  });

  // Public Officer PIN Verification against Master_Guru_Pendamping
  app.post('/api/public/verify-petugas-pin', async (req: Request, res: Response) => {
    try {
      const { petugas_id, nama_petugas, pin } = req.body || {};
      const enteredPin = String(pin || '').trim();

      if (!enteredPin) {
        return res.status(400).json({ success: false, message: 'Password Petugas wajib diisi.' });
      }

      const { rows } = await fetchLiveSheetViaGas('Master_Guru_Pendamping');
      const teacher = rows.find((g: any) => {
        const id = pickField(g, 'ID', 'ID_Guru', 'idGuru', 'id');
        const nama = pickField(g, 'Nama_Lengkap', 'Nama_Guru', 'namaGuru', 'nama', 'Nama');
        return (
          (petugas_id && id === String(petugas_id).trim()) ||
          (nama_petugas && normalizeStr(nama) === normalizeStr(nama_petugas))
        );
      });

      if (!teacher) {
        return res.status(404).json({
          success: false,
          code: 'PETUGAS_NOT_FOUND',
          message: 'Data petugas tidak ditemukan di Database Cloud Server.',
        });
      }

      const explicitPin = pickField(teacher, 'PIN', 'pin', 'Pin', 'Password', 'password');
      const nipDigits = pickField(teacher, 'NIP', 'nip').replace(/\D/g, '');
      const waDigits = pickField(teacher, 'Kontak_WA', 'kontakWA', 'kontakWa', 'No_WA', 'noWa', 'No_HP').replace(/\D/g, '');

      const validPins: string[] = [];
      if (explicitPin) validPins.push(explicitPin);
      if (nipDigits.length >= 4) validPins.push(nipDigits.slice(-4));
      if (waDigits.length >= 4) validPins.push(waDigits.slice(-4));

      if (validPins.length === 0) {
        return res.status(400).json({
          success: false,
          message:
            'Petugas belum memiliki password atau No. WhatsApp terdaftar di Cloud Server untuk verifikasi.',
        });
      }

      const pinMatched = validPins.some((candidate) => constantTimeMatch(candidate, enteredPin));
      if (!pinMatched) {
        return res.status(401).json({
          success: false,
          message: 'Password Petugas tidak cocok. Gunakan password atau 4 digit terakhir NIP / No. WhatsApp terdaftar.',
        });
      }

      const resolvedName = pickField(teacher, 'Nama_Lengkap', 'Nama_Guru', 'namaGuru', 'nama', 'Nama');
      return res.json({
        success: true,
        message: `Identitas ${resolvedName} terverifikasi.`,
        sessionToken: `pin_auth_${Date.now()}_${crypto.randomBytes(8).toString('hex')}`,
        verifiedPetugas: {
          id: pickField(teacher, 'ID', 'ID_Guru', 'idGuru', 'id') || petugas_id,
          nama: resolvedName,
          nip: pickField(teacher, 'NIP', 'nip') || '-',
          verifiedAt: new Date().toISOString(),
        },
      });
    } catch (err: any) {
      handlePortalError(res, err);
    }
  });

  // Assigned DUDIs for the verified officer
  app.get('/api/public/petugas-dudi', async (req: Request, res: Response) => {
    try {
      const petugasNama = String(req.query.petugasNama || '').trim();
      const petugasId = String(req.query.petugasId || '').trim();

      if (!petugasNama && !petugasId) {
        return res.status(400).json({ success: false, message: 'Parameter petugasNama atau petugasId wajib diisi.' });
      }

      const { sheets } = await fetchBatchSheetsViaGas(
        ['data_plotting', 'Master_DUDI', 'Data_Pengajuan_PKL'],
        new Set(['data_plotting', 'Data_Pengajuan_PKL'])
      );
      const result = aggregatePetugasDudiGroups({
        petugasNama,
        petugasId,
        plottingRows: sheets['data_plotting'] || [],
        dudiRows: sheets['Master_DUDI'] || [],
        pengajuanRows: sheets['Data_Pengajuan_PKL'] || [],
      });

      const etag = computeWeakEtag({ k: 'petugas_dudi', petugasNama, petugasId, result });
      res.setHeader('ETag', etag);
      setPublicSwrCacheHeaders(res, String(req.query.fresh || '') === '1', 15, 60);
      if (isEtagMatched(req, etag)) {
        return res.status(304).end();
      }

      res.json({ success: true, total: result.length, etag, data: result });
    } catch (err: any) {
      handlePortalError(res, err);
    }
  });

  // Placed students inside a selected DUDI enriched with 8-stage monitoring summary
  app.get('/api/public/dudi-students', async (req: Request, res: Response) => {
    try {
      const dudiNama = String(req.query.dudiNama || '').trim();
      const dudiId = String(req.query.dudiId || '').trim();
      const petugasNama = String(req.query.petugasNama || '').trim();
      const petugasId = String(req.query.petugasId || '').trim();

      if (!dudiNama && !dudiId) {
        return res.status(400).json({ success: false, message: 'Parameter dudiNama atau dudiId wajib diisi.' });
      }

      const { sheets } = await fetchBatchSheetsViaGas(
        [
          'Master_DUDI',
          'Master_Jurusan',
          'data_plotting',
          'Data_Pengajuan_PKL',
          'Master_Siswa_XI',
          'Monitoring_5_Tahap',
          'Log_Penerbitan_Surat',
        ],
        new Set([
          'data_plotting',
          'Data_Pengajuan_PKL',
          'Master_Siswa_XI',
          'Monitoring_5_Tahap',
          'Log_Penerbitan_Surat',
        ])
      );

      let siswaRows = sheets['Master_Siswa_XI'] || [];
      if (siswaRows.length === 0) {
        const fallbackSiswa = await fetchMasterSiswaRows().catch(() => ({ rows: [] as any[] }));
        siswaRows = fallbackSiswa.rows;
      }

      const wsConfig = await getFirestoreWorkspaceConfig(String(req.query.fresh || '') === '1');
      const stageControl = normalizeServerMonitoringStageControl(wsConfig.monitoringStageControl);
      const { issuedStages, issuedStageDetails } = resolveIssuedStagesForDudi(
        sheets['Log_Penerbitan_Surat'] || [],
        dudiId,
        dudiNama
      );

      const plottingRows = sheets['data_plotting'] || [];
      const result = buildDudiStudentsWithSummary({
        dudiNama,
        dudiId,
        petugasNama,
        petugasId,
        dudiRows: sheets['Master_DUDI'] || [],
        plottingRows,
        pengajuanRows: sheets['Data_Pengajuan_PKL'] || [],
        siswaRows,
        monitoringRows: sheets['Monitoring_5_Tahap'] || [],
        nilaiRows: plottingRows,
        jurusanRows: sheets['Master_Jurusan'] || [],
        stageControl,
        issuedStages,
      });

      const etag = computeWeakEtag({
        k: 'dudi_students',
        dudiNama,
        dudiId,
        petugasNama,
        stageControl,
        issuedStages,
        result,
      });
      res.setHeader('ETag', etag);
      setPublicSwrCacheHeaders(res, String(req.query.fresh || '') === '1', 10, 45);
      if (String(req.query.fresh || '') !== '1' && isEtagMatched(req, etag)) {
        return res.status(304).end();
      }

      res.json({
        success: true,
        total: result.length,
        stageControl,
        issuedStages,
        issuedStageDetails,
        etag,
        data: result,
      });
    } catch (err: any) {
      handlePortalError(res, err);
    }
  });

  // Public DUDI Contact & Pemimpin Completion Popup Save (requires explicit spelling confirmation)
  app.post('/api/public/update-dudi-contact', async (req: Request, res: Response) => {
    try {
      const payload = req.body || {};
      const targetDudiId = String(payload.dudi_id || '').trim();
      const targetDudiNama = String(payload.nama_dudi || '').trim();
      const inputPemimpin = String(payload.nama_pemimpin || '').trim();
      const inputPic = String(payload.nama_pic || '').trim();
      const inputTelpDudi = String(payload.no_telp_dudi || '').trim();
      const inputHariKerja = String(payload.hari_kerja || '').trim();
      const inputJamKerja = String(payload.jam_kerja || '').trim();
      const inputTelpDigits = inputTelpDudi.replace(/\D/g, '');
      const spellingConfirmed = payload.spelling_confirmed === true;

      if (!targetDudiId && !targetDudiNama) {
        return res.status(400).json({
          success: false,
          message: 'Identitas DUDI wajib disertakan.',
        });
      }
      if (!inputPemimpin || inputPemimpin === '-' || !inputPic || inputPic === '-' || inputTelpDigits.length < 7) {
        return res.status(400).json({
          success: false,
          code: 'DUDI_CONTACT_REQUIRED',
          message: 'Nama Pemimpin DUDI, Nama PIC / Pembimbing DUDI, dan No. Telp / WhatsApp DUDI wajib diisi lengkap.',
        });
      }
      if (!spellingConfirmed) {
        return res.status(400).json({
          success: false,
          code: 'SPELLING_CONFIRMATION_REQUIRED',
          message: 'Harap centang konfirmasi kebenaran data dan ejaan sebelum menyimpan.',
        });
      }

      await syncDudiContactToMasterAndPengajuan({
        dudiId: targetDudiId,
        namaDudi: targetDudiNama,
        alamatDudi: payload.alamat_dudi,
        namaPemimpin: inputPemimpin,
        namaPic: inputPic,
        noTelpDudi: inputTelpDudi,
        hariKerja: inputHariKerja || undefined,
        jamKerja: inputJamKerja || undefined,
        createIfMissing: true,
        overwriteExisting: true,
      });

      res.json({
        success: true,
        message: 'Data kontak & pimpinan DUDI berhasil dikonfirmasi dan disimpan.',
        dudiContact: {
          namaPemimpin: inputPemimpin,
          pic: inputPic,
          kontak: inputTelpDudi,
          ...(inputHariKerja ? { hariKerja: inputHariKerja } : {}),
          ...(inputJamKerja ? { jamKerja: inputJamKerja } : {}),
        },
      });
    } catch (err: any) {
      handlePortalError(res, err);
    }
  });

  // Public Monitoring (8 Stages) Submission -> writes to Monitoring_5_Tahap & syncs Nilai_Dan_Sertifikat
  app.post('/api/public/submit-monitoring', async (req: Request, res: Response) => {
    try {
      const payload = req.body || {};
      if (!payload.nis || !payload.nama_siswa || !payload.tahap_monitoring) {
        return res.status(400).json({
          success: false,
          message: 'NIS, Nama Siswa, dan Tahap Monitoring wajib diisi.',
        });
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
        return res.status(400).json({
          success: false,
          message: 'Tahap Monitoring tidak valid (harus Tahap 1 sampai Tahap 8).',
        });
      }

      const wsConfig = await getFirestoreWorkspaceConfig(false);
      const stageControl = normalizeServerMonitoringStageControl(wsConfig.monitoringStageControl);
      const hasPerJurusan = Boolean(
        stageControl.perJurusan && Object.keys(stageControl.perJurusan).length > 0
      );

      const sheetsToFetch = [
        ...(stageControl.requireIssuedLetter !== false ? ['Log_Penerbitan_Surat'] : []),
        ...(hasPerJurusan ? ['Master_Jurusan'] : []),
        'Monitoring_5_Tahap',
      ];
      const { sheets: precheckSheets } = await fetchBatchSheetsViaGas(
        sheetsToFetch,
        new Set(['Log_Penerbitan_Surat', 'Monitoring_5_Tahap']),
        true
      ).catch(() => ({ sheets: {} as Record<string, any[]> }));

      const jurusanCatalog = (precheckSheets['Master_Jurusan'] || []).map((j: any) => ({
        id: pickField(j, 'ID', 'id'),
        kode: pickField(j, 'Kode_Jurusan', 'Kode', 'kode', 'kodeJurusan'),
        nama: pickField(j, 'Nama_Jurusan', 'Nama', 'nama', 'namaJurusan'),
        namaKakomli: '',
        kontakWA: '',
        kuotaSiswa: 0,
        totalTerdaftar: 0,
      }));
      const studentPolicy = resolveMonitoringStagePolicy(
        stageControl,
        String(payload.jurusan || ''),
        jurusanCatalog
      );

      if (!studentPolicy.enabledStages.includes(stageNum)) {
        return res.status(403).json({
          success: false,
          code: 'STAGE_DISABLED_FOR_JURUSAN',
          message: `${stageStr} tidak termasuk tahapan monitoring aktif untuk jurusan ${studentPolicy.jurusanCode || String(payload.jurusan || 'ini')}.`,
        });
      }

      if (!studentPolicy.unlockedStages.includes(stageNum)) {
        return res.status(403).json({
          success: false,
          code: 'STAGE_GLOBALLY_LOCKED',
          message: stageControl.lockedReason
            ? `${stageStr} sedang dikunci oleh SuperAdmin (${stageControl.lockedReason}).`
            : `${stageStr} sedang dikunci sementara oleh SuperAdmin. Riwayat yang sudah tersimpan hanya dapat dilihat (Read-Only).`,
        });
      }

      if (stageControl.requireIssuedLetter !== false) {
        const { issuedStages } = resolveIssuedStagesForDudi(
          precheckSheets['Log_Penerbitan_Surat'] || [],
          String(payload.dudi_id || ''),
          String(payload.nama_dudi || '')
        );
        if (!issuedStages.includes(stageNum)) {
          return res.status(403).json({
            success: false,
            code: 'LETTER_NOT_ISSUED',
            message: `Surat ${stageStr} untuk DUDI "${String(payload.nama_dudi || 'ini').trim()}" belum diterbitkan Admin Hubin di Pusat Dokumen. Harap konfirmasi penerbitan surat terlebih dahulu.`,
          });
        }
      }

      const monRes = { rows: precheckSheets['Monitoring_5_Tahap'] || [] };

      const prevEnabledStage = getPreviousEnabledStage(studentPolicy.enabledStages, stageNum);
      if (studentPolicy.requireSequential && prevEnabledStage !== null) {
        const summary = buildStudentMonitoringSummary(
          {
            nis: cleanNis,
            nama: String(payload.nama_siswa || ''),
            idPenempatan: inputIdPenempatan,
            dudi_name: String(payload.nama_dudi || ''),
          },
          monRes.rows,
          []
        );
        if (!summary.completedStages.includes(prevEnabledStage)) {
          const prevStageLabel = getStageValueByNumber(prevEnabledStage);
          return res.status(400).json({
            success: false,
            code: 'STAGE_LOCKED',
            message: `${stageStr} masih terkunci. Harap isi dan simpan ${prevStageLabel} untuk ${payload.nama_siswa} terlebih dahulu.`,
          });
        }
      }

      const matchedExistingRow = monRes.rows.find((r: any) => {
        const rMonId = pickField(r, 'ID_Monitoring', 'idMonitoring', 'id');
        if (existingMonId && rMonId === existingMonId) return true;
        const rStage = extractStageNumber(pickField(r, 'Tahap', 'tahap'));
        if (rStage !== stageNum) return false;
        const rNisRaw = pickField(r, 'NIS', 'nis');
        const rNisDigits = stripNisSymbols(rNisRaw) || rNisRaw;
        const rPlt = pickField(r, 'ID_Penempatan', 'idPenempatan');
        return Boolean(
          (cleanNis && rNisDigits === cleanNis) || (inputIdPenempatan && rPlt === inputIdPenempatan)
        );
      });

      if (matchedExistingRow) {
        existingMonId =
          pickField(matchedExistingRow, 'ID_Monitoring', 'idMonitoring', 'id') || existingMonId;
      }

      const isUpdate = Boolean(existingMonId);
      const idMonitoring =
        existingMonId || `MON-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

      const inputPemimpin = String(payload.nama_pemimpin || '').trim();
      const inputPic = String(payload.nama_pic || '').trim();
      const inputTelpDudi = String(payload.no_telp_dudi || '').trim();
      const inputHariKerja = String(payload.hari_kerja || '').trim();
      const inputJamKerja = String(payload.jam_kerja || '').trim();
      const inputTelpDigits = inputTelpDudi.replace(/\D/g, '');
      if (stageNum === 1 || payload.dudi_contact_submitted) {
        if (!inputPemimpin || inputPemimpin === '-' || !inputPic || inputPic === '-' || inputTelpDigits.length < 7) {
          return res.status(400).json({
            success: false,
            code: 'DUDI_CONTACT_REQUIRED',
            message:
              'Nama Pemimpin DUDI, Nama PIC/Pendamping, dan No. Telp/WhatsApp DUDI wajib diisi lengkap.',
          });
        }
        if (payload.dudi_contact_submitted && payload.spelling_confirmed !== true) {
          return res.status(400).json({
            success: false,
            code: 'SPELLING_CONFIRMATION_REQUIRED',
            message: 'Harap centang konfirmasi kebenaran data dan ejaan sebelum menyimpan.',
          });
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

      let resolvedDudiId = String(payload.dudi_id || '').trim();
      if (!resolvedDudiId && payload.nama_dudi) {
        const dudiRes = await fetchLiveSheetViaGas('Master_DUDI', false).catch(() => ({ rows: [] as any[] }));
        const targetDudiNorm = normalizeStr(payload.nama_dudi);
        const matchedDudi = dudiRes.rows.find(
          (d: any) => normalizeStr(pickField(d, 'Nama_DUDI', 'namaDudi')) === targetDudiNorm
        );
        if (matchedDudi) {
          resolvedDudiId = pickField(matchedDudi, 'ID', 'id');
        }
      }

      const sheetRow: Record<string, any> = {
        id: idMonitoring,
        ID_Monitoring: idMonitoring,
        idMonitoring,
        ID_Penempatan: String(payload.id_penempatan || `PLT-${cleanNis}`),
        idPenempatan: String(payload.id_penempatan || `PLT-${cleanNis}`),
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
      const writeReceipt = await writeLiveSheetViaGas(
        'Monitoring_5_Tahap',
        isUpdate ? 'UPDATE' : 'CREATE',
        persistedMonitoring
      );

      let dudiContactSynced = false;
      let gradeSynced = false;
      const postSyncTasks: Promise<void>[] = [];

      if (inputPemimpin || inputPic || inputTelpDudi || inputHariKerja || inputJamKerja) {
        postSyncTasks.push(
          syncDudiContactToMasterAndPengajuan({
            dudiId: resolvedDudiId || payload.dudi_id,
            namaDudi: payload.nama_dudi,
            alamatDudi: payload.alamat_dudi,
            namaPemimpin: inputPemimpin,
            namaPic: inputPic,
            noTelpDudi: inputTelpDudi,
            hariKerja: inputHariKerja || undefined,
            jamKerja: inputJamKerja || undefined,
            createIfMissing: true,
            overwriteExisting: true,
          })
            .then((synced) => {
              dudiContactSynced = synced;
            })
            .catch((dudiErr) => {
              console.warn('[submit-monitoring] Sync DUDI contact warning:', dudiErr);
            })
        );
      }

      if (nilaiMuncul && avgScore > 0) {
        postSyncTasks.push(
          upsertNilaiDanSertifikat({
            nis: cleanNis,
            idPenempatan: String(payload.id_penempatan || `PLT-${cleanNis}`),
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
            tglTerbit: tglVal,
          })
            .then(() => {
              gradeSynced = true;
            })
            .catch((gradeErr) => {
              console.warn('[submit-monitoring] Sync to data_plotting warning:', gradeErr);
            })
        );
      }

      if (postSyncTasks.length > 0) {
        await Promise.all(postSyncTasks);
      }

      if (!writeReceipt.verified) {
        return res.status(502).json({
          success: false,
          code: 'SERVER_VERIFICATION_FAILED',
          message: 'Data belum terverifikasi tersimpan di server. Silakan kirim ulang.',
        });
      }

      res.json({
        success: true,
        verifiedInSpreadsheet: writeReceipt.verified,
        sheetRowNumber: writeReceipt.sheetRowNumber,
        savedAt: writeReceipt.savedAt,
        gradeSynced,
        dudiContactSynced,
        dudiContact:
          inputPemimpin || inputPic || inputTelpDudi || inputHariKerja || inputJamKerja
            ? {
                namaPemimpin: inputPemimpin,
                pic: inputPic,
                kontak: inputTelpDudi,
                ...(inputHariKerja ? { hariKerja: inputHariKerja } : {}),
                ...(inputJamKerja ? { jamKerja: inputJamKerja } : {}),
              }
            : undefined,
        message: `Data ${stageStr} berhasil ${isUpdate ? 'diperbarui' : 'disimpan'} dan terverifikasi di server.`,
        monitoring: sheetRow,
      });
    } catch (err: any) {
      handlePortalError(res, err);
    }
  });

  // Stages 2-8 Batch Submission (1x per DUDI Workshop Inspection + Selected Students Checklist & Grades)
  app.post('/api/public/submit-monitoring-batch', async (req: Request, res: Response) => {
    try {
      const payload = req.body || {};
      const targetDudiId = String(payload.dudi_id || '').trim();
      const targetDudiNama = String(payload.nama_dudi || '').trim();
      const stageStrInput = String(payload.tahap_monitoring || '').trim();
      const stageNum = extractStageNumber(stageStrInput);
      const tglVal = normalizeToIsoDate(payload.tanggal) || getTodayWibIsoDate();
      const rawStudents = Array.isArray(payload.students) ? payload.students : [];

      if (!targetDudiId && !targetDudiNama) {
        return res.status(400).json({
          success: false,
          message: 'Identitas DUDI wajib disertakan.',
        });
      }
      if (stageNum < 2 || stageNum > 8) {
        return res.status(400).json({
          success: false,
          message: 'Batch monitoring hanya berlaku untuk Tahap 2 sampai Tahap 8.',
        });
      }
      const stageStr = stageStrInput || getStageValueByNumber(stageNum);
      const isWithdrawalStage = stageNum === 8;

      const validStudents = rawStudents.filter(
        (s: any) => s && (String(s.nis || '').trim() || String(s.nama_siswa || '').trim())
      );
      if (validStudents.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Pilih minimal 1 siswa yang akan disimpan pada tahap ini.',
        });
      }

      let kompetensiArr: string[] = [];
      let kompetensiSerialized = '';
      let kondisiCheck = parseKondisiBengkel(null);
      let kondisiSerialized = '';
      let penarikanConfirmed = false;
      let rekomendasiKemitraan: PenarikanKemitraanRating | '' = '';

      if (isWithdrawalStage) {
        penarikanConfirmed = payload.penarikan_confirmed === true;
        if (!penarikanConfirmed) {
          return res.status(400).json({
            success: false,
            message: 'Harap centang konfirmasi serah terima & penarikan siswa dengan pihak DUDI.',
          });
        }
        const rawRek = String(payload.rekomendasi_kemitraan || '').trim();
        if (rawRek !== 'Bersedia' && rawRek !== 'Evaluasi' && rawRek !== 'Tidak Bersedia') {
          return res.status(400).json({
            success: false,
            message: 'Harap pilih status Rekomendasi Kemitraan DUDI untuk angkatan berikutnya.',
          });
        }
        rekomendasiKemitraan = rawRek;
      } else {
        kompetensiArr = parseKompetensiList(payload.kompetensi_siswa);
        if (kompetensiArr.length < 2) {
          return res.status(400).json({
            success: false,
            message: 'Harap isikan minimal 2 baris Kompetensi yang didapat pada Blok Bengkel DUDI.',
          });
        }
        kompetensiSerialized = serializeKompetensiList(kompetensiArr);
        kondisiCheck = parseKondisiBengkel(payload.kondisi_bengkel);
        if (
          !kondisiCheck.volumePekerjaan ||
          !kondisiCheck.relevansiPekerjaan ||
          !kondisiCheck.kenyamanan ||
          !kondisiCheck.kelayakan
        ) {
          return res.status(400).json({
            success: false,
            message: 'Harap lengkapi seluruh kondisi & kelayakan bengkel DUDI.',
          });
        }
        kondisiSerialized = serializeKondisiBengkel(kondisiCheck);
      }

      const inputPemimpin = String(payload.nama_pemimpin || '').trim();
      const inputPic = String(payload.nama_pic || '').trim();
      const inputTelpDudi = String(payload.no_telp_dudi || '').trim();
      const inputHariKerja = String(payload.hari_kerja || '').trim();
      const inputJamKerja = String(payload.jam_kerja || '').trim();
      const inputTelpDigits = inputTelpDudi.replace(/\D/g, '');
      if (payload.dudi_contact_submitted) {
        if (
          !inputPemimpin ||
          inputPemimpin === '-' ||
          !inputPic ||
          inputPic === '-' ||
          inputTelpDigits.length < 7
        ) {
          return res.status(400).json({
            success: false,
            code: 'DUDI_CONTACT_REQUIRED',
            message:
              'Nama Pemimpin DUDI, Nama PIC/Pendamping, dan No. Telp/WhatsApp DUDI wajib diisi lengkap.',
          });
        }
      }

      const wsConfig = await getFirestoreWorkspaceConfig(false);
      const stageControl = normalizeServerMonitoringStageControl(wsConfig.monitoringStageControl);
      const hasPerJurusan = Boolean(
        stageControl.perJurusan && Object.keys(stageControl.perJurusan).length > 0
      );

      const sheetsToFetch = [
        ...(stageControl.requireIssuedLetter !== false ? ['Log_Penerbitan_Surat'] : []),
        ...(hasPerJurusan ? ['Master_Jurusan'] : []),
        ...(isWithdrawalStage ? ['data_plotting'] : []),
        'Monitoring_5_Tahap',
      ];
      const { sheets: precheckSheets } = await fetchBatchSheetsViaGas(
        sheetsToFetch,
        new Set([
          'Log_Penerbitan_Surat',
          'Monitoring_5_Tahap',
          ...(isWithdrawalStage ? ['data_plotting'] : []),
        ]),
        true
      ).catch(() => ({ sheets: {} as Record<string, any[]> }));

      if (stageControl.requireIssuedLetter !== false) {
        const { issuedStages } = resolveIssuedStagesForDudi(
          precheckSheets['Log_Penerbitan_Surat'] || [],
          targetDudiId,
          targetDudiNama
        );
        if (!issuedStages.includes(stageNum)) {
          return res.status(403).json({
            success: false,
            code: 'LETTER_NOT_ISSUED',
            message: `Surat ${stageStr} untuk DUDI "${targetDudiNama || 'ini'}" belum diterbitkan Admin Hubin di Pusat Dokumen.`,
          });
        }
      }

      const jurusanCatalog = (precheckSheets['Master_Jurusan'] || []).map((j: any) => ({
        id: pickField(j, 'ID', 'id'),
        kode: pickField(j, 'Kode_Jurusan', 'Kode', 'kode', 'kodeJurusan'),
        nama: pickField(j, 'Nama_Jurusan', 'Nama', 'nama', 'namaJurusan'),
        namaKakomli: '',
        kontakWA: '',
        kuotaSiswa: 0,
        totalTerdaftar: 0,
      }));

      const monRows = precheckSheets['Monitoring_5_Tahap'] || [];
      const plottingRows = precheckSheets['data_plotting'] || [];

      let resolvedDudiId = targetDudiId;
      if (!resolvedDudiId && targetDudiNama) {
        const dudiRes = await fetchLiveSheetViaGas('Master_DUDI', false).catch(() => ({
          rows: [] as any[],
        }));
        const targetDudiNorm = normalizeStr(targetDudiNama);
        const matchedDudi = dudiRes.rows.find(
          (d: any) => normalizeStr(pickField(d, 'Nama_DUDI', 'namaDudi')) === targetDudiNorm
        );
        if (matchedDudi) {
          resolvedDudiId = pickField(matchedDudi, 'ID', 'id');
        }
      }

      const sheetService = GoogleDriveSheetService.getInstance();
      const rowsToCreate: any[] = [];
      const rowsToUpdate: any[] = [];
      const gradesToSync: Array<{
        nis: string;
        idPenempatan: string;
        idDudi: string;
        namaSiswa: string;
        jurusan: string;
        kelas: string;
        namaDudi: string;
        k3lh: number;
        softskill: number;
        teknis: number;
        alurBisnis: number;
        avgScore: number;
        tglTerbit: string;
        statusPenempatan?: string;
      }> = [];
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

      for (const stu of validStudents) {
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
          return res.status(403).json({
            success: false,
            code: 'STAGE_DISABLED_FOR_JURUSAN',
            message: `${stageStr} tidak termasuk tahapan aktif untuk ${namaSiswa || cleanNis}.`,
          });
        }
        if (!studentPolicy.unlockedStages.includes(stageNum)) {
          return res.status(403).json({
            success: false,
            code: 'STAGE_GLOBALLY_LOCKED',
            message: stageControl.lockedReason
              ? `${stageStr} sedang dikunci oleh SuperAdmin (${stageControl.lockedReason}).`
              : `${stageStr} sedang dikunci sementara oleh SuperAdmin.`,
          });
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
            return res.status(400).json({
              success: false,
              code: 'STAGE_LOCKED',
              message: `${stageStr} masih terkunci untuk ${namaSiswa}. Harap selesaikan ${prevStageLabel} terlebih dahulu.`,
            });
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
            return res.status(400).json({
              success: false,
              message: `Harap pilih status Buku Jurnal / Laporan PKL untuk ${namaSiswa}.`,
            });
          }
          jurnalStatus = rawJurnal;

          const rawSertifikat = String(stu.sertifikat_status || '').trim();
          if (
            rawSertifikat !== 'Sudah Diterima' &&
            rawSertifikat !== 'Diproses Sekolah' &&
            rawSertifikat !== 'Belum Ada'
          ) {
            return res.status(400).json({
              success: false,
              message: `Harap pilih status Sertifikat / Surat Keterangan PKL untuk ${namaSiswa}.`,
            });
          }
          sertifikatStatus = rawSertifikat;
        } else {
          bukuLaporan = String(stu.buku_laporan || '').trim().toUpperCase();
          if (!['BLM', 'SDH', 'TDK'].includes(bukuLaporan)) {
            return res.status(400).json({
              success: false,
              message: `Harap pilih status Buku Laporan (Belum Selesai, Sudah Dikerjakan, atau Tidak Mengerjakan) untuk ${namaSiswa}.`,
            });
          }

          aktivitasDp = String(stu.aktivitas_dp || '').trim();
          aktivitasMt = String(stu.aktivitas_mt || '').trim();
          aktivitasKrt = String(stu.aktivitas_krt || '').trim();
          if (!aktivitasDp || !aktivitasMt || !aktivitasKrt) {
            return res.status(400).json({
              success: false,
              message: `Harap lengkapi ceklist Kedisiplinan, Motivasi, dan Kreativitas untuk ${namaSiswa}.`,
            });
          }
        }

        const ttdSiswaRaw = String(stu.ttd_siswa || '').trim();
        const safeTtdSiswa = ttdSiswaRaw.startsWith('svgpath:') ? ttdSiswaRaw : '';
        if (stageControl.requireStudentSignature === true && !safeTtdSiswa) {
          return res.status(400).json({
            success: false,
            message: `Tanda Tangan Siswa wajib diisi untuk ${namaSiswa}.`,
          });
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
            return res.status(400).json({
              success: false,
              message: isWithdrawalStage
                ? `Nilai Final PKL (1–100) untuk ${namaSiswa} wajib diisi lengkap sebelum penarikan.`
                : `Keempat nilai PKL (1–100) untuk ${namaSiswa} wajib diisi lengkap.`,
            });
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

        const matchedExistingRow = monRows.find((r: any) => {
          const rMonId = pickField(r, 'ID_Monitoring', 'idMonitoring', 'id');
          if (existingMonId && rMonId === existingMonId) return true;
          const rStage = extractStageNumber(pickField(r, 'Tahap', 'tahap'));
          if (rStage !== stageNum) return false;
          const rNisRaw = pickField(r, 'NIS', 'nis');
          const rNisDigits = stripNisSymbols(rNisRaw) || rNisRaw;
          const rPlt = pickField(r, 'ID_Penempatan', 'idPenempatan');
          return Boolean(
            (cleanNis && rNisDigits === cleanNis) || (inputIdPenempatan && rPlt === inputIdPenempatan)
          );
        });

        if (matchedExistingRow) {
          existingMonId =
            pickField(matchedExistingRow, 'ID_Monitoring', 'idMonitoring', 'id') || existingMonId;
        }
        const isUpdate = Boolean(existingMonId);
        const idMonitoring =
          existingMonId ||
          `MON-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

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
          Alamat_DUDI: String(payload.alamat_dudi || ''),
          alamatDudi: String(payload.alamat_dudi || ''),
          NIS: cleanNis,
          nis: cleanNis,
          Nama_Siswa: namaSiswa,
          namaSiswa,
          Jurusan: String(stu.jurusan || ''),
          jurusan: String(stu.jurusan || ''),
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

        if (isUpdate) {
          rowsToUpdate.push(persistedRow);
        } else {
          rowsToCreate.push(persistedRow);
        }

        if (nilaiMuncul && avgScore > 0) {
          gradesToSync.push({
            nis: cleanNis,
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
            tglTerbit: tglVal,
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

      let lastWriteReceipt: { verified: boolean; sheetRowNumber?: number; savedAt?: string } = {
        verified: false,
      };
      if (rowsToUpdate.length > 0) {
        lastWriteReceipt = await writeLiveSheetViaGas('Monitoring_5_Tahap', 'BULK_UPDATE', {
          ids: rowsToUpdate.map((r) => r.id),
          updatedRows: rowsToUpdate,
        });
      }
      if (rowsToCreate.length > 0) {
        lastWriteReceipt = await writeLiveSheetViaGas('Monitoring_5_Tahap', 'IMPORT', rowsToCreate);
      }

      if (!lastWriteReceipt.verified) {
        return res.status(502).json({
          success: false,
          code: 'SERVER_VERIFICATION_FAILED',
          message: 'Data batch monitoring belum terverifikasi tersimpan di server. Silakan kirim ulang.',
        });
      }

      let dudiContactSynced = false;
      if (inputPemimpin || inputPic || inputTelpDudi || inputHariKerja || inputJamKerja) {
        dudiContactSynced = await syncDudiContactToMasterAndPengajuan({
          dudiId: resolvedDudiId || targetDudiId,
          namaDudi: targetDudiNama,
          alamatDudi: payload.alamat_dudi,
          namaPemimpin: inputPemimpin,
          namaPic: inputPic,
          noTelpDudi: inputTelpDudi,
          hariKerja: inputHariKerja || undefined,
          jamKerja: inputJamKerja || undefined,
          createIfMissing: true,
          overwriteExisting: true,
        }).catch(() => false);
      }

      let gradeSyncedCount = 0;
      for (const gradeItem of gradesToSync) {
        try {
          await upsertNilaiDanSertifikat(gradeItem);
          gradeSyncedCount += 1;
        } catch (gradeErr) {
          console.warn('[submit-monitoring-batch] Sync to data_plotting warning:', gradeErr);
        }
      }

      let statusSelesaiUpdatedCount = 0;
      if (isWithdrawalStage) {
        statusSelesaiUpdatedCount = await syncStudentsCompletedPklStatus({
          nisList: results.map((r) => r.nis),
          placementIds: results.map((r) => r.idPenempatan),
        }).catch((err) => {
          console.warn('[submit-monitoring-batch] Sync Selesai PKL status warning:', err);
          return 0;
        });
      }

      res.json({
        success: true,
        verifiedInSpreadsheet: lastWriteReceipt.verified,
        sheetRowNumber: lastWriteReceipt.sheetRowNumber,
        savedAt: lastWriteReceipt.savedAt || new Date().toISOString(),
        savedCount: results.length,
        gradeSyncedCount,
        statusSelesaiUpdatedCount,
        dudiContactSynced,
        dudiContact:
          inputPemimpin || inputPic || inputTelpDudi || inputHariKerja || inputJamKerja
            ? {
                namaPemimpin: inputPemimpin,
                pic: inputPic,
                kontak: inputTelpDudi,
                ...(inputHariKerja ? { hariKerja: inputHariKerja } : {}),
                ...(inputJamKerja ? { jamKerja: inputJamKerja } : {}),
              }
            : undefined,
        results,
        message: isWithdrawalStage
          ? `Penarikan ${results.length} siswa tersimpan di server & status diperbarui ke Selesai PKL.`
          : `Data ${stageStr} tersimpan di server untuk ${results.length} siswa.`,
      });
    } catch (err: any) {
      handlePortalError(res, err);
    }
  });

  // Stage 1 (1. Pengantaran): 1x per DUDI validation of DUDI officials, work schedule, per-student signatures & delivery note
  app.post('/api/public/submit-delivery', async (req: Request, res: Response) => {
    try {
      const payload = req.body || {};
      const targetDudiId = String(payload.dudi_id || '').trim();
      const targetDudiNama = String(payload.nama_dudi || '').trim();
      const inputPemimpin = String(payload.nama_pemimpin || '').trim();
      const inputPic = String(payload.nama_pic || '').trim();
      const inputTelpDudi = String(payload.no_telp_dudi || '').trim();
      const inputHariKerja = String(payload.hari_kerja || '').trim();
      const inputJamKerja = String(payload.jam_kerja || '').trim();
      const inputTelpDigits = inputTelpDudi.replace(/\D/g, '');
      const fallbackTtdRaw = String(payload.ttd_siswa || payload.ttd_dudi || '').trim();
      const cleanNote = stripStructuredTagsFromNote(payload.catatan_pengantaran ?? payload.catatan_perkembangan);
      const tglVal = normalizeToIsoDate(payload.tanggal) || getTodayWibIsoDate();
      const rawStudents = Array.isArray(payload.students) ? payload.students : [];

      if (!targetDudiId && !targetDudiNama) {
        return res.status(400).json({
          success: false,
          message: 'Identitas DUDI wajib disertakan.',
        });
      }
      if (
        !inputPemimpin ||
        inputPemimpin === '-' ||
        !inputPic ||
        inputPic === '-' ||
        inputTelpDigits.length < 7
      ) {
        return res.status(400).json({
          success: false,
          code: 'DUDI_CONTACT_REQUIRED',
          message:
            'Nama Pemimpin DUDI, Nama PIC / Pembimbing DUDI, dan No. Telp / WhatsApp DUDI wajib diisi lengkap.',
        });
      }
      if (!inputHariKerja || !inputJamKerja) {
        return res.status(400).json({
          success: false,
          code: 'DUDI_SCHEDULE_REQUIRED',
          message: 'Hari Kerja dan Jam Kerja DUDI wajib dilengkapi saat Pengantaran.',
        });
      }
      if (payload.spelling_confirmed !== true) {
        return res.status(400).json({
          success: false,
          code: 'SPELLING_CONFIRMATION_REQUIRED',
          message: 'Harap centang konfirmasi validasi petugas & jadwal DUDI terlebih dahulu.',
        });
      }

      const validStudents = rawStudents.filter(
        (s: any) => s && (String(s.nis || '').trim() || String(s.nama_siswa || '').trim())
      );
      if (validStudents.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Pilih minimal 1 siswa yang diantar untuk DUDI ini.',
        });
      }

      for (const stu of validStudents) {
        const stuTtdRaw = String(stu.ttd_siswa || fallbackTtdRaw).trim();
        if (!stuTtdRaw.startsWith('svgpath:')) {
          return res.status(400).json({
            success: false,
            code: 'DELIVERY_TTD_REQUIRED',
            message: `Tanda Tangan Siswa (${String(stu.nama_siswa || stu.nis || 'terpilih').trim()}) wajib diisi sebagai bukti pengantaran.`,
          });
        }
      }

      const stageStr = getStageValueByNumber(1);
      const wsConfig = await getFirestoreWorkspaceConfig(false);
      const stageControl = normalizeServerMonitoringStageControl(wsConfig.monitoringStageControl);

      if (!stageControl.unlockedStages.includes(1)) {
        return res.status(403).json({
          success: false,
          code: 'STAGE_GLOBALLY_LOCKED',
          message: stageControl.lockedReason
            ? `${stageStr} sedang dikunci oleh SuperAdmin (${stageControl.lockedReason}).`
            : `${stageStr} sedang dikunci sementara oleh SuperAdmin.`,
        });
      }

      const deliveryBatchSheets =
        stageControl.requireIssuedLetter !== false
          ? ['Log_Penerbitan_Surat', 'Monitoring_5_Tahap']
          : ['Monitoring_5_Tahap'];
      const { sheets: deliverySheets } = await fetchBatchSheetsViaGas(
        deliveryBatchSheets,
        new Set(deliveryBatchSheets),
        true
      ).catch(() => ({ sheets: {} as Record<string, any[]> }));

      if (stageControl.requireIssuedLetter !== false) {
        const { issuedStages } = resolveIssuedStagesForDudi(
          deliverySheets['Log_Penerbitan_Surat'] || [],
          targetDudiId,
          targetDudiNama
        );
        if (!issuedStages.includes(1)) {
          return res.status(403).json({
            success: false,
            code: 'LETTER_NOT_ISSUED',
            message: `Surat ${stageStr} untuk DUDI "${targetDudiNama || 'ini'}" belum diterbitkan Admin Hubin di Pusat Dokumen.`,
          });
        }
      }

      let resolvedDudiId = targetDudiId;
      if (!resolvedDudiId && targetDudiNama) {
        const dudiRes = await fetchLiveSheetViaGas('Master_DUDI', false).catch(() => ({
          rows: [] as any[],
        }));
        const targetDudiNorm = normalizeStr(targetDudiNama);
        const matchedDudi = dudiRes.rows.find(
          (d: any) => normalizeStr(pickField(d, 'Nama_DUDI', 'namaDudi')) === targetDudiNorm
        );
        if (matchedDudi) {
          resolvedDudiId = pickField(matchedDudi, 'ID', 'id');
        }
      }

      const monRes = { rows: deliverySheets['Monitoring_5_Tahap'] || [] };
      const sheetService = GoogleDriveSheetService.getInstance();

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

      const rowsToCreate: any[] = [];
      const rowsToUpdate: any[] = [];

      for (const stu of validStudents) {
        const cleanNis = stripNisSymbols(stu.nis) || String(stu.nis || '').trim();
        const inputIdPenempatan = String(stu.id_penempatan || `PLT-${cleanNis}`).trim();
        const stuTtdRaw = String(stu.ttd_siswa || fallbackTtdRaw).trim();
        const safeStuTtd = stuTtdRaw.startsWith('svgpath:') ? stuTtdRaw : '';
        const matchedExistingRow = monRes.rows.find((r: any) => {
          const rStage = extractStageNumber(pickField(r, 'Tahap', 'tahap'));
          if (rStage !== 1) return false;
          const rNisDigits = stripNisSymbols(pickField(r, 'NIS', 'nis')) || pickField(r, 'NIS', 'nis');
          const rPlt = pickField(r, 'ID_Penempatan', 'idPenempatan');
          return Boolean(
            (cleanNis && rNisDigits === cleanNis) || (inputIdPenempatan && rPlt === inputIdPenempatan)
          );
        });

        const existingMonId = matchedExistingRow
          ? pickField(matchedExistingRow, 'ID_Monitoring', 'idMonitoring', 'id')
          : '';
        const isUpdate = Boolean(existingMonId);
        const idMonitoring =
          existingMonId || `MON-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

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
          Alamat_DUDI: String(payload.alamat_dudi || ''),
          alamatDudi: String(payload.alamat_dudi || ''),
          NIS: cleanNis,
          nis: cleanNis,
          Nama_Siswa: String(stu.nama_siswa || ''),
          namaSiswa: String(stu.nama_siswa || ''),
          Jurusan: String(stu.jurusan || ''),
          jurusan: String(stu.jurusan || ''),
          ID_Guru_Pendamping: String(payload.guru_id || ''),
          idGuruPendamping: String(payload.guru_id || ''),
          Guru_Pendamping: String(payload.guru_pembimbing || ''),
          guruPendamping: String(payload.guru_pembimbing || ''),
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

        if (isUpdate) {
          rowsToUpdate.push(persistedRow);
        } else {
          rowsToCreate.push(persistedRow);
        }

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

      let lastWriteReceipt: { verified: boolean; sheetRowNumber?: number; savedAt?: string } = {
        verified: false,
      };
      let dudiContactSynced = false;

      const writeMonBatch = async () => {
        if (rowsToUpdate.length > 0) {
          lastWriteReceipt = await writeLiveSheetViaGas('Monitoring_5_Tahap', 'BULK_UPDATE', {
            ids: rowsToUpdate.map((r) => r.id),
            updatedRows: rowsToUpdate,
          });
        }
        if (rowsToCreate.length > 0) {
          lastWriteReceipt = await writeLiveSheetViaGas('Monitoring_5_Tahap', 'IMPORT', rowsToCreate);
        }
      };

      const [, syncedDudiResult] = await Promise.all([
        writeMonBatch(),
        syncDudiContactToMasterAndPengajuan({
          dudiId: resolvedDudiId || targetDudiId,
          namaDudi: targetDudiNama,
          alamatDudi: payload.alamat_dudi,
          namaPemimpin: inputPemimpin,
          namaPic: inputPic,
          noTelpDudi: inputTelpDudi,
          hariKerja: inputHariKerja,
          jamKerja: inputJamKerja,
          createIfMissing: true,
          overwriteExisting: true,
        }).catch(() => false),
      ]);
      dudiContactSynced = Boolean(syncedDudiResult);

      if (!lastWriteReceipt.verified) {
        return res.status(502).json({
          success: false,
          code: 'SERVER_VERIFICATION_FAILED',
          message: 'Data pengantaran belum terverifikasi tersimpan di server. Silakan kirim ulang.',
        });
      }

      res.json({
        success: true,
        verifiedInSpreadsheet: lastWriteReceipt.verified,
        sheetRowNumber: lastWriteReceipt.sheetRowNumber,
        savedAt: lastWriteReceipt.savedAt || new Date().toISOString(),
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
        message: `Validasi petugas DUDI & ${stageStr} tersimpan di server untuk ${results.length} siswa.`,
      });
    } catch (err: any) {
      handlePortalError(res, err);
    }
  });

  // Edit / Update already submitted PKL grades in both Monitoring_5_Tahap & Nilai_Dan_Sertifikat
  app.post('/api/public/update-grades', async (req: Request, res: Response) => {
    try {
      const payload = req.body || {};
      const nis = stripNisSymbols(payload.nis) || String(payload.nis || '').trim();
      const namaSiswa = String(payload.nama_siswa || '').trim();
      const idPenempatan = String(payload.id_penempatan || (nis ? `PLT-${nis}` : '')).trim();

      if (!nis || !namaSiswa) {
        return res.status(400).json({
          success: false,
          message: 'NIS dan Nama Siswa wajib diisi untuk mengubah nilai.',
        });
      }

      const k3lh = Math.min(100, Math.max(0, Number(payload.nilai_k3lh ?? 0) || 0));
      const softskill = Math.min(100, Math.max(0, Number(payload.nilai_softskill ?? 0) || 0));
      const teknis = Math.min(100, Math.max(0, Number(payload.nilai_kompetensi_teknis ?? 0) || 0));
      const alurBisnis = Math.min(100, Math.max(0, Number(payload.nilai_alur_bisnis ?? 0) || 0));
      const avgScore = calculateEqualWeightedAverage(k3lh, softskill, teknis, alurBisnis);
      const predikat = getPredikatFromScore(avgScore);
      const tglVal = normalizeToIsoDate(payload.tanggal) || getTodayWibIsoDate();

      const monRes = await fetchLiveSheetViaGas('Monitoring_5_Tahap', true).catch(() => ({ rows: [] as any[] }));
      const targetMonId = String(payload.monitoring_id || '').trim();

      const matchedRows = monRes.rows.filter((r: any) => {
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
      if (!resolvedDudiId && payload.nama_dudi) {
        const dudiRes = await fetchLiveSheetViaGas('Master_DUDI', false).catch(() => ({ rows: [] as any[] }));
        const targetDudiNorm = normalizeStr(payload.nama_dudi);
        const matchedDudi = dudiRes.rows.find(
          (d: any) => normalizeStr(pickField(d, 'Nama_DUDI', 'namaDudi')) === targetDudiNorm
        );
        if (matchedDudi) {
          resolvedDudiId = pickField(matchedDudi, 'ID', 'id');
        }
      }

      const sheetSvc = GoogleDriveSheetService.getInstance();

      if (targetRow) {
        resolvedMonId = pickField(targetRow, 'ID_Monitoring', 'idMonitoring', 'id');
        resolvedStage = pickField(targetRow, 'Tahap', 'tahap') || resolvedStage;
        const rawNote = String(targetRow.Catatan_Kunjungan ?? targetRow.catatanKunjungan ?? '');
        const existingF0701 = rawNote.match(/\[F0701:[^\]]+\]/i);
        const cleanNoteBase = stripStructuredTagsFromNote(rawNote);
        const cleanNote = [cleanNoteBase, existingF0701 ? existingF0701[0] : ''].filter(Boolean).join(' ').trim();

        await writeLiveSheetViaGas(
          'Monitoring_5_Tahap',
          'UPDATE',
          sheetSvc.stripFormulaManagedFields('Monitoring_5_Tahap', {
            id: resolvedMonId,
            ID_Monitoring: resolvedMonId,
            idMonitoring: resolvedMonId,
            _sheetRowNumber: targetRow._sheetRowNumber,
            ID_Penempatan: pickField(targetRow, 'ID_Penempatan', 'idPenempatan') || idPenempatan,
            ID_DUDI: resolvedDudiId,
            ID_Guru_Pendamping: pickField(targetRow, 'ID_Guru_Pendamping', 'idGuruPendamping') || String(payload.guru_id || ''),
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
        resolvedMonId = `MON-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
        const stageNum = extractStageNumber(resolvedStage) || 5;
        await writeLiveSheetViaGas(
          'Monitoring_5_Tahap',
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
        await upsertNilaiDanSertifikat({
          nis,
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
          tglTerbit: tglVal,
        });
        nilaiSynced = true;
      } catch (syncErr) {
        console.warn('[update-grades] Sync to data_plotting warning:', syncErr);
      }

      res.json({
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
      });
    } catch (err: any) {
      handlePortalError(res, err);
    }
  });
}
