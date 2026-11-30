import { generateJurusanCode } from '../../../src/core/utils/autoIdHelpers';
import { stripNisSymbols } from '../../../src/core/utils/nisHelpers';
import { normalizeDudiMatchKey } from '../../../src/core/utils/relationHelpers';
import { pickField } from '../../../src/core/utils/rowFieldHelpers';
import { writeLiveSheetViaGas } from '../sheetsTransport';

export interface RelationMutationHint {
  mutatedId?: string;
  previousName?: string;
  nextName?: string;
  previousNis?: string;
  nextNis?: string;
  previousCode?: string;
  nextCode?: string;
}

export interface PengajuanRef {
  idDudi: string;
  dudiTujuan: string;
  idGuru: string;
  guruPendamping: string;
  rank: number;
}

export interface RelationLookupContext {
  hintedId: string;
  hintedPrevNorm: string;
  hintedPrevAlnum: string;
  hintedNextName: string;
  hintedPrevCode: string;
  hintedNextCode: string;
  dudiById: Map<string, any>;
  kelasByName: Map<string, any>;
  kelasByAlnum: Map<string, any>;
  placementByNis: Map<string, any>;
  activePlacementNis: Set<string>;
  completedPlacementNis: Set<string>;
  pengajuanByNis: Map<string, PengajuanRef>;
  resolveCanonicalJurusanCode: (rawVal: unknown) => string;
  resolveCanonicalJurusanName: (rawVal: unknown) => string;
  resolveSiswaRecord: (nisVal: unknown, namaVal?: unknown) => any | undefined;
  resolveDudiRecord: (idVal: string, namaVal: string) => any | undefined;
  resolveGuruRecord: (idVal: string, namaVal: string) => any | undefined;
  collectStudentCascadePatch: (
    row: any,
    options: { includeContacts?: boolean; includeOrtu?: boolean }
  ) => Record<string, any>;
}

export const CLOSED_STATUSES = new Set([
  'dibatalkan',
  'batal',
  'pindah dudi',
  'selesai pkl',
  'dikeluarkan',
]);

export function normRel(v: unknown): string {
  return String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function alnumRel(v: unknown): string {
  return String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function rowHasCol(row: any, ...keys: string[]): boolean {
  return Boolean(row && typeof row === 'object' && keys.some((k) => k in row));
}

export function getTablesForRelationScope(scope: string): string[] {
  if (scope === 'siswa') {
    return [
      'Master_Siswa_XI',
      'Master_Kelas_Walas',
      'Master_Jurusan',
      'Data_Pengajuan_PKL',
      'Data_Perizinan_PKL',
      'data_plotting',
      'Monitoring_5_Tahap',
    ];
  }
  if (scope === 'kelas') {
    return ['Master_Kelas_Walas', 'Master_Siswa_XI', 'Master_Jurusan'];
  }
  if (scope === 'guru') {
    return [
      'Master_Guru_Pendamping',
      'Master_Jurusan',
      'Master_DUDI',
      'Data_Pengajuan_PKL',
      'data_plotting',
      'Monitoring_5_Tahap',
      'Log_Penerbitan_Surat',
    ];
  }
  if (scope === 'jurusan') {
    return [
      'Master_Jurusan',
      'Master_Guru_Pendamping',
      'Master_Kelas_Walas',
      'Master_Siswa_XI',
      'Data_Pengajuan_PKL',
      'Data_Perizinan_PKL',
      'data_plotting',
    ];
  }
  if (scope === 'dudi') {
    return [
      'Master_DUDI',
      'Master_Guru_Pendamping',
      'Data_Pengajuan_PKL',
      'Data_Perizinan_PKL',
      'data_plotting',
      'Monitoring_5_Tahap',
      'Log_Penerbitan_Surat',
    ];
  }
  if (scope === 'pengajuan') {
    return [
      'Data_Pengajuan_PKL',
      'Master_Siswa_XI',
      'Master_DUDI',
      'Master_Guru_Pendamping',
      'Master_Jurusan',
    ];
  }
  if (scope === 'perizinan') {
    return ['Data_Perizinan_PKL', 'Master_Siswa_XI', 'Master_DUDI', 'data_plotting'];
  }
  if (scope === 'siswa_pkl' || scope === 'placements' || scope === 'sertifikat') {
    return [
      'data_plotting',
      'Master_Siswa_XI',
      'Master_DUDI',
      'Master_Guru_Pendamping',
      'Data_Pengajuan_PKL',
      'Data_Perizinan_PKL',
      'Monitoring_5_Tahap',
    ];
  }
  if (scope === 'monitoring') {
    return [
      'Monitoring_5_Tahap',
      'Master_Siswa_XI',
      'Master_DUDI',
      'Master_Guru_Pendamping',
      'data_plotting',
      'Data_Pengajuan_PKL',
    ];
  }
  return [
    'Master_Siswa_XI',
    'Master_DUDI',
    'Master_Guru_Pendamping',
    'Master_Jurusan',
    'Master_Kelas_Walas',
    'Data_Pengajuan_PKL',
    'Data_Perizinan_PKL',
    'data_plotting',
    'Monitoring_5_Tahap',
    'Log_Penerbitan_Surat',
  ];
}

export function mergeRowPatch(
  patchMap: Map<string, Record<string, any>>,
  id: string,
  baseIdentifiers: Record<string, any>,
  changes: Record<string, any>
): void {
  if (!id || Object.keys(changes).length === 0) return;
  const existing = patchMap.get(id);
  if (existing) {
    Object.assign(existing, changes);
  } else {
    patchMap.set(id, {
      id,
      ...baseIdentifiers,
      ...changes,
    });
  }
}

export async function flushBulkUpdates(sheetName: string, rows: any[]): Promise<number> {
  if (!rows.length) return 0;
  const CHUNK = 600;
  let applied = 0;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const res = await writeLiveSheetViaGas(
      sheetName,
      'BULK_UPDATE',
      {
        ids: chunk.map((r) => r.id),
        updatedRows: chunk,
      },
      { preserveDisplayColumnsForNonFormula: true }
    )
      .then(() => true)
      .catch((err) => {
        console.warn(`[RelationSync] BULK_UPDATE failed on ${sheetName}:`, err?.message);
        return false;
      });
    if (res) applied += chunk.length;
  }
  return applied;
}

export function buildRelationLookupContext(
  sheets: Record<string, any[]>,
  mutationHint?: RelationMutationHint
): RelationLookupContext {
  const siswaList = sheets['Master_Siswa_XI'] || [];
  const dudiList = sheets['Master_DUDI'] || [];
  const guruList = sheets['Master_Guru_Pendamping'] || [];
  const jurusanList = sheets['Master_Jurusan'] || [];
  const kelasList = sheets['Master_Kelas_Walas'] || [];
  const pengajuanList = sheets['Data_Pengajuan_PKL'] || [];
  const placements = sheets['data_plotting'] || [];

  const hintedId = String(mutationHint?.mutatedId || '').trim();
  const hintedPrevNorm = normRel(mutationHint?.previousName);
  const hintedPrevAlnum = alnumRel(mutationHint?.previousName);
  const hintedNextName = String(mutationHint?.nextName || '').trim();
  const hintedPrevNisDigits = stripNisSymbols(mutationHint?.previousNis);
  const hintedNextNisDigits = stripNisSymbols(mutationHint?.nextNis);
  const hintedPrevCode = String(mutationHint?.previousCode || '').trim();
  const hintedNextCode = String(mutationHint?.nextCode || '').trim();

  const jurCodeByKey = new Map<string, string>();
  const jurNameByKey = new Map<string, string>();
  for (const j of jurusanList) {
    const nama = pickField(j, 'Nama_Jurusan', 'namaJurusan', 'nama');
    const kode = (pickField(j, 'Kode', 'Kode_Jurusan', 'kode', 'id') || '').toUpperCase();
    if (kode) {
      jurCodeByKey.set(normRel(kode), kode);
      if (nama) {
        jurCodeByKey.set(normRel(nama), kode);
        jurNameByKey.set(normRel(kode), nama);
        jurNameByKey.set(normRel(nama), nama);
      }
    }
  }
  const resolveCanonicalJurusanCode = (rawVal: unknown): string => {
    const str = String(rawVal ?? '').trim();
    if (!str) return '';
    return jurCodeByKey.get(normRel(str)) || generateJurusanCode(str) || '';
  };
  const resolveCanonicalJurusanName = (rawVal: unknown): string => {
    const str = String(rawVal ?? '').trim();
    if (!str) return '';
    return jurNameByKey.get(normRel(str)) || '';
  };

  const siswaByNis = new Map<string, any>();
  const siswaNameCount = new Map<string, number>();
  const siswaByUniqueName = new Map<string, any>();
  for (const s of siswaList) {
    const d = stripNisSymbols(pickField(s, 'NIS', 'nis'));
    if (d && !siswaByNis.has(d)) siswaByNis.set(d, s);
    const sName = normRel(pickField(s, 'Nama_Lengkap', 'nama'));
    if (sName) {
      const nextCount = (siswaNameCount.get(sName) || 0) + 1;
      siswaNameCount.set(sName, nextCount);
      if (nextCount === 1) {
        siswaByUniqueName.set(sName, s);
      } else {
        siswaByUniqueName.delete(sName);
      }
    }
  }
  const resolveSiswaRecord = (nisVal: unknown, namaVal?: unknown): any | undefined => {
    const d = stripNisSymbols(nisVal);
    if (d) {
      if (siswaByNis.has(d)) return siswaByNis.get(d);
      if (
        hintedPrevNisDigits &&
        hintedNextNisDigits &&
        d === hintedPrevNisDigits &&
        siswaByNis.has(hintedNextNisDigits)
      ) {
        return siswaByNis.get(hintedNextNisDigits);
      }
    }
    const nk = normRel(namaVal);
    if (nk && siswaNameCount.get(nk) === 1 && siswaByUniqueName.has(nk)) {
      return siswaByUniqueName.get(nk);
    }
    return undefined;
  };

  const dudiById = new Map<string, any>();
  const dudiByName = new Map<string, any>();
  const dudiNormKeyCount = new Map<string, number>();
  const dudiByNormKey = new Map<string, any>();
  for (const d of dudiList) {
    const id = pickField(d, 'ID', 'ID_DUDI', 'idDudi', 'id');
    const nama = pickField(d, 'Nama_DUDI', 'namaDudi');
    if (id) dudiById.set(id, d);
    if (nama) {
      dudiByName.set(normRel(nama), d);
      const mk = normalizeDudiMatchKey(nama);
      if (mk) {
        const cnt = (dudiNormKeyCount.get(mk) || 0) + 1;
        dudiNormKeyCount.set(mk, cnt);
        if (cnt === 1) dudiByNormKey.set(mk, d);
        else dudiByNormKey.delete(mk);
      }
    }
  }
  const isCorruptedPkAsFk = (val: string): boolean => /^(PLT|MON|IZN|TRB)-/i.test(String(val || '').trim());

  const resolveDudiRecord = (idVal: string, namaVal: string): any | undefined => {
    const cleanId = idVal && !isCorruptedPkAsFk(idVal) ? idVal : '';
    if (cleanId && dudiById.has(cleanId)) return dudiById.get(cleanId);
    const nk = namaVal ? normRel(namaVal) : '';
    if (nk && hintedId && hintedPrevNorm && nk === hintedPrevNorm && dudiById.has(hintedId)) {
      return dudiById.get(hintedId);
    }
    if (nk && dudiByName.has(nk)) return dudiByName.get(nk);
    const mk = namaVal ? normalizeDudiMatchKey(namaVal) : '';
    if (mk && dudiNormKeyCount.get(mk) === 1 && dudiByNormKey.has(mk)) {
      return dudiByNormKey.get(mk);
    }
    return undefined;
  };

  const guruById = new Map<string, any>();
  const guruNameCount = new Map<string, number>();
  const guruByName = new Map<string, any>();
  for (const g of guruList) {
    const id = pickField(g, 'ID', 'ID_Guru', 'idGuru', 'id');
    const nama = pickField(g, 'Nama_Lengkap', 'Nama_Guru', 'namaGuru', 'nama');
    if (id) guruById.set(id, g);
    if (nama) {
      const nk = normRel(nama);
      guruNameCount.set(nk, (guruNameCount.get(nk) || 0) + 1);
      guruByName.set(nk, g);
    }
  }
  const resolveGuruRecord = (idVal: string, namaVal: string): any | undefined => {
    if (idVal && guruById.has(idVal)) return guruById.get(idVal);
    const nk = namaVal ? normRel(namaVal) : '';
    if (nk && hintedId && hintedPrevNorm && nk === hintedPrevNorm && guruById.has(hintedId)) {
      return guruById.get(hintedId);
    }
    if (nk && guruNameCount.get(nk) === 1) {
      return guruByName.get(nk);
    }
    return undefined;
  };

  const kelasByName = new Map<string, any>();
  const kelasByAlnum = new Map<string, any>();
  for (const k of kelasList) {
    const nama = pickField(k, 'Nama_Kelas', 'namaKelas');
    if (nama) {
      kelasByName.set(normRel(nama), k);
      const ak = alnumRel(nama);
      if (ak) kelasByAlnum.set(ak, k);
    }
  }

  const placementByNis = new Map<string, any>();
  const activePlacementNis = new Set<string>();
  const completedPlacementNis = new Set<string>();
  for (const p of placements) {
    const pNis = stripNisSymbols(pickField(p, 'NIS', 'nis'));
    if (!pNis) continue;
    const st = normRel(pickField(p, 'Status_Penempatan', 'statusPenempatan'));
    if (st === 'selesai pkl') {
      completedPlacementNis.add(pNis);
    } else if (!CLOSED_STATUSES.has(st)) {
      activePlacementNis.add(pNis);
      placementByNis.set(pNis, p);
    } else if (!placementByNis.has(pNis)) {
      placementByNis.set(pNis, p);
    }
  }

  const pengajuanByNis = new Map<string, PengajuanRef>();
  for (const pq of pengajuanList) {
    const sk = normRel(pickField(pq, 'Status_Kakomli', 'statusKakomli'));
    const sh = normRel(pickField(pq, 'Status_Hubin', 'statusHubin'));
    if (sk === 'ditolak' || sh === 'batal') continue;
    const pNis = stripNisSymbols(pickField(pq, 'NIS', 'nis'));
    if (!pNis) continue;
    const rank = sh === 'terjadwal' || sh === 'siap diberangkatkan' ? 3 : sk === 'disetujui' ? 2 : 1;
    const prev = pengajuanByNis.get(pNis);
    if (!prev || rank >= prev.rank) {
      const matchedDudi = resolveDudiRecord(
        pickField(pq, 'ID_DUDI', 'idDudi'),
        pickField(pq, 'DUDI_Tujuan', 'dudiTujuan')
      );
      const matchedGuru = resolveGuruRecord(
        pickField(pq, 'ID_Guru_Pendamping', 'idGuruPendamping'),
        pickField(pq, 'Guru_Pendamping', 'guruPendamping')
      );
      pengajuanByNis.set(pNis, {
        idDudi: matchedDudi ? pickField(matchedDudi, 'ID', 'id') : pickField(pq, 'ID_DUDI', 'idDudi'),
        dudiTujuan: matchedDudi
          ? pickField(matchedDudi, 'Nama_DUDI', 'namaDudi')
          : pickField(pq, 'DUDI_Tujuan', 'dudiTujuan'),
        idGuru: matchedGuru
          ? pickField(matchedGuru, 'ID', 'ID_Guru', 'idGuru', 'id')
          : pickField(pq, 'ID_Guru_Pendamping', 'idGuruPendamping'),
        guruPendamping: matchedGuru
          ? pickField(matchedGuru, 'Nama_Lengkap', 'Nama_Guru', 'namaGuru', 'nama')
          : pickField(pq, 'Guru_Pendamping', 'guruPendamping'),
        rank,
      });
    }
  }

  const collectStudentCascadePatch = (
    row: any,
    options: { includeContacts?: boolean; includeOrtu?: boolean }
  ): Record<string, any> => {
    const patch: Record<string, any> = {};
    const currNisRaw = pickField(row, 'NIS', 'nis');
    const currNamaRaw = pickField(row, 'Nama_Siswa', 'namaSiswa', 'nama');
    const student = resolveSiswaRecord(currNisRaw, currNamaRaw);
    if (!student) return patch;

    const latestNis = stripNisSymbols(pickField(student, 'NIS', 'nis'));
    if (latestNis && stripNisSymbols(currNisRaw) !== latestNis && rowHasCol(row, 'NIS', 'nis')) {
      patch.NIS = latestNis;
      patch.nis = latestNis;
    }

    const latestNama = pickField(student, 'Nama_Lengkap', 'nama');
    const latestKelas = pickField(student, 'Kelas', 'kelas');
    const latestJurCode = pickField(student, 'ID_Jurusan', 'idJurusan');
    const latestJurName =
      resolveCanonicalJurusanName(latestJurCode || pickField(student, 'Jurusan', 'jurusan')) ||
      pickField(student, 'Jurusan', 'jurusan');

    if (
      latestNama &&
      rowHasCol(row, 'Nama_Siswa', 'namaSiswa') &&
      latestNama !== pickField(row, 'Nama_Siswa', 'namaSiswa')
    ) {
      patch.Nama_Siswa = latestNama;
      patch.namaSiswa = latestNama;
    }
    if (
      latestKelas &&
      rowHasCol(row, 'Kelas', 'kelas') &&
      latestKelas !== pickField(row, 'Kelas', 'kelas')
    ) {
      patch.Kelas = latestKelas;
      patch.kelas = latestKelas;
    }
    if (
      latestJurName &&
      rowHasCol(row, 'Jurusan', 'jurusan') &&
      latestJurName !== pickField(row, 'Jurusan', 'jurusan')
    ) {
      patch.Jurusan = latestJurName;
      patch.jurusan = latestJurName;
    }

    if (options.includeContacts) {
      const latestHp = pickField(student, 'No_HP_Siswa', 'noHpSiswa');
      const latestAlamat = pickField(student, 'Alamat_Domisili', 'alamatDomisili');
      if (
        latestHp &&
        latestHp !== '-' &&
        rowHasCol(row, 'No_WA', 'noWa') &&
        latestHp !== pickField(row, 'No_WA', 'noWa')
      ) {
        patch.No_WA = latestHp;
        patch.noWa = latestHp;
      }
      if (
        latestAlamat &&
        latestAlamat !== '-' &&
        rowHasCol(row, 'Alamat_Domisili', 'alamatDomisili') &&
        latestAlamat !== pickField(row, 'Alamat_Domisili', 'alamatDomisili')
      ) {
        patch.Alamat_Domisili = latestAlamat;
        patch.alamatDomisili = latestAlamat;
      }
    }

    if (options.includeOrtu) {
      const latestOrtu = pickField(student, 'Nama_Ortu_Wali', 'namaOrtuWali');
      const latestNoOrtu = pickField(student, 'No_Ortu_Wali', 'noOrtuWali');
      if (
        latestOrtu &&
        latestOrtu !== '-' &&
        rowHasCol(row, 'Nama_Ortu_Wali', 'namaOrtuWali') &&
        latestOrtu !== pickField(row, 'Nama_Ortu_Wali', 'namaOrtuWali')
      ) {
        patch.Nama_Ortu_Wali = latestOrtu;
        patch.namaOrtuWali = latestOrtu;
      }
      if (
        latestNoOrtu &&
        latestNoOrtu !== '-' &&
        rowHasCol(row, 'No_Ortu_Wali', 'noOrtuWali') &&
        latestNoOrtu !== pickField(row, 'No_Ortu_Wali', 'noOrtuWali')
      ) {
        patch.No_Ortu_Wali = latestNoOrtu;
        patch.noOrtuWali = latestNoOrtu;
      }
    }
    return patch;
  };

  return {
    hintedId,
    hintedPrevNorm,
    hintedPrevAlnum,
    hintedNextName,
    hintedPrevCode,
    hintedNextCode,
    dudiById,
    kelasByName,
    kelasByAlnum,
    placementByNis,
    activePlacementNis,
    completedPlacementNis,
    pengajuanByNis,
    resolveCanonicalJurusanCode,
    resolveCanonicalJurusanName,
    resolveSiswaRecord,
    resolveDudiRecord,
    resolveGuruRecord,
    collectStudentCascadePatch,
  };
}
