import type { BaseRepository } from '../core/BaseRepository';
import { getModuleEntry, getRepositoryForModule, MODULE_MAP } from '../core/moduleRegistry';
import { generateJurusanCode, resolveJurusanDisplayName } from '../core/utils/autoIdHelpers';
import { normalizeRelationText } from '../core/utils/relationHelpers';
import { DudiService } from './DudiService';
import { GuruService } from './GuruService';
import { JurusanService } from './JurusanService';
import { KelasService } from './KelasService';
import { SiswaPklService } from './SiswaPklService';
import {
  partitionImportRowsForUpsert,
  resolveImportRowRelations,
} from '../ui/module-page/moduleImportExport';
import type {
  BatchWorkbookSheetPayload,
  ImportCommitOptions,
  ImportCommitResult,
} from '../ui/ImportExcelModal';

/**
 * Memastikan seluruh nama kelas dari satu atau banyak baris siswa tersedia di Master_Kelas_Walas.
 */
export async function ensureMasterKelasExists(
  studentRows: Array<Record<string, any>>
): Promise<number> {
  if (!Array.isArray(studentRows) || studentRows.length === 0) return 0;

  try {
    const kelasSvc = KelasService.getInstance();
    const existingKelasList = await kelasSvc.getAll().catch(() => []);
    const existingKelasNames = new Set(
      existingKelasList.map((k) => normalizeRelationText(k.namaKelas)).filter(Boolean)
    );
    const missingKelasMap = new Map<
      string,
      {
        namaKelas: string;
        tingkat: string;
        idJurusan: string;
        jurusan: string;
        waliKelas: string;
        kontakWalas: string;
        jumlahSiswa: number;
      }
    >();

    for (const row of studentRows) {
      const rawKelas = String(row?.kelas || '').trim();
      if (!rawKelas || rawKelas === '-') continue;
      const normKelas = normalizeRelationText(rawKelas);
      if (!normKelas || existingKelasNames.has(normKelas) || missingKelasMap.has(normKelas)) {
        continue;
      }
      const tingkatMatch = rawKelas.match(/^(XII|XI|X)\b/i);
      const tingkat = tingkatMatch ? tingkatMatch[1].toUpperCase() : 'XI';
      const code =
        String(row?.idJurusan || '').trim() ||
        generateJurusanCode(String(row?.jurusan || rawKelas));
      const jurusanName =
        String(row?.jurusan || '').trim() || resolveJurusanDisplayName(code || rawKelas);

      missingKelasMap.set(normKelas, {
        namaKelas: rawKelas,
        tingkat,
        idJurusan: code,
        jurusan: jurusanName,
        waliKelas: '-',
        kontakWalas: '-',
        jumlahSiswa: 0,
      });
    }

    const payloads = Array.from(missingKelasMap.values());
    if (payloads.length === 0) return 0;
    return await kelasSvc.importRows(payloads, { silentToast: true });
  } catch {
    return 0;
  }
}

export async function executeSmartModuleImport(params: {
  moduleId: string;
  tableName: string;
  repository: BaseRepository<any>;
  rawRows: Array<Record<string, any>>;
  options: ImportCommitOptions;
  onProgress?: (done: number, total: number) => void;
}): Promise<ImportCommitResult> {
  const { moduleId, tableName, repository, rawRows, options, onProgress } = params;
  const guruSvc = GuruService.getInstance();
  const jurSvc = JurusanService.getInstance();
  const dudiSvc = DudiService.getInstance();
  const moduleFeatures = MODULE_MAP[moduleId]?.metadata?.features;

  let [jurList, currentGuruList, currentDudiList, existingTargetRows, penempatanList] =
    await Promise.all([
      jurSvc.getAll().catch(() => []),
      guruSvc.getAll().catch(() => []),
      dudiSvc.getAll().catch(() => []),
      repository.getAll().catch(() => []),
      moduleId === 'perizinan'
        ? SiswaPklService.getInstance().getAll().catch(() => [])
        : Promise.resolve([]),
    ]);

  let rel = resolveImportRowRelations({
    moduleId,
    rows: rawRows,
    jurusanList: jurList,
    guruList: currentGuruList,
    dudiList: currentDudiList,
    penempatanList,
  });

  let createdGuru = 0;
  if (options.autoCreateMissingGuru && rel.missingGuruNames.length > 0) {
    const newGuruPayloads = rel.missingGuruNames.map((nama) => ({
      nama,
      peranUtama: moduleId === 'jurusan' ? ('Kakomli' as const) : ('Guru Pendamping' as const),
    }));
    createdGuru = await guruSvc.importRows(newGuruPayloads);
    currentGuruList = await guruSvc.getAll().catch(() => currentGuruList);
    rel = resolveImportRowRelations({
      moduleId,
      rows: rawRows,
      jurusanList: jurList,
      guruList: currentGuruList,
      dudiList: currentDudiList,
      penempatanList,
    });
  }

  const { rowsToCreate, patchesToUpdate, skipped } = partitionImportRowsForUpsert({
    moduleId,
    tableName,
    newRows: rel.resolvedRows,
    existingAll: existingTargetRows,
    upsertExisting: options.upsertExisting,
  });

  const totalWork = rowsToCreate.length + patchesToUpdate.length;
  let doneCount = 0;
  let created = 0;
  let updated = 0;

  if (rowsToCreate.length > 0) {
    created = await repository.importRows(rowsToCreate, {
      onProgress: (done) => {
        doneCount = done;
        onProgress?.(doneCount, totalWork || rowsToCreate.length);
      },
    });
    doneCount = created;
  }

  if (patchesToUpdate.length > 0) {
    updated = await repository.bulkUpdateMany(patchesToUpdate);
    doneCount += updated;
    onProgress?.(doneCount, totalWork || patchesToUpdate.length);
  }

  let createdKelas = 0;
  if (moduleFeatures?.autoSyncMasterKelas && (created > 0 || updated > 0)) {
    createdKelas = await ensureMasterKelasExists(rel.resolvedRows);
  }

  return { created, updated, skipped, createdGuru, createdKelas };
}

export async function executeBatchWorkbookImport(params: {
  sheets: BatchWorkbookSheetPayload[];
  options: ImportCommitOptions;
  onProgress?: (label: string, done: number, total: number) => void;
}): Promise<{
  totalCreated: number;
  totalUpdated: number;
  totalSkipped: number;
  createdGuru: number;
  processedSheets: string[];
}> {
  const { sheets, options, onProgress } = params;
  let totalCreated = 0;
  let totalUpdated = 0;
  let totalSkipped = 0;
  let createdGuru = 0;
  const processedSheets: string[] = [];
  const totalRowsAll = sheets.reduce((sum, s) => sum + s.rows.length, 0);
  let processedSoFar = 0;

  for (const sheetPayload of sheets) {
    const targetRepo = getRepositoryForModule(sheetPayload.moduleId);
    const modTableName = getModuleEntry(sheetPayload.moduleId).metadata.tableName;
    const res = await executeSmartModuleImport({
      moduleId: sheetPayload.moduleId,
      tableName: modTableName,
      repository: targetRepo,
      rawRows: sheetPayload.rows,
      options,
      onProgress: (done) => {
        onProgress?.(
          `Mengimpor ${sheetPayload.sheetName}`,
          Math.min(processedSoFar + done, totalRowsAll),
          totalRowsAll
        );
      },
    });
    processedSoFar += sheetPayload.rows.length;
    totalCreated += res.created;
    totalUpdated += res.updated;
    totalSkipped += res.skipped;
    createdGuru += res.createdGuru || 0;
    processedSheets.push(`${sheetPayload.sheetName} (${res.created + res.updated})`);
  }

  return {
    totalCreated,
    totalUpdated,
    totalSkipped,
    createdGuru,
    processedSheets,
  };
}
