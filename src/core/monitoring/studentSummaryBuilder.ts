import {
  type AktivitasSikapRating,
  type BukuLaporanStatus,
  type KondisiBengkelCheck,
  type PenarikanMetaData,
} from '../types/schema';
import { normalizeToIsoDate } from '../utils/dateHelpers';
import { stripNisSymbols } from '../utils/nisHelpers';
import {
  parseFormat0701FromRow,
  parsePenarikanFromRow,
  stripStructuredTagsFromNote,
} from './format0701Parser';
import {
  calculateEqualWeightedAverage,
  parseAttendanceFromRow,
  parseGradesFromMonitoringRow,
  toSafeScore,
  type ParsedGradeSummary,
} from './gradeParser';
import {
  extractStageNumber,
  getStageValueByNumber,
  isStageFullyVerified,
} from './stagePolicy';

export interface StageLogEntry {
  monitoringId?: string;
  stageNum: number;
  tahap: string;
  sakit: number;
  izin: number;
  alpha: number;
  bukuLaporan: BukuLaporanStatus | '';
  aktivitasDp: AktivitasSikapRating | '';
  aktivitasMt: AktivitasSikapRating | '';
  aktivitasKrt: AktivitasSikapRating | '';
  kompetensiList: string[];
  kondisiBengkel: KondisiBengkelCheck;
  ttdSiswa: string;
  catatan: string;
  penarikanMeta?: PenarikanMetaData;
  tanggal: string;
  status: string;
}

export interface StudentMonitoringSummary {
  completedStages: number[];
  recommendedStage: number;
  hasSubmittedGrades: boolean;
  submittedGradeSummary: ParsedGradeSummary | null;
  stageLogs: Record<number, StageLogEntry>;
}

export interface MonitoringLookupIndex {
  monitoringByNisDigits: Map<string, any[]>;
  monitoringByNisRaw: Map<string, any[]>;
  monitoringByPlacement: Map<string, any[]>;
  groupMonitoringRows: any[];
  nilaiByNisDigits: Map<string, any[]>;
  nilaiByNisRaw: Map<string, any[]>;
  nilaiByPlacement: Map<string, any[]>;
  allNilaiRows: any[];
}

function pushMapArray(map: Map<string, any[]>, key: string, item: any): void {
  if (!key) return;
  const arr = map.get(key);
  if (arr) arr.push(item);
  else map.set(key, [item]);
}

export function buildMonitoringLookupIndex(
  monitoringRows: any[],
  nilaiRows: any[]
): MonitoringLookupIndex {
  const monitoringByNisDigits = new Map<string, any[]>();
  const monitoringByNisRaw = new Map<string, any[]>();
  const monitoringByPlacement = new Map<string, any[]>();
  const groupMonitoringRows: any[] = [];

  for (const row of Array.isArray(monitoringRows) ? monitoringRows : []) {
    const rowNisRaw = String(row.NIS ?? row.nis ?? '').trim();
    const rowNisDigits = stripNisSymbols(rowNisRaw);
    const rowPlt = String(row.ID_Penempatan ?? row.idPenempatan ?? '').trim();
    const rowDaftar = String(row.Daftar_Siswa ?? row.daftarSiswa ?? '').trim();

    if (rowNisDigits) pushMapArray(monitoringByNisDigits, rowNisDigits, row);
    if (rowNisRaw && rowNisRaw !== '-') pushMapArray(monitoringByNisRaw, rowNisRaw, row);
    if (rowPlt) pushMapArray(monitoringByPlacement, rowPlt, row);
    if (rowDaftar && (!rowNisDigits || rowNisRaw === '-')) {
      groupMonitoringRows.push(row);
    }
  }

  const nilaiByNisDigits = new Map<string, any[]>();
  const nilaiByNisRaw = new Map<string, any[]>();
  const nilaiByPlacement = new Map<string, any[]>();
  const allNilaiRows = Array.isArray(nilaiRows) ? nilaiRows : [];

  for (const n of allNilaiRows) {
    const rowNisRaw = String(n.NIS ?? n.nis ?? '').trim();
    const rowNisDigits = stripNisSymbols(rowNisRaw);
    const rowPlt = String(n.ID_Penempatan ?? n.idPenempatan ?? '').trim();
    if (rowNisDigits) pushMapArray(nilaiByNisDigits, rowNisDigits, n);
    if (rowNisRaw && rowNisRaw !== '-') pushMapArray(nilaiByNisRaw, rowNisRaw, n);
    if (rowPlt) pushMapArray(nilaiByPlacement, rowPlt, n);
  }

  return {
    monitoringByNisDigits,
    monitoringByNisRaw,
    monitoringByPlacement,
    groupMonitoringRows,
    nilaiByNisDigits,
    nilaiByNisRaw,
    nilaiByPlacement,
    allNilaiRows,
  };
}

export function buildStudentMonitoringSummary(
  student: { nis?: string; nama?: string; idPenempatan?: string; dudi_name?: string },
  monitoringRows: any[],
  nilaiRows: any[],
  lookupIndex?: MonitoringLookupIndex
): StudentMonitoringSummary {
  const norm = (v: any) => String(v ?? '').trim().toLowerCase();
  const targetNisRaw = String(student.nis || '').trim();
  const targetNisDigits = stripNisSymbols(targetNisRaw);
  const targetPlt = String(student.idPenempatan || '').trim();
  const targetNama = norm(student.nama);
  const targetDudi = norm(student.dudi_name);

  let matchedMonitoring: any[];
  if (lookupIndex) {
    const seen = new Set<any>();
    const addCandidate = (rows?: any[]) => {
      if (!rows) return;
      for (const r of rows) seen.add(r);
    };
    if (targetNisDigits) addCandidate(lookupIndex.monitoringByNisDigits.get(targetNisDigits));
    if (targetNisRaw && targetNisRaw !== '-') addCandidate(lookupIndex.monitoringByNisRaw.get(targetNisRaw));
    if (targetPlt) addCandidate(lookupIndex.monitoringByPlacement.get(targetPlt));
    for (const row of lookupIndex.groupMonitoringRows) {
      if (seen.has(row)) continue;
      const rowDaftar = norm(row.Daftar_Siswa ?? row.daftarSiswa ?? '');
      const rowDaftarDigits = stripNisSymbols(rowDaftar);
      const rowNamaSiswa = norm(row.Nama_Siswa ?? row.namaSiswa ?? '');
      const rowDudi = norm(row.DUDI_Tujuan ?? row.dudiTujuan ?? '');
      if (
        (targetNisDigits && rowDaftarDigits.includes(targetNisDigits)) ||
        (targetNisRaw && targetNisRaw !== '-' && rowDaftar.includes(targetNisRaw.toLowerCase())) ||
        (targetNama &&
          (rowNamaSiswa === targetNama || rowDaftar.includes(targetNama)) &&
          (!targetDudi || !rowDudi || rowDudi === targetDudi || rowDudi.includes(targetDudi)))
      ) {
        seen.add(row);
      }
    }
    matchedMonitoring = Array.from(seen);
  } else {
    matchedMonitoring = (Array.isArray(monitoringRows) ? monitoringRows : []).filter((row) => {
      const rowNisRaw = String(row.NIS ?? row.nis ?? '').trim();
      const rowNisDigits = stripNisSymbols(rowNisRaw);
      const rowPlt = String(row.ID_Penempatan ?? row.idPenempatan ?? '').trim();
      const rowDaftar = norm(row.Daftar_Siswa ?? row.daftarSiswa ?? '');
      const rowDaftarDigits = stripNisSymbols(rowDaftar);
      const rowNamaSiswa = norm(row.Nama_Siswa ?? row.namaSiswa ?? '');
      const rowDudi = norm(row.DUDI_Tujuan ?? row.dudiTujuan ?? '');

      if (targetNisDigits && rowNisDigits === targetNisDigits) return true;
      if (targetNisRaw && targetNisRaw !== '-' && rowNisRaw === targetNisRaw) return true;
      if (targetPlt && rowPlt && rowPlt === targetPlt) return true;
      if (targetNisDigits && rowDaftarDigits.includes(targetNisDigits)) return true;
      if (targetNisRaw && targetNisRaw !== '-' && rowDaftar.includes(targetNisRaw.toLowerCase())) return true;
      if (
        targetNama &&
        (rowNamaSiswa === targetNama || rowDaftar.includes(targetNama)) &&
        (!targetDudi || !rowDudi || rowDudi === targetDudi || rowDudi.includes(targetDudi))
      ) {
        return true;
      }
      return false;
    });
  }

  const stageLogs: Record<number, StageLogEntry> = {};
  const completedSet = new Set<number>();
  let submittedGradeSummary: ParsedGradeSummary | null = null;

  for (const row of matchedMonitoring) {
    const stageNum = extractStageNumber(row.Tahap ?? row.tahap);
    const status = String(row.Status_Tahap ?? row.statusTahap ?? 'Terlaksana').trim();
    const monitoringId = String(row.ID_Monitoring ?? row.idMonitoring ?? row.id ?? '').trim() || undefined;
    const isCompleted =
      stageNum >= 1 &&
      stageNum <= 8 &&
      !status.toLowerCase().includes('belum');

    if (isCompleted) {
      completedSet.add(stageNum);
    }

    if (stageNum >= 1 && stageNum <= 8) {
      const att = parseAttendanceFromRow(row);
      const f0701 = parseFormat0701FromRow(row);
      const penarikanMeta = stageNum === 8 ? parsePenarikanFromRow(row) : undefined;
      stageLogs[stageNum] = {
        monitoringId,
        stageNum,
        tahap: String(row.Tahap ?? row.tahap ?? getStageValueByNumber(stageNum)),
        sakit: att.sakit,
        izin: att.izin,
        alpha: att.alpha,
        bukuLaporan: f0701.bukuLaporan,
        aktivitasDp: f0701.aktivitasDp,
        aktivitasMt: f0701.aktivitasMt,
        aktivitasKrt: f0701.aktivitasKrt,
        kompetensiList: f0701.kompetensiList,
        kondisiBengkel: f0701.kondisiBengkel,
        ttdSiswa: f0701.ttdSiswa,
        catatan: stripStructuredTagsFromNote(row.Catatan_Kunjungan ?? row.catatanKunjungan ?? ''),
        ...(penarikanMeta ? { penarikanMeta } : {}),
        tanggal:
          normalizeToIsoDate(row.Tanggal_Kunjungan ?? row.tanggalKunjungan ?? '') ||
          String(row.Tanggal_Kunjungan ?? row.tanggalKunjungan ?? ''),
        status,
      };
    }

    const parsedGrade = parseGradesFromMonitoringRow(row);
    if (parsedGrade && parsedGrade.rataRata > 0) {
      submittedGradeSummary = parsedGrade;
    }
  }

  const nilaiCandidates: any[] = lookupIndex
    ? (() => {
        const set = new Set<any>();
        if (targetNisDigits) lookupIndex.nilaiByNisDigits.get(targetNisDigits)?.forEach((x) => set.add(x));
        if (targetNisRaw && targetNisRaw !== '-') lookupIndex.nilaiByNisRaw.get(targetNisRaw)?.forEach((x) => set.add(x));
        if (targetPlt) lookupIndex.nilaiByPlacement.get(targetPlt)?.forEach((x) => set.add(x));
        if (set.size > 0) return Array.from(set);
        return lookupIndex.allNilaiRows;
      })()
    : Array.isArray(nilaiRows)
    ? nilaiRows
    : [];

  if (nilaiCandidates.length > 0) {
    const matchedNilai = nilaiCandidates.find((n) => {
      const rowNisRaw = String(n.NIS ?? n.nis ?? '').trim();
      const rowNisDigits = stripNisSymbols(rowNisRaw);
      const rowPlt = String(n.ID_Penempatan ?? n.idPenempatan ?? '').trim();
      const rowNama = norm(n.Nama_Siswa ?? n.namaSiswa ?? '');
      const k3 = Number(n.Nilai_K3LH ?? n.nilaiK3lh ?? 0) || 0;
      const ss = Number(n.Nilai_Softskills ?? n.Nilai_Softskill ?? n.nilaiSoftskills ?? n.nilaiSoftskill ?? 0) || 0;
      const tk = Number(n.Nilai_Hardskills ?? n.Nilai_Kompetensi_Teknis ?? n.nilaiHardskills ?? n.nilaiKompetensiTeknis ?? 0) || 0;
      const ab = Number(n.Nilai_Alur_Bisnis_Dunia_Kerja ?? n.Nilai_Alur_Bisnis ?? n.nilaiAlurBisnisDuniaKerja ?? n.nilaiAlurBisnis ?? 0) || 0;
      const rawAvg = Number(
        n.Nilai_rata_rata ??
          n.Nilai_Rata_Rata ??
          n.nilaiRataRata ??
          n.Nilai_DUDI ??
          n.nilaiDudi ??
          n.Nilai_Akhir ??
          n.nilaiAkhir ??
          0
      );
      if (rawAvg <= 0 && (k3 <= 0 || ss <= 0 || tk <= 0 || ab <= 0)) return false;
      if (targetNisDigits && rowNisDigits === targetNisDigits) return true;
      if (targetNisRaw && targetNisRaw !== '-' && rowNisRaw === targetNisRaw) return true;
      if (targetPlt && rowPlt === targetPlt) return true;
      return Boolean(targetNama && rowNama === targetNama);
    });

    if (matchedNilai) {
      const k3lh = toSafeScore(matchedNilai.Nilai_K3LH ?? matchedNilai.nilaiK3lh);
      const softskill = toSafeScore(
        matchedNilai.Nilai_Softskills ??
          matchedNilai.Nilai_Softskill ??
          matchedNilai.nilaiSoftskills ??
          matchedNilai.nilaiSoftskill
      );
      const teknis = toSafeScore(
        matchedNilai.Nilai_Hardskills ??
          matchedNilai.Nilai_Kompetensi_Teknis ??
          matchedNilai.nilaiHardskills ??
          matchedNilai.nilaiKompetensiTeknis
      );
      const alurBisnis = toSafeScore(
        matchedNilai.Nilai_Alur_Bisnis_Dunia_Kerja ??
          matchedNilai.Nilai_Alur_Bisnis ??
          matchedNilai.nilaiAlurBisnisDuniaKerja ??
          matchedNilai.nilaiAlurBisnis
      );
      const avgRaw = toSafeScore(
        matchedNilai.Nilai_rata_rata ??
          matchedNilai.Nilai_Rata_Rata ??
          matchedNilai.nilaiRataRata ??
          matchedNilai.Nilai_DUDI ??
          matchedNilai.nilaiDudi ??
          matchedNilai.Nilai_Akhir ??
          matchedNilai.nilaiAkhir
      );
      const computedAvg =
        k3lh !== null && softskill !== null && teknis !== null && alurBisnis !== null
          ? calculateEqualWeightedAverage(k3lh, softskill, teknis, alurBisnis)
          : 0;
      const finalAvg = avgRaw ?? computedAvg;

      if (!submittedGradeSummary && finalAvg > 0) {
        submittedGradeSummary = {
          k3lh,
          softskill,
          teknis,
          alurBisnis,
          rataRata: finalAvg,
          tahapDiinput: 'Nilai_Dan_Sertifikat',
          tanggal:
            normalizeToIsoDate(matchedNilai.Tgl_Terbit ?? matchedNilai.tanggalTerbit ?? '') ||
            String(matchedNilai.Tgl_Terbit ?? matchedNilai.tanggalTerbit ?? ''),
        };
      }
    }
  }

  const completedStages = Array.from(completedSet).sort((a, b) => a - b);
  const pendingVerificationStages = completedStages.filter(
    (st) => !isStageFullyVerified(stageLogs[st]?.status)
  );
  const maxCompleted = completedStages.length > 0 ? completedStages[completedStages.length - 1] : 0;
  const recommendedStage =
    pendingVerificationStages.length > 0
      ? pendingVerificationStages[pendingVerificationStages.length - 1]
      : Math.min(maxCompleted + 1, 8);

  return {
    completedStages,
    recommendedStage,
    hasSubmittedGrades: Boolean(submittedGradeSummary && submittedGradeSummary.rataRata > 0),
    submittedGradeSummary,
    stageLogs,
  };
}
