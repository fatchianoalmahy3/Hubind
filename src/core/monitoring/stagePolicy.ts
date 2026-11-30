import {
  DEFAULT_MONITORING_STAGE_CONTROL,
  MONITORING_STAGES,
  type IssuedStageDetail,
  type Jurusan,
  type MonitoringStageControl,
} from '../types/schema';
import { normalizeToIsoDate } from '../utils/dateHelpers';
import { matchJurusanItem } from '../utils/jurusanHelpers';

export type MonitoringVerificationStatus =
  | 'Belum Terlaksana'
  | 'Terlaksana'
  | 'Tervalidasi Kakomli'
  | 'Tervalidasi Hubin';

export interface ResolvedMonitoringStagePolicy {
  jurusanCode: string;
  isCustomJurusanPolicy: boolean;
  enabledStages: number[];
  unlockedStages: number[];
  gradeStage: number;
  totalStages: number;
  requireSequential: boolean;
  requireIssuedLetter: boolean;
  requireStudentSignature: boolean;
  lockedReason: string;
}

export function normalizeMonitoringVerificationStatus(
  statusRaw: unknown
): MonitoringVerificationStatus {
  const low = String(statusRaw ?? '').trim().toLowerCase();
  if (!low || low.includes('belum')) return 'Belum Terlaksana';
  if (low.includes('hubin')) return 'Tervalidasi Hubin';
  if (low.includes('kakomli')) return 'Tervalidasi Kakomli';
  return 'Terlaksana';
}

export function isStageFullyVerified(statusRaw: unknown): boolean {
  return normalizeMonitoringVerificationStatus(statusRaw) === 'Tervalidasi Hubin';
}

export function extractStageNumber(tahapRaw: any): number {
  const s = String(tahapRaw ?? '').trim();
  if (!s) return 0;
  const lower = s.toLowerCase();
  if (lower.includes('pengantaran')) return 1;
  if (lower.includes('penarikan')) return 8;

  // Map "Monitoring 1..6" to stages 2..7 explicitly
  const monMatch = lower.match(/monitoring\s*([1-6])\b/);
  if (monMatch) {
    return Number(monMatch[1]) + 1;
  }

  const prefixMatch = s.match(/^([1-8])\b/);
  if (prefixMatch) return Number(prefixMatch[1]);

  const tahapMatch = lower.match(/tahap\s*([1-8])\b/);
  if (tahapMatch) return Number(tahapMatch[1]);

  return 0;
}

export function getStageValueByNumber(num: number): string {
  const found = MONITORING_STAGES.find((st) => st.num === num);
  return found ? found.value : MONITORING_STAGES[0].value;
}

export function extractIssuedStageNumber(raw: any): number {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 8) return raw;
  const str = String(raw ?? '').trim();
  if (!str) return 0;
  const directNum = Number(str);
  if (Number.isInteger(directNum) && directNum >= 1 && directNum <= 8) return directNum;
  return extractStageNumber(str);
}

export function isIssuedLetterStatusActive(statusVal: unknown): boolean {
  const s = String(statusVal ?? '').trim().toLowerCase();
  if (!s) return true;
  if (s.includes('batal') || s.includes('cabut') || s === 'nonaktif' || s === 'false') {
    return false;
  }
  return s === 'sudah terbit' || s === 'terbit' || s === 'active' || s === 'ya' || s === 'true';
}

export function resolveIssuedStagesForDudi(
  logRows: any[],
  dudiId?: string,
  namaDudi?: string
): {
  issuedStages: number[];
  issuedStageDetails: Record<number, IssuedStageDetail>;
} {
  const norm = (val: unknown) =>
    String(val ?? '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
  const targetId = norm(dudiId);
  const targetName = norm(namaDudi);

  if (!Array.isArray(logRows) || logRows.length === 0 || (!targetId && !targetName)) {
    return { issuedStages: [], issuedStageDetails: {} };
  }

  const latestByStage: Record<number, IssuedStageDetail & { _rowOrder: number }> = {};

  logRows.forEach((row, idx) => {
    if (!row || typeof row !== 'object') return;
    const rowDudiId = norm(row.ID_DUDI ?? row.idDudi);
    const rowDudiName = norm(row.Nama_DUDI ?? row.namaDudi);
    const matchesId = Boolean(targetId && rowDudiId && rowDudiId === targetId);
    const matchesName = Boolean(targetName && rowDudiName && rowDudiName === targetName);
    if (!matchesId && !matchesName) return;

    const stageNum =
      extractIssuedStageNumber(row.Tahap ?? row.tahap) ||
      extractIssuedStageNumber(row.Nama_Tahap ?? row.namaTahap);
    if (stageNum < 1 || stageNum > 8) return;

    const statusTerbit =
      String(row.Status_Terbit ?? row.statusTerbit ?? 'Sudah Terbit').trim() || 'Sudah Terbit';
    latestByStage[stageNum] = {
      tahap: stageNum,
      statusTerbit,
      jenisDokumen: String(row.Jenis_Dokumen ?? row.jenisDokumen ?? '').trim(),
      nomorSurat: String(row.Nomor_Surat ?? row.nomorSurat ?? '').trim(),
      tanggalTerbit:
        normalizeToIsoDate(row.Tanggal_Terbit ?? row.tanggalTerbit ?? '') ||
        String(row.Tanggal_Terbit ?? row.tanggalTerbit ?? '').trim(),
      diterbitkanOleh: String(row.Diterbitkan_Oleh ?? row.diterbitkanOleh ?? '').trim(),
      linkPdf: String(row.Link_PDF ?? row.linkPdf ?? '').trim(),
      _rowOrder: Number(row._sheetRowNumber || idx + 2),
    };
  });

  const issuedStages: number[] = [];
  const issuedStageDetails: Record<number, IssuedStageDetail> = {};

  for (let st = 1; st <= 8; st += 1) {
    const entry = latestByStage[st];
    if (!entry) continue;
    if (!isIssuedLetterStatusActive(entry.statusTerbit)) continue;
    issuedStages.push(st);
    const { _rowOrder, ...cleanDetail } = entry;
    void _rowOrder;
    issuedStageDetails[st] = cleanDetail;
  }

  return { issuedStages, issuedStageDetails };
}

function sanitizeStageList(raw: unknown, fallback: number[]): number[] {
  if (!Array.isArray(raw)) return [...fallback];
  return Array.from(
    new Set(
      raw
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 8)
    )
  ).sort((a, b) => a - b);
}

function deriveAcronymCode(rawName: string): string {
  const words = rawName
    .trim()
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0 && !/^(dan|atau|di|ke|xi|xii|x)$/i.test(w));
  if (words.length < 2) return '';
  return words.map((w) => w[0].toUpperCase()).join('');
}

export function getPreviousEnabledStage(enabledStages: number[], stageNum: number): number | null {
  const idx = enabledStages.indexOf(stageNum);
  if (idx <= 0) return null;
  return enabledStages[idx - 1];
}

export function resolveMonitoringStagePolicy(
  control?: MonitoringStageControl | null,
  jurusanRaw?: string | null,
  jurusanCatalog?: Jurusan[]
): ResolvedMonitoringStagePolicy {
  const allDefault = [1, 2, 3, 4, 5, 6, 7, 8];
  const globalUnlocked = sanitizeStageList(
    control?.unlockedStages,
    DEFAULT_MONITORING_STAGE_CONTROL.unlockedStages
  );
  const requireSequential =
    typeof control?.requireSequential === 'boolean'
      ? control.requireSequential
      : DEFAULT_MONITORING_STAGE_CONTROL.requireSequential;
  const requireIssuedLetter =
    typeof control?.requireIssuedLetter === 'boolean'
      ? control.requireIssuedLetter
      : DEFAULT_MONITORING_STAGE_CONTROL.requireIssuedLetter ?? true;
  const requireStudentSignature =
    typeof control?.requireStudentSignature === 'boolean'
      ? control.requireStudentSignature
      : DEFAULT_MONITORING_STAGE_CONTROL.requireStudentSignature ?? false;
  const lockedReason = String(control?.lockedReason ?? '').trim();
  const rawGlobalGrade = Number(control?.gradeStage);
  const globalGradeStage =
    Number.isInteger(rawGlobalGrade) && rawGlobalGrade >= 2 && rawGlobalGrade <= 8
      ? rawGlobalGrade
      : 5;

  const perJurusanMap =
    control?.perJurusan && typeof control.perJurusan === 'object' ? control.perJurusan : {};

  let matchedKey = '';
  const cleanJurRaw = String(jurusanRaw || '').trim();

  if (cleanJurRaw && cleanJurRaw !== '-' && Object.keys(perJurusanMap).length > 0) {
    const upperRaw = cleanJurRaw.toUpperCase();
    if (perJurusanMap[upperRaw]) {
      matchedKey = upperRaw;
    }

    if (!matchedKey && Array.isArray(jurusanCatalog) && jurusanCatalog.length > 0) {
      const catItem = jurusanCatalog.find((j) => matchJurusanItem(cleanJurRaw, j));
      if (catItem) {
        const catKode = String(catItem.kode || '').trim().toUpperCase();
        if (catKode && perJurusanMap[catKode]) {
          matchedKey = catKode;
        }
      }
    }

    if (!matchedKey) {
      for (const candidateKey of Object.keys(perJurusanMap)) {
        const escaped = candidateKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp(`(?:^|[^A-Z0-9])${escaped}(?:$|[^A-Z0-9])`, 'i').test(upperRaw)) {
          matchedKey = candidateKey;
          break;
        }
      }
    }

    if (!matchedKey) {
      const acronym = deriveAcronymCode(cleanJurRaw);
      if (acronym && perJurusanMap[acronym]) {
        matchedKey = acronym;
      }
    }
  }

  const override = matchedKey ? perJurusanMap[matchedKey] : undefined;
  const enabledStages = override
    ? sanitizeStageList(override.enabledStages, allDefault)
    : [...allDefault];
  const unlockedStages = enabledStages.filter((num) => globalUnlocked.includes(num));

  let gradeStage = globalGradeStage;
  const rawJurGrade = Number(override?.gradeStage);
  if (Number.isInteger(rawJurGrade) && rawJurGrade >= 2 && rawJurGrade <= 8) {
    gradeStage = rawJurGrade;
  } else if (!enabledStages.includes(gradeStage)) {
    const monitoringStagesOnly = enabledStages.filter((n) => n >= 2 && n < 8);
    if (monitoringStagesOnly.length > 0) {
      gradeStage = monitoringStagesOnly[monitoringStagesOnly.length - 1];
    } else {
      const ge2 = enabledStages.filter((n) => n >= 2);
      if (ge2.length > 0) gradeStage = ge2[ge2.length - 1];
    }
  }

  return {
    jurusanCode: matchedKey || cleanJurRaw.toUpperCase(),
    isCustomJurusanPolicy: Boolean(override),
    enabledStages,
    unlockedStages,
    gradeStage,
    totalStages: enabledStages.length,
    requireSequential,
    requireIssuedLetter,
    requireStudentSignature,
    lockedReason,
  };
}

export function pickRecommendedStageForControl(
  completedStages: number[],
  control?: MonitoringStageControl | null,
  issuedStages?: number[],
  stageLogs?: Record<number, { status?: string }> | null,
  studentJurusan?: string,
  jurusanCatalog?: Jurusan[]
): number {
  const policy = resolveMonitoringStagePolicy(control, studentJurusan, jurusanCatalog);
  const { enabledStages, unlockedStages: unlocked, requireSequential, requireIssuedLetter } = policy;
  const completed = sanitizeStageList(completedStages, []);

  if (stageLogs && typeof stageLogs === 'object' && completed.length > 0) {
    const pendingVerificationStages = completed.filter(
      (num) => enabledStages.includes(num) && !isStageFullyVerified(stageLogs[num]?.status)
    );
    if (pendingVerificationStages.length > 0) {
      return pendingVerificationStages[pendingVerificationStages.length - 1];
    }
  }

  const uncompleted = enabledStages.filter((num) => !completed.includes(num));
  if (uncompleted.length === 0) {
    return enabledStages[enabledStages.length - 1] ?? 8;
  }

  const issuedSet = Array.isArray(issuedStages) ? new Set(issuedStages) : null;
  const isEligibleOpenStage = (num: number) =>
    unlocked.includes(num) && (!requireIssuedLetter || !issuedSet || issuedSet.has(num));
  const eligibleOpenStages = unlocked.filter((num) => isEligibleOpenStage(num));

  if (requireSequential) {
    const nextEligibleSequential = eligibleOpenStages.find((num) => {
      if (completed.includes(num)) return false;
      const prevStage = getPreviousEnabledStage(enabledStages, num);
      return prevStage === null || completed.includes(prevStage);
    });
    if (nextEligibleSequential !== undefined) return nextEligibleSequential;

    const nextLogicalSequential = uncompleted.find((num) => {
      const prevStage = getPreviousEnabledStage(enabledStages, num);
      return prevStage === null || completed.includes(prevStage);
    });
    if (nextLogicalSequential !== undefined) return nextLogicalSequential;

    return uncompleted[0];
  }

  const firstEligiblePending = eligibleOpenStages.find((num) => !completed.includes(num));
  if (firstEligiblePending !== undefined) return firstEligiblePending;

  const maxCompleted = completed.length > 0 ? completed[completed.length - 1] : 0;
  const nextAfterMax = uncompleted.find((num) => num > maxCompleted);
  return nextAfterMax ?? uncompleted[0];
}
