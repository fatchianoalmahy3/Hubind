import { GoogleSheetClient } from '../GoogleSheetClient';
import type { IssuedStageDetail, MonitoringStageControl } from '../types/schema';
import { resolveIssuedStagesForDudi } from '../monitoring/stagePolicy';
import { normalizeStr, pickField } from '../utils/rowFieldHelpers';
import {
  aggregatePetugasDudiGroups,
  buildDudiStudentsWithSummary,
  mapPublicPetugasRows,
} from './portalTransformers';
import {
  readMasterSiswaDirect,
  readSheetDirect,
  writeSheetDirect,
} from './portalTransport';

export async function syncDudiContactFallback(params: {
  dudiId?: string;
  namaDudi?: string;
  alamatDudi?: string;
  pemimpin: string;
  pic: string;
  telp: string;
  hariKerja?: string;
  jamKerja?: string;
  allowPartialFallback: boolean;
}): Promise<boolean> {
  const { dudiId, namaDudi, alamatDudi, pemimpin, pic, telp, hariKerja, jamKerja, allowPartialFallback } = params;
  const inputHariKerja = String(hariKerja || '').trim();
  const inputJamKerja = String(jamKerja || '').trim();
  const dudiRows = await readSheetDirect('Master_DUDI', true, true);
  const targetDudiId = String(dudiId || '').trim();
  const targetDudiName = normalizeStr(namaDudi);

  const existingDudi = dudiRows.find((d: any) => {
    const dId = pickField(d, 'ID', 'id');
    const dNama = normalizeStr(pickField(d, 'Nama_DUDI', 'namaDudi'));
    return (
      (targetDudiId && dId === targetDudiId) ||
      (targetDudiName && (dNama === targetDudiName || dNama.includes(targetDudiName)))
    );
  });

  if (existingDudi) {
    const resolvedId = pickField(existingDudi, 'ID', 'id') || targetDudiId;
    const nextPemimpin = allowPartialFallback
      ? pemimpin || pickField(existingDudi, 'Nama_Pemimpin', 'namaPemimpin')
      : pemimpin;
    const nextPic = allowPartialFallback
      ? pic || pickField(existingDudi, 'Nama_PIC', 'namaPic')
      : pic;
    const nextTelp = allowPartialFallback
      ? telp || pickField(existingDudi, 'No_Telp_DUDI', 'noTelpDudi')
      : telp;
    const nextKontakPic = allowPartialFallback
      ? telp || pickField(existingDudi, 'Kontak_PIC', 'kontakPic')
      : telp;
    const nextHariKerja = inputHariKerja || pickField(existingDudi, 'Hari_Kerja', 'hariKerja');
    const nextJamKerja = inputJamKerja || pickField(existingDudi, 'Jam_Kerja', 'jamKerja');

    await writeSheetDirect('Master_DUDI', 'UPDATE', {
      ...existingDudi,
      id: resolvedId,
      ID: resolvedId,
      Nama_Pemimpin: nextPemimpin,
      namaPemimpin: nextPemimpin,
      Nama_PIC: nextPic,
      namaPic: nextPic,
      Kontak_PIC: nextKontakPic,
      kontakPic: nextKontakPic,
      No_Telp_DUDI: nextTelp,
      noTelpDudi: nextTelp,
      Hari_Kerja: nextHariKerja,
      hariKerja: nextHariKerja,
      Jam_Kerja: nextJamKerja,
      jamKerja: nextJamKerja,
    });
  } else if (namaDudi) {
    const newDudiId =
      targetDudiId && !targetDudiId.includes('::')
        ? targetDudiId
        : `DUD-${Date.now().toString(36).toUpperCase()}`;
    await writeSheetDirect('Master_DUDI', 'CREATE', {
      id: newDudiId,
      ID: newDudiId,
      Nama_DUDI: String(namaDudi).trim(),
      Bidang_Keahlian: '-',
      Alamat: String(alamatDudi || '-').trim(),
      Wilayah_Kota: 'Ponorogo',
      Nama_Pemimpin: pemimpin,
      Nama_PIC: pic,
      Kontak_PIC: telp,
      No_Telp_DUDI: telp,
      Hari_Kerja: inputHariKerja,
      Jam_Kerja: inputJamKerja,
      Kuota_Maksimal: 4,
      Status_Kerjasama: 'Mitra Baru',
    });
  }

  return true;
}

export async function directSaveDudiContactVerification(payload: {
  dudi_id: string;
  nama_dudi: string;
  alamat_dudi?: string;
  nama_pemimpin: string;
  nama_pic: string;
  no_telp_dudi: string;
  hari_kerja?: string;
  jam_kerja?: string;
  spelling_confirmed: boolean;
}) {
  const inputPemimpin = String(payload.nama_pemimpin || '').trim();
  const inputPic = String(payload.nama_pic || '').trim();
  const inputTelp = String(payload.no_telp_dudi || '').trim();
  const inputHariKerja = String(payload.hari_kerja || '').trim();
  const inputJamKerja = String(payload.jam_kerja || '').trim();

  await syncDudiContactFallback({
    dudiId: payload.dudi_id,
    namaDudi: payload.nama_dudi,
    alamatDudi: payload.alamat_dudi,
    pemimpin: inputPemimpin,
    pic: inputPic,
    telp: inputTelp,
    hariKerja: inputHariKerja || undefined,
    jamKerja: inputJamKerja || undefined,
    allowPartialFallback: false,
  });

  return {
    success: true,
    message: 'Data kontak & pimpinan DUDI berhasil dikonfirmasi dan disimpan.',
    dudiContact: {
      namaPemimpin: inputPemimpin,
      pic: inputPic,
      kontak: inputTelp,
      ...(inputHariKerja ? { hariKerja: inputHariKerja } : {}),
      ...(inputJamKerja ? { jamKerja: inputJamKerja } : {}),
    },
  };
}

export async function directFetchPetugasList(forceRefresh = false) {
  const rows = await readSheetDirect('Master_Guru_Pendamping', false, forceRefresh);
  const mapped = mapPublicPetugasRows(rows);
  return { success: true, total: mapped.length, data: mapped };
}

export async function directVerifyPetugasPin(params: {
  petugas_id: string;
  nama_petugas: string;
  pin: string;
}) {
  const enteredPin = String(params.pin || '').trim();
  if (!enteredPin) {
    throw new Error('Password Petugas wajib diisi.');
  }

  const rows = await readSheetDirect('Master_Guru_Pendamping');
  const teacher = rows.find((g: any) => {
    const id = pickField(g, 'ID', 'ID_Guru', 'idGuru', 'id');
    const nama = pickField(g, 'Nama_Lengkap', 'Nama_Guru', 'namaGuru', 'nama', 'Nama');
    return (
      (params.petugas_id && id === String(params.petugas_id).trim()) ||
      (params.nama_petugas && normalizeStr(nama) === normalizeStr(params.nama_petugas))
    );
  });

  if (!teacher) {
    throw new Error('Data petugas tidak ditemukan di Database Cloud Server.');
  }

  const explicitPin = pickField(teacher, 'PIN', 'pin', 'Pin', 'Password', 'password');
  const nipDigits = pickField(teacher, 'NIP', 'nip').replace(/\D/g, '');
  const waDigits = pickField(
    teacher,
    'Kontak_WA',
    'kontakWA',
    'kontakWa',
    'No_WA',
    'noWa',
    'No_HP'
  ).replace(/\D/g, '');

  const validPins: string[] = [];
  if (explicitPin) validPins.push(explicitPin);
  if (nipDigits.length >= 4) validPins.push(nipDigits.slice(-4));
  if (waDigits.length >= 4) validPins.push(waDigits.slice(-4));

  if (validPins.length === 0) {
    throw new Error(
      'Petugas belum memiliki password atau No. WhatsApp terdaftar di Cloud Server untuk verifikasi.'
    );
  }

  if (!validPins.includes(enteredPin)) {
    throw new Error(
      'Password Petugas tidak cocok. Gunakan password atau 4 digit terakhir NIP / No. WhatsApp terdaftar.'
    );
  }

  const resolvedName = pickField(teacher, 'Nama_Lengkap', 'Nama_Guru', 'namaGuru', 'nama', 'Nama');
  return {
    success: true,
    message: `Identitas ${resolvedName} terverifikasi.`,
    sessionToken: `pin_auth_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    verifiedPetugas: {
      id: pickField(teacher, 'ID', 'ID_Guru', 'idGuru', 'id') || params.petugas_id,
      nama: resolvedName,
      nip: pickField(teacher, 'NIP', 'nip') || '-',
      verifiedAt: new Date().toISOString(),
    },
  };
}

export async function directFetchPetugasDudi(petugasNama: string, petugasId: string) {
  const [plottingPrimary, dudiRows, pengajuanRows] = await Promise.all([
    readSheetDirect('data_plotting', true).catch(() => [] as any[]),
    readSheetDirect('Master_DUDI'),
    readSheetDirect('Data_Pengajuan_PKL', true),
  ]);
  const plottingRows =
    plottingPrimary.length > 0
      ? plottingPrimary
      : await readSheetDirect('Plotting_Pemberangkatan', true).catch(() => [] as any[]);

  const result = aggregatePetugasDudiGroups({
    petugasNama,
    petugasId,
    plottingRows,
    dudiRows,
    pengajuanRows,
  });

  return { success: true, total: result.length, data: result };
}

export async function directFetchDudiStudents(
  dudiNama: string,
  dudiId: string,
  petugasNama: string,
  petugasId = ''
): Promise<{
  success: boolean;
  total: number;
  stageControl: MonitoringStageControl;
  issuedStages: number[];
  issuedStageDetails: Record<number, IssuedStageDetail>;
  data: any[];
}> {
  const [dudiRows, jurusanRows, plottingPrimary, pengajuanRows, siswaRows, monitoringRows, logSuratRows] =
    await Promise.all([
      readSheetDirect('Master_DUDI').catch(() => [] as any[]),
      readSheetDirect('Master_Jurusan').catch(() => [] as any[]),
      readSheetDirect('data_plotting', true).catch(() => [] as any[]),
      readSheetDirect('Data_Pengajuan_PKL', true),
      readMasterSiswaDirect().catch(() => [] as any[]),
      readSheetDirect('Monitoring_5_Tahap', true),
      readSheetDirect('Log_Penerbitan_Surat', true).catch(() => [] as any[]),
    ]);
  const plottingRows =
    plottingPrimary.length > 0
      ? plottingPrimary
      : await readSheetDirect('Plotting_Pemberangkatan', true).catch(() => [] as any[]);
  const nilaiRows = plottingRows;

  await GoogleSheetClient.getInstance().initFromFirestore().catch(() => {});
  const stageControl = GoogleSheetClient.getInstance().getMonitoringStageControl();
  const { issuedStages, issuedStageDetails } = resolveIssuedStagesForDudi(
    logSuratRows,
    dudiId,
    dudiNama
  );
  const result = buildDudiStudentsWithSummary({
    dudiNama,
    dudiId,
    petugasNama,
    petugasId,
    dudiRows,
    jurusanRows,
    plottingRows,
    pengajuanRows,
    siswaRows,
    monitoringRows,
    nilaiRows,
    stageControl,
    issuedStages,
  });

  return {
    success: true,
    total: result.length,
    stageControl,
    issuedStages,
    issuedStageDetails,
    data: result,
  };
}
