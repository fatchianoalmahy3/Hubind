import { stripNisSymbols } from '../../../src/core/utils/nisHelpers';

export const SHEET_PRIMARY_KEY_NORM: Record<string, string> = {
  Master_Siswa_XI: 'id',
  Master_Siswa: 'id',
  Master_Jurusan: 'id',
  Master_Kelas_Walas: 'id',
  Master_DUDI: 'id',
  Master_Guru_Pendamping: 'id',
  Master_Akun: 'id',
  Data_Pengajuan_PKL: 'nopengajuan',
  Data_Perizinan_PKL: 'idperizinan',
  data_plotting: 'idpenempatan',
  Plotting_Pemberangkatan: 'idpenempatan',
  Nilai_Dan_Sertifikat: 'idpenempatan',
  Monitoring_5_Tahap: 'idmonitoring',
  Log_Penerbitan_Surat: 'idterbit',
};

export const KEY_ALIASES: Record<string, string[]> = {
  id: ['id', 'idguru', 'iddudi', 'nopengajuan', 'idperizinan', 'idpenempatan', 'idmonitoring', 'idterbit'],
  nopengajuan: ['nopengajuan'],
  idperizinan: ['idperizinan', 'noperizinan'],
  noperizinan: ['noperizinan', 'idperizinan'],
  idpenempatan: ['idpenempatan'],
  idmonitoring: ['idmonitoring'],
  idterbit: ['idterbit'],
  iddudi: ['iddudi'],
  idgurupendamping: ['idgurupendamping', 'idguru'],
  idguru: ['idguru', 'idgurupendamping'],
  nohp: ['nohp', 'nohpsiswa', 'nowa'],
  nohpsiswa: ['nohpsiswa', 'nohp', 'nowa'],
  nowa: ['nowa', 'kontakwa', 'nohpsiswa'],
  kontakwa: ['kontakwa', 'nowa'],
  emailgoogle: ['emailgoogle', 'email'],
  alamatdomisili: ['alamatdomisili', 'alamat'],
  alamatdudi: ['alamatdudi', 'alamat'],
  namaortuwali: ['namaortuwali', 'namaorangtua', 'namaortu'],
  noortuwali: ['noortuwali', 'teleponorangtua', 'nohportu'],
  namapemimpin: ['namapemimpin', 'pimpinan'],
  namapic: ['namapic', 'pic'],
  kontakpic: ['kontakpic', 'notelpdudi', 'telepondudi'],
  notelpdudi: ['notelpdudi', 'kontakpic', 'telepondudi'],
  duditujuan: ['duditujuan', 'namadudi'],
  namadudi: ['namadudi', 'duditujuan'],
  tglberangkat: ['tglberangkat', 'tanggalberangkat'],
  tanggalberangkat: ['tanggalberangkat', 'tglberangkat'],
  tglkunjungan: ['tglkunjungan', 'tanggalkunjungan'],
  tanggalkunjungan: ['tanggalkunjungan', 'tglkunjungan'],
  tglkirimsurat: ['tglkirimsurat', 'tanggalkirimsurat'],
  tanggalkirimsurat: ['tanggalkirimsurat', 'tglkirimsurat'],
  tglbalasan: ['tglbalasan', 'tanggalbalasan'],
  tanggalbalasan: ['tanggalbalasan', 'tglbalasan'],
  tglterbit: ['tglterbit', 'tanggalterbit'],
  tanggalterbit: ['tanggalterbit', 'tglterbit'],
  fotobuktidrive: ['fotobuktidrive', 'fotobuktiurl'],
  fotobuktiurl: ['fotobuktiurl', 'fotobuktidrive'],
  fotourl: ['fotourl', 'foto'],
  noseriblangko: ['noseriblangko'],
  passwordhash: ['passwordhash'],
  nilaisoftskills: ['nilaisoftskills', 'nilaisoftskill'],
  nilaisoftskill: ['nilaisoftskill', 'nilaisoftskills'],
  nilaihardskills: ['nilaihardskills', 'nilaikompetensiteknis'],
  nilaikompetensiteknis: ['nilaikompetensiteknis', 'nilaihardskills'],
  nilaialurbisnisduniakerja: ['nilaialurbisnisduniakerja', 'nilaialurbisnis'],
  nilaialurbisnis: ['nilaialurbisnis', 'nilaialurbisnisduniakerja'],
  nilairatarata: ['nilairatarata', 'nilaidudi', 'nilaiakhir'],
  nilaidudi: ['nilaidudi', 'nilairatarata', 'nilaiakhir'],
  idjurusan: ['idjurusan'],
  jurusan: ['jurusan'],
  namalengkap: ['namalengkap', 'nama', 'namasiswa', 'namaguru'],
  namaguru: ['namaguru', 'namalengkap', 'nama'],
  namasiswa: ['namasiswa', 'nama', 'namalengkap'],
  linkmaps: ['linkmaps', 'mapsurl', 'googlemaps'],
  linksuratpdf: ['linksuratpdf', 'linkpdf'],
  izin: ['izin', 'statusizinortu'],
  statusizinortu: ['statusizinortu', 'izin'],
  tglmulaiizin: ['tglmulaiizin', 'tanggalmulaiizin'],
  tanggalmulaiizin: ['tanggalmulaiizin', 'tglmulaiizin'],
  tglselesaiizin: ['tglselesaiizin', 'tanggalselesaiizin'],
  tanggalselesaiizin: ['tanggalselesaiizin', 'tglselesaiizin'],
  rentangtanggal: ['rentangtanggal'],
  harikerja: ['harikerja'],
  jamkerja: ['jamkerja'],
  bukulaporan: ['bukulaporan'],
  aktivitasdp: ['aktivitasdp'],
  aktivitasmt: ['aktivitasmt'],
  aktivitaskrt: ['aktivitaskrt'],
  kompetensididapat: ['kompetensididapat', 'kompetensisiswa'],
  kondisibengkel: ['kondisibengkel'],
  ttdsiswa: ['ttdsiswa'],
};

const PRIMARY_ID_NORM_KEYS = new Set([
  'id',
  'nopengajuan',
  'idperizinan',
  'noperizinan',
  'idpenempatan',
  'idmonitoring',
  'idterbit',
]);

export function normalizeKey(key: string): string {
  return String(key || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function quoteA1Sheet(tabName: string): string {
  return `'${tabName.replace(/'/g, "''")}'`;
}

export function formatWriteCellValue(val: any): string | number {
  if (val === undefined || val === null) return '';
  if (typeof val === 'boolean') return val ? 'Ya' : 'Belum';
  if (typeof val === 'number') return Number.isFinite(val) ? val : '';
  return String(val);
}

export function parseRowHintFromId(rawId: unknown): { cleanId: string; rowNum: number } {
  const str = String(rawId || '').trim();
  const hashMatch = str.match(/^(.*)#r(\d+)$/);
  if (hashMatch) {
    return { cleanId: hashMatch[1].trim(), rowNum: Number(hashMatch[2]) };
  }
  const placeholderMatch = str.match(/^row_(\d+)$/);
  if (placeholderMatch) {
    return { cleanId: '', rowNum: Number(placeholderMatch[1]) };
  }
  return { cleanId: str, rowNum: 0 };
}

export function getNormalizedValue(
  rowObj: Record<string, any> | null | undefined,
  header: string,
  sheetName?: string
): any {
  if (!rowObj || typeof rowObj !== 'object') return undefined;
  const target = normalizeKey(header);
  const baseAliases = KEY_ALIASES[target] || [target];
  const sheetPkNorm = sheetName ? SHEET_PRIMARY_KEY_NORM[sheetName] : undefined;
  const candidateTargets =
    sheetPkNorm && target === sheetPkNorm && !baseAliases.includes('id')
      ? [...baseAliases, 'id']
      : baseAliases;
  const keys = Object.keys(rowObj);

  const sanitizePrimaryIfNeeded = (val: any): any => {
    if (!PRIMARY_ID_NORM_KEYS.has(target) || typeof val !== 'string') return val;
    const { cleanId, rowNum } = parseRowHintFromId(val);
    if (rowNum > 0 && !cleanId) return undefined;
    return cleanId;
  };

  let firstDefined: any = undefined;
  if (rowObj[header] !== undefined) {
    const cleaned = sanitizePrimaryIfNeeded(rowObj[header]);
    if (cleaned !== undefined && String(cleaned === null ? '' : cleaned).trim() !== '') {
      return cleaned;
    }
    firstDefined = cleaned;
  }

  for (const wanted of candidateTargets) {
    for (const k of keys) {
      if (k === '_sheetRowNumber') continue;
      if (normalizeKey(k) === wanted) {
        const val = sanitizePrimaryIfNeeded(rowObj[k]);
        if (val !== undefined && val !== null && String(val).trim() !== '') {
          return val;
        }
        if (firstDefined === undefined && val !== undefined) {
          firstDefined = val;
        }
      }
    }
  }
  return firstDefined;
}

export function extractRecordId(obj: any): string {
  if (!obj || typeof obj !== 'object') return '';
  return String(
    obj.id ||
      obj.ID ||
      obj.No_Pengajuan ||
      obj.noPengajuan ||
      obj.ID_Perizinan ||
      obj.noPerizinan ||
      obj.ID_Penempatan ||
      obj.idPenempatan ||
      obj.ID_Monitoring ||
      obj.idMonitoring ||
      obj.ID_Terbit ||
      obj.idTerbit ||
      ''
  ).trim();
}

export function findColumnIndex(headers: string[], candidatesNorm: string[]): number {
  for (let c = 0; c < headers.length; c++) {
    if (candidatesNorm.includes(normalizeKey(headers[c]))) {
      return c;
    }
  }
  return -1;
}

export function findRowIndexById(
  values: any[][],
  headers: string[],
  targetId: string,
  rowObj: any,
  sheetName: string,
  explicitRowNum?: number
): number {
  const parsed = parseRowHintFromId(targetId);
  const cleanId = parsed.cleanId;
  const rowNumHint = Number(explicitRowNum || (rowObj && rowObj._sheetRowNumber) || parsed.rowNum || 0);

  let idColIdx = findColumnIndex(headers, [
    'id',
    'nopengajuan',
    'idperizinan',
    'idpenempatan',
    'idmonitoring',
    'idterbit',
  ]);
  if (idColIdx === -1) idColIdx = 0;

  const nisColIdx = findColumnIndex(headers, ['nis']);
  const userColIdx = findColumnIndex(headers, ['username']);
  const namaColIdx = findColumnIndex(headers, ['namasiswa', 'namalengkap', 'namadudi']);

  if (rowNumHint >= 2 && rowNumHint <= values.length) {
    const idx = rowNumHint - 1;
    const cellId = String(values[idx]?.[idColIdx] ?? '').trim();
    const nisWanted = String((rowObj && (rowObj.NIS || rowObj.nis)) || '').trim();
    const nisWantedDigits = stripNisSymbols(nisWanted);
    const cellNis = nisColIdx !== -1 ? String(values[idx]?.[nisColIdx] ?? '').trim() : '';
    const cellNisDigits = stripNisSymbols(cellNis);
    const nisMatches =
      (nisWanted && cellNis === nisWanted) || (nisWantedDigits && cellNisDigits === nisWantedDigits);

    if (
      (cleanId && cellId === cleanId) ||
      (!cellId && (!nisWanted || !cellNis || nisMatches)) ||
      nisMatches
    ) {
      return idx;
    }
  }

  if (cleanId) {
    for (let r = 1; r < values.length; r++) {
      const colVal = String(values[r]?.[idColIdx] ?? '').trim();
      const firstColVal = String(values[r]?.[0] ?? '').trim();
      if (colVal === cleanId || firstColVal === cleanId) {
        return r;
      }
    }
  }

  const nisWanted =
    String((rowObj && (rowObj.NIS || rowObj.nis)) || '').trim() ||
    (sheetName === 'data_plotting' ||
    sheetName === 'Plotting_Pemberangkatan' ||
    sheetName === 'Nilai_Dan_Sertifikat' ||
    sheetName === 'Master_Siswa_XI' ||
    sheetName === 'Master_Siswa'
      ? cleanId
      : '');
  const nisWantedDigits = stripNisSymbols(nisWanted);
  if (nisWanted && nisColIdx !== -1) {
    for (let r2 = 1; r2 < values.length; r2++) {
      const rowNisStr = String(values[r2]?.[nisColIdx] ?? '').trim();
      if (rowNisStr === nisWanted || (nisWantedDigits && stripNisSymbols(rowNisStr) === nisWantedDigits)) {
        return r2;
      }
    }
  }

  const userWanted = String((rowObj && (rowObj.Username || rowObj.username)) || '').trim();
  if (userWanted && userColIdx !== -1) {
    for (let r3 = 1; r3 < values.length; r3++) {
      if (String(values[r3]?.[userColIdx] ?? '').trim().toLowerCase() === userWanted.toLowerCase()) {
        return r3;
      }
    }
  }

  const namaWanted = String(
    (rowObj && (rowObj.Nama_Siswa || rowObj.namaSiswa || rowObj.Nama_Lengkap || rowObj.Nama_DUDI)) || ''
  ).trim();
  if (namaWanted && namaColIdx !== -1 && !cleanId) {
    for (let r4 = 1; r4 < values.length; r4++) {
      if (String(values[r4]?.[namaColIdx] ?? '').trim().toLowerCase() === namaWanted.toLowerCase()) {
        return r4;
      }
    }
  }

  return -1;
}
