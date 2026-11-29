import { stripNisSymbols } from './nisHelpers';

export function normalizeRelationText(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Status penempatan yang menandakan siswa SUDAH TIDAK menempati slot aktif di DUDI tersebut.
 * - 'Selesai PKL' : durasi PKL tuntas / purnatugas
 * - 'Pindah DUDI' : siswa pindah ke DUDI lain karena kendala/rotasi
 * - 'Dibatalkan' / 'Batal' : penempatan batal
 */
export const CLOSED_PLACEMENT_STATUSES = new Set<string>([
  'selesai pkl',
  'pindah dudi',
  'dibatalkan',
  'batal',
]);

/**
 * Apakah baris penempatan masih berstatus AKTIF ('Terjadwal' / 'Sedang Berjalan')?
 * Digunakan untuk:
 * 1) Pembatasan maksimal 1 penempatan aktif per NIS
 * 2) Perhitungan kuota terisi DUDI & jumlah bimbingan aktif guru
 */
export function isActivePlacementStatus(status: unknown): boolean {
  const norm = normalizeRelationText(status);
  if (!norm) return true;
  return !CLOSED_PLACEMENT_STATUSES.has(norm);
}

/**
 * Apakah baris penempatan dikeluarkan dari daftar cetak aktif DUDI (Monitoring, Pengantaran, Penarikan, Portal Guru)?
 * Catatan: 'Selesai PKL' tetap dapat dicetak pada riwayat Penarikan/Arsip DUDI,
 * sedangkan 'Dibatalkan' dan 'Pindah DUDI' dikeluarkan dari DUDI lama.
 */
export function isExcludedFromDudiListStatus(status: unknown): boolean {
  const norm = normalizeRelationText(status);
  return norm === 'dibatalkan' || norm === 'batal' || norm === 'pindah dudi';
}

export function getCanonicalNisDigits(nis: unknown): string {
  const digits = stripNisSymbols(nis);
  if (digits) return digits;
  const raw = String(nis ?? '').trim();
  return raw && raw !== '-' ? raw : '';
}

const LEGAL_ENTITY_TOKEN_RE = /\b(pt|cv|ud|fa|pd|tbk|co|ltd|inc|llc|yayasan|koperasi)\b/g;

/**
 * Normalizes DUDI names for duplicate & cross-sheet matching
 * (ignores punctuation, casing, extra spaces, and legal entity prefixes/suffixes like PT./CV./UD./Tbk).
 */
export function normalizeDudiMatchKey(value: unknown): string {
  const cleaned = String(value ?? '')
    .toLowerCase()
    .replace(/[.,/\\()[\]"'`_-]+/g, ' ')
    .replace(LEGAL_ENTITY_TOKEN_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned) return cleaned;
  return normalizeRelationText(value);
}

export const CANONICAL_PLACEMENT_STATUSES = [
  'Terjadwal',
  'Sedang Berjalan',
  'Selesai PKL',
  'Pindah DUDI',
  'Dibatalkan',
] as const;

export type CanonicalPlacementStatus = (typeof CANONICAL_PLACEMENT_STATUSES)[number];

/**
 * Resolves exact or safe synonym status strings into canonical Siswa PKL status values.
 * Returns null if the status is empty or non-standard/unrecognized.
 */
export function canonicalizePlacementStatus(rawStatus: unknown): CanonicalPlacementStatus | null {
  const raw = String(rawStatus ?? '').trim();
  if (!raw) return null;
  const norm = normalizeRelationText(raw);

  if (norm === 'terjadwal' || norm === 'terjadwal berangkat' || norm === 'siap berangkat' || norm === 'siap diberangkatkan') {
    return 'Terjadwal';
  }
  if (norm === 'sedang berjalan' || norm === 'sedang pkl' || norm === 'aktif' || norm === 'aktif pkl' || norm === 'berjalan') {
    return 'Sedang Berjalan';
  }
  if (norm === 'selesai pkl' || norm === 'selesai' || norm === 'ditarik' || norm === 'sudah ditarik' || norm === 'penarikan') {
    return 'Selesai PKL';
  }
  if (norm === 'pindah dudi' || norm === 'pindah') {
    return 'Pindah DUDI';
  }
  if (norm === 'dibatalkan' || norm === 'batal' || norm === 'cancel') {
    return 'Dibatalkan';
  }
  return null;
}

export function isCanonicalPlacementStatus(rawStatus: unknown): boolean {
  const raw = String(rawStatus ?? '').trim();
  return (CANONICAL_PLACEMENT_STATUSES as readonly string[]).includes(raw);
}

