import {
  type AktivitasSikapRating,
  type BukuLaporanStatus,
  type KondisiBengkelCheck,
  type KondisiBengkelRating,
  type PenarikanJurnalStatus,
  type PenarikanKemitraanRating,
  type PenarikanMetaData,
  type PenarikanSertifikatStatus,
} from '../types/schema';

export interface ParsedFormat0701Data {
  bukuLaporan: BukuLaporanStatus | '';
  aktivitasDp: AktivitasSikapRating | '';
  aktivitasMt: AktivitasSikapRating | '';
  aktivitasKrt: AktivitasSikapRating | '';
  kompetensiList: string[];
  kondisiBengkel: KondisiBengkelCheck;
  ttdSiswa: string;
}

export const WORK_DAY_OPTIONS = [
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
  'Minggu',
] as const;

export function parseRangePair(
  raw: unknown,
  defaultStart = '',
  defaultEnd = ''
): { start: string; end: string } {
  const s = String(raw ?? '').trim();
  if (!s || s === '-') return { start: defaultStart, end: defaultEnd };
  const parts = s.split(/\s*(?:s\/d|s\.d\.|-|–|sampai)\s*/i).map((p) => p.trim());
  if (parts.length >= 2 && parts[0] && parts[1]) {
    return { start: parts[0], end: parts[1] };
  }
  return { start: parts[0] || defaultStart, end: defaultEnd };
}

export function formatRangePair(start: string, end: string): string {
  const s = String(start || '').trim();
  const e = String(end || '').trim();
  if (!s && !e) return '';
  if (s && e) return `${s} s/d ${e}`;
  return s || e;
}

export const EMPTY_KONDISI_BENGKEL: KondisiBengkelCheck = {
  volumePekerjaan: '',
  relevansiPekerjaan: '',
  kenyamanan: '',
  kelayakan: '',
};

function normalizeBukuLaporan(raw: unknown): BukuLaporanStatus | '' {
  const up = String(raw ?? '').trim().toUpperCase();
  if (up === 'BLM' || up === 'SDH' || up === 'TDK') return up;
  return '';
}

export function formatBukuLaporanLabel(raw: unknown): string {
  const code = normalizeBukuLaporan(raw);
  if (code === 'BLM') return 'Belum Selesai';
  if (code === 'SDH') return 'Sudah Dikerjakan';
  if (code === 'TDK') return 'Tidak Mengerjakan';
  const fallback = String(raw ?? '').trim();
  return fallback || '-';
}

function normalizeAktivitasRating(raw: unknown): AktivitasSikapRating | '' {
  const low = String(raw ?? '').trim().toLowerCase();
  if (low === 'baik' || low === 'b') return 'Baik';
  if (low === 'cukup' || low === 'c') return 'Cukup';
  if (low === 'kurang' || low === 'k') return 'Kurang';
  return '';
}

function normalizeKondisiRating(raw: unknown): KondisiBengkelRating | '' {
  const low = String(raw ?? '').trim().toLowerCase();
  if (!low) return '';
  if (low.includes('baik') || (low.includes('sesuai') && !low.includes('tidak')) || low.includes('layak')) {
    return 'Baik';
  }
  if (low.includes('cukup')) return 'Cukup';
  if (low.includes('kurang') || low.includes('tidak')) return 'Kurang';
  return '';
}

export function parseKompetensiList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x ?? '').trim()).filter(Boolean);
  }
  const s = String(raw ?? '').trim();
  if (!s) return [];
  if (s.startsWith('[')) {
    try {
      const parsed = JSON.parse(s);
      if (Array.isArray(parsed)) {
        return parsed.map((x) => String(x ?? '').trim()).filter(Boolean);
      }
    } catch {
      // fall through
    }
  }
  return s
    .split(/\r?\n|\s*\|\|\s*/)
    .map((line) => line.replace(/^\d+\.\s*/, '').trim())
    .filter(Boolean);
}

export function serializeKompetensiList(list: string[]): string {
  const cleaned = (Array.isArray(list) ? list : [])
    .map((x) => String(x ?? '').trim())
    .filter(Boolean);
  if (cleaned.length === 0) return '';
  return cleaned.map((item, idx) => `${idx + 1}. ${item}`).join('\n');
}

export function parseKondisiBengkel(raw: unknown): KondisiBengkelCheck {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    return {
      volumePekerjaan: normalizeKondisiRating(obj.volumePekerjaan ?? obj.volume),
      relevansiPekerjaan: normalizeKondisiRating(obj.relevansiPekerjaan ?? obj.relevansi),
      kenyamanan: normalizeKondisiRating(obj.kenyamanan),
      kelayakan: normalizeKondisiRating(obj.kelayakan),
    };
  }
  const s = String(raw ?? '').trim();
  if (!s) return { ...EMPTY_KONDISI_BENGKEL };
  if (s.startsWith('{')) {
    try {
      const parsed = JSON.parse(s);
      if (parsed && typeof parsed === 'object') {
        return parseKondisiBengkel(parsed);
      }
    } catch {
      // fall through
    }
  }
  const result: KondisiBengkelCheck = { ...EMPTY_KONDISI_BENGKEL };
  const tokens = s.split(/[|,;]+/);
  for (const tok of tokens) {
    const [kRaw, vRaw] = tok.split(':').map((x) => x.trim());
    if (!kRaw || !vRaw) continue;
    const k = kRaw.toLowerCase();
    const val = normalizeKondisiRating(vRaw);
    if (k.includes('volume')) result.volumePekerjaan = val;
    else if (k.includes('relevan')) result.relevansiPekerjaan = val;
    else if (k.includes('nyaman')) result.kenyamanan = val;
    else if (k.includes('layak')) result.kelayakan = val;
  }
  return result;
}

export function serializeKondisiBengkel(check?: Partial<KondisiBengkelCheck> | null): string {
  if (!check) return '';
  const parts: string[] = [];
  if (check.volumePekerjaan) parts.push(`Volume: ${check.volumePekerjaan}`);
  if (check.relevansiPekerjaan) parts.push(`Relevansi: ${check.relevansiPekerjaan}`);
  if (check.kenyamanan) parts.push(`Kenyamanan: ${check.kenyamanan}`);
  if (check.kelayakan) parts.push(`Kelayakan: ${check.kelayakan}`);
  return parts.join(' | ');
}

export function normalizeSignatureSvgPath(raw: unknown): {
  viewBox: string;
  pathD: string;
} | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (s.startsWith('svgpath:')) {
    const rest = s.slice('svgpath:'.length);
    const pipeIdx = rest.indexOf('|');
    if (pipeIdx > 0) {
      const dims = rest.slice(0, pipeIdx);
      const pathD = rest.slice(pipeIdx + 1).trim();
      const [w, h] = dims.split('x').map(Number);
      if (pathD && w > 0 && h > 0) {
        return { viewBox: `0 0 ${w} ${h}`, pathD };
      }
    }
  }
  const pathMatch = s.match(/d=["']([^"']+)["']/i);
  if (pathMatch && pathMatch[1]) {
    return { viewBox: '0 0 280 90', pathD: pathMatch[1] };
  }
  if (/^M[\d.\s,L]+$/i.test(s)) {
    return { viewBox: '0 0 280 90', pathD: s };
  }
  return null;
}

export function serializeFormat0701Tag(data: {
  bukuLaporan?: string;
  dp?: string;
  mt?: string;
  krt?: string;
  kompetensiList?: string[];
  kondisiBengkel?: Partial<KondisiBengkelCheck>;
}): string {
  const compact: Record<string, any> = {};
  if (data.bukuLaporan) compact.bl = data.bukuLaporan;
  if (data.dp) compact.dp = data.dp;
  if (data.mt) compact.mt = data.mt;
  if (data.krt) compact.krt = data.krt;
  const comp = (data.kompetensiList || []).map((x) => x.trim()).filter(Boolean);
  if (comp.length > 0) compact.kp = comp;
  if (data.kondisiBengkel && Object.values(data.kondisiBengkel).some(Boolean)) {
    compact.kb = data.kondisiBengkel;
  }
  if (Object.keys(compact).length === 0) return '';
  return `[F0701:${encodeURIComponent(JSON.stringify(compact))}]`;
}

export function parseFormat0701FromRow(row: Record<string, any>): ParsedFormat0701Data {
  let bukuLaporan = normalizeBukuLaporan(row.Buku_Laporan ?? row.bukuLaporan ?? row.buku_laporan);
  let aktivitasDp = normalizeAktivitasRating(row.Aktivitas_DP ?? row.aktivitasDp ?? row.aktivitas_dp);
  let aktivitasMt = normalizeAktivitasRating(row.Aktivitas_MT ?? row.aktivitasMt ?? row.aktivitas_mt);
  let aktivitasKrt = normalizeAktivitasRating(
    row.Aktivitas_KRT ?? row.aktivitasKrt ?? row.aktivitas_krt
  );
  let kompetensiList = parseKompetensiList(
    row.Kompetensi_Didapat ?? row.kompetensiDidapat ?? row.kompetensi_siswa
  );
  let kondisiBengkel = parseKondisiBengkel(
    row.Kondisi_Bengkel ?? row.kondisiBengkel ?? row.kondisi_bengkel
  );
  const ttdSiswa = String(row.TTD_Siswa ?? row.ttdSiswa ?? row.ttd_siswa ?? '').trim();

  const note = String(row.Catatan_Kunjungan ?? row.catatanKunjungan ?? '');
  const tagMatch = note.match(/\[F0701:([^\]]+)\]/i);
  if (tagMatch && tagMatch[1]) {
    try {
      const parsed = JSON.parse(decodeURIComponent(tagMatch[1]));
      if (!bukuLaporan && parsed.bl) bukuLaporan = normalizeBukuLaporan(parsed.bl);
      if (!aktivitasDp && parsed.dp) aktivitasDp = normalizeAktivitasRating(parsed.dp);
      if (!aktivitasMt && parsed.mt) aktivitasMt = normalizeAktivitasRating(parsed.mt);
      if (!aktivitasKrt && parsed.krt) aktivitasKrt = normalizeAktivitasRating(parsed.krt);
      if (kompetensiList.length === 0 && Array.isArray(parsed.kp)) {
        kompetensiList = parseKompetensiList(parsed.kp);
      }
      if (
        !kondisiBengkel.volumePekerjaan &&
        !kondisiBengkel.relevansiPekerjaan &&
        !kondisiBengkel.kenyamanan &&
        !kondisiBengkel.kelayakan &&
        parsed.kb
      ) {
        kondisiBengkel = parseKondisiBengkel(parsed.kb);
      }
    } catch {
      // ignore malformed tag
    }
  }

  return {
    bukuLaporan,
    aktivitasDp,
    aktivitasMt,
    aktivitasKrt,
    kompetensiList,
    kondisiBengkel,
    ttdSiswa,
  };
}

function normalizePenarikanKemitraan(raw: unknown): PenarikanKemitraanRating | '' {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'bersedia') return 'Bersedia';
  if (s === 'evaluasi') return 'Evaluasi';
  if (s === 'tidak bersedia' || s === 'tidak') return 'Tidak Bersedia';
  return '';
}

function normalizePenarikanJurnal(raw: unknown): PenarikanJurnalStatus | '' {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('sah') || s.includes('sudah')) return 'Sudah Disahkan';
  if (s.includes('belum')) return 'Belum Lengkap';
  return '';
}

function normalizePenarikanSertifikat(raw: unknown): PenarikanSertifikatStatus | '' {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('terima') || s.includes('sudah')) return 'Sudah Diterima';
  if (s.includes('proses') || s.includes('sekolah')) return 'Diproses Sekolah';
  if (s.includes('belum')) return 'Belum Ada';
  return '';
}

export function serializePenarikanTag(data: PenarikanMetaData): string {
  const compact: Record<string, unknown> = {};
  if (data.serahTerimaConfirmed) compact.st = true;
  if (data.rekomendasiKemitraan) compact.rk = data.rekomendasiKemitraan;
  if (data.jurnalStatus) compact.jn = data.jurnalStatus;
  if (data.sertifikatStatus) compact.sr = data.sertifikatStatus;
  if (Object.keys(compact).length === 0) return '';
  return `[PENARIKAN:${encodeURIComponent(JSON.stringify(compact))}]`;
}

export function parsePenarikanFromRow(row: Record<string, any>): PenarikanMetaData {
  const result: PenarikanMetaData = {
    serahTerimaConfirmed: false,
    rekomendasiKemitraan: '',
    jurnalStatus: '',
    sertifikatStatus: '',
  };
  const note = String(row.Catatan_Kunjungan ?? row.catatanKunjungan ?? '');
  const tagMatch = note.match(/\[PENARIKAN:([^\]]+)\]/i);
  if (tagMatch && tagMatch[1]) {
    try {
      const parsed = JSON.parse(decodeURIComponent(tagMatch[1]));
      if (parsed && typeof parsed === 'object') {
        if (parsed.st === true) result.serahTerimaConfirmed = true;
        if (parsed.rk) result.rekomendasiKemitraan = normalizePenarikanKemitraan(parsed.rk);
        if (parsed.jn) result.jurnalStatus = normalizePenarikanJurnal(parsed.jn);
        if (parsed.sr) result.sertifikatStatus = normalizePenarikanSertifikat(parsed.sr);
      }
    } catch {
      // ignore malformed tag
    }
  }
  return result;
}

export function stripStructuredTagsFromNote(noteRaw: any): string {
  return String(noteRaw ?? '')
    .replace(/\[Absensi:[^\]]*\]/gi, '')
    .replace(/\[Nilai PKL:[^\]]*\]/gi, '')
    .replace(/\[Skor:[^\]]*\]/gi, '')
    .replace(/\[F0701:[^\]]*\]/gi, '')
    .replace(/\[PENARIKAN:[^\]]*\]/gi, '')
    .trim();
}
