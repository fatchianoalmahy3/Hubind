import { GoogleDriveSheetService } from '../GoogleDriveSheetService';
import { generateJurusanCode } from '../utils/autoIdHelpers';
import { getTodayWibDateTime } from '../utils/dateHelpers';
import { validateGoogleMapsUrl } from '../utils/mapsHelpers';
import { stripNisSymbols } from '../utils/nisHelpers';
import { normalizeStr, pickField } from '../utils/rowFieldHelpers';
import {
  mapPublicDudiRows,
  mapPublicStudentRecord,
} from './portalTransformers';
import {
  readMasterSiswaDirect,
  readSheetDirect,
  writeSheetDirect,
} from './portalTransport';

export async function directFetchDudiList(forceRefresh = false) {
  const rows = await readSheetDirect('Master_DUDI', false, forceRefresh);
  const mapped = mapPublicDudiRows(rows);
  return { success: true, total: mapped.length, data: mapped };
}

export async function directLookupStudentByNis(nis: string) {
  const rawSearchNis = nis.trim();
  const searchNisDigits = stripNisSymbols(rawSearchNis);
  const rows = await readMasterSiswaDirect();
  const student = rows.find((s: any) => {
    const rowNis = pickField(s, 'NIS', 'nis');
    const rowNisDigits = stripNisSymbols(rowNis);
    const rowNik = pickField(s, 'NIK', 'nik');
    const rowNikDigits = stripNisSymbols(rowNik);
    if (
      searchNisDigits &&
      (rowNisDigits === searchNisDigits || rowNikDigits === searchNisDigits)
    ) {
      return true;
    }
    return rowNis === rawSearchNis || rowNik === rawSearchNis;
  });

  if (!student) {
    return {
      success: true,
      found: false,
      message: `Siswa dengan NIS [${rawSearchNis}] tidak ditemukan di Database Sekolah.`,
    };
  }

  return {
    success: true,
    found: true,
    student: mapPublicStudentRecord(student),
  };
}

export async function directSubmitApplication(payload: any) {
  if (!payload?.nis || !payload?.nama) {
    throw new Error('NIS dan Nama Siswa wajib diisi.');
  }

  const rawMaps = String(payload.link_maps || payload.Link_Maps || payload.linkMaps || '').trim();
  const mapsCheck = validateGoogleMapsUrl(rawMaps);
  if (!mapsCheck.valid) {
    throw new Error(mapsCheck.error || 'Link Google Maps lokasi PKL tidak valid.');
  }

  const rawNisStr = String(payload.nis).trim();
  const cleanNisInput = stripNisSymbols(rawNisStr) || rawNisStr;

  const siswaRows = await readMasterSiswaDirect().catch(() => [] as any[]);
  let canonicalNis = cleanNisInput;
  let canonicalNama = String(payload.nama).trim();
  let canonicalJurusan = String(payload.jurusan || '');
  let canonicalKelas = String(payload.kelas || '');
  let matchedStudent: any = null;

  if (siswaRows.length > 0) {
    matchedStudent =
      siswaRows.find((s: any) => {
        const rowNis = pickField(s, 'NIS', 'nis');
        const rowDigits = stripNisSymbols(rowNis);
        return (
          (cleanNisInput && rowDigits === cleanNisInput) ||
          rowNis.toLowerCase() === rawNisStr.toLowerCase()
        );
      }) || null;
    if (!matchedStudent) {
      throw new Error(`NIS [${rawNisStr}] tidak terdaftar di Master Siswa. Hubungi Admin Hubin.`);
    }
    const mNis = pickField(matchedStudent, 'NIS', 'nis');
    canonicalNis = stripNisSymbols(mNis) || mNis || cleanNisInput;
    canonicalNama =
      pickField(matchedStudent, 'Nama_Lengkap', 'namaLengkap', 'nama') || canonicalNama;
    canonicalJurusan =
      pickField(matchedStudent, 'ID_Jurusan', 'jurusan', 'Jurusan') || canonicalJurusan;
    canonicalKelas = pickField(matchedStudent, 'Kelas', 'kelas') || canonicalKelas;
  }

  let resolvedDudiId =
    payload.dudi_id && payload.dudi_id !== 'custom_hubin'
      ? String(payload.dudi_id).trim()
      : '';
  let resolvedDudiNama = String(payload.nama_dudi || '').trim();
  let autoIdGuruPendamping = '';
  let autoGuruPendamping = '';
  let matchedDudiRow: any = null;

  if (resolvedDudiId || resolvedDudiNama) {
    try {
      const dudiRows = await readSheetDirect('Master_DUDI', false);
      matchedDudiRow =
        dudiRows.find((d: any) => {
          const dId = pickField(d, 'ID', 'id');
          const dNama = normalizeStr(pickField(d, 'Nama_DUDI', 'namaDudi'));
          return (
            (resolvedDudiId && dId === resolvedDudiId) ||
            (resolvedDudiNama && dNama === normalizeStr(resolvedDudiNama))
          );
        }) || null;

      if (matchedDudiRow) {
        resolvedDudiId = pickField(matchedDudiRow, 'ID', 'id') || resolvedDudiId;
        resolvedDudiNama =
          pickField(matchedDudiRow, 'Nama_DUDI', 'namaDudi') || resolvedDudiNama;
        autoIdGuruPendamping = pickField(matchedDudiRow, 'ID_Guru_Pendamping', 'idGuruPendamping');
        autoGuruPendamping = pickField(matchedDudiRow, 'Guru_Pendamping', 'guruPendamping');
      } else if (resolvedDudiNama) {
        const newDudiId = `DUD-${Date.now().toString(36).toUpperCase()}`;
        const createdDudiPayload = {
          id: newDudiId,
          ID: newDudiId,
          Nama_DUDI: resolvedDudiNama,
          Bidang_Keahlian: String(payload.bidang_dudi || '-').trim() || '-',
          Alamat: String(payload.alamat_dudi || '-').trim() || '-',
          Wilayah_Kota: 'Ponorogo',
          Hari_Kerja: String(payload.hari_kerja || payload.Hari_Kerja || '').trim(),
          Jam_Kerja: String(payload.jam_kerja || payload.Jam_Kerja || '').trim(),
          Link_Maps: mapsCheck.normalizedUrl,
          Kuota_Maksimal: 4,
          Status_Kerjasama: 'Mitra Baru',
        };
        await writeSheetDirect('Master_DUDI', 'CREATE', createdDudiPayload).catch(() => {});
        resolvedDudiId = newDudiId;
      }
    } catch {
      // non-blocking DUDI lookup / create
    }
  }

  const cleanClientRequestId = String(payload.client_request_id || '').trim();
  try {
    const existingRows = await readSheetDirect('Data_Pengajuan_PKL', true, true);
    const existingApp = existingRows.find((r: any) => {
      const rReqId = pickField(r, 'No_Pengajuan', 'noPengajuan', 'id');
      if (cleanClientRequestId && rReqId === cleanClientRequestId) return true;
      const rNis = stripNisSymbols(pickField(r, 'NIS', 'nis')) || pickField(r, 'NIS', 'nis');
      const rStatusKakomli = normalizeStr(pickField(r, 'Status_Kakomli', 'statusKakomli'));
      if (!canonicalNis || rNis !== canonicalNis || rStatusKakomli !== 'pending') return false;
      const rDudiId = pickField(r, 'ID_DUDI', 'idDudi');
      const rDudiNama = normalizeStr(pickField(r, 'DUDI_Tujuan', 'dudiTujuan', 'nama_dudi'));
      return (
        (resolvedDudiId && rDudiId === resolvedDudiId) ||
        (resolvedDudiNama && rDudiNama === normalizeStr(resolvedDudiNama))
      );
    });
    if (existingApp) {
      const existingId = pickField(existingApp, 'No_Pengajuan', 'noPengajuan', 'id');
      const existingMaps = pickField(existingApp, 'Link_Maps', 'linkMaps', 'link_maps');
      const existingHari = pickField(existingApp, 'Hari_Kerja', 'hariKerja', 'hari_kerja');
      const existingJam = pickField(existingApp, 'Jam_Kerja', 'jamKerja', 'jam_kerja');
      return {
        success: true,
        deduplicated: true,
        verifiedInSpreadsheet: true,
        sheetRowNumber: existingApp._sheetRowNumber,
        savedAt: new Date().toISOString(),
        message: 'Pengajuan PKL Anda untuk DUDI ini sudah tercatat di Cloud Server.',
        application: {
          ...existingApp,
          id: existingId,
          No_Pengajuan: existingId,
          nis: canonicalNis,
          nama_siswa: pickField(existingApp, 'Nama_Siswa', 'namaSiswa', 'nama_siswa') || canonicalNama,
          kelas: pickField(existingApp, 'Kelas', 'kelas') || canonicalKelas,
          jurusan: pickField(existingApp, 'Jurusan', 'jurusan') || canonicalJurusan,
          nama_dudi: pickField(existingApp, 'DUDI_Tujuan', 'dudiTujuan', 'nama_dudi') || resolvedDudiNama,
          Hari_Kerja: existingHari || String(payload.hari_kerja || '').trim(),
          hari_kerja: existingHari || String(payload.hari_kerja || '').trim(),
          Jam_Kerja: existingJam || String(payload.jam_kerja || '').trim(),
          jam_kerja: existingJam || String(payload.jam_kerja || '').trim(),
          Link_Maps: existingMaps || mapsCheck.normalizedUrl,
          link_maps: existingMaps || mapsCheck.normalizedUrl,
          status: pickField(existingApp, 'Status_Hubin', 'statusHubin', 'status') || 'Menunggu ACC Kakomli',
        },
      };
    }
  } catch {
    // Proceed cleanly
  }

  const jurCode =
    generateJurusanCode(canonicalJurusan) ||
    String(canonicalJurusan || 'PKL').substring(0, 3).toUpperCase();
  const noPengajuan =
    cleanClientRequestId ||
    `REQ-${new Date().getFullYear()}-${jurCode}-${Math.floor(100 + Math.random() * 900)}`;
  const timestamp = getTodayWibDateTime();

  const baseStatusNote = payload.is_dudi_unregistered
    ? 'Pengajuan DUDI baru (perlu verifikasi kelayakan Hubin).'
    : 'Menunggu review relevansi kompetensi oleh Kakomli.';

  const sheetRow = {
    id: noPengajuan,
    No_Pengajuan: noPengajuan,
    noPengajuan,
    Timestamp: timestamp,
    timestamp,
    NIS: canonicalNis,
    nis: canonicalNis,
    Nama_Siswa: canonicalNama,
    namaSiswa: canonicalNama,
    nama_siswa: canonicalNama,
    Jurusan: canonicalJurusan,
    jurusan: canonicalJurusan,
    Kelas: canonicalKelas,
    kelas: canonicalKelas,
    DUDI_Tujuan: resolvedDudiNama,
    dudiTujuan: resolvedDudiNama,
    ID_DUDI: resolvedDudiId,
    idDudi: resolvedDudiId,
    nama_dudi: resolvedDudiNama,
    Alamat_DUDI: String(payload.alamat_dudi || ''),
    alamatDudi: String(payload.alamat_dudi || ''),
    Bidang_Pekerjaan: String(payload.bidang_dudi || ''),
    bidangPekerjaan: String(payload.bidang_dudi || ''),
    Nama_Pemimpin: '',
    namaPemimpin: '',
    Nama_PIC: '',
    namaPic: '',
    No_Telp_DUDI: '',
    noTelpDudi: '',
    Kontak_PIC: '',
    kontakPic: '',
    Hari_Kerja: String(payload.hari_kerja || payload.Hari_Kerja || '').trim(),
    hariKerja: String(payload.hari_kerja || payload.Hari_Kerja || '').trim(),
    hari_kerja: String(payload.hari_kerja || payload.Hari_Kerja || '').trim(),
    Jam_Kerja: String(payload.jam_kerja || payload.Jam_Kerja || '').trim(),
    jamKerja: String(payload.jam_kerja || payload.Jam_Kerja || '').trim(),
    jam_kerja: String(payload.jam_kerja || payload.Jam_Kerja || '').trim(),
    Link_Maps: mapsCheck.normalizedUrl,
    linkMaps: mapsCheck.normalizedUrl,
    link_maps: mapsCheck.normalizedUrl,
    No_WA: String(payload.telepon || ''),
    noWa: String(payload.telepon || ''),
    Alamat_Domisili: String(payload.alamat_domisili || ''),
    alamatDomisili: String(payload.alamat_domisili || ''),
    Nama_Ortu_Wali: String(payload.nama_orang_tua || ''),
    namaOrtuWali: String(payload.nama_orang_tua || ''),
    No_Ortu_Wali: String(payload.telepon_orang_tua || ''),
    noOrtuWali: String(payload.telepon_orang_tua || ''),
    Status_Kakomli: 'Pending',
    statusKakomli: 'Pending',
    Catatan_Kakomli: baseStatusNote,
    catatanKakomli: baseStatusNote,
    Status_Hubin: 'Menunggu ACC Kakomli',
    statusHubin: 'Menunggu ACC Kakomli',
    ID_Guru_Pendamping: autoIdGuruPendamping,
    idGuruPendamping: autoIdGuruPendamping,
    Guru_Pendamping: autoGuruPendamping,
    guruPendamping: autoGuruPendamping,
    Tgl_Berangkat: '',
    tanggalBerangkat: '',
    status: 'Menunggu Validasi Kakomli',
  };

  const persistedPengajuan = GoogleDriveSheetService.getInstance().stripFormulaManagedFields(
    'Data_Pengajuan_PKL',
    sheetRow
  );
  const writeReceipt = await writeSheetDirect('Data_Pengajuan_PKL', 'CREATE', persistedPengajuan);

  if (matchedStudent) {
    const siswaId = pickField(matchedStudent, 'ID', 'id', 'NIS', 'nis');
    if (siswaId) {
      const inputNoHp = String(payload.telepon || '').trim();
      const inputAlamat = String(payload.alamat_domisili || '').trim();
      const inputNamaOrtu = String(payload.nama_orang_tua || '').trim();
      const inputNoOrtu = String(payload.telepon_orang_tua || '').trim();
      const currNoHp = pickField(matchedStudent, 'No_HP_Siswa', 'noHpSiswa');
      const currAlamat = pickField(matchedStudent, 'Alamat_Domisili', 'alamatDomisili');
      const currNamaOrtu = pickField(matchedStudent, 'Nama_Ortu_Wali', 'namaOrtuWali');
      const currNoOrtu = pickField(matchedStudent, 'No_Ortu_Wali', 'noOrtuWali');
      const currStatus = pickField(matchedStudent, 'Status_PKL', 'statusPKL');
      const studentUpdates: Record<string, any> = {};
      if (inputNoHp && inputNoHp !== currNoHp) studentUpdates.No_HP_Siswa = inputNoHp;
      if (inputAlamat && inputAlamat !== currAlamat) studentUpdates.Alamat_Domisili = inputAlamat;
      if (inputNamaOrtu && inputNamaOrtu !== currNamaOrtu) studentUpdates.Nama_Ortu_Wali = inputNamaOrtu;
      if (inputNoOrtu && inputNoOrtu !== currNoOrtu) studentUpdates.No_Ortu_Wali = inputNoOrtu;
      if (!currStatus || normalizeStr(currStatus) === 'belum daftar') {
        studentUpdates.Status_PKL = 'Diajukan';
      }
      if (Object.keys(studentUpdates).length > 0) {
        await writeSheetDirect('Master_Siswa_XI', 'UPDATE', {
          id: siswaId,
          ID: siswaId,
          _sheetRowNumber: matchedStudent._sheetRowNumber,
          ...studentUpdates,
        }).catch(() => {});
      }
    }
  }

  if (matchedDudiRow) {
    const inputHari = String(payload.hari_kerja || payload.Hari_Kerja || '').trim();
    const inputJam = String(payload.jam_kerja || payload.Jam_Kerja || '').trim();
    const dudiUpdates: Record<string, any> = {};
    if (mapsCheck.normalizedUrl && !pickField(matchedDudiRow, 'Link_Maps', 'linkMaps', 'link_maps')) {
      dudiUpdates.Link_Maps = mapsCheck.normalizedUrl;
      dudiUpdates.linkMaps = mapsCheck.normalizedUrl;
    }
    if (inputHari && !pickField(matchedDudiRow, 'Hari_Kerja', 'hariKerja', 'hari_kerja')) {
      dudiUpdates.Hari_Kerja = inputHari;
      dudiUpdates.hariKerja = inputHari;
    }
    if (inputJam && !pickField(matchedDudiRow, 'Jam_Kerja', 'jamKerja', 'jam_kerja')) {
      dudiUpdates.Jam_Kerja = inputJam;
      dudiUpdates.jamKerja = inputJam;
    }
    if (Object.keys(dudiUpdates).length > 0) {
      try {
        const targetDudiId = pickField(matchedDudiRow, 'ID', 'id');
        if (targetDudiId) {
          await writeSheetDirect('Master_DUDI', 'UPDATE', {
            id: targetDudiId,
            ID: targetDudiId,
            _sheetRowNumber: matchedDudiRow._sheetRowNumber,
            ...dudiUpdates,
          });
        }
      } catch {
        // non-blocking backfill
      }
    }
  }

  if (!writeReceipt.verified) {
    throw new Error('Data pengajuan belum terverifikasi tersimpan di server. Silakan kirim ulang.');
  }

  return {
    success: true,
    verifiedInSpreadsheet: Boolean(writeReceipt.verified),
    sheetRowNumber: writeReceipt.sheetRowNumber,
    savedAt: writeReceipt.savedAt,
    message: 'Pengajuan PKL berhasil disimpan dan diverifikasi ke Cloud Server.',
    application: sheetRow,
  };
}
