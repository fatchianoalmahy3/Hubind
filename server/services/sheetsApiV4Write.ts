import { type GasWriteAction, PortalConfigError } from '../types';
import {
  getSpreadsheetMetadataViaApiV4,
  resolveActualTabName,
  resolveGoogleSheetsWriteAuth,
} from './sheetsApiV4Client';
import {
  extractRecordId,
  findRowIndexById,
  formatWriteCellValue,
  getNormalizedValue,
  parseRowHintFromId,
} from './sheets/sheetsWriteKeyMapping';
import {
  type ValueRangeUpdate,
  atomicAppendColAReserveRows,
  batchUpdateValueRanges,
  buildAppendRangesForMatrix,
  buildPartialRowUpdateRanges,
  deleteRowsViaBatchUpdate,
  getNextAppendRowNonFormula,
  getNextRowInColA,
  getSheetWriteSchema,
  readSheetValuesMatrix,
  readSingleSheetRow,
  withSheetWriteLock,
} from './sheets/sheetsWriteLowLevel';

export interface SheetWriteReceipt {
  verified: boolean;
  savedId?: string;
  sheetRowNumber?: number;
  savedAt: string;
}

interface ActionWriteContext {
  spreadsheetId: string;
  actualTab: string;
  sheetName: string;
  token: string;
  headers: string[];
  isFormulaCol: boolean[];
  sheetId?: number;
  markMutated: () => void;
}

async function resolveTargetRowIndex(
  ctx: ActionWriteContext,
  targetId: string,
  rowObj: any,
  explicitRowNum: number
): Promise<{ rowIdx: number } | { fallback: true }> {
  if (explicitRowNum >= 2) {
    const singleRow = await readSingleSheetRow(
      ctx.spreadsheetId,
      ctx.actualTab,
      explicitRowNum,
      ctx.headers.length,
      ctx.token
    );
    if (singleRow) {
      const singleMatch = findRowIndexById(
        [ctx.headers, singleRow],
        ctx.headers,
        targetId,
        rowObj,
        ctx.sheetName,
        2
      );
      if (singleMatch === 1) {
        return { rowIdx: explicitRowNum - 1 };
      }
    }
  }

  const values = await readSheetValuesMatrix(
    ctx.spreadsheetId,
    ctx.actualTab,
    ctx.headers.length,
    ctx.token
  );
  if (!values) return { fallback: true };

  const rowIdx = findRowIndexById(
    values,
    ctx.headers,
    targetId,
    rowObj,
    ctx.sheetName,
    explicitRowNum
  );
  return { rowIdx };
}

async function executeUpdateAction(
  ctx: ActionWriteContext,
  payload: any
): Promise<SheetWriteReceipt | null> {
  const rowObj = payload || {};
  const targetId = extractRecordId(rowObj);
  const parsedHint = parseRowHintFromId(targetId);
  const explicitRowNum = Number(rowObj._sheetRowNumber || parsedHint.rowNum || 0);

  const resolved = await resolveTargetRowIndex(ctx, targetId, rowObj, explicitRowNum);
  if ('fallback' in resolved) return null;
  if (resolved.rowIdx === -1) {
    throw new PortalConfigError(
      'GAS_WRITE_ERROR',
      `Baris data dengan ID "${targetId}" tidak ditemukan di sheet "${ctx.sheetName}". Segarkan tabel terlebih dahulu lalu coba simpan ulang.`,
      502
    );
  }

  const sheetRowNumber = resolved.rowIdx + 1;
  const ranges = buildPartialRowUpdateRanges(
    ctx.actualTab,
    sheetRowNumber,
    ctx.headers,
    ctx.isFormulaCol,
    rowObj,
    ctx.sheetName
  );
  ctx.markMutated();
  const writeRes = await batchUpdateValueRanges(ctx.spreadsheetId, ranges, ctx.token);
  if ('fallback' in writeRes) {
    return null;
  }

  return {
    verified: true,
    savedId: targetId || undefined,
    sheetRowNumber,
    savedAt: new Date().toISOString(),
  };
}

async function executeDeleteAction(
  ctx: ActionWriteContext,
  payload: any
): Promise<SheetWriteReceipt | null> {
  if (typeof ctx.sheetId !== 'number') return null;

  const rowPayload = payload || {};
  const deletedRowObj = rowPayload.deletedRow || rowPayload;
  const targetId = String(
    extractRecordId(rowPayload) || extractRecordId(deletedRowObj) || ''
  ).trim();
  const parsedHint = parseRowHintFromId(targetId);
  const explicitRowNum = Number(
    rowPayload._sheetRowNumber || deletedRowObj._sheetRowNumber || parsedHint.rowNum || 0
  );

  const resolved = await resolveTargetRowIndex(ctx, targetId, deletedRowObj, explicitRowNum);
  if ('fallback' in resolved) return null;
  if (resolved.rowIdx === -1) {
    throw new PortalConfigError(
      'GAS_WRITE_ERROR',
      `Baris data yang akan dihapus (ID: "${targetId}") tidak ditemukan di sheet "${ctx.sheetName}".`,
      502
    );
  }

  ctx.markMutated();
  const delRes = await deleteRowsViaBatchUpdate(
    ctx.spreadsheetId,
    ctx.sheetId,
    [resolved.rowIdx],
    ctx.token
  );
  if ('fallback' in delRes) {
    return null;
  }

  return {
    verified: true,
    savedId: targetId || undefined,
    sheetRowNumber: resolved.rowIdx + 1,
    savedAt: new Date().toISOString(),
  };
}

async function executeAppendAction(
  ctx: ActionWriteContext,
  action: 'CREATE' | 'IMPORT',
  payload: any,
  values: any[][]
): Promise<SheetWriteReceipt | null> {
  const items: Record<string, any>[] =
    action === 'IMPORT' ? (Array.isArray(payload) ? payload : []) : [payload || {}];

  if (items.length === 0) {
    return {
      verified: true,
      savedAt: new Date().toISOString(),
    };
  }

  const matrix = items.map((item) =>
    ctx.headers.map((h) => {
      const val = getNormalizedValue(item, h, ctx.sheetName);
      return val !== undefined ? formatWriteCellValue(val) : '';
    })
  );

  const nextAppendRow = getNextAppendRowNonFormula(values, ctx.isFormulaCol);
  const nextRowColA = getNextRowInColA(values);
  const allColANonEmpty =
    !ctx.isFormulaCol[0] &&
    matrix.every((row) => String(row[0] ?? '').trim() !== '');

  let finalStartRow = nextAppendRow;
  let usedAtomicAppend = false;

  if (allColANonEmpty && nextRowColA === nextAppendRow) {
    ctx.markMutated();
    const reserved = await atomicAppendColAReserveRows(
      ctx.spreadsheetId,
      ctx.actualTab,
      matrix.map((row) => row[0]),
      ctx.token
    );
    if (reserved) {
      finalStartRow = reserved.startRow;
      usedAtomicAppend = true;
    }
  }

  const ranges = buildAppendRangesForMatrix(
    ctx.actualTab,
    finalStartRow,
    matrix,
    ctx.isFormulaCol,
    usedAtomicAppend ? 1 : 0
  );
  ctx.markMutated();
  const writeRes = await batchUpdateValueRanges(ctx.spreadsheetId, ranges, ctx.token);
  if ('fallback' in writeRes) {
    if (usedAtomicAppend) {
      throw new PortalConfigError(
        'GAS_WRITE_FAILED',
        `Gagal melengkapi seluruh kolom baris baru di [${ctx.sheetName}]. Silakan segarkan tabel untuk memeriksa baris #${finalStartRow} lalu ulangi.`,
        502
      );
    }
    return null;
  }

  const firstId = extractRecordId(items[0]) || String(matrix[0]?.[0] ?? '').trim();
  return {
    verified: true,
    savedId: firstId || undefined,
    sheetRowNumber: finalStartRow,
    savedAt: new Date().toISOString(),
  };
}

async function executeBulkDeleteAction(
  ctx: ActionWriteContext,
  payload: any,
  values: any[][]
): Promise<SheetWriteReceipt | null> {
  if (typeof ctx.sheetId !== 'number') return null;

  const ids: string[] = Array.isArray(payload?.ids) ? payload.ids : [];
  const deletedRows: any[] = Array.isArray(payload?.deletedRows) ? payload.deletedRows : [];
  const rowIndices = new Set<number>();

  for (const rowObj of deletedRows) {
    const idx = findRowIndexById(
      values,
      ctx.headers,
      extractRecordId(rowObj),
      rowObj,
      ctx.sheetName,
      rowObj?._sheetRowNumber
    );
    if (idx >= 1) rowIndices.add(idx);
  }
  for (const rawId of ids) {
    const idx = findRowIndexById(values, ctx.headers, String(rawId), null, ctx.sheetName, 0);
    if (idx >= 1) rowIndices.add(idx);
  }

  if (rowIndices.size === 0 && (ids.length > 0 || deletedRows.length > 0)) {
    throw new PortalConfigError(
      'GAS_WRITE_ERROR',
      `Baris yang dipilih tidak ditemukan di sheet "${ctx.sheetName}". Segarkan tabel lalu coba lagi.`,
      502
    );
  }

  ctx.markMutated();
  const delRes = await deleteRowsViaBatchUpdate(
    ctx.spreadsheetId,
    ctx.sheetId,
    Array.from(rowIndices),
    ctx.token
  );
  if ('fallback' in delRes) {
    return null;
  }

  return {
    verified: true,
    savedAt: new Date().toISOString(),
  };
}

async function executeBulkUpdateAction(
  ctx: ActionWriteContext,
  payload: any,
  values: any[][]
): Promise<SheetWriteReceipt | null> {
  const updatedRows: any[] = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.updatedRows)
    ? payload.updatedRows
    : Array.isArray(payload?.rows)
    ? payload.rows
    : [];

  const allRanges: ValueRangeUpdate[] = [];
  const missingIds: string[] = [];
  let lastRowNum: number | undefined;
  for (const rowObj of updatedRows) {
    if (!rowObj || typeof rowObj !== 'object') continue;
    const targetId = extractRecordId(rowObj);
    const rowIdx = findRowIndexById(
      values,
      ctx.headers,
      targetId,
      rowObj,
      ctx.sheetName,
      rowObj._sheetRowNumber
    );
    if (rowIdx === -1) {
      missingIds.push(targetId || '(tanpa ID)');
      continue;
    }
    const sheetRowNumber = rowIdx + 1;
    lastRowNum = sheetRowNumber;
    allRanges.push(
      ...buildPartialRowUpdateRanges(
        ctx.actualTab,
        sheetRowNumber,
        ctx.headers,
        ctx.isFormulaCol,
        rowObj,
        ctx.sheetName
      )
    );
  }

  if (missingIds.length > 0) {
    throw new PortalConfigError(
      'GAS_WRITE_ERROR',
      `${missingIds.length} baris tidak ditemukan di sheet "${ctx.sheetName}" (${missingIds
        .slice(0, 3)
        .join(', ')}). Segarkan tabel terlebih dahulu agar pembaruan seragam tersimpan penuh.`,
      502
    );
  }

  ctx.markMutated();
  const writeRes = await batchUpdateValueRanges(ctx.spreadsheetId, allRanges, ctx.token);
  if ('fallback' in writeRes) {
    return null;
  }

  return {
    verified: true,
    sheetRowNumber: lastRowNum,
    savedAt: new Date().toISOString(),
  };
}

export async function tryWriteSheetViaApiV4(
  spreadsheetId: string,
  sheetName: string,
  action: GasWriteAction,
  payload: any,
  options?: { respectActualFormulasOnly?: boolean }
): Promise<SheetWriteReceipt | null> {
  if (
    action !== 'CREATE' &&
    action !== 'UPDATE' &&
    action !== 'BULK_UPDATE' &&
    action !== 'IMPORT' &&
    action !== 'DELETE' &&
    action !== 'BULK_DELETE'
  ) {
    return null;
  }

  const auth = await resolveGoogleSheetsWriteAuth();
  if (!auth) return null;

  let hasMutatedSheet = false;
  const markMutated = () => {
    hasMutatedSheet = true;
  };

  try {
    const meta = await getSpreadsheetMetadataViaApiV4(spreadsheetId, auth, false);
    const actualTab = resolveActualTabName(sheetName, meta.tabNames);
    if (!actualTab) {
      return null;
    }

    return await withSheetWriteLock(`${spreadsheetId}::${actualTab}`, async () => {
      const schema = await getSheetWriteSchema(
        spreadsheetId,
        actualTab,
        sheetName,
        auth.token,
        Boolean(options?.respectActualFormulasOnly)
      );
      if (!schema) return null;

      const ctx: ActionWriteContext = {
        spreadsheetId,
        actualTab,
        sheetName,
        token: auth.token,
        headers: schema.headers,
        isFormulaCol: schema.isFormulaCol,
        sheetId: meta.sheetIds[actualTab],
        markMutated,
      };

      if (action === 'UPDATE') return executeUpdateAction(ctx, payload);
      if (action === 'DELETE') return executeDeleteAction(ctx, payload);

      const values = await readSheetValuesMatrix(
        spreadsheetId,
        actualTab,
        schema.headers.length,
        auth.token
      );
      if (!values) return null;

      if (action === 'CREATE' || action === 'IMPORT') {
        return executeAppendAction(ctx, action, payload, values);
      }
      if (action === 'BULK_DELETE') {
        return executeBulkDeleteAction(ctx, payload, values);
      }
      return executeBulkUpdateAction(ctx, payload, values);
    });
  } catch (err: any) {
    if (err instanceof PortalConfigError) {
      if (err.code === 'GAS_TIMEOUT' && !hasMutatedSheet) {
        console.warn('[Sheets API v4 Write] Pre-write timeout, fallback to GAS:', err.message);
        return null;
      }
      throw err;
    }
    console.warn('[Sheets API v4 Write] Fallback to GAS:', err?.message);
    return null;
  }
}
