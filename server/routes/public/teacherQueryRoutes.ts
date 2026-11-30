import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { resolveIssuedStagesForDudi } from '../../../src/core/monitoring/stagePolicy';
import {
  aggregatePetugasDudiGroups,
  buildDudiStudentsWithSummary,
  mapPublicPetugasRows,
} from '../../../src/core/portal/portalTransformers';
import { normalizeStr, pickField } from '../../../src/core/utils/rowFieldHelpers';
import {
  getFirestoreWorkspaceConfig,
  isServerlessRuntime,
  normalizeServerMonitoringStageControl,
} from '../../config/runtimeConfig';
import {
  fetchBatchSheetsViaGas,
  fetchLiveSheetViaGas,
  fetchMasterSiswaRows,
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

export function registerTeacherQueryRoutes(app: Express): void {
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

      const etag = computeWeakEtag({
        s: config.spreadsheetId,
        y: config.activeYear,
        k: 'public_petugas',
        mapped,
      });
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
      const waDigits = pickField(
        teacher,
        'Kontak_WA',
        'kontakWA',
        'kontakWa',
        'No_WA',
        'noWa',
        'No_HP'
      ).replace(/\D/g, '');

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
          message:
            'Password Petugas tidak cocok. Gunakan password atau 4 digit terakhir NIP / No. WhatsApp terdaftar.',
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
        return res
          .status(400)
          .json({ success: false, message: 'Parameter petugasNama atau petugasId wajib diisi.' });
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
        return res
          .status(400)
          .json({ success: false, message: 'Parameter dudiNama atau dudiId wajib diisi.' });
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
}
