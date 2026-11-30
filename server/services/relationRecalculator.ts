import {
  callGasCustomAction,
  fetchBatchSheetsViaGas,
  invalidateServerCaches,
} from './sheetsTransport';
import {
  type RelationMutationHint,
  buildRelationLookupContext,
  flushBulkUpdates,
  getTablesForRelationScope,
} from './relations/relationLookupMaps';
import {
  collectDudiAndJurusanPatches,
  collectKelasAndSiswaPatches,
  collectLogSuratPatches,
  collectMonitoringPatches,
  collectPengajuanPatches,
  collectPerizinanPatches,
  collectPlacementPatches,
} from './relations/downstreamRelationPatchers';

export type { RelationMutationHint };

export interface RelationRecalculationSummary {
  updatedPlacements: number;
  updatedDudi: number;
  updatedGuru: number;
  updatedJurusan: number;
  updatedKelas: number;
  updatedTables: string[];
  formulasApplied?: boolean;
}

const TRANSACTIONAL_SHEETS = new Set([
  'Data_Pengajuan_PKL',
  'Data_Perizinan_PKL',
  'data_plotting',
  'Monitoring_5_Tahap',
  'Log_Penerbitan_Surat',
]);

const DOWNSTREAM_RELATIONAL_SCOPES = new Set([
  'all',
  'siswa',
  'jurusan',
  'guru',
  'dudi',
  'placements',
  'siswa_pkl',
  'pengajuan',
  'perizinan',
  'sertifikat',
]);

/**
 * Option 2 (Hybrid Relational + Row-1 ARRAYFORMULA):
 * Server-side relation reconciliation never overwrites active Row-1/Row-2 formula columns.
 * Instead, it backfills canonical Foreign Keys (ID_Jurusan, ID_DUDI, ID_Guru_Pendamping,
 * ID_Penempatan, Status_PKL) and safely syncs static display fields on non-formula columns/sheets.
 */
export async function recalculateAllRelations(
  scopeParam = 'all',
  forceRefresh = false,
  mutationHint?: RelationMutationHint,
  options?: { applyFormulas?: boolean }
): Promise<RelationRecalculationSummary> {
  const scope = String(scopeParam || 'all').toLowerCase();
  const neededTables = getTablesForRelationScope(scope);

  const { sheets } = await fetchBatchSheetsViaGas(
    neededTables,
    TRANSACTIONAL_SHEETS,
    forceRefresh
  );

  const ctx = buildRelationLookupContext(sheets, mutationHint);

  const jurusanPatchMap = new Map<string, Record<string, any>>();
  const dudiPatchMap = new Map<string, Record<string, any>>();
  const kelasPatchMap = new Map<string, Record<string, any>>();
  const siswaPatchMap = new Map<string, Record<string, any>>();
  const pengajuanPatchMap = new Map<string, Record<string, any>>();
  const perizinanPatchMap = new Map<string, Record<string, any>>();
  const placementPatchMap = new Map<string, Record<string, any>>();
  const monitoringPatchMap = new Map<string, Record<string, any>>();
  const logSuratPatchMap = new Map<string, Record<string, any>>();

  // 1. Reconcile ID_Guru_Pendamping & static Guru_Pendamping on Master_DUDI + ID_Kakomli on Master_Jurusan
  collectDudiAndJurusanPatches(
    scope,
    sheets['Master_DUDI'] || [],
    sheets['Master_Jurusan'] || [],
    ctx,
    dudiPatchMap,
    jurusanPatchMap
  );

  // 2. Reconcile Master_Kelas_Walas & Master_Siswa_XI (including Kelas rename & Jurusan code/name cascade)
  collectKelasAndSiswaPatches(
    scope,
    sheets['Master_Kelas_Walas'] || [],
    sheets['Master_Siswa_XI'] || [],
    ctx,
    kelasPatchMap,
    siswaPatchMap
  );

  // 3. Reconcile FKs + static display names + Student/DUDI snapshots across Pengajuan, Perizinan, & Plotting
  if (DOWNSTREAM_RELATIONAL_SCOPES.has(scope)) {
    collectPengajuanPatches(scope, sheets['Data_Pengajuan_PKL'] || [], ctx, pengajuanPatchMap);
    collectPerizinanPatches(scope, sheets['Data_Perizinan_PKL'] || [], ctx, perizinanPatchMap);
    collectPlacementPatches(scope, sheets['data_plotting'] || [], ctx, placementPatchMap);
  }

  // 4. Reconcile Monitoring_5_Tahap FKs + static display names + Student/DUDI snapshots
  collectMonitoringPatches(
    scope,
    sheets['Monitoring_5_Tahap'] || [],
    ctx,
    monitoringPatchMap
  );

  // 5. Reconcile ID_DUDI & ID_Guru_Pendamping on Log_Penerbitan_Surat
  collectLogSuratPatches(
    scope,
    sheets['Log_Penerbitan_Surat'] || [],
    ctx,
    logSuratPatchMap
  );

  // Flush batched BULK_UPDATE per mutated sheet with bounded concurrency (max 2)
  const flushTasks: Array<[string, any[]]> = [
    ['Master_Jurusan', Array.from(jurusanPatchMap.values())],
    ['Master_DUDI', Array.from(dudiPatchMap.values())],
    ['Master_Kelas_Walas', Array.from(kelasPatchMap.values())],
    ['Master_Siswa_XI', Array.from(siswaPatchMap.values())],
    ['Data_Pengajuan_PKL', Array.from(pengajuanPatchMap.values())],
    ['Data_Perizinan_PKL', Array.from(perizinanPatchMap.values())],
    ['data_plotting', Array.from(placementPatchMap.values())],
    ['Monitoring_5_Tahap', Array.from(monitoringPatchMap.values())],
    ['Log_Penerbitan_Surat', Array.from(logSuratPatchMap.values())],
  ];

  const flushedCounts: Record<string, number> = {};
  const nonEmptyTasks = flushTasks.filter(([, list]) => list.length > 0);
  const MAX_CONCURRENT_FLUSHES = 2;
  let taskCursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(MAX_CONCURRENT_FLUSHES, nonEmptyTasks.length) }, async () => {
      while (taskCursor < nonEmptyTasks.length) {
        const idx = taskCursor++;
        const [sheetKey, list] = nonEmptyTasks[idx];
        flushedCounts[sheetKey] = await flushBulkUpdates(sheetKey, list);
      }
    })
  );

  const flushedJurusan = flushedCounts['Master_Jurusan'] || 0;
  const flushedDudi = flushedCounts['Master_DUDI'] || 0;
  const flushedKelas = flushedCounts['Master_Kelas_Walas'] || 0;
  const flushedSiswa = flushedCounts['Master_Siswa_XI'] || 0;
  const flushedPengajuan = flushedCounts['Data_Pengajuan_PKL'] || 0;
  const flushedPerizinan = flushedCounts['Data_Perizinan_PKL'] || 0;
  const flushedPlacements = flushedCounts['data_plotting'] || 0;
  const flushedMonitoring = flushedCounts['Monitoring_5_Tahap'] || 0;
  const flushedLogSurat = flushedCounts['Log_Penerbitan_Surat'] || 0;

  const updatedTables = [
    flushedJurusan > 0 ? 'Master_Jurusan' : '',
    flushedDudi > 0 ? 'Master_DUDI' : '',
    flushedKelas > 0 ? 'Master_Kelas_Walas' : '',
    flushedSiswa > 0 ? 'Master_Siswa_XI' : '',
    flushedPengajuan > 0 ? 'Data_Pengajuan_PKL' : '',
    flushedPerizinan > 0 ? 'Data_Perizinan_PKL' : '',
    flushedPlacements > 0 ? 'data_plotting' : '',
    flushedMonitoring > 0 ? 'Monitoring_5_Tahap' : '',
    flushedLogSurat > 0 ? 'Log_Penerbitan_Surat' : '',
  ].filter(Boolean);

  const updatedGuru =
    scope === 'guru'
      ? flushedJurusan +
        flushedDudi +
        flushedPengajuan +
        flushedPlacements +
        flushedMonitoring +
        flushedLogSurat
      : 0;

  let formulasApplied = false;
  if (scope === 'all' && options?.applyFormulas) {
    const migRes = await callGasCustomAction('MIGRATE_RELATIONAL_FORMULAS').catch(() => null);
    formulasApplied = Boolean(migRes?.data?.status === 'success' || migRes?.data?.success === true);
    await invalidateServerCaches();
  } else if (scope === 'all') {
    await invalidateServerCaches();
  } else if (updatedTables.length > 0) {
    await Promise.all(updatedTables.map((tbl) => invalidateServerCaches(tbl)));
  }

  return {
    updatedPlacements: flushedPlacements,
    updatedDudi: flushedDudi,
    updatedGuru,
    updatedJurusan: flushedJurusan + flushedSiswa,
    updatedKelas: flushedKelas,
    updatedTables,
    formulasApplied,
  };
}
