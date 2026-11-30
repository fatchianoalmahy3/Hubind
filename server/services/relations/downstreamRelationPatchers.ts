import { stripNisSymbols } from '../../../src/core/utils/nisHelpers';
import { pickField } from '../../../src/core/utils/rowFieldHelpers';
import {
  CLOSED_STATUSES,
  type RelationLookupContext,
  alnumRel,
  mergeRowPatch,
  normRel,
  rowHasCol,
} from './relationLookupMaps';

const PENGAJUAN_DUDI_SNAPSHOT_MAP: Array<{
  sheetKey: string;
  camelKey: string;
  dudiFields: string[];
}> = [
  { sheetKey: 'Alamat_DUDI', camelKey: 'alamatDudi', dudiFields: ['Alamat', 'alamat'] },
  {
    sheetKey: 'Bidang_Pekerjaan',
    camelKey: 'bidangPekerjaan',
    dudiFields: ['Bidang_Keahlian', 'bidangKeahlian'],
  },
  { sheetKey: 'Nama_Pemimpin', camelKey: 'namaPemimpin', dudiFields: ['Nama_Pemimpin', 'namaPemimpin'] },
  { sheetKey: 'Nama_PIC', camelKey: 'namaPic', dudiFields: ['Nama_PIC', 'namaPic'] },
  {
    sheetKey: 'No_Telp_DUDI',
    camelKey: 'noTelpDudi',
    dudiFields: ['No_Telp_DUDI', 'noTelpDudi', 'Kontak_PIC', 'kontakPic'],
  },
  { sheetKey: 'Hari_Kerja', camelKey: 'hariKerja', dudiFields: ['Hari_Kerja', 'hariKerja'] },
  { sheetKey: 'Jam_Kerja', camelKey: 'jamKerja', dudiFields: ['Jam_Kerja', 'jamKerja'] },
  { sheetKey: 'Link_Maps', camelKey: 'linkMaps', dudiFields: ['Link_Maps', 'linkMaps'] },
];

export function collectDudiAndJurusanPatches(
  scope: string,
  dudiList: any[],
  jurusanList: any[],
  ctx: RelationLookupContext,
  dudiPatchMap: Map<string, Record<string, any>>,
  jurusanPatchMap: Map<string, Record<string, any>>
): void {
  if (scope === 'all' || scope === 'guru' || scope === 'dudi') {
    for (const d of dudiList) {
      const dId = pickField(d, 'ID', 'ID_DUDI', 'idDudi', 'id');
      if (!dId) continue;
      const dGuruId = pickField(d, 'ID_Guru_Pendamping', 'idGuruPendamping');
      const dGuruName = pickField(d, 'Guru_Pendamping', 'guruPendamping');
      const matchedGuru = ctx.resolveGuruRecord(dGuruId, dGuruName);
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
      const matchedGuru = ctx.resolveGuruRecord(jKakomliId, jKakomliName);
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
}

export function collectKelasAndSiswaPatches(
  scope: string,
  kelasList: any[],
  siswaList: any[],
  ctx: RelationLookupContext,
  kelasPatchMap: Map<string, Record<string, any>>,
  siswaPatchMap: Map<string, Record<string, any>>
): void {
  if (scope !== 'all' && scope !== 'kelas' && scope !== 'siswa' && scope !== 'jurusan') {
    return;
  }

  for (const k of kelasList) {
    const kId = pickField(k, 'ID', 'ID_Kelas', 'idKelas', 'id');
    if (!kId) continue;
    const currCode = pickField(k, 'ID_Jurusan', 'idJurusan');
    const currJurName = pickField(k, 'Jurusan', 'jurusan');
    const rawHintJur = currCode || currJurName || pickField(k, 'Nama_Kelas', 'namaKelas');

    let canonicalCode = ctx.resolveCanonicalJurusanCode(rawHintJur);
    if (
      scope === 'jurusan' &&
      ctx.hintedNextCode &&
      ((ctx.hintedPrevCode && normRel(currCode) === normRel(ctx.hintedPrevCode)) ||
        (ctx.hintedPrevNorm && normRel(currJurName) === ctx.hintedPrevNorm))
    ) {
      canonicalCode = ctx.hintedNextCode.toUpperCase();
    }
    const canonicalName = ctx.resolveCanonicalJurusanName(canonicalCode || currJurName);
    const patch: Record<string, any> = {};
    if (canonicalCode && canonicalCode !== currCode) {
      patch.ID_Jurusan = canonicalCode;
      patch.idJurusan = canonicalCode;
      k.ID_Jurusan = canonicalCode;
    }
    if (
      canonicalName &&
      canonicalName !== currJurName &&
      !(currJurName && normRel(currJurName) === normRel(canonicalCode))
    ) {
      patch.Jurusan = canonicalName;
      patch.jurusan = canonicalName;
      k.Jurusan = canonicalName;
    }
    if (Object.keys(patch).length > 0) {
      mergeRowPatch(kelasPatchMap, kId, { ID: kId, _sheetRowNumber: k._sheetRowNumber }, patch);
    }
  }

  const siswaHasJurusanCol = siswaList.some(
    (row) => row && typeof row === 'object' && ('Jurusan' in row || 'jurusan' in row)
  );

  for (const s of siswaList) {
    const sId = pickField(s, 'ID', 'id', 'NIS', 'nis');
    if (!sId) continue;
    const nisDigits = stripNisSymbols(pickField(s, 'NIS', 'nis'));
    const currKelas = pickField(s, 'Kelas', 'kelas');
    const currJur = pickField(s, 'ID_Jurusan', 'idJurusan', 'jurusan');
    const currJurName = siswaHasJurusanCol ? pickField(s, 'Jurusan', 'jurusan') : '';
    const currStatus = pickField(s, 'Status_PKL', 'statusPKL');

    const patch: Record<string, any> = {};

    let effectiveKelas = currKelas;
    if (
      scope === 'kelas' &&
      ctx.hintedNextName &&
      ctx.hintedPrevNorm &&
      (normRel(currKelas) === ctx.hintedPrevNorm ||
        (ctx.hintedPrevAlnum && alnumRel(currKelas) === ctx.hintedPrevAlnum)) &&
      currKelas !== ctx.hintedNextName
    ) {
      effectiveKelas = ctx.hintedNextName;
      patch.Kelas = ctx.hintedNextName;
      patch.kelas = ctx.hintedNextName;
      s.Kelas = ctx.hintedNextName;
      s.kelas = ctx.hintedNextName;
    }

    let canonicalJur = ctx.resolveCanonicalJurusanCode(currJur);
    if (scope === 'kelas') {
      const matchedKelas =
        ctx.kelasByName.get(normRel(effectiveKelas)) || ctx.kelasByAlnum.get(alnumRel(effectiveKelas));
      const kelasJur = matchedKelas
        ? pickField(matchedKelas, 'ID_Jurusan', 'idJurusan', 'Jurusan', 'jurusan')
        : '';
      const kelasJurCode = ctx.resolveCanonicalJurusanCode(kelasJur);
      if (kelasJurCode) canonicalJur = kelasJurCode;
    } else if (
      scope === 'jurusan' &&
      ctx.hintedNextCode &&
      ((ctx.hintedPrevCode && normRel(currJur) === normRel(ctx.hintedPrevCode)) ||
        (ctx.hintedPrevNorm && normRel(currJurName) === ctx.hintedPrevNorm))
    ) {
      canonicalJur = ctx.hintedNextCode.toUpperCase();
    }

    const canonicalJurName = siswaHasJurusanCol
      ? ctx.resolveCanonicalJurusanName(canonicalJur || currJurName)
      : '';
    if (canonicalJur && canonicalJur !== currJur) {
      patch.ID_Jurusan = canonicalJur;
      patch.idJurusan = canonicalJur;
      s.ID_Jurusan = canonicalJur;
    }
    if (siswaHasJurusanCol && canonicalJurName && canonicalJurName !== currJurName) {
      patch.Jurusan = canonicalJurName;
      patch.jurusan = canonicalJurName;
      s.Jurusan = canonicalJurName;
    }

    let nextStatus = currStatus;
    if (nisDigits) {
      if (
        ctx.activePlacementNis.has(nisDigits) &&
        ['belum daftar', 'diajukan', 'diterima dudi', 'menunggu acc', 'aktif pkl', ''].includes(
          normRel(currStatus)
        )
      ) {
        nextStatus = 'Sedang PKL';
      } else if (
        !ctx.activePlacementNis.has(nisDigits) &&
        ctx.completedPlacementNis.has(nisDigits) &&
        normRel(currStatus) !== 'selesai pkl'
      ) {
        nextStatus = 'Selesai PKL';
      } else if (
        !ctx.activePlacementNis.has(nisDigits) &&
        ctx.pengajuanByNis.has(nisDigits) &&
        ['', 'belum daftar'].includes(normRel(currStatus))
      ) {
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

export function collectPengajuanPatches(
  scope: string,
  pengajuanList: any[],
  ctx: RelationLookupContext,
  pengajuanPatchMap: Map<string, Record<string, any>>
): void {
  if (pengajuanList.length === 0) return;

  for (const pq of pengajuanList) {
    const pqId = pickField(pq, 'No_Pengajuan', 'noPengajuan', 'id');
    if (!pqId) continue;

    const patch: Record<string, any> = {};
    if (scope === 'all' || scope === 'siswa' || scope === 'jurusan' || scope === 'pengajuan') {
      Object.assign(
        patch,
        ctx.collectStudentCascadePatch(pq, { includeContacts: true, includeOrtu: true })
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
      const matchedDudi = ctx.resolveDudiRecord(currDudiId, currDudiName);
      const nextDudiId = matchedDudi ? pickField(matchedDudi, 'ID', 'id') : currDudiId;
      const nextDudiName = matchedDudi ? pickField(matchedDudi, 'Nama_DUDI', 'namaDudi') : '';

      const dudiGuru = matchedDudi
        ? ctx.resolveGuruRecord(
            pickField(matchedDudi, 'ID_Guru_Pendamping', 'idGuruPendamping'),
            pickField(matchedDudi, 'Guru_Pendamping', 'guruPendamping')
          )
        : undefined;
      const currGuruId = pickField(pq, 'ID_Guru_Pendamping', 'idGuruPendamping');
      const currGuruName = pickField(pq, 'Guru_Pendamping', 'guruPendamping');
      const existingGuru = ctx.resolveGuruRecord(currGuruId, currGuruName);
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
        for (const mapping of PENGAJUAN_DUDI_SNAPSHOT_MAP) {
          const dVal = pickField(matchedDudi, ...mapping.dudiFields);
          if (
            dVal &&
            dVal !== '-' &&
            rowHasCol(pq, mapping.sheetKey, mapping.camelKey) &&
            dVal !== pickField(pq, mapping.sheetKey, mapping.camelKey)
          ) {
            patch[mapping.sheetKey] = dVal;
            patch[mapping.camelKey] = dVal;
          }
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

export function collectPerizinanPatches(
  scope: string,
  perizinanList: any[],
  ctx: RelationLookupContext,
  perizinanPatchMap: Map<string, Record<string, any>>
): void {
  if (perizinanList.length === 0) return;

  for (const iz of perizinanList) {
    const izId = pickField(iz, 'ID_Perizinan', 'noPerizinan', 'id');
    if (!izId) continue;
    const patch: Record<string, any> = {};

    if (scope === 'all' || scope === 'siswa' || scope === 'jurusan' || scope === 'perizinan') {
      Object.assign(
        patch,
        ctx.collectStudentCascadePatch(iz, { includeContacts: false, includeOrtu: true })
      );
    }

    const nisDigits = stripNisSymbols(patch.NIS || pickField(iz, 'NIS', 'nis'));
    const plt = nisDigits ? ctx.placementByNis.get(nisDigits) : undefined;
    const currDudiId = pickField(iz, 'ID_DUDI', 'idDudi');
    const currDudiName = pickField(iz, 'DUDI_Tujuan', 'dudiTujuan');
    const matchedDudi =
      ctx.resolveDudiRecord(currDudiId, currDudiName) ||
      (plt
        ? ctx.resolveDudiRecord(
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
      if (
        dAlamat &&
        dAlamat !== '-' &&
        rowHasCol(iz, 'Alamat_DUDI', 'alamatDudi') &&
        dAlamat !== pickField(iz, 'Alamat_DUDI', 'alamatDudi')
      ) {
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

export function collectPlacementPatches(
  scope: string,
  placements: any[],
  ctx: RelationLookupContext,
  placementPatchMap: Map<string, Record<string, any>>
): void {
  if (placements.length === 0) return;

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
        ctx.collectStudentCascadePatch(p, { includeContacts: false, includeOrtu: false })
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
      const reqRef = nisDigits ? ctx.pengajuanByNis.get(nisDigits) : undefined;
      const currDudiId = pickField(p, 'ID_DUDI', 'idDudi');
      const currDudiName = pickField(p, 'Nama_DUDI', 'namaDudi', 'DUDI_Tujuan');
      const matchedDudi =
        ctx.resolveDudiRecord(currDudiId, currDudiName) ||
        (reqRef ? ctx.resolveDudiRecord(reqRef.idDudi, reqRef.dudiTujuan) : undefined);
      const nextDudiId = matchedDudi ? pickField(matchedDudi, 'ID', 'id') : currDudiId;
      const nextDudiName = matchedDudi ? pickField(matchedDudi, 'Nama_DUDI', 'namaDudi') : '';

      const isClosedPlacement = CLOSED_STATUSES.has(
        normRel(pickField(p, 'Status_Penempatan', 'statusPenempatan'))
      );
      const currGuruId = pickField(p, 'ID_Guru_Pendamping', 'idGuruPendamping');
      const currGuruName = pickField(p, 'Guru_Pendamping', 'guruPendamping');
      const existingGuru = ctx.resolveGuruRecord(currGuruId, currGuruName);
      const dudiGuru = matchedDudi
        ? ctx.resolveGuruRecord(
            pickField(matchedDudi, 'ID_Guru_Pendamping', 'idGuruPendamping'),
            pickField(matchedDudi, 'Guru_Pendamping', 'guruPendamping')
          )
        : undefined;
      const reqGuru = reqRef ? ctx.resolveGuruRecord(reqRef.idGuru, reqRef.guruPendamping) : undefined;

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

export function collectMonitoringPatches(
  scope: string,
  monitoringList: any[],
  ctx: RelationLookupContext,
  monitoringPatchMap: Map<string, Record<string, any>>
): void {
  if (
    scope !== 'all' &&
    scope !== 'siswa' &&
    scope !== 'guru' &&
    scope !== 'dudi' &&
    scope !== 'monitoring' &&
    scope !== 'siswa_pkl' &&
    scope !== 'placements' &&
    scope !== 'sertifikat'
  ) {
    return;
  }

  for (const m of monitoringList) {
    const mId = pickField(m, 'ID_Monitoring', 'idMonitoring', 'id');
    if (!mId) continue;
    const patch: Record<string, any> = {};

    if (
      scope === 'all' ||
      scope === 'siswa' ||
      scope === 'monitoring' ||
      scope === 'siswa_pkl' ||
      scope === 'placements'
    ) {
      Object.assign(
        patch,
        ctx.collectStudentCascadePatch(m, { includeContacts: false, includeOrtu: false })
      );
    }

    const nisDigits = stripNisSymbols(patch.NIS || pickField(m, 'NIS', 'nis'));
    const plt = nisDigits ? ctx.placementByNis.get(nisDigits) : undefined;
    const reqRef = nisDigits ? ctx.pengajuanByNis.get(nisDigits) : undefined;
    const currPltId = pickField(m, 'ID_Penempatan', 'idPenempatan');
    const pltCanonicalId = plt ? pickField(plt, 'ID_Penempatan', 'idPenempatan', 'id') : '';
    const nextPltId =
      pltCanonicalId &&
      (!currPltId || currPltId.startsWith('PLT-2') || currPltId === mId || currPltId.startsWith('MON-'))
        ? pltCanonicalId
        : currPltId;
    const currNisRaw = pickField(m, 'NIS', 'nis');
    const nextNis = currNisRaw || (plt ? stripNisSymbols(pickField(plt, 'NIS', 'nis')) : '');

    const currDudiId = pickField(m, 'ID_DUDI', 'idDudi');
    const currDudiName = pickField(m, 'DUDI_Tujuan', 'dudiTujuan');
    const matchedDudi =
      ctx.resolveDudiRecord(currDudiId, currDudiName) ||
      (plt
        ? ctx.resolveDudiRecord(
            pickField(plt, 'ID_DUDI', 'idDudi'),
            pickField(plt, 'Nama_DUDI', 'namaDudi', 'DUDI_Tujuan')
          )
        : undefined) ||
      (reqRef ? ctx.resolveDudiRecord(reqRef.idDudi, reqRef.dudiTujuan) : undefined);
    const nextDudiId = matchedDudi ? pickField(matchedDudi, 'ID', 'id') : currDudiId;
    const nextDudiName = matchedDudi ? pickField(matchedDudi, 'Nama_DUDI', 'namaDudi') : '';

    const isClosedPlt =
      plt && CLOSED_STATUSES.has(normRel(pickField(plt, 'Status_Penempatan', 'statusPenempatan')));
    const currGuruId = pickField(m, 'ID_Guru_Pendamping', 'idGuruPendamping');
    const currGuruName = pickField(m, 'Guru_Pendamping', 'guruPendamping');
    const existingGuru = ctx.resolveGuruRecord(currGuruId, currGuruName);
    const pltGuru = plt
      ? ctx.resolveGuruRecord(
          pickField(plt, 'ID_Guru_Pendamping', 'idGuruPendamping'),
          pickField(plt, 'Guru_Pendamping', 'guruPendamping')
        )
      : undefined;
    const dudiGuru = matchedDudi
      ? ctx.resolveGuruRecord(
          pickField(matchedDudi, 'ID_Guru_Pendamping', 'idGuruPendamping'),
          pickField(matchedDudi, 'Guru_Pendamping', 'guruPendamping')
        )
      : undefined;
    const reqGuru = reqRef ? ctx.resolveGuruRecord(reqRef.idGuru, reqRef.guruPendamping) : undefined;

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
    if (matchedDudi && rowHasCol(m, 'Alamat_DUDI', 'alamatDudi')) {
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

export function collectLogSuratPatches(
  scope: string,
  logSuratList: any[],
  ctx: RelationLookupContext,
  logSuratPatchMap: Map<string, Record<string, any>>
): void {
  if (scope !== 'all' && scope !== 'guru' && scope !== 'dudi') {
    return;
  }

  for (const ls of logSuratList) {
    const lsId = pickField(ls, 'ID_Terbit', 'idTerbit', 'id');
    if (!lsId) continue;
    const currDudiId = pickField(ls, 'ID_DUDI', 'idDudi');
    const currDudiName = pickField(ls, 'Nama_DUDI', 'namaDudi');
    const embeddedDudiMatch = lsId.match(/^TRB-(dudi_[^-]+)-/i);
    const matchedDudi =
      ctx.resolveDudiRecord(currDudiId, currDudiName) ||
      (embeddedDudiMatch ? ctx.dudiById.get(embeddedDudiMatch[1]) : undefined);
    const nextDudiId = matchedDudi ? pickField(matchedDudi, 'ID', 'id') : currDudiId;
    const nextDudiName = matchedDudi ? pickField(matchedDudi, 'Nama_DUDI', 'namaDudi') : '';

    const currGuruId = pickField(ls, 'ID_Guru_Pendamping', 'idGuruPendamping');
    const currGuruName = pickField(ls, 'Guru_Pendamping', 'guruPendamping');
    const existingGuru = ctx.resolveGuruRecord(currGuruId, currGuruName);
    const dudiGuru = matchedDudi
      ? ctx.resolveGuruRecord(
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
