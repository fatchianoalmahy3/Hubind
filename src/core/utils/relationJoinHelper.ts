import { generateJurusanCode, resolveJurusanDisplayName } from './autoIdHelpers';
import { formatPerizinanDateRange } from './dateHelpers';
import { calculateEqualWeightedAverage, getPredikatFromScore } from './monitoringHelpers';
import { stripNisSymbols } from './nisHelpers';
import { normalizeRelationText } from './relationHelpers';

export interface RelationSnapshotMaps {
  siswaRows?: Array<Record<string, any>>;
  kelasRows?: Array<Record<string, any>>;
  jurusanRows?: Array<Record<string, any>>;
  dudiRows?: Array<Record<string, any>>;
  guruRows?: Array<Record<string, any>>;
  pengajuanRows?: Array<Record<string, any>>;
  placementRows?: Array<Record<string, any>>;
}

function normalizeAlnumKey(val: unknown): string {
  return String(val ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]/g, '');
}

function isClosedPlacementStatus(statusRaw: unknown): boolean {
  const status = normalizeRelationText(statusRaw);
  return (
    status === 'pindah dudi' ||
    status === 'dibatalkan' ||
    status === 'batal' ||
    status === 'selesai pkl' ||
    status === 'dikeluarkan'
  );
}

function isCancelledPlacementStatus(statusRaw: unknown): boolean {
  const status = normalizeRelationText(statusRaw);
  return status === 'pindah dudi' || status === 'dibatalkan' || status === 'batal';
}

function findStudent(
  siswaRows: Array<Record<string, any>> | undefined,
  nis: unknown
): Record<string, any> | undefined {
  if (!Array.isArray(siswaRows) || siswaRows.length === 0) return undefined;
  const targetDigits = stripNisSymbols(nis);
  const targetRaw = normalizeRelationText(nis);
  if (!targetDigits && !targetRaw) return undefined;
  return siswaRows.find((s) => {
    const sDigits = stripNisSymbols(s.nis ?? s.NIS);
    const sRaw = normalizeRelationText(s.nis ?? s.NIS);
    return (targetDigits && sDigits === targetDigits) || (targetRaw && sRaw === targetRaw);
  });
}

function findDudi(
  dudiRows: Array<Record<string, any>> | undefined,
  idDudi: unknown,
  namaDudi?: unknown
): Record<string, any> | undefined {
  if (!Array.isArray(dudiRows) || dudiRows.length === 0) return undefined;
  const cleanId = String(idDudi ?? '').trim();
  if (cleanId) {
    const byId = dudiRows.find((d) => String(d.id ?? d.ID ?? '').trim() === cleanId);
    if (byId) return byId;
  }
  const cleanName = normalizeRelationText(namaDudi);
  if (cleanName) {
    return dudiRows.find((d) => normalizeRelationText(d.namaDudi ?? d.Nama_DUDI) === cleanName);
  }
  return undefined;
}

function findGuru(
  guruRows: Array<Record<string, any>> | undefined,
  idGuru: unknown,
  namaGuru?: unknown
): Record<string, any> | undefined {
  if (!Array.isArray(guruRows) || guruRows.length === 0) return undefined;
  const cleanId = String(idGuru ?? '').trim();
  if (cleanId) {
    const byId = guruRows.find((g) => String(g.id ?? g.ID ?? '').trim() === cleanId);
    if (byId) return byId;
  }
  const cleanName = normalizeRelationText(namaGuru);
  if (cleanName) {
    return guruRows.find((g) => normalizeRelationText(g.nama ?? g.Nama_Lengkap) === cleanName);
  }
  return undefined;
}

function resolveJurusanName(
  jurusanRows: Array<Record<string, any>> | undefined,
  rawIdOrName: unknown
): string {
  const str = String(rawIdOrName ?? '').trim();
  if (!str) return '';
  if (Array.isArray(jurusanRows) && jurusanRows.length > 0) {
    const normStr = normalizeRelationText(str);
    const codeStr = generateJurusanCode(str).toLowerCase();
    const matched = jurusanRows.find((j) => {
      const kode = normalizeRelationText(j.kode ?? j.Kode);
      const nama = normalizeRelationText(j.nama ?? j.Nama_Jurusan);
      return kode === normStr || nama === normStr || (codeStr && kode === codeStr);
    });
    if (matched) {
      return String(matched.nama ?? matched.Nama_Jurusan ?? resolveJurusanDisplayName(str)).trim();
    }
  }
  return resolveJurusanDisplayName(str);
}

interface BuiltRelationIndexes {
  siswaByDigits: Map<string, Record<string, any>>;
  siswaByRaw: Map<string, Record<string, any>>;
  dudiById: Map<string, Record<string, any>>;
  dudiByNormName: Map<string, Record<string, any>>;
  guruById: Map<string, Record<string, any>>;
  guruByNormName: Map<string, Record<string, any>>;
  jurusanNameByKey: Map<string, string>;
  placementById: Map<string, Record<string, any>>;
  placementByNis: Map<string, Record<string, any>>;
  hasSiswaSnapshot: boolean;
  hasPlacementSnapshot: boolean;
  kelasCountByNorm: Map<string, number>;
  kelasCountByAlnum: Map<string, number>;
  jurusanTotalByCode: Map<string, number>;
  jurusanRegisteredByCode: Map<string, number>;
  dudiActiveCountById: Map<string, number>;
  dudiActiveCountByName: Map<string, number>;
  guruActiveCountById: Map<string, number>;
  guruActiveCountByName: Map<string, number>;
}

function buildRelationIndexes(maps: RelationSnapshotMaps): BuiltRelationIndexes {
  const siswaByDigits = new Map<string, Record<string, any>>();
  const siswaByRaw = new Map<string, Record<string, any>>();
  const kelasCountByNorm = new Map<string, number>();
  const kelasCountByAlnum = new Map<string, number>();
  const jurusanTotalByCode = new Map<string, number>();
  const jurusanRegisteredByCode = new Map<string, number>();

  const hasSiswaSnapshot = Array.isArray(maps.siswaRows);
  const hasPlacementSnapshot = Array.isArray(maps.placementRows);

  const jurusanCodeLookup = new Map<string, string>();
  const jurusanNameByKey = new Map<string, string>();
  if (Array.isArray(maps.jurusanRows)) {
    for (const j of maps.jurusanRows) {
      const rawKode = String(j.kode ?? j.Kode ?? '').trim();
      const rawName = String(j.nama ?? j.Nama_Jurusan ?? '').trim();
      const kodeNorm = normalizeRelationText(rawKode);
      const namaNorm = normalizeRelationText(rawName);
      const resolvedName = rawName || resolveJurusanDisplayName(rawKode);
      const canonicalCode = (generateJurusanCode(rawKode || rawName) || rawKode).toLowerCase();
      if (kodeNorm && !jurusanNameByKey.has(kodeNorm)) jurusanNameByKey.set(kodeNorm, resolvedName);
      if (namaNorm && !jurusanNameByKey.has(namaNorm)) jurusanNameByKey.set(namaNorm, resolvedName);
      if (kodeNorm && canonicalCode) jurusanCodeLookup.set(kodeNorm, canonicalCode);
      if (namaNorm && canonicalCode) jurusanCodeLookup.set(namaNorm, canonicalCode);
    }
  }

  const resolveJurusanCodeKey = (raw: unknown): string => {
    const str = String(raw ?? '').trim();
    if (!str) return '';
    const norm = normalizeRelationText(str);
    const code = generateJurusanCode(str).toLowerCase();
    return jurusanCodeLookup.get(norm) || (code ? jurusanCodeLookup.get(code) || code : '');
  };

  // Track active/non-rejected NIS from pengajuan & placements for accurate Jurusan Total_Terdaftar
  const registeredNisDigits = new Set<string>();
  if (Array.isArray(maps.pengajuanRows)) {
    for (const pg of maps.pengajuanRows) {
      const stHubin = normalizeRelationText(pg.statusHubin ?? pg.Status_Hubin);
      const stKakomli = normalizeRelationText(pg.statusKakomli ?? pg.Status_Kakomli);
      if (stHubin.includes('ditolak') || stKakomli.includes('ditolak')) continue;
      const d = stripNisSymbols(pg.nis ?? pg.NIS);
      if (d) registeredNisDigits.add(d);
    }
  }
  if (Array.isArray(maps.placementRows)) {
    for (const pl of maps.placementRows) {
      if (isCancelledPlacementStatus(pl.statusPenempatan ?? pl.Status_Penempatan)) continue;
      const d = stripNisSymbols(pl.nis ?? pl.NIS);
      if (d) registeredNisDigits.add(d);
    }
  }

  if (Array.isArray(maps.siswaRows)) {
    for (const s of maps.siswaRows) {
      const nisVal = s.nis ?? s.NIS;
      const d = stripNisSymbols(nisVal);
      const r = normalizeRelationText(nisVal);
      if (d && !siswaByDigits.has(d)) siswaByDigits.set(d, s);
      if (r && !siswaByRaw.has(r)) siswaByRaw.set(r, s);

      const kelasVal = s.kelas ?? s.Kelas;
      const kNorm = normalizeRelationText(kelasVal);
      const kAlnum = normalizeAlnumKey(kelasVal);
      if (kNorm) kelasCountByNorm.set(kNorm, (kelasCountByNorm.get(kNorm) || 0) + 1);
      if (kAlnum) kelasCountByAlnum.set(kAlnum, (kelasCountByAlnum.get(kAlnum) || 0) + 1);

      const jCode = resolveJurusanCodeKey(s.idJurusan ?? s.ID_Jurusan ?? s.jurusan);
      if (jCode) {
        jurusanTotalByCode.set(jCode, (jurusanTotalByCode.get(jCode) || 0) + 1);
        const statusPkl = normalizeRelationText(s.statusPKL ?? s.Status_PKL);
        const isRegistered =
          (statusPkl && statusPkl !== 'belum daftar' && !statusPkl.includes('belum')) ||
          (d !== '' && registeredNisDigits.has(d));
        if (isRegistered) {
          jurusanRegisteredByCode.set(jCode, (jurusanRegisteredByCode.get(jCode) || 0) + 1);
        }
      }
    }
  }

  const dudiById = new Map<string, Record<string, any>>();
  const dudiByNormName = new Map<string, Record<string, any>>();
  if (Array.isArray(maps.dudiRows)) {
    for (const d of maps.dudiRows) {
      const id = String(d.id ?? d.ID ?? '').trim();
      const name = normalizeRelationText(d.namaDudi ?? d.Nama_DUDI);
      if (id && !dudiById.has(id)) dudiById.set(id, d);
      if (name && !dudiByNormName.has(name)) dudiByNormName.set(name, d);
    }
  }

  const guruById = new Map<string, Record<string, any>>();
  const guruByNormName = new Map<string, Record<string, any>>();
  if (Array.isArray(maps.guruRows)) {
    for (const g of maps.guruRows) {
      const id = String(g.id ?? g.ID ?? '').trim();
      const name = normalizeRelationText(g.nama ?? g.Nama_Lengkap);
      if (id && !guruById.has(id)) guruById.set(id, g);
      if (name && !guruByNormName.has(name)) guruByNormName.set(name, g);
    }
  }

  const placementById = new Map<string, Record<string, any>>();
  const placementByNis = new Map<string, Record<string, any>>();
  const dudiActiveCountById = new Map<string, number>();
  const dudiActiveCountByName = new Map<string, number>();
  const guruActiveCountById = new Map<string, number>();
  const guruActiveCountByName = new Map<string, number>();

  if (Array.isArray(maps.placementRows)) {
    for (const p of maps.placementRows) {
      const pid = String(p.idPenempatan ?? p.id ?? '').trim();
      if (pid && !placementById.has(pid)) placementById.set(pid, p);
      const pNis = stripNisSymbols(p.nis ?? p.NIS);
      const isCancelled = isCancelledPlacementStatus(p.statusPenempatan ?? p.Status_Penempatan);
      if (pNis) {
        if (!placementByNis.has(pNis) || !isCancelled) {
          placementByNis.set(pNis, p);
        }
      }

      if (!isClosedPlacementStatus(p.statusPenempatan ?? p.Status_Penempatan)) {
        const dId = String(p.idDudi ?? p.ID_DUDI ?? '').trim();
        const dName = normalizeRelationText(p.namaDudi ?? p.dudiTujuan ?? p.DUDI_Tujuan);
        if (dId) dudiActiveCountById.set(dId, (dudiActiveCountById.get(dId) || 0) + 1);
        if (dName) dudiActiveCountByName.set(dName, (dudiActiveCountByName.get(dName) || 0) + 1);

        const gId = String(p.idGuruPendamping ?? p.ID_Guru_Pendamping ?? '').trim();
        const gName = normalizeRelationText(p.guruPendamping ?? p.Guru_Pendamping);
        if (gId) guruActiveCountById.set(gId, (guruActiveCountById.get(gId) || 0) + 1);
        if (gName) guruActiveCountByName.set(gName, (guruActiveCountByName.get(gName) || 0) + 1);
      }
    }
  }

  return {
    siswaByDigits,
    siswaByRaw,
    dudiById,
    dudiByNormName,
    guruById,
    guruByNormName,
    jurusanNameByKey,
    placementById,
    placementByNis,
    hasSiswaSnapshot,
    hasPlacementSnapshot,
    kelasCountByNorm,
    kelasCountByAlnum,
    jurusanTotalByCode,
    jurusanRegisteredByCode,
    dudiActiveCountById,
    dudiActiveCountByName,
    guruActiveCountById,
    guruActiveCountByName,
  };
}

function enrichRecordWithIndexes<T extends Record<string, any>>(
  sheetName: string,
  record: T,
  idx: BuiltRelationIndexes
): T {
  if (!record || typeof record !== 'object') return record;
  const out: Record<string, any> = { ...record };

  const resolveJurusan = (rawIdOrName: unknown): string => {
    const str = String(rawIdOrName ?? '').trim();
    if (!str) return '';
    const normStr = normalizeRelationText(str);
    const codeStr = generateJurusanCode(str).toLowerCase();
    return (
      idx.jurusanNameByKey.get(normStr) ||
      (codeStr ? idx.jurusanNameByKey.get(codeStr) : undefined) ||
      resolveJurusanDisplayName(str)
    );
  };

  if (sheetName === 'Master_Siswa_XI' || sheetName === 'Master_Siswa') {
    const rawJur = out.idJurusan || out.ID_Jurusan || out.jurusan;
    if (rawJur) {
      out.idJurusan = generateJurusanCode(String(rawJur)) || String(rawJur).trim();
      out.jurusan = resolveJurusan(rawJur);
    }
    return out as T;
  }

  if (sheetName === 'Master_Kelas_Walas') {
    const rawJur = out.idJurusan || out.ID_Jurusan || out.jurusan;
    if (rawJur) {
      out.idJurusan = generateJurusanCode(String(rawJur)) || String(rawJur).trim();
      out.jurusan = resolveJurusan(rawJur);
    }
    if (idx.hasSiswaSnapshot) {
      const kNorm = normalizeRelationText(out.namaKelas ?? out.Nama_Kelas);
      const kAlnum = normalizeAlnumKey(out.namaKelas ?? out.Nama_Kelas);
      const exactCount = kNorm ? idx.kelasCountByNorm.get(kNorm) : undefined;
      const alnumCount = kAlnum ? idx.kelasCountByAlnum.get(kAlnum) : undefined;
      out.jumlahSiswa = exactCount ?? alnumCount ?? 0;
    }
    return out as T;
  }

  if (sheetName === 'Master_DUDI') {
    const gId = String(out.idGuruPendamping || out.ID_Guru_Pendamping || '').trim();
    const gName = normalizeRelationText(out.guruPendamping);
    const guru = (gId ? idx.guruById.get(gId) : undefined) || (gName ? idx.guruByNormName.get(gName) : undefined);
    if (guru) {
      if (!out.idGuruPendamping && guru.id) out.idGuruPendamping = guru.id;
      const latestGuruName = String(guru.nama || '').trim();
      if (latestGuruName) out.guruPendamping = latestGuruName;
    }
    if (idx.hasPlacementSnapshot) {
      const dId = String(out.id ?? out.ID ?? '').trim();
      const dName = normalizeRelationText(out.namaDudi ?? out.Nama_DUDI);
      out.terisi =
        (dId ? idx.dudiActiveCountById.get(dId) : undefined) ??
        (dName ? idx.dudiActiveCountByName.get(dName) : undefined) ??
        0;
    }
    return out as T;
  }

  if (sheetName === 'Master_Guru_Pendamping') {
    if (idx.hasPlacementSnapshot) {
      const gId = String(out.id ?? out.ID ?? '').trim();
      const gName = normalizeRelationText(out.nama ?? out.Nama_Lengkap);
      out.jumlahBimbingan =
        (gId ? idx.guruActiveCountById.get(gId) : undefined) ??
        (gName ? idx.guruActiveCountByName.get(gName) : undefined) ??
        0;
    }
    return out as T;
  }

  if (sheetName === 'Master_Jurusan') {
    const kId = String(out.idKakomli || out.ID_Kakomli || '').trim();
    const kName = normalizeRelationText(out.namaKakomli);
    const guru = (kId ? idx.guruById.get(kId) : undefined) || (kName ? idx.guruByNormName.get(kName) : undefined);
    if (guru) {
      if (!out.idKakomli && guru.id) out.idKakomli = guru.id;
      const latestName = String(guru.nama || '').trim();
      if (latestName) out.namaKakomli = latestName;
      if (guru.nip && String(guru.nip).trim() !== '-') out.nipKakomli = guru.nip;
      if (guru.kontakWA && String(guru.kontakWA).trim() !== '-') out.kontakWA = guru.kontakWA;
    }
    if (idx.hasSiswaSnapshot) {
      const jCode = (generateJurusanCode(String(out.kode || out.Kode || out.nama || '')) || String(out.kode || '')).toLowerCase();
      if (jCode) {
        out.kuotaSiswa = idx.jurusanTotalByCode.get(jCode) ?? 0;
        out.totalTerdaftar = idx.jurusanRegisteredByCode.get(jCode) ?? 0;
      }
    }
    return out as T;
  }

  if (sheetName === 'Log_Penerbitan_Surat') {
    const dId = String(out.idDudi || out.ID_DUDI || '').trim();
    const dName = normalizeRelationText(out.namaDudi || out.dudiTujuan);
    const dudi = (dId ? idx.dudiById.get(dId) : undefined) || (dName ? idx.dudiByNormName.get(dName) : undefined);
    if (dudi) {
      if (!out.idDudi && dudi.id) out.idDudi = dudi.id;
      const latestDudiName = String(dudi.namaDudi || '').trim();
      if (latestDudiName) out.namaDudi = latestDudiName;
    }
    const gId = String(out.idGuruPendamping || out.ID_Guru_Pendamping || dudi?.idGuruPendamping || '').trim();
    const gName = normalizeRelationText(out.guruPendamping || dudi?.guruPendamping);
    const guru = (gId ? idx.guruById.get(gId) : undefined) || (gName ? idx.guruByNormName.get(gName) : undefined);
    if (guru) {
      if (!out.idGuruPendamping && guru.id) out.idGuruPendamping = guru.id;
      const latestGuruName = String(guru.nama || '').trim();
      if (latestGuruName) out.guruPendamping = latestGuruName;
    }
    return out as T;
  }

  const nisRaw = out.nis || out.NIS;
  const targetDigits = stripNisSymbols(nisRaw);
  const targetRaw = normalizeRelationText(nisRaw);
  const student =
    (targetDigits ? idx.siswaByDigits.get(targetDigits) : undefined) ||
    (targetRaw ? idx.siswaByRaw.get(targetRaw) : undefined);

  if (student) {
    if (student.nama) out.namaSiswa = student.nama;
    if (student.kelas) out.kelas = student.kelas;
    const resolvedJur = resolveJurusan(student.idJurusan || student.jurusan);
    if (resolvedJur) out.jurusan = resolvedJur;
    if (student.namaOrtuWali) out.namaOrtuWali = student.namaOrtuWali;
    if (student.noOrtuWali) out.noOrtuWali = student.noOrtuWali;
    if (student.noHpSiswa && String(student.noHpSiswa).trim() !== '-') out.noWa = student.noHpSiswa;
    if (student.alamatDomisili && String(student.alamatDomisili).trim() !== '-') {
      out.alamatDomisili = student.alamatDomisili;
    }
  }

  const placement =
    (out.idPenempatan ? idx.placementById.get(String(out.idPenempatan).trim()) : undefined) ||
    (sheetName === 'Data_Perizinan_PKL' && targetDigits
      ? idx.placementByNis.get(targetDigits)
      : undefined);

  const dudiId = String(out.idDudi || out.ID_DUDI || placement?.idDudi || '').trim();
  const dudiNameKey = normalizeRelationText(
    out.namaDudi || out.dudiTujuan || placement?.namaDudi || placement?.dudiTujuan
  );
  const dudi =
    (dudiId ? idx.dudiById.get(dudiId) : undefined) ||
    (dudiNameKey ? idx.dudiByNormName.get(dudiNameKey) : undefined);

  if (dudi) {
    if (!out.idDudi && dudi.id) out.idDudi = dudi.id;
    const latestDudiName = String(dudi.namaDudi || '').trim();
    if (
      sheetName === 'data_plotting' ||
      sheetName === 'Plotting_Pemberangkatan' ||
      sheetName === 'Nilai_Dan_Sertifikat'
    ) {
      if (latestDudiName) {
        out.namaDudi = latestDudiName;
        out.dudiTujuan = latestDudiName;
      }
    } else if (
      sheetName === 'Data_Perizinan_PKL' ||
      sheetName === 'Monitoring_5_Tahap' ||
      sheetName === 'Data_Pengajuan_PKL'
    ) {
      if (latestDudiName) out.dudiTujuan = latestDudiName;
      if (dudi.alamat && String(dudi.alamat).trim() !== '-') out.alamatDudi = dudi.alamat;
      if (sheetName === 'Data_Pengajuan_PKL') {
        if (dudi.bidangKeahlian && String(dudi.bidangKeahlian).trim() !== '-') {
          out.bidangPekerjaan = dudi.bidangKeahlian;
        }
        if (dudi.namaPemimpin && String(dudi.namaPemimpin).trim() !== '-') {
          out.namaPemimpin = dudi.namaPemimpin;
        }
        if (dudi.namaPic && String(dudi.namaPic).trim() !== '-') {
          out.namaPic = dudi.namaPic;
        }
        const latestTelp = String(dudi.noTelpDudi || dudi.kontakPic || '').trim();
        if (latestTelp && latestTelp !== '-') out.noTelpDudi = latestTelp;
        if (dudi.hariKerja && String(dudi.hariKerja).trim() !== '-') out.hariKerja = dudi.hariKerja;
        if (dudi.jamKerja && String(dudi.jamKerja).trim() !== '-') out.jamKerja = dudi.jamKerja;
        if (dudi.linkMaps && String(dudi.linkMaps).trim() !== '-') out.linkMaps = dudi.linkMaps;
      }
    }
  } else if (
    (sheetName === 'data_plotting' ||
      sheetName === 'Plotting_Pemberangkatan' ||
      sheetName === 'Nilai_Dan_Sertifikat') &&
    (out.namaDudi || out.dudiTujuan)
  ) {
    const fallbackName = String(out.namaDudi || out.dudiTujuan).trim();
    out.namaDudi = fallbackName;
    out.dudiTujuan = fallbackName;
  }

  const guruId = String(
    out.idGuruPendamping || out.ID_Guru_Pendamping || placement?.idGuruPendamping || dudi?.idGuruPendamping || ''
  ).trim();
  const guruNameKey = normalizeRelationText(
    out.guruPendamping || placement?.guruPendamping || dudi?.guruPendamping
  );
  const guru =
    (guruId ? idx.guruById.get(guruId) : undefined) ||
    (guruNameKey ? idx.guruByNormName.get(guruNameKey) : undefined);

  if (guru) {
    if (
      !out.idGuruPendamping &&
      guru.id &&
      (sheetName === 'data_plotting' ||
        sheetName === 'Plotting_Pemberangkatan' ||
        sheetName === 'Monitoring_5_Tahap' ||
        sheetName === 'Data_Pengajuan_PKL')
    ) {
      out.idGuruPendamping = guru.id;
    }
    const latestGuruName = String(guru.nama || '').trim();
    if (latestGuruName) out.guruPendamping = latestGuruName;
  }

  if (sheetName === 'Data_Perizinan_PKL') {
    const start = out.tanggalMulaiIzin || out.Tgl_Mulai_Izin;
    const end = out.tanggalSelesaiIzin || out.Tgl_Selesai_Izin;
    if (start && !out.rentangTanggal) {
      out.rentangTanggal = formatPerizinanDateRange(start, end);
    }
  }

  if (
    sheetName === 'Monitoring_5_Tahap' ||
    sheetName === 'data_plotting' ||
    sheetName === 'Nilai_Dan_Sertifikat'
  ) {
    const k3 = Number(out.nilaiK3lh ?? out.Nilai_K3LH ?? 0);
    const ss = Number(out.nilaiSoftskill ?? out.Nilai_Softskills ?? 0);
    const hs = Number(out.nilaiKompetensiTeknis ?? out.Nilai_Hardskills ?? 0);
    const ab = Number(out.nilaiAlurBisnis ?? out.Nilai_Alur_Bisnis_Dunia_Kerja ?? 0);
    if (k3 + ss + hs + ab > 0) {
      const avg = calculateEqualWeightedAverage(k3, ss, hs, ab);
      out.nilaiRataRata = avg;
      if (sheetName === 'data_plotting' || sheetName === 'Nilai_Dan_Sertifikat') {
        out.predikat = getPredikatFromScore(avg);
      }
    }
  }

  return out as T;
}

/**
 * Enriches an optimistic / client-side record with relational display fields and live derived counts
 * from cached Master snapshots when Google Sheet formula cells haven't been re-fetched yet.
 */
export function enrichRecordWithRelations<T extends Record<string, any>>(
  sheetName: string,
  record: T,
  maps: RelationSnapshotMaps
): T {
  if (!record || typeof record !== 'object') return record;
  const idx = buildRelationIndexes(maps);
  return enrichRecordWithIndexes(sheetName, record, idx);
}

/**
 * Batch relation enrichment in O(N + M) by pre-indexing Master Maps once.
 */
export function enrichBatchWithRelations<T extends Record<string, any>>(
  sheetName: string,
  rows: T[],
  maps: RelationSnapshotMaps
): T[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const idx = buildRelationIndexes(maps);
  return rows.map((row) => enrichRecordWithIndexes(sheetName, row, idx));
}


