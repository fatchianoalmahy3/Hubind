import type { Express, Request, Response } from 'express';
import {
  executeSubmitDeliveryValidationWorkflow,
  executeSubmitMonitoringBatchWorkflow,
  executeSubmitMonitoringWorkflow,
  executeUpdateMonitoringGradesWorkflow,
  MonitoringWorkflowError,
  type MonitoringWorkflowAdapter,
  type MonitoringWriteReceipt,
} from '../../../src/core/monitoring/monitoringSubmissionWorkflow';
import {
  getFirestoreWorkspaceConfig,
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
  writeLiveSheetViaGas,
} from '../../services/sheetsTransport';
import { handlePortalError } from '../../utils/httpHelpers';

function createServerMonitoringWorkflowAdapter(): MonitoringWorkflowAdapter {
  return {
    getStageControl: async () => {
      const wsConfig = await getFirestoreWorkspaceConfig(false);
      return normalizeServerMonitoringStageControl(wsConfig.monitoringStageControl);
    },
    fetchBatchSheets: async (sheets, freshSheets) => {
      const { sheets: result } = await fetchBatchSheetsViaGas(
        sheets,
        new Set(freshSheets),
        true
      ).catch(() => ({ sheets: {} as Record<string, any[]> }));
      return result;
    },
    fetchLiveSheet: async (sheetName, forceRefresh = false) => {
      const res = await fetchLiveSheetViaGas(sheetName, forceRefresh).catch(() => ({
        rows: [] as any[],
      }));
      return res.rows;
    },
    writeSingleMonitoring: async (action, row) =>
      writeLiveSheetViaGas('Monitoring_5_Tahap', action, row),
    writeMonitoringBatch: async ({ rowsToCreate, rowsToUpdate }) => {
      let lastReceipt: MonitoringWriteReceipt = { verified: false };
      if (rowsToUpdate.length > 0) {
        lastReceipt = await writeLiveSheetViaGas('Monitoring_5_Tahap', 'BULK_UPDATE', {
          ids: rowsToUpdate.map((r) => r.id),
          updatedRows: rowsToUpdate,
        });
      }
      if (rowsToCreate.length > 0) {
        lastReceipt = await writeLiveSheetViaGas('Monitoring_5_Tahap', 'IMPORT', rowsToCreate);
      }
      return { lastReceipt, receiptByIndex: {} };
    },
    syncDudiContact: async (input) =>
      syncDudiContactToMasterAndPengajuan({
        dudiId: input.dudiId,
        namaDudi: input.namaDudi,
        alamatDudi: input.alamatDudi,
        namaPemimpin: input.pemimpin,
        namaPic: input.pic,
        noTelpDudi: input.telp,
        hariKerja: input.hariKerja,
        jamKerja: input.jamKerja,
        createIfMissing: true,
        overwriteExisting: true,
      }),
    upsertNilaiDanSertifikat: async (input) => {
      await upsertNilaiDanSertifikat({
        nis: input.cleanNis,
        idPenempatan: input.idPenempatan,
        idDudi: input.idDudi,
        namaSiswa: input.namaSiswa,
        jurusan: input.jurusan,
        kelas: input.kelas,
        namaDudi: input.namaDudi,
        k3lh: input.k3lh,
        softskill: input.softskill,
        teknis: input.teknis,
        alurBisnis: input.alurBisnis,
        avgScore: input.avgScore,
        tglTerbit: input.tglVal,
        ...(input.statusPenempatan ? { statusPenempatan: input.statusPenempatan } : {}),
      });
      return true;
    },
    syncStudentsCompletedPklStatus,
    runSideEffectsConcurrently: true,
  };
}

function handleSubmissionError(res: Response, err: unknown): void {
  if (err instanceof MonitoringWorkflowError) {
    res.status(err.statusCode).json({
      success: false,
      ...(err.code ? { code: err.code } : {}),
      message: err.message,
    });
    return;
  }
  handlePortalError(res, err);
}

export function registerTeacherSubmissionRoutes(app: Express): void {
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

  app.post('/api/public/submit-monitoring', async (req: Request, res: Response) => {
    try {
      const result = await executeSubmitMonitoringWorkflow(
        req.body || {},
        createServerMonitoringWorkflowAdapter()
      );
      res.json(result);
    } catch (err) {
      handleSubmissionError(res, err);
    }
  });

  app.post('/api/public/submit-monitoring-batch', async (req: Request, res: Response) => {
    try {
      const result = await executeSubmitMonitoringBatchWorkflow(
        req.body || {},
        createServerMonitoringWorkflowAdapter()
      );
      res.json(result);
    } catch (err) {
      handleSubmissionError(res, err);
    }
  });

  app.post('/api/public/submit-delivery', async (req: Request, res: Response) => {
    try {
      const result = await executeSubmitDeliveryValidationWorkflow(
        req.body || {},
        createServerMonitoringWorkflowAdapter()
      );
      res.json(result);
    } catch (err) {
      handleSubmissionError(res, err);
    }
  });

  app.post('/api/public/update-grades', async (req: Request, res: Response) => {
    try {
      const result = await executeUpdateMonitoringGradesWorkflow(
        req.body || {},
        createServerMonitoringWorkflowAdapter()
      );
      res.json(result);
    } catch (err) {
      handleSubmissionError(res, err);
    }
  });
}
