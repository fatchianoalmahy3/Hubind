import { GoogleSheetClient } from '../GoogleSheetClient';
import {
  executeSubmitDeliveryValidationWorkflow,
  executeSubmitMonitoringBatchWorkflow,
  executeSubmitMonitoringWorkflow,
  executeUpdateMonitoringGradesWorkflow,
  type MonitoringWorkflowAdapter,
  type MonitoringWriteReceipt,
} from '../monitoring/monitoringSubmissionWorkflow';
import { stripNisSymbols } from '../utils/nisHelpers';
import { normalizeStr, pickField } from '../utils/rowFieldHelpers';
import { syncDudiContactFallback } from './portalTeacherQueryFallback';
import { readSheetDirect, writeSheetDirect } from './portalTransport';

async function upsertNilaiDanSertifikatFallback(params: {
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
}): Promise<boolean> {
  const { cleanNis, idPenempatan, idDudi, namaDudi, tglVal, statusPenempatan } = params;

  let resolvedDudiId = String(idDudi || '').trim();
  if (!resolvedDudiId && namaDudi) {
    const dudiRows = await readSheetDirect('Master_DUDI', true).catch(() => [] as any[]);
    const targetDudiNorm = normalizeStr(namaDudi);
    const matchedDudi = dudiRows.find(
      (d: any) => normalizeStr(pickField(d, 'Nama_DUDI', 'namaDudi')) === targetDudiNorm
    );
    if (matchedDudi) {
      resolvedDudiId = pickField(matchedDudi, 'ID', 'id');
    }
  }

  const plottingRows = await readSheetDirect('data_plotting', true, true).catch(() => [] as any[]);
  const activeRows =
    plottingRows.length > 0
      ? plottingRows
      : await readSheetDirect('Plotting_Pemberangkatan', true, true).catch(() => [] as any[]);
  const targetSheet = plottingRows.length > 0 ? 'data_plotting' : 'Plotting_Pemberangkatan';

  const existingRow = activeRows.find((n: any) => {
    const rowNis = pickField(n, 'NIS', 'nis');
    const rowNisDigits = stripNisSymbols(rowNis);
    const rowPlt = pickField(n, 'ID_Penempatan', 'idPenempatan');
    return (
      (cleanNis && (rowNisDigits === cleanNis || rowNis === cleanNis)) ||
      (idPenempatan && rowPlt === idPenempatan)
    );
  });

  if (existingRow) {
    const existingId =
      pickField(existingRow, 'ID_Penempatan', 'idPenempatan', 'id') || idPenempatan;
    const existingDudiId = pickField(existingRow, 'ID_DUDI', 'idDudi') || resolvedDudiId;
    await writeSheetDirect(targetSheet, 'UPDATE', {
      ...existingRow,
      id: existingId,
      ID_Penempatan: existingId,
      idPenempatan: existingId,
      _sheetRowNumber: existingRow._sheetRowNumber,
      NIS: cleanNis || pickField(existingRow, 'NIS', 'nis'),
      nis: cleanNis || pickField(existingRow, 'NIS', 'nis'),
      ID_DUDI: existingDudiId,
      idDudi: existingDudiId,
      ...(statusPenempatan
        ? {
            Status_Penempatan: statusPenempatan,
            statusPenempatan,
          }
        : {}),
      No_Seri_Blangko: pickField(existingRow, 'No_Seri_Blangko', 'noSeriBlangko'),
      noSeriBlangko: pickField(existingRow, 'No_Seri_Blangko', 'noSeriBlangko'),
      Status_Blangko: pickField(existingRow, 'Status_Blangko', 'statusBlangko') || 'Tersedia',
      statusBlangko: pickField(existingRow, 'Status_Blangko', 'statusBlangko') || 'Tersedia',
      Status_Raport: 'Siap Cetak',
      statusRaport: 'Siap Cetak',
      Tgl_Terbit: pickField(existingRow, 'Tgl_Terbit', 'tanggalTerbit') || tglVal,
      tanggalTerbit: pickField(existingRow, 'Tgl_Terbit', 'tanggalTerbit') || tglVal,
    });
  } else {
    const nextPlacementStatus = statusPenempatan || 'Terjadwal';
    await writeSheetDirect('data_plotting', 'CREATE', {
      id: idPenempatan,
      ID_Penempatan: idPenempatan,
      idPenempatan,
      NIS: cleanNis,
      nis: cleanNis,
      ID_DUDI: resolvedDudiId,
      idDudi: resolvedDudiId,
      Nama_DUDI: namaDudi || '',
      namaDudi: namaDudi || '',
      Status_Penempatan: nextPlacementStatus,
      statusPenempatan: nextPlacementStatus,
      No_Seri_Blangko: '',
      noSeriBlangko: '',
      Status_Blangko: 'Tersedia',
      statusBlangko: 'Tersedia',
      Status_Raport: 'Siap Cetak',
      statusRaport: 'Siap Cetak',
      Tgl_Terbit: tglVal,
      tanggalTerbit: tglVal,
    });
  }
  return true;
}

const CLOSED_PLACEMENT_STATUSES_FB = new Set([
  'dibatalkan',
  'batal',
  'pindah dudi',
  'selesai pkl',
]);

async function syncStudentsCompletedPklStatusFallback(params: {
  nisList: string[];
  placementIds: string[];
}): Promise<number> {
  const targetNisSet = new Set(
    (params.nisList || [])
      .map((n) => stripNisSymbols(n) || String(n || '').trim())
      .filter(Boolean)
  );
  const targetPltSet = new Set(
    (params.placementIds || []).map((id) => String(id || '').trim()).filter(Boolean)
  );
  if (targetNisSet.size === 0 && targetPltSet.size === 0) return 0;

  const [plottingRows, siswaPrimaryRows] = await Promise.all([
    readSheetDirect('data_plotting', true, true).catch(() => [] as any[]),
    readSheetDirect('Master_Siswa_XI', true, true).catch(() => [] as any[]),
  ]);

  let siswaSheetName = 'Master_Siswa_XI';
  let siswaRows = siswaPrimaryRows;
  if (siswaRows.length === 0) {
    const siswaFallback = await readSheetDirect('Master_Siswa', true, true).catch(() => [] as any[]);
    if (siswaFallback.length > 0) {
      siswaSheetName = 'Master_Siswa';
      siswaRows = siswaFallback;
    }
  }

  const updatedPlacementKeys = new Set<string>();
  const completedPlacementNis = new Set<string>();
  const plottingUpdates: any[] = [];

  for (const row of plottingRows) {
    const rowPlt = pickField(row, 'ID_Penempatan', 'idPenempatan', 'id');
    const rowNis = stripNisSymbols(pickField(row, 'NIS', 'nis')) || pickField(row, 'NIS', 'nis');
    const rowStatus = normalizeStr(pickField(row, 'Status_Penempatan', 'statusPenempatan'));

    if (rowStatus === 'dibatalkan' || rowStatus === 'batal' || rowStatus === 'pindah dudi') continue;
    const matched = Boolean((rowPlt && targetPltSet.has(rowPlt)) || (rowNis && targetNisSet.has(rowNis)));
    if (!matched) continue;

    if (rowNis) completedPlacementNis.add(rowNis);
    if (rowStatus !== 'selesai pkl' && rowPlt) {
      updatedPlacementKeys.add(rowPlt);
      plottingUpdates.push({
        id: rowPlt,
        ID_Penempatan: rowPlt,
        idPenempatan: rowPlt,
        _sheetRowNumber: row._sheetRowNumber,
        Status_Penempatan: 'Selesai PKL',
        statusPenempatan: 'Selesai PKL',
      });
    }
  }

  const activeOtherPlacementNis = new Set<string>();
  for (const row of plottingRows) {
    const rowPlt = pickField(row, 'ID_Penempatan', 'idPenempatan', 'id');
    if (rowPlt && updatedPlacementKeys.has(rowPlt)) continue;
    const rowNis = stripNisSymbols(pickField(row, 'NIS', 'nis')) || pickField(row, 'NIS', 'nis');
    if (!rowNis) continue;
    const rowStatus = normalizeStr(pickField(row, 'Status_Penempatan', 'statusPenempatan'));
    if (!CLOSED_PLACEMENT_STATUSES_FB.has(rowStatus)) {
      activeOtherPlacementNis.add(rowNis);
    }
  }

  for (const u of plottingUpdates) {
    await writeSheetDirect('data_plotting', 'UPDATE', u).catch(() => {});
  }

  const transitionedNis = new Set<string>();
  for (const s of siswaRows) {
    const sId = pickField(s, 'ID', 'id', 'NIS', 'nis');
    if (!sId) continue;
    const sNis = stripNisSymbols(pickField(s, 'NIS', 'nis')) || pickField(s, 'NIS', 'nis');
    if (!sNis || !targetNisSet.has(sNis) || activeOtherPlacementNis.has(sNis)) continue;
    const currStatus = normalizeStr(pickField(s, 'Status_PKL', 'statusPKL'));
    if (currStatus !== 'selesai pkl') {
      await writeSheetDirect(siswaSheetName, 'UPDATE', {
        id: sId,
        ID: sId,
        _sheetRowNumber: s._sheetRowNumber,
        Status_PKL: 'Selesai PKL',
        statusPKL: 'Selesai PKL',
      }).catch(() => {});
      transitionedNis.add(sNis);
    }
  }

  completedPlacementNis.forEach((n) => {
    if (updatedPlacementKeys.size > 0 && !activeOtherPlacementNis.has(n)) {
      transitionedNis.add(n);
    }
  });
  return Math.max(transitionedNis.size, updatedPlacementKeys.size);
}

function createClientMonitoringWorkflowAdapter(): MonitoringWorkflowAdapter {
  return {
    getStageControl: async () => {
      await GoogleSheetClient.getInstance().initFromFirestore().catch(() => {});
      return GoogleSheetClient.getInstance().getMonitoringStageControl();
    },
    fetchBatchSheets: async (sheets, freshSheets) => {
      const freshSet = new Set(freshSheets);
      const entries = await Promise.all(
        sheets.map(async (name) => {
          const rows = await readSheetDirect(name, true, freshSet.has(name)).catch(() => [] as any[]);
          return [name, rows] as const;
        })
      );
      return Object.fromEntries(entries);
    },
    fetchLiveSheet: async (sheetName, forceRefresh = false) =>
      readSheetDirect(sheetName, true, forceRefresh).catch(() => [] as any[]),
    writeSingleMonitoring: async (action, row) =>
      writeSheetDirect('Monitoring_5_Tahap', action, row),
    writeMonitoringBatch: async ({ orderedWrites }) => {
      let lastReceipt: MonitoringWriteReceipt = { verified: false };
      const receiptByIndex: Record<number, MonitoringWriteReceipt> = {};
      for (const item of orderedWrites) {
        lastReceipt = await writeSheetDirect('Monitoring_5_Tahap', item.action, item.row);
        receiptByIndex[item.index] = lastReceipt;
      }
      return { lastReceipt, receiptByIndex };
    },
    syncDudiContact: syncDudiContactFallback,
    upsertNilaiDanSertifikat: upsertNilaiDanSertifikatFallback,
    syncStudentsCompletedPklStatus: syncStudentsCompletedPklStatusFallback,
    runSideEffectsConcurrently: false,
  };
}

export async function directSubmitMonitoring(payload: any) {
  return executeSubmitMonitoringWorkflow(payload, createClientMonitoringWorkflowAdapter());
}

export async function directSubmitMonitoringBatch(payload: any) {
  return executeSubmitMonitoringBatchWorkflow(payload, createClientMonitoringWorkflowAdapter());
}

export async function directSubmitDeliveryValidation(payload: any) {
  return executeSubmitDeliveryValidationWorkflow(payload, createClientMonitoringWorkflowAdapter());
}

export async function directUpdateMonitoringGrades(payload: {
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
}) {
  return executeUpdateMonitoringGradesWorkflow(payload, createClientMonitoringWorkflowAdapter());
}
