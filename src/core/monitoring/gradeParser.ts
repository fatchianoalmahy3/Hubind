import { normalizeToIsoDate } from '../utils/dateHelpers';

export interface ParsedGradeSummary {
  monitoringId?: string;
  k3lh: number | null;
  softskill: number | null;
  teknis: number | null;
  alurBisnis: number | null;
  rataRata: number;
  tahapDiinput?: string;
  tanggal?: string;
}

export function calculateEqualWeightedAverage(
  k3lh: number,
  softskill: number,
  teknis: number,
  alurBisnis: number
): number {
  const avg = (Number(k3lh) + Number(softskill) + Number(teknis) + Number(alurBisnis)) / 4;
  return Math.round(avg * 10) / 10;
}

export function getPredikatFromScore(score: number): string {
  if (score >= 88) return 'Sangat Baik (A)';
  if (score >= 78) return 'Baik (B)';
  if (score >= 68) return 'Cukup (C)';
  return 'Kurang (D)';
}

function toSafeInt(val: any, fallback = 0): number {
  const n = Number(val);
  if (Number.isNaN(n) || !Number.isFinite(n)) return fallback;
  return Math.max(0, Math.round(n));
}

export function toSafeScore(val: any): number | null {
  if (val === undefined || val === null || String(val).trim() === '') return null;
  const n = Number(val);
  if (Number.isNaN(n) || !Number.isFinite(n) || n <= 0) return null;
  return Math.min(100, Math.max(0, Math.round(n * 10) / 10));
}

export function parseAttendanceFromRow(row: Record<string, any>): {
  sakit: number;
  izin: number;
  alpha: number;
} {
  const colSakit = row.Sakit ?? row.sakit;
  const colIzin = row.Izin ?? row.izin;
  const colAlpha = row.Alpha ?? row.alpha ?? row.alfa;

  if (
    (colSakit !== undefined && colSakit !== '') ||
    (colIzin !== undefined && colIzin !== '') ||
    (colAlpha !== undefined && colAlpha !== '')
  ) {
    return {
      sakit: toSafeInt(colSakit, 0),
      izin: toSafeInt(colIzin, 0),
      alpha: toSafeInt(colAlpha, 0),
    };
  }

  const note = String(row.Catatan_Kunjungan ?? row.catatanKunjungan ?? '');
  const match = note.match(/\[Absensi:\s*S=(\d+),\s*I=(\d+),\s*A=(\d+)\]/i);
  if (match) {
    return {
      sakit: toSafeInt(match[1], 0),
      izin: toSafeInt(match[2], 0),
      alpha: toSafeInt(match[3], 0),
    };
  }

  return { sakit: 0, izin: 0, alpha: 0 };
}

export function parseGradesFromMonitoringRow(row: Record<string, any>): ParsedGradeSummary | null {
  const monitoringId = String(row.ID_Monitoring ?? row.idMonitoring ?? row.id ?? '').trim() || undefined;
  const k3lhCol = toSafeScore(row.Nilai_K3LH ?? row.nilaiK3lh ?? row.nilai_k3lh);
  const softCol = toSafeScore(
    row.Nilai_Softskills ??
      row.Nilai_Softskill ??
      row.nilaiSoftskills ??
      row.nilaiSoftskill ??
      row.nilai_softskills ??
      row.nilai_softskill
  );
  const tekCol = toSafeScore(
    row.Nilai_Hardskills ??
      row.Nilai_Kompetensi_Teknis ??
      row.nilaiHardskills ??
      row.nilaiKompetensiTeknis ??
      row.nilai_hardskills ??
      row.nilai_kompetensi_teknis
  );
  const bisnisCol = toSafeScore(
    row.Nilai_Alur_Bisnis_Dunia_Kerja ??
      row.Nilai_Alur_Bisnis ??
      row.nilaiAlurBisnisDuniaKerja ??
      row.nilaiAlurBisnis ??
      row.nilai_alur_bisnis_dunia_kerja ??
      row.nilai_alur_bisnis
  );
  const avgCol = toSafeScore(
    row.Nilai_rata_rata ?? row.Nilai_Rata_Rata ?? row.nilaiRataRata ?? row.nilai_rata_rata
  );

  if (k3lhCol !== null && softCol !== null && tekCol !== null && bisnisCol !== null) {
    return {
      monitoringId,
      k3lh: k3lhCol,
      softskill: softCol,
      teknis: tekCol,
      alurBisnis: bisnisCol,
      rataRata: avgCol ?? calculateEqualWeightedAverage(k3lhCol, softskillColOrVal(softCol), tekCol, bisnisCol),
      tahapDiinput: String(row.Tahap ?? row.tahap ?? ''),
      tanggal:
        normalizeToIsoDate(row.Tanggal_Kunjungan ?? row.tanggalKunjungan ?? '') ||
        String(row.Tanggal_Kunjungan ?? row.tanggalKunjungan ?? ''),
    };
  }

  const note = String(row.Catatan_Kunjungan ?? row.catatanKunjungan ?? '');
  const newFmt = note.match(
    /\[Nilai PKL:\s*K3LH=([\d.]+),\s*Softskill=([\d.]+),\s*Teknis=([\d.]+),\s*AlurBisnis=([\d.]+)\s*\|\s*Rata-rata=([\d.]+)/i
  );
  if (newFmt) {
    return {
      monitoringId,
      k3lh: Number(newFmt[1]),
      softskill: Number(newFmt[2]),
      teknis: Number(newFmt[3]),
      alurBisnis: Number(newFmt[4]),
      rataRata: Number(newFmt[5]),
      tahapDiinput: String(row.Tahap ?? row.tahap ?? ''),
      tanggal:
        normalizeToIsoDate(row.Tanggal_Kunjungan ?? row.tanggalKunjungan ?? '') ||
        String(row.Tanggal_Kunjungan ?? row.tanggalKunjungan ?? ''),
    };
  }

  const legacyFmt = note.match(/\[Skor:[^\]]*\|\s*Akhir=([\d.]+)/i);
  if (legacyFmt) {
    return {
      monitoringId,
      k3lh: null,
      softskill: null,
      teknis: null,
      alurBisnis: null,
      rataRata: Number(legacyFmt[1]),
      tahapDiinput: String(row.Tahap ?? row.tahap ?? ''),
      tanggal:
        normalizeToIsoDate(row.Tanggal_Kunjungan ?? row.tanggalKunjungan ?? '') ||
        String(row.Tanggal_Kunjungan ?? row.tanggalKunjungan ?? ''),
    };
  }

  const collectedFlag = String(row.Nilai_DUDI_Terkumpul ?? row.nilaiDudiTerkumpul ?? '')
    .trim()
    .toLowerCase();
  if ((collectedFlag === 'ya' || collectedFlag === 'true') && avgCol && avgCol > 0) {
    return {
      monitoringId,
      k3lh: k3lhCol,
      softskill: softCol,
      teknis: tekCol,
      alurBisnis: bisnisCol,
      rataRata: avgCol,
      tahapDiinput: String(row.Tahap ?? row.tahap ?? ''),
      tanggal:
        normalizeToIsoDate(row.Tanggal_Kunjungan ?? row.tanggalKunjungan ?? '') ||
        String(row.Tanggal_Kunjungan ?? row.tanggalKunjungan ?? ''),
    };
  }

  return null;
}

function softskillColOrVal(val: number): number {
  return val;
}
