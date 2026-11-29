import { GoogleSheetClient } from '../GoogleSheetClient';
import { generateJurusanCode } from './autoIdHelpers';
import { stripNisSymbols } from './nisHelpers';
import { normalizeRelationText } from './relationHelpers';

function isClosedStatus(statusRaw: unknown): boolean {
  const s = normalizeRelationText(statusRaw);
  return s === 'pindah dudi' || s === 'dibatalkan' || s === 'batal';
}

/**
 * Validates referential integrity before deleting a Master record using cached snapshots.
 * Throws a clear Indonesian error message when active downstream records still depend on it.
 */
export function validateBeforeDeleteForTable(
  tableName: string,
  targetRow: Record<string, any> | undefined,
  deletingIds?: Set<string>
): void {
  if (!targetRow) return;
  const client = GoogleSheetClient.getInstance();
  const targetId = String(targetRow.id ?? targetRow.ID ?? '').trim();

  if (tableName === 'Master_Siswa_XI' || tableName === 'Master_Siswa') {
    const targetDigits = stripNisSymbols(targetRow.nis ?? targetRow.NIS);
    if (!targetDigits) return;

    const siswaRows = client.getCachedSnapshotSync('Master_Siswa_XI')?.data || [];
    const hasSurvivingSiswaCopy = siswaRows.some((s) => {
      const sId = String(s.id ?? s.ID ?? '').trim();
      if (!sId || sId === targetId) return false;
      if (deletingIds && deletingIds.has(sId)) return false;
      return stripNisSymbols(s.nis ?? s.NIS) === targetDigits;
    });
    if (hasSurvivingSiswaCopy) {
      return;
    }

    const placements =
      client.getCachedSnapshotSync('data_plotting')?.data ||
      client.getCachedSnapshotSync('Plotting_Pemberangkatan')?.data ||
      [];
    const hasPlacement = placements.some(
      (p) =>
        stripNisSymbols(p.nis ?? p.NIS) === targetDigits &&
        !isClosedStatus(p.statusPenempatan ?? p.Status_Penempatan)
    );
    if (hasPlacement) {
      throw new Error(
        `Siswa "${targetRow.nama || targetDigits}" masih terdaftar pada Penempatan Siswa PKL. Hapus atau batalkan penempatan terlebih dahulu.`
      );
    }

    const pengajuan = client.getCachedSnapshotSync('Data_Pengajuan_PKL')?.data || [];
    const hasPengajuan = pengajuan.some((pg) => {
      if (stripNisSymbols(pg.nis ?? pg.NIS) !== targetDigits) return false;
      const st = normalizeRelationText(pg.statusHubin ?? pg.Status_Hubin);
      return !st.includes('ditolak');
    });
    if (hasPengajuan) {
      throw new Error(
        `Siswa "${targetRow.nama || targetDigits}" masih memiliki Pengajuan PKL aktif.`
      );
    }

    const perizinan = client.getCachedSnapshotSync('Data_Perizinan_PKL')?.data || [];
    const hasPerizinan = perizinan.some((pz) => stripNisSymbols(pz.nis ?? pz.NIS) === targetDigits);
    if (hasPerizinan) {
      throw new Error(
        `Siswa "${targetRow.nama || targetDigits}" masih tercatat di Data Perizinan PKL.`
      );
    }
    return;
  }

  if (tableName === 'Master_DUDI') {
    const targetName = normalizeRelationText(targetRow.namaDudi ?? targetRow.Nama_DUDI);
    const dudiRows = client.getCachedSnapshotSync('Master_DUDI')?.data || [];
    const hasSurvivingNamedDudi = Boolean(targetName) && dudiRows.some((d) => {
      const dId = String(d.id ?? d.ID ?? '').trim();
      if (!dId || dId === targetId) return false;
      if (deletingIds && deletingIds.has(dId)) return false;
      return normalizeRelationText(d.namaDudi ?? d.Nama_DUDI) === targetName;
    });

    const matchesDudi = (row: Record<string, any>): boolean => {
      const rId = String(row.idDudi ?? row.ID_DUDI ?? '').trim();
      if (rId !== '') {
        return targetId !== '' && rId === targetId;
      }
      if (hasSurvivingNamedDudi) return false;
      const rName = normalizeRelationText(row.namaDudi ?? row.dudiTujuan ?? row.DUDI_Tujuan);
      return targetName !== '' && rName === targetName;
    };

    const placements =
      client.getCachedSnapshotSync('data_plotting')?.data ||
      client.getCachedSnapshotSync('Plotting_Pemberangkatan')?.data ||
      [];
    const activePltCount = placements.filter(
      (p) => matchesDudi(p) && !isClosedStatus(p.statusPenempatan ?? p.Status_Penempatan)
    ).length;
    if (activePltCount > 0) {
      throw new Error(
        `DUDI "${targetRow.namaDudi || targetId}" masih memiliki ${activePltCount} penempatan siswa aktif.`
      );
    }

    const pengajuan = client.getCachedSnapshotSync('Data_Pengajuan_PKL')?.data || [];
    const activePgCount = pengajuan.filter((pg) => {
      if (!matchesDudi(pg)) return false;
      const st = normalizeRelationText(pg.statusHubin ?? pg.Status_Hubin);
      return !st.includes('ditolak');
    }).length;
    if (activePgCount > 0) {
      throw new Error(
        `DUDI "${targetRow.namaDudi || targetId}" masih dirujuk oleh ${activePgCount} pengajuan PKL.`
      );
    }
    return;
  }

  if (tableName === 'Master_Guru_Pendamping') {
    const targetId = String(targetRow.id ?? targetRow.ID ?? '').trim();
    const targetName = normalizeRelationText(targetRow.nama ?? targetRow.Nama_Lengkap);

    const matchesGuru = (idVal: unknown, nameVal: unknown): boolean => {
      const rId = String(idVal ?? '').trim();
      const rName = normalizeRelationText(nameVal);
      return (targetId !== '' && rId === targetId) || (targetName !== '' && rName === targetName);
    };

    const dudiRows = client.getCachedSnapshotSync('Master_DUDI')?.data || [];
    const linkedDudi = dudiRows.filter((d) =>
      matchesGuru(d.idGuruPendamping ?? d.ID_Guru_Pendamping, d.guruPendamping)
    ).length;
    if (linkedDudi > 0) {
      throw new Error(
        `Guru "${targetRow.nama || targetId}" masih menjadi pendamping di ${linkedDudi} mitra DUDI. Alihkan pendamping DUDI terlebih dahulu.`
      );
    }

    const jurusanRows = client.getCachedSnapshotSync('Master_Jurusan')?.data || [];
    const linkedJur = jurusanRows.filter((j) =>
      matchesGuru(j.idKakomli ?? j.ID_Kakomli, j.namaKakomli)
    ).length;
    if (linkedJur > 0) {
      throw new Error(
        `Guru "${targetRow.nama || targetId}" masih tercatat sebagai Kakomli di ${linkedJur} jurusan.`
      );
    }

    const placements =
      client.getCachedSnapshotSync('data_plotting')?.data ||
      client.getCachedSnapshotSync('Plotting_Pemberangkatan')?.data ||
      [];
    const linkedPlt = placements.filter(
      (p) =>
        !isClosedStatus(p.statusPenempatan ?? p.Status_Penempatan) &&
        matchesGuru(p.idGuruPendamping ?? p.ID_Guru_Pendamping, p.guruPendamping)
    ).length;
    if (linkedPlt > 0) {
      throw new Error(
        `Guru "${targetRow.nama || targetId}" masih membimbing ${linkedPlt} siswa PKL aktif.`
      );
    }
    return;
  }

  if (tableName === 'Master_Kelas_Walas') {
    const targetName = normalizeRelationText(targetRow.namaKelas ?? targetRow.Nama_Kelas);
    if (!targetName) return;
    const siswaRows = client.getCachedSnapshotSync('Master_Siswa_XI')?.data || [];
    const studentCount = siswaRows.filter(
      (s) => normalizeRelationText(s.kelas ?? s.Kelas) === targetName
    ).length;
    if (studentCount > 0) {
      throw new Error(
        `Kelas "${targetRow.namaKelas || targetName}" masih memiliki ${studentCount} siswa aktif. Pindahkan siswa terlebih dahulu.`
      );
    }
    return;
  }

  if (tableName === 'Master_Jurusan') {
    const targetCode = (
      generateJurusanCode(String(targetRow.kode || targetRow.Kode || targetRow.nama || '')) ||
      String(targetRow.kode || '')
    ).toLowerCase();
    const targetName = normalizeRelationText(targetRow.nama ?? targetRow.Nama_Jurusan);

    const matchesJur = (row: Record<string, any>): boolean => {
      const rRaw = row.idJurusan ?? row.ID_Jurusan ?? row.jurusan;
      const rCode = generateJurusanCode(String(rRaw || '')).toLowerCase();
      const rName = normalizeRelationText(rRaw);
      return (targetCode !== '' && rCode === targetCode) || (targetName !== '' && rName === targetName);
    };

    const siswaRows = client.getCachedSnapshotSync('Master_Siswa_XI')?.data || [];
    const sCount = siswaRows.filter(matchesJur).length;
    if (sCount > 0) {
      throw new Error(
        `Jurusan "${targetRow.nama || targetRow.kode}" masih digunakan oleh ${sCount} data siswa.`
      );
    }

    const kelasRows = client.getCachedSnapshotSync('Master_Kelas_Walas')?.data || [];
    const kCount = kelasRows.filter(matchesJur).length;
    if (kCount > 0) {
      throw new Error(
        `Jurusan "${targetRow.nama || targetRow.kode}" masih digunakan oleh ${kCount} data kelas.`
      );
    }
  }
}
