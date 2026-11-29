import { generateJurusanCode } from '../../src/core/utils/autoIdHelpers';
import { stripNisSymbols } from '../../src/core/utils/nisHelpers';
import { normalizeDudiMatchKey } from '../../src/core/utils/relationHelpers';
import { pickField } from '../../src/core/utils/rowFieldHelpers';
import {
  callGasCustomAction,
  fetchBatchSheetsViaGas,
  invalidateServerCaches,
  writeLiveSheetViaGas,
} from './sheetsTransport';

export interface RelationRecalculationSummary {
  updatedPlacements: number;
  updatedDudi: number;
  updatedGuru: number;
  updatedJurusan: number;
  updatedKelas: number;
  updatedTables: string[];
  formulasApplied?: boolean;
}

export interface RelationMutationHint {
  mutatedId?: string;
  previousName?: string;
  nextName?: string;
  previousNis?: string;
  nextNis?: string;
  previousCode?: string;
  nextCode?: string;
}

function getTablesForRelationScope(scope: string): string[] {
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

function mergeRowPatch(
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

/**
 * Option 2 (Hybrid Relational + Row-1 ARRAYFORMULA):
 * Server-side relation reconciliation never overwrites active Row-1/Row-2 formula columns.
 * Instead, it backfills canonical Foreign Keys (ID_Jurusan, ID_DUDI, ID_Guru_Pendamping,
 * ID_Penempatan, Status_PKL) and safely syncs static display fields on non-formula columns/sheets.
 */
export async function recalculateAllRelations(
  scopeParam = 'all',
  forceRefresh = false,
  mutationHint?: RelationMutationHint
): Promise<RelationRecalculationSummary> {
  const scope = String(scopeParam || 'all').toLowerCase();
  const neededTables = getTablesForRelationScope(scope);

  const { sheets } = await fetchBatchSheetsViaGas(
    neededTables,
    new Set([
      'Data_Pengajuan_PKL',
      'Data_Perizinan_PKL',
      'data_plotting',
      'Monitoring_5_Tahap',
      'Log_Penerbitan_Surat',
    ]),
    forceRefresh
  );

  const siswaList = sheets['Master_Siswa_XI'] || [];
  const dudiList = sheets['Master_DUDI'] || [];
  const guruList = sheets['Master_Guru_Pendamping'] || [];
  const jurusanList = sheets['Master_Jurusan'] || [];
  const kelasList = sheets['Master_Kelas_Walas'] || [];
  const pengajuanList = sheets['Data_Pengajuan_PKL'] || [];
  const perizinanList = sheets['Data_Perizinan_PKL'] || [];
  const placements = sheets['data_plotting'] || [];
  const monitoringList = sheets['Monitoring_5_Tahap'] || [];
  const logSuratList = sheets['Log_Penerbitan_Surat'] || [];

  const norm = (v: unknown) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  const alnum = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

  const hintedId = String(mutationHint?.mutatedId || '').trim();
  const hintedPrevNorm = norm(mutationHint?.previousName);
  const hintedPrevAlnum = alnum(mutationHint?.previousName);
  const hintedNextName = String(mutationHint?.nextName || '').trim();
  const hintedPrevNisDigits = stripNisSymbols(mutationHint?.previousNis);
  const hintedNextNisDigits = stripNisSymbols(mutationHint?.nextNis);
  const hintedPrevCode = String(mutationHint?.previousCode || '').trim();
  const hintedNextCode = String(mutationHint?.nextCode || '').trim();

  // Build master lookup maps
  const jurCodeByKey = new Map<string, string>();
  const jurNameByKey = new Map<string, string>();
  for (const j of jurusanList) {
    const nama = pickField(j, 'Nama_Jurusan', 'namaJurusan', 'nama');
    const kode = (pickField(j, 'Kode', 'Kode_Jurusan', 'kode', 'id') || '').toUpperCase();
    if (kode) {
      jurCodeByKey.set(norm(kode), kode);
      if (nama) {
        jurCodeByKey.set(norm(nama), kode);
        jurNameByKey.set(norm(kode), nama);
        jurNameByKey.set(norm(nama), nama);
      }
    }
  }
  const resolveCanonicalJurusanCode = (rawVal: unknown): string => {
    const str = String(rawVal ?? '').trim();
    if (!str) return '';
    return jurCodeByKey.get(norm(str)) || generateJurusanCode(str) || '';
  };
  const resolveCanonicalJurusanName = (rawVal: unknown): string => {
    const str = String(rawVal ?? '').trim();
    if (!str) return '';
    return jurNameByKey.get(norm(str)) || '';
  };

  const siswaByNis = new Map<string, any>();
  const siswaNameCount = new Map<string, number>();
  const siswaByUniqueName = new Map<string, any>();
  for (const s of siswaList) {
    const d = stripNisSymbols(pickField(s, 'NIS', 'nis'));
    if (d && !siswaByNis.has(d)) siswaByNis.set(d, s);
    const sName = norm(pickField(s, 'Nama_Lengkap', 'nama'));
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
    const nk = norm(namaVal);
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
      dudiByName.set(norm(nama), d);
      const mk = normalizeDudiMatchKey(nama);
      if (mk) {
        const cnt = (dudiNormKeyCount.get(mk) || 0) + 1;
        dudiNormKeyCount.set(mk, cnt);
        if (cnt === 1) dudiByNormKey.set(mk, d);
        else dudiByNormKey.delete(mk);
      }
    }
  }
  const resolveDudiRecord = (idVal: string, namaVal: string): any | undefined => {
    if (idVal && dudiById.has(idVal)) return dudiById.get(idVal);
    const nk = namaVal ? norm(namaVal) : '';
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
      const nk = norm(nama);
      guruNameCount.set(nk, (guruNameCount.get(nk) || 0) + 1);
      guruByName.set(nk, g);
    }
  }
  const resolveGuruRecord = (idVal: string, namaVal: string): any | undefined => {
    if (idVal && guruById.has(idVal)) return guruById.get(idVal);
    const nk = namaVal ? norm(namaVal) : '';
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
      kelasByName.set(norm(nama), k);
      const ak = alnum(nama);
      if (ak) kelasByAlnum.set(ak, k);
    }
  }

  const placementByNis = new Map<string, any>();
  const activePlacementNis = new Set<string>();
  const completedPlacementNis = new Set<string>();
  const CLOSED_STATUSES = new Set(['dibatalkan', 'batal', 'pindah dudi', 'selesai pkl', 'dikeluarkan']);
  for (const p of placements) {
    const pNis = stripNisSymbols(pickField(p, 'NIS', 'nis'));
    if (!pNis) continue;
    const st = norm(pickField(p, 'Status_Penempatan', 'statusPenempatan'));
    if (st === 'selesai pkl') {
      completedPlacementNis.add(pNis);
    } else if (!CLOSED_STATUSES.has(st)) {
      activePlacementNis.add(pNis);
      placementByNis.set(pNis, p);
    } else if (!placementByNis.has(pNis)) {
      placementByNis.set(pNis, p);
    }
  }

  const pengajuanByNis = new Map<
    string,
    { idDudi: string; dudiTujuan: string; idGuru: string; guruPendamping: string; rank: number }
  >();
  for (const pq of pengajuanList) {
    const sk = norm(pickField(pq, 'Status_Kakomli', 'statusKakomli'));
    const sh = norm(pickField(pq, 'Status_Hubin', 'statusHubin'));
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

  const flushBulkUpdates = async (sheetName: string, rows: any[]): Promise<number> => {
    if (!rows.length) return 0;
    const CHUNK = 150;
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
        .catch(() => false);
      if (res) applied += chunk.length;
    }
    return applied;
  };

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
  if (scope === 'all' || scope === 'guru' || scope === 'dudi') {
    for (const d of dudiList) {
      const dId = pickField(d, 'ID', 'ID_DUDI', 'idDudi', 'id');
      if (!dId) continue;
      const dGuruId = pickField(d, 'ID_Guru_Pendamping', 'idGuruPendamping');
      const dGuruName = pickField(d, 'Guru_Pendamping', 'guruPendamping');
      const matchedGuru = resolveGuruRecord(dGuruId, dGuruName);
      if (!matchedGuru) continue;

      const nextGuruId = pickField(matchedGuru, 'ID', 'ID_Guru', 'idGuru', 'id');
      const nextGuruName = pickField(matchedGuru, 'Nama_Lengkap', 'Nama_Guru', 'namaGuru', 'nama');
      const patch: Record<string, any> = {};
      if (nextGuruId && nextGuruId !== dGuruId) {
        patch.ID_Guru_Pendamping = nextGuruId;
        patch.idGuruPendamping = nextGuruId;
        d.ID_Guru_Pendamping = nextGuruId;
      }
      if (nextGuruName && nextGuruName !== dGuruName) {
        patch.Guru_Pendamping = nextGuruName;
        patch.guruPendamping = nextGuruName;
        d.Guru_Pendamping = nextGuruName;
      }
      if (Object.keys(patch).length > 0) {
        mergeRowPatch(dudiPatchMap, dId, { ID: dId, _sheetRowNumber: d._sheetRowNumber }, patch);
      }
    }
  }

  if (scope === 'all' || scope === 'guru' || scope === 'jurusan') {
    for (const j of jurusanList) {
      const jId = pickField(j, 'ID', 'Kode', 'id') || pickField(j, 'Kode_Jurusan', 'kode');
      if (!jId) continue;
      const jKakomliId = pickField(j, 'ID_Kakomli', 'idKakomli');
      const jKakomliName = pickField(j, 'Nama_Kakomli', 'namaKakomli');
      const jKakomliNip = pickField(j, 'NIP_Kakomli', 'nipKakomli');
      const jKakomliWa = pickField(j, 'Kontak_WA', 'kontakWA');
      const matchedGuru = resolveGuruRecord(jKakomliId, jKakomliName);
      if (!matchedGuru) continue;

      const nextKakomliId = pickField(matchedGuru, 'ID', 'ID_Guru', 'idGuru', 'id');
      const nextKakomliName = pickField(matchedGuru, 'Nama_Lengkap', 'Nama_Guru', 'namaGuru', 'nama');
      const nextKakomliNip = pickField(matchedGuru, 'NIP', 'nip');
      const nextKakomliWa = pickField(matchedGuru, 'Kontak_WA', 'kontakWA', 'No_HP');
      const patch: Record<string, any> = {};
      if (nextKakomliId && nextKakomliId !== jKakomliId) {
        patch.ID_Kakomli = nextKakomliId;
        patch.idKakomli = nextKakomliId;
      }
      if (nextKakomliName && nextKakomliName !== jKakomliName) {
        patch.Nama_Kakomli = nextKakomliName;
        patch.namaKakomli = nextKakomliName;
      }
      if (nextKakomliNip && nextKakomliNip !== '-' && nextKakomliNip !== jKakomliNip) {
        patch.NIP_Kakomli = nextKakomliNip;
        patch.nipKakomli = nextKakomliNip;
      }
      if (nextKakomliWa && nextKakomliWa !== '-' && nextKakomliWa !== jKakomliWa) {
        patch.Kontak_WA = nextKakomliWa;
        patch.kontakWA = nextKakomliWa;
      }
      if (Object.keys(patch).length > 0) {
        mergeRowPatch(jurusanPatchMap, jId, { ID: jId, _sheetRowNumber: j._sheetRowNumber }, patch);
      }
    }
  }

  // 2. Reconcile Master_Kelas_Walas & Master_Siswa_XI (including Kelas rename & Jurusan code/name cascade)
  if (scope === 'all' || scope === 'kelas' || scope === 'siswa' || scope === 'jurusan') {
    for (const k of kelasList) {
      const kId = pickField(k, 'ID', 'ID_Kelas', 'idKelas', 'id');
      if (!kId) continue;
      const currCode = pickField(k, 'ID_Jurusan', 'idJurusan');
      const currJurName = pickField(k, 'Jurusan', 'jurusan');
      const rawHintJur = currCode || currJurName || pickField(k, 'Nama_Kelas', 'namaKelas');

      let canonicalCode = resolveCanonicalJurusanCode(rawHintJur);
      if (
        scope === 'jurusan' &&
        hintedNextCode &&
        ((hintedPrevCode && norm(currCode) === norm(hintedPrevCode)) ||
          (hintedPrevNorm && norm(currJurName) === hintedPrevNorm))
      ) {
        canonicalCode = hintedNextCode.toUpperCase();
      }
      const canonicalName = resolveCanonicalJurusanName(canonicalCode || currJurName);
      const patch: Record<string, any> = {};
      if (canonicalCode && canonicalCode !== currCode) {
        patch.ID_Jurusan = canonicalCode;
        patch.idJurusan = canonicalCode;
        k.ID_Jurusan = canonicalCode;
      }
      if (canonicalName && canonicalName !== currJurName) {
        patch.Jurusan = canonicalName;
        patch.jurusan = canonicalName;
        k.Jurusan = canonicalName;
      }
      if (Object.keys(patch).length > 0) {
        mergeRowPatch(kelasPatchMap, kId, { ID: kId, _sheetRowNumber: k._sheetRowNumber }, patch);
      }
    }

    for (const s of siswaList) {
      const sId = pickField(s, 'ID', 'id', 'NIS', 'nis');
      if (!sId) continue;
      const nisDigits = stripNisSymbols(pickField(s, 'NIS', 'nis'));
      const currKelas = pickField(s, 'Kelas', 'kelas');
      const currJur = pickField(s, 'ID_Jurusan', 'idJurusan', 'jurusan');
      const currJurName = pickField(s, 'Jurusan', 'jurusan');
      const currStatus = pickField(s, 'Status_PKL', 'statusPKL');

      const patch: Record<string, any> = {};

      // Propagate Master Kelas rename to Master Siswa
      let effectiveKelas = currKelas;
      if (
        scope === 'kelas' &&
        hintedNextName &&
        hintedPrevNorm &&
        (norm(currKelas) === hintedPrevNorm || (hintedPrevAlnum && alnum(currKelas) === hintedPrevAlnum)) &&
        currKelas !== hintedNextName
      ) {
        effectiveKelas = hintedNextName;
        patch.Kelas = hintedNextName;
        patch.kelas = hintedNextName;
        s.Kelas = hintedNextName;
        s.kelas = hintedNextName;
      }

      // Determine canonical Jurusan Code + Name
      let canonicalJur = resolveCanonicalJurusanCode(currJur);
      if (scope === 'kelas') {
        const matchedKelas =
          kelasByName.get(norm(effectiveKelas)) || kelasByAlnum.get(alnum(effectiveKelas));
        const kelasJur = matchedKelas ? pickField(matchedKelas, 'ID_Jurusan', 'idJurusan', 'Jurusan', 'jurusan') : '';
        const kelasJurCode = resolveCanonicalJurusanCode(kelasJur);
        if (kelasJurCode) canonicalJur = kelasJurCode;
      } else if (
        scope === 'jurusan' &&
        hintedNextCode &&
        ((hintedPrevCode && norm(currJur) === norm(hintedPrevCode)) ||
          (hintedPrevNorm && norm(currJurName) === hintedPrevNorm))
      ) {
        canonicalJur = hintedNextCode.toUpperCase();
      }

      const canonicalJurName = resolveCanonicalJurusanName(canonicalJur || currJurName);
      if (canonicalJur && canonicalJur !== currJur) {
        patch.ID_Jurusan = canonicalJur;
        patch.idJurusan = canonicalJur;
        s.ID_Jurusan = canonicalJur;
      }
      if (canonicalJurName && canonicalJurName !== currJurName) {
        patch.Jurusan = canonicalJurName;
        patch.jurusan = canonicalJurName;
        s.Jurusan = canonicalJurName;
      }

      let nextStatus = currStatus;
      if (nisDigits) {
        if (
          activePlacementNis.has(nisDigits) &&
          ['belum daftar', 'diajukan', 'diterima dudi', 'menunggu acc', 'aktif pkl', ''].includes(norm(currStatus))
        ) {
          nextStatus = 'Sedang PKL';
        } else if (!activePlacementNis.has(nisDigits) && completedPlacementNis.has(nisDigits) && norm(currStatus) !== 'selesai pkl') {
          nextStatus = 'Selesai PKL';
        } else if (!activePlacementNis.has(nisDigits) && pengajuanByNis.has(nisDigits) && ['', 'belum daftar'].includes(norm(currStatus))) {
          nextStatus = 'Diajukan';
        }
      }
      if (nextStatus && nextStatus !== currStatus) {
        patch.Status_PKL = nextStatus;
        patch.statusPKL = nextStatus;
      }

      if (Object.keys(patch).length > 0) {
        mergeRowPatch(siswaPatchMap, sId, { ID: sId, _sheetRowNumber: s._sheetRowNumber }, patch);
      }
    }
  }

  // Helper to sync Student snapshot fields onto a downstream child row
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
    if (latestNis && stripNisSymbols(currNisRaw) !== latestNis) {
      patch.NIS = latestNis;
      patch.nis = latestNis;
    }

    const latestNama = pickField(student, 'Nama_Lengkap', 'nama');
    const latestKelas = pickField(student, 'Kelas', 'kelas');
    const latestJurCode = pickField(student, 'ID_Jurusan', 'idJurusan');
    const latestJurName =
      resolveCanonicalJurusanName(latestJurCode || pickField(student, 'Jurusan', 'jurusan')) ||
      pickField(student, 'Jurusan', 'jurusan');

    if (latestNama && latestNama !== pickField(row, 'Nama_Siswa', 'namaSiswa')) {
      patch.Nama_Siswa = latestNama;
      patch.namaSiswa = latestNama;
    }
    if (latestKelas && latestKelas !== pickField(row, 'Kelas', 'kelas')) {
      patch.Kelas = latestKelas;
      patch.kelas = latestKelas;
    }
    if (latestJurName && latestJurName !== pickField(row, 'Jurusan', 'jurusan')) {
      patch.Jurusan = latestJurName;
      patch.jurusan = latestJurName;
    }

    if (options.includeContacts) {
      const latestHp = pickField(student, 'No_HP_Siswa', 'noHpSiswa');
      const latestAlamat = pickField(student, 'Alamat_Domisili', 'alamatDomisili');
      if (latestHp && latestHp !== '-' && latestHp !== pickField(row, 'No_WA', 'noWa')) {
        patch.No_WA = latestHp;
        patch.noWa = latestHp;
      }
      if (latestAlamat && latestAlamat !== '-' && latestAlamat !== pickField(row, 'Alamat_Domisili', 'alamatDomisili')) {
        patch.Alamat_Domisili = latestAlamat;
        patch.alamatDomisili = latestAlamat;
      }
    }

    if (options.includeOrtu) {
      const latestOrtu = pickField(student, 'Nama_Ortu_Wali', 'namaOrtuWali');
      const latestNoOrtu = pickField(student, 'No_Ortu_Wali', 'noOrtuWali');
      if (latestOrtu && latestOrtu !== '-' && latestOrtu !== pickField(row, 'Nama_Ortu_Wali', 'namaOrtuWali')) {
        patch.Nama_Ortu_Wali = latestOrtu;
        patch.namaOrtuWali = latestOrtu;
      }
      if (latestNoOrtu && latestNoOrtu !== '-' && latestNoOrtu !== pickField(row, 'No_Ortu_Wali', 'noOrtuWali')) {
        patch.No_Ortu_Wali = latestNoOrtu;
        patch.noOrtuWali = latestNoOrtu;
      }
    }
    return patch;
  };

  // 3. Reconcile FKs + static display names + Student/DUDI snapshots across Pengajuan, Perizinan, & Plotting
  if (
    scope === 'all' ||
    scope === 'siswa' ||
    scope === 'jurusan' ||
    scope === 'guru' ||
    scope === 'dudi' ||
    scope === 'placements' ||
    scope === 'siswa_pkl' ||
    scope === 'pengajuan' ||
    scope === 'perizinan' ||
    scope === 'sertifikat'
  ) {
    if (pengajuanList.length > 0) {
      for (const pq of pengajuanList) {
        const pqId = pickField(pq, 'No_Pengajuan', 'noPengajuan', 'id');
        if (!pqId) continue;

        const patch: Record<string, any> = {};
        if (scope === 'all' || scope === 'siswa' || scope === 'jurusan' || scope === 'pengajuan') {
          Object.assign(
            patch,
            collectStudentCascadePatch(pq, { includeContacts: true, includeOrtu: true })
          );
        }

        if (
          scope === 'all' ||
          scope === 'guru' ||
          scope === 'dudi' ||
          scope === 'pengajuan' ||
          scope === 'placements' ||
          scope === 'siswa_pkl'
        ) {
          const currDudiId = pickField(pq, 'ID_DUDI', 'idDudi');
          const currDudiName = pickField(pq, 'DUDI_Tujuan', 'dudiTujuan');
          const matchedDudi = resolveDudiRecord(currDudiId, currDudiName);
          const nextDudiId = matchedDudi ? pickField(matchedDudi, 'ID', 'id') : currDudiId;
          const nextDudiName = matchedDudi ? pickField(matchedDudi, 'Nama_DUDI', 'namaDudi') : '';

          const dudiGuru = matchedDudi
            ? resolveGuruRecord(
                pickField(matchedDudi, 'ID_Guru_Pendamping', 'idGuruPendamping'),
                pickField(matchedDudi, 'Guru_Pendamping', 'guruPendamping')
              )
            : undefined;
          const currGuruId = pickField(pq, 'ID_Guru_Pendamping', 'idGuruPendamping');
          const currGuruName = pickField(pq, 'Guru_Pendamping', 'guruPendamping');
          const existingGuru = resolveGuruRecord(currGuruId, currGuruName);
          // On DUDI update, Master DUDI's guru takes priority over stale child guru
          const matchedGuru =
            scope === 'dudi' ? dudiGuru || existingGuru : existingGuru || dudiGuru;

          const nextGuruId = matchedGuru ? pickField(matchedGuru, 'ID', 'ID_Guru', 'idGuru', 'id') : '';
          const nextGuruName = matchedGuru
            ? pickField(matchedGuru, 'Nama_Lengkap', 'Nama_Guru', 'namaGuru', 'nama')
            : '';

          if (nextDudiId && nextDudiId !== currDudiId) {
            patch.ID_DUDI = nextDudiId;
            patch.idDudi = nextDudiId;
          }
          if (nextDudiName && nextDudiName !== currDudiName) {
            patch.DUDI_Tujuan = nextDudiName;
            patch.dudiTujuan = nextDudiName;
          }
          if (matchedDudi && (scope === 'dudi' || scope === 'all' || scope === 'pengajuan')) {
            const dAlamat = pickField(matchedDudi, 'Alamat', 'alamat');
            const dBidang = pickField(matchedDudi, 'Bidang_Keahlian', 'bidangKeahlian');
            const dPemimpin = pickField(matchedDudi, 'Nama_Pemimpin', 'namaPemimpin');
            const dPic = pickField(matchedDudi, 'Nama_PIC', 'namaPic');
            const dTelp = pickField(matchedDudi, 'No_Telp_DUDI', 'noTelpDudi', 'Kontak_PIC', 'kontakPic');
            const dHari = pickField(matchedDudi, 'Hari_Kerja', 'hariKerja');
            const dJam = pickField(matchedDudi, 'Jam_Kerja', 'jamKerja');
            const dMaps = pickField(matchedDudi, 'Link_Maps', 'linkMaps');
            if (dAlamat && dAlamat !== '-' && dAlamat !== pickField(pq, 'Alamat_DUDI', 'alamatDudi')) {
              patch.Alamat_DUDI = dAlamat;
              patch.alamatDudi = dAlamat;
            }
            if (dBidang && dBidang !== '-' && dBidang !== pickField(pq, 'Bidang_Pekerjaan', 'bidangPekerjaan')) {
              patch.Bidang_Pekerjaan = dBidang;
              patch.bidangPekerjaan = dBidang;
            }
            if (dPemimpin && dPemimpin !== '-' && dPemimpin !== pickField(pq, 'Nama_Pemimpin', 'namaPemimpin')) {
              patch.Nama_Pemimpin = dPemimpin;
              patch.namaPemimpin = dPemimpin;
            }
            if (dPic && dPic !== '-' && dPic !== pickField(pq, 'Nama_PIC', 'namaPic')) {
              patch.Nama_PIC = dPic;
              patch.namaPic = dPic;
            }
            if (dTelp && dTelp !== '-' && dTelp !== pickField(pq, 'No_Telp_DUDI', 'noTelpDudi')) {
              patch.No_Telp_DUDI = dTelp;
              patch.noTelpDudi = dTelp;
            }
            if (dHari && dHari !== '-' && dHari !== pickField(pq, 'Hari_Kerja', 'hariKerja')) {
              patch.Hari_Kerja = dHari;
              patch.hariKerja = dHari;
            }
            if (dJam && dJam !== '-' && dJam !== pickField(pq, 'Jam_Kerja', 'jamKerja')) {
              patch.Jam_Kerja = dJam;
              patch.jamKerja = dJam;
            }
            if (dMaps && dMaps !== '-' && dMaps !== pickField(pq, 'Link_Maps', 'linkMaps')) {
              patch.Link_Maps = dMaps;
              patch.linkMaps = dMaps;
            }
          }
          if (nextGuruId && nextGuruId !== currGuruId) {
            patch.ID_Guru_Pendamping = nextGuruId;
            patch.idGuruPendamping = nextGuruId;
          }
          if (nextGuruName && nextGuruName !== currGuruName) {
            patch.Guru_Pendamping = nextGuruName;
            patch.guruPendamping = nextGuruName;
          }
        }

        if (Object.keys(patch).length > 0) {
          mergeRowPatch(
            pengajuanPatchMap,
            pqId,
            { No_Pengajuan: pqId, _sheetRowNumber: pq._sheetRowNumber },
            patch
          );
        }
      }
    }

    if (perizinanList.length > 0) {
      for (const iz of perizinanList) {
        const izId = pickField(iz, 'ID_Perizinan', 'noPerizinan', 'id');
        if (!izId) continue;
        const patch: Record<string, any> = {};

        if (scope === 'all' || scope === 'siswa' || scope === 'jurusan' || scope === 'perizinan') {
          Object.assign(
            patch,
            collectStudentCascadePatch(iz, { includeContacts: false, includeOrtu: true })
          );
        }

        const nisDigits = stripNisSymbols(patch.NIS || pickField(iz, 'NIS', 'nis'));
        const plt = nisDigits ? placementByNis.get(nisDigits) : undefined;
        const currDudiId = pickField(iz, 'ID_DUDI', 'idDudi');
        const currDudiName = pickField(iz, 'DUDI_Tujuan', 'dudiTujuan');
        const matchedDudi =
          resolveDudiRecord(currDudiId, currDudiName) ||
          (plt
            ? resolveDudiRecord(
                pickField(plt, 'ID_DUDI', 'idDudi'),
                pickField(plt, 'Nama_DUDI', 'namaDudi', 'DUDI_Tujuan')
              )
            : undefined);

        if (matchedDudi) {
          const nextDudiId = pickField(matchedDudi, 'ID', 'id');
          const nextDudiName = pickField(matchedDudi, 'Nama_DUDI', 'namaDudi');
          const dAlamat = pickField(matchedDudi, 'Alamat', 'alamat');
          if (nextDudiId && nextDudiId !== currDudiId) {
            patch.ID_DUDI = nextDudiId;
            patch.idDudi = nextDudiId;
          }
          if (nextDudiName && nextDudiName !== currDudiName) {
            patch.DUDI_Tujuan = nextDudiName;
            patch.dudiTujuan = nextDudiName;
          }
          if (dAlamat && dAlamat !== '-' && dAlamat !== pickField(iz, 'Alamat_DUDI', 'alamatDudi')) {
            patch.Alamat_DUDI = dAlamat;
            patch.alamatDudi = dAlamat;
          }
        }

        if (Object.keys(patch).length > 0) {
          mergeRowPatch(
            perizinanPatchMap,
            izId,
            { ID_Perizinan: izId, _sheetRowNumber: iz._sheetRowNumber },
            patch
          );
        }
      }
    }

    if (placements.length > 0) {
      for (const p of placements) {
        const pId = pickField(p, 'ID_Penempatan', 'idPenempatan', 'id');
        if (!pId) continue;
        const patch: Record<string, any> = {};

        if (
          scope === 'all' ||
          scope === 'siswa' ||
          scope === 'jurusan' ||
          scope === 'placements' ||
          scope === 'siswa_pkl' ||
          scope === 'sertifikat'
        ) {
          Object.assign(
            patch,
            collectStudentCascadePatch(p, { includeContacts: false, includeOrtu: false })
          );
        }

        if (
          scope === 'all' ||
          scope === 'guru' ||
          scope === 'dudi' ||
          scope === 'placements' ||
          scope === 'siswa_pkl' ||
          scope === 'sertifikat'
        ) {
          const nisDigits = stripNisSymbols(patch.NIS || pickField(p, 'NIS', 'nis'));
          const reqRef = nisDigits ? pengajuanByNis.get(nisDigits) : undefined;
          const currDudiId = pickField(p, 'ID_DUDI', 'idDudi');
          const currDudiName = pickField(p, 'Nama_DUDI', 'namaDudi', 'DUDI_Tujuan');
          const matchedDudi =
            resolveDudiRecord(currDudiId, currDudiName) ||
            (reqRef ? resolveDudiRecord(reqRef.idDudi, reqRef.dudiTujuan) : undefined);
          const nextDudiId = matchedDudi ? pickField(matchedDudi, 'ID', 'id') : currDudiId;
          const nextDudiName = matchedDudi ? pickField(matchedDudi, 'Nama_DUDI', 'namaDudi') : '';

          const isClosedPlacement = CLOSED_STATUSES.has(
            norm(pickField(p, 'Status_Penempatan', 'statusPenempatan'))
          );
          const currGuruId = pickField(p, 'ID_Guru_Pendamping', 'idGuruPendamping');
          const currGuruName = pickField(p, 'Guru_Pendamping', 'guruPendamping');
          const existingGuru = resolveGuruRecord(currGuruId, currGuruName);
          const dudiGuru = matchedDudi
            ? resolveGuruRecord(
                pickField(matchedDudi, 'ID_Guru_Pendamping', 'idGuruPendamping'),
                pickField(matchedDudi, 'Guru_Pendamping', 'guruPendamping')
              )
            : undefined;
          const reqGuru = reqRef ? resolveGuruRecord(reqRef.idGuru, reqRef.guruPendamping) : undefined;

          // Active placements inherit DUDI's newly assigned Guru Pendamping; closed historical rows preserve original Guru
          const matchedGuru =
            scope === 'dudi' && !isClosedPlacement
              ? dudiGuru || existingGuru || reqGuru
              : existingGuru || dudiGuru || reqGuru;

          const nextGuruId = matchedGuru ? pickField(matchedGuru, 'ID', 'ID_Guru', 'idGuru', 'id') : '';
          const nextGuruName = matchedGuru
            ? pickField(matchedGuru, 'Nama_Lengkap', 'Nama_Guru', 'namaGuru', 'nama')
            : '';

          if (nextDudiId && nextDudiId !== currDudiId) {
            patch.ID_DUDI = nextDudiId;
            patch.idDudi = nextDudiId;
            p.ID_DUDI = nextDudiId;
          }
          if (nextDudiName && nextDudiName !== currDudiName) {
            patch.Nama_DUDI = nextDudiName;
            patch.namaDudi = nextDudiName;
          }
          if (nextGuruId && nextGuruId !== currGuruId) {
            patch.ID_Guru_Pendamping = nextGuruId;
            patch.idGuruPendamping = nextGuruId;
            p.ID_Guru_Pendamping = nextGuruId;
          }
          if (nextGuruName && nextGuruName !== currGuruName) {
            patch.Guru_Pendamping = nextGuruName;
            patch.guruPendamping = nextGuruName;
          }
        }

        if (Object.keys(patch).length > 0) {
          mergeRowPatch(
            placementPatchMap,
            pId,
            { ID_Penempatan: pId, _sheetRowNumber: p._sheetRowNumber },
            patch
          );
        }
      }
    }
  }

  // 4. Reconcile Monitoring_5_Tahap FKs + static display names + Student/DUDI snapshots
  if (
    scope === 'all' ||
    scope === 'siswa' ||
    scope === 'guru' ||
    scope === 'dudi' ||
    scope === 'monitoring' ||
    scope === 'siswa_pkl' ||
    scope === 'placements' ||
    scope === 'sertifikat'
  ) {
    for (const m of monitoringList) {
      const mId = pickField(m, 'ID_Monitoring', 'idMonitoring', 'id');
      if (!mId) continue;
      const patch: Record<string, any> = {};

      if (scope === 'all' || scope === 'siswa' || scope === 'monitoring' || scope === 'siswa_pkl' || scope === 'placements') {
        Object.assign(
          patch,
          collectStudentCascadePatch(m, { includeContacts: false, includeOrtu: false })
        );
      }

      const nisDigits = stripNisSymbols(patch.NIS || pickField(m, 'NIS', 'nis'));
      const plt = nisDigits ? placementByNis.get(nisDigits) : undefined;
      const reqRef = nisDigits ? pengajuanByNis.get(nisDigits) : undefined;
      const currPltId = pickField(m, 'ID_Penempatan', 'idPenempatan');
      const pltCanonicalId = plt ? pickField(plt, 'ID_Penempatan', 'idPenempatan', 'id') : '';
      const nextPltId =
        pltCanonicalId && (!currPltId || currPltId.startsWith('PLT-2')) ? pltCanonicalId : currPltId;
      const currNisRaw = pickField(m, 'NIS', 'nis');
      const nextNis = currNisRaw || (plt ? stripNisSymbols(pickField(plt, 'NIS', 'nis')) : '');

      const currDudiId = pickField(m, 'ID_DUDI', 'idDudi');
      const currDudiName = pickField(m, 'DUDI_Tujuan', 'dudiTujuan');
      const matchedDudi =
        resolveDudiRecord(currDudiId, currDudiName) ||
        (plt
          ? resolveDudiRecord(
              pickField(plt, 'ID_DUDI', 'idDudi'),
              pickField(plt, 'Nama_DUDI', 'namaDudi', 'DUDI_Tujuan')
            )
          : undefined) ||
        (reqRef ? resolveDudiRecord(reqRef.idDudi, reqRef.dudiTujuan) : undefined);
      const nextDudiId = matchedDudi ? pickField(matchedDudi, 'ID', 'id') : currDudiId;
      const nextDudiName = matchedDudi ? pickField(matchedDudi, 'Nama_DUDI', 'namaDudi') : '';

      const isClosedPlt =
        plt && CLOSED_STATUSES.has(norm(pickField(plt, 'Status_Penempatan', 'statusPenempatan')));
      const currGuruId = pickField(m, 'ID_Guru_Pendamping', 'idGuruPendamping');
      const currGuruName = pickField(m, 'Guru_Pendamping', 'guruPendamping');
      const existingGuru = resolveGuruRecord(currGuruId, currGuruName);
      const pltGuru = plt
        ? resolveGuruRecord(
            pickField(plt, 'ID_Guru_Pendamping', 'idGuruPendamping'),
            pickField(plt, 'Guru_Pendamping', 'guruPendamping')
          )
        : undefined;
      const dudiGuru = matchedDudi
        ? resolveGuruRecord(
            pickField(matchedDudi, 'ID_Guru_Pendamping', 'idGuruPendamping'),
            pickField(matchedDudi, 'Guru_Pendamping', 'guruPendamping')
          )
        : undefined;
      const reqGuru = reqRef ? resolveGuruRecord(reqRef.idGuru, reqRef.guruPendamping) : undefined;

      const matchedGuru =
        scope === 'dudi' && !isClosedPlt
          ? dudiGuru || pltGuru || existingGuru || reqGuru
          : existingGuru || pltGuru || dudiGuru || reqGuru;
      const nextGuruId = matchedGuru ? pickField(matchedGuru, 'ID', 'ID_Guru', 'idGuru', 'id') : '';
      const nextGuruName = matchedGuru
        ? pickField(matchedGuru, 'Nama_Lengkap', 'Nama_Guru', 'namaGuru', 'nama')
        : '';

      if (nextPltId && nextPltId !== currPltId) {
        patch.ID_Penempatan = nextPltId;
        patch.idPenempatan = nextPltId;
      }
      if (nextNis && !currNisRaw) {
        patch.NIS = nextNis;
        patch.nis = nextNis;
      }
      if (nextDudiId && nextDudiId !== currDudiId) {
        patch.ID_DUDI = nextDudiId;
        patch.idDudi = nextDudiId;
      }
      if (nextDudiName && nextDudiName !== currDudiName) {
        patch.DUDI_Tujuan = nextDudiName;
        patch.dudiTujuan = nextDudiName;
      }
      if (matchedDudi) {
        const dAlamat = pickField(matchedDudi, 'Alamat', 'alamat');
        if (dAlamat && dAlamat !== '-' && dAlamat !== pickField(m, 'Alamat_DUDI', 'alamatDudi')) {
          patch.Alamat_DUDI = dAlamat;
          patch.alamatDudi = dAlamat;
        }
      }
      if (nextGuruId && nextGuruId !== currGuruId) {
        patch.ID_Guru_Pendamping = nextGuruId;
        patch.idGuruPendamping = nextGuruId;
      }
      if (nextGuruName && nextGuruName !== currGuruName) {
        patch.Guru_Pendamping = nextGuruName;
        patch.guruPendamping = nextGuruName;
      }

      if (Object.keys(patch).length > 0) {
        mergeRowPatch(
          monitoringPatchMap,
          mId,
          { ID_Monitoring: mId, _sheetRowNumber: m._sheetRowNumber },
          patch
        );
      }
    }
  }

  // 5. Reconcile ID_DUDI & ID_Guru_Pendamping on Log_Penerbitan_Surat
  if (scope === 'all' || scope === 'guru' || scope === 'dudi') {
    for (const ls of logSuratList) {
      const lsId = pickField(ls, 'ID_Terbit', 'idTerbit', 'id');
      if (!lsId) continue;
      const currDudiId = pickField(ls, 'ID_DUDI', 'idDudi');
      const currDudiName = pickField(ls, 'Nama_DUDI', 'namaDudi');
      const matchedDudi = resolveDudiRecord(currDudiId, currDudiName);
      const nextDudiId = matchedDudi ? pickField(matchedDudi, 'ID', 'id') : currDudiId;
      const nextDudiName = matchedDudi ? pickField(matchedDudi, 'Nama_DUDI', 'namaDudi') : '';

      const currGuruId = pickField(ls, 'ID_Guru_Pendamping', 'idGuruPendamping');
      const currGuruName = pickField(ls, 'Guru_Pendamping', 'guruPendamping');
      const existingGuru = resolveGuruRecord(currGuruId, currGuruName);
      const dudiGuru = matchedDudi
        ? resolveGuruRecord(
            pickField(matchedDudi, 'ID_Guru_Pendamping', 'idGuruPendamping'),
            pickField(matchedDudi, 'Guru_Pendamping', 'guruPendamping')
          )
        : undefined;
      const matchedGuru = scope === 'dudi' ? dudiGuru || existingGuru : existingGuru || dudiGuru;
      const nextGuruId = matchedGuru ? pickField(matchedGuru, 'ID', 'ID_Guru', 'idGuru', 'id') : '';
      const nextGuruName = matchedGuru
        ? pickField(matchedGuru, 'Nama_Lengkap', 'Nama_Guru', 'namaGuru', 'nama')
        : '';

      const patch: Record<string, any> = {};
      if (nextDudiId && nextDudiId !== currDudiId) {
        patch.ID_DUDI = nextDudiId;
        patch.idDudi = nextDudiId;
      }
      if (nextDudiName && nextDudiName !== currDudiName) {
        patch.Nama_DUDI = nextDudiName;
        patch.namaDudi = nextDudiName;
      }
      if (nextGuruId && nextGuruId !== currGuruId) {
        patch.ID_Guru_Pendamping = nextGuruId;
        patch.idGuruPendamping = nextGuruId;
      }
      if (nextGuruName && nextGuruName !== currGuruName) {
        patch.Guru_Pendamping = nextGuruName;
        patch.guruPendamping = nextGuruName;
      }
      if (Object.keys(patch).length > 0) {
        mergeRowPatch(
          logSuratPatchMap,
          lsId,
          { ID_Terbit: lsId, _sheetRowNumber: ls._sheetRowNumber },
          patch
        );
      }
    }
  }

  const jurusanUpdates = Array.from(jurusanPatchMap.values());
  const dudiUpdates = Array.from(dudiPatchMap.values());
  const kelasUpdates = Array.from(kelasPatchMap.values());
  const siswaUpdates = Array.from(siswaPatchMap.values());
  const pengajuanUpdates = Array.from(pengajuanPatchMap.values());
  const perizinanUpdates = Array.from(perizinanPatchMap.values());
  const placementUpdates = Array.from(placementPatchMap.values());
  const monitoringUpdates = Array.from(monitoringPatchMap.values());
  const logSuratUpdates = Array.from(logSuratPatchMap.values());

  // Flush batched BULK_UPDATE per mutated sheet (in parallel for speed)
  const [
    flushedJurusan,
    flushedDudi,
    flushedKelas,
    flushedSiswa,
    flushedPengajuan,
    flushedPerizinan,
    flushedPlacements,
    flushedMonitoring,
    flushedLogSurat,
  ] = await Promise.all([
    flushBulkUpdates('Master_Jurusan', jurusanUpdates),
    flushBulkUpdates('Master_DUDI', dudiUpdates),
    flushBulkUpdates('Master_Kelas_Walas', kelasUpdates),
    flushBulkUpdates('Master_Siswa_XI', siswaUpdates),
    flushBulkUpdates('Data_Pengajuan_PKL', pengajuanUpdates),
    flushBulkUpdates('Data_Perizinan_PKL', perizinanUpdates),
    flushBulkUpdates('data_plotting', placementUpdates),
    flushBulkUpdates('Monitoring_5_Tahap', monitoringUpdates),
    flushBulkUpdates('Log_Penerbitan_Surat', logSuratUpdates),
  ]);

  const updatedTablesSet = new Set<string>();
  if (flushedJurusan > 0) updatedTablesSet.add('Master_Jurusan');
  if (flushedDudi > 0) updatedTablesSet.add('Master_DUDI');
  if (flushedKelas > 0) updatedTablesSet.add('Master_Kelas_Walas');
  if (flushedSiswa > 0) updatedTablesSet.add('Master_Siswa_XI');
  if (flushedPengajuan > 0) updatedTablesSet.add('Data_Pengajuan_PKL');
  if (flushedPerizinan > 0) updatedTablesSet.add('Data_Perizinan_PKL');
  if (flushedPlacements > 0) updatedTablesSet.add('data_plotting');
  if (flushedMonitoring > 0) updatedTablesSet.add('Monitoring_5_Tahap');
  if (flushedLogSurat > 0) updatedTablesSet.add('Log_Penerbitan_Surat');

  const updatedDudi = flushedDudi;
  const updatedKelas = flushedKelas;
  const updatedJurusan = flushedJurusan + flushedSiswa;
  const updatedPlacements = flushedPlacements;
  let updatedGuru = 0;
  if (scope === 'guru') {
    updatedGuru =
      flushedJurusan +
      flushedDudi +
      flushedPengajuan +
      flushedPlacements +
      flushedMonitoring +
      flushedLogSurat;
  }

  let formulasApplied = false;
  if (scope === 'all') {
    const migRes = await callGasCustomAction('MIGRATE_RELATIONAL_FORMULAS').catch(() => null);
    formulasApplied = Boolean(migRes?.data?.status === 'success' || migRes?.data?.success === true);
    await invalidateServerCaches();
  } else if (updatedTablesSet.size > 0) {
    await Promise.all(
      Array.from(updatedTablesSet).map((tbl) => invalidateServerCaches(tbl))
    );
  }

  return {
    updatedPlacements,
    updatedDudi,
    updatedGuru,
    updatedJurusan,
    updatedKelas,
    updatedTables: Array.from(updatedTablesSet),
    formulasApplied,
  };
}
