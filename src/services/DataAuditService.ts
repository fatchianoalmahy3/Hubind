import {
  Dudi,
  Guru,
  PenempatanPKL,
  Pengajuan,
  Siswa,
} from '../core/types/schema';
import {
  CANONICAL_PLACEMENT_STATUSES,
  CanonicalPlacementStatus,
  canonicalizePlacementStatus,
  getCanonicalNisDigits,
  isActivePlacementStatus,
  isCanonicalPlacementStatus,
  normalizeDudiMatchKey,
  normalizeRelationText,
} from '../core/utils/relationHelpers';
import { GoogleSheetClient } from '../core/GoogleSheetClient';
import { DudiService } from './DudiService';
import { GuruService } from './GuruService';
import { JurusanService } from './JurusanService';
import { KelasService } from './KelasService';
import { MonitoringService } from './MonitoringService';
import { PengajuanService } from './PengajuanService';
import { PerizinanService } from './PerizinanService';
import { RelationSyncSummary, RelationSyncService } from './RelationSyncService';
import { SiswaPklService } from './SiswaPklService';
import { SiswaService } from './SiswaService';

export interface OrphanPlacementItem {
  row: PenempatanPKL;
  reason: string;
}

export interface DuplicatePlacementGroup {
  key: string;
  label: string;
  recommendedKeepId: string;
  rows: PenempatanPKL[];
}

export interface NonStandardStatusItem {
  row: PenempatanPKL;
  currentStatus: string;
  suggestedStatus: CanonicalPlacementStatus;
}

export interface LinkablePlacementItem {
  row: PenempatanPKL;
  updates: Partial<PenempatanPKL>;
  changesSummary: string[];
}

export interface PlacementAuditReport {
  syncedSummary: RelationSyncSummary | null;
  totalPlacements: number;
  orphanPlacements: OrphanPlacementItem[];
  duplicatePlacements: DuplicatePlacementGroup[];
  nonStandardStatuses: NonStandardStatusItem[];
  linkablePlacements: LinkablePlacementItem[];
}

export interface SiswaDuplicateEntry {
  row: Siswa;
  usageCount: number;
  hasActivePlacement: boolean;
  completenessScore: number;
}

export interface SiswaDuplicateGroup {
  groupKey: string;
  matchType: 'nis_and_nama' | 'nis_only' | 'nama_diff_nis';
  title: string;
  subtitle: string;
  recommendedKeepId: string;
  entries: SiswaDuplicateEntry[];
}

export interface SiswaDuplicateAuditReport {
  totalSiswa: number;
  nisDuplicates: SiswaDuplicateGroup[];
  sameNameDiffNis: SiswaDuplicateGroup[];
}

export interface DudiDuplicateEntry {
  row: Dudi;
  placementCount: number;
  pengajuanCount: number;
  perizinanCount: number;
  monitoringCount: number;
  totalLinks: number;
  completenessScore: number;
}

export interface DudiDuplicateGroup {
  groupKey: string;
  title: string;
  recommendedKeepId: string;
  entries: DudiDuplicateEntry[];
}

export interface DudiDuplicateAuditReport {
  totalDudi: number;
  duplicateGroups: DudiDuplicateGroup[];
}

function scoreFilledFields(obj: Record<string, any>, keys: string[]): number {
  let score = 0;
  for (const k of keys) {
    const val = String(obj?.[k] ?? '').trim();
    if (val && val !== '-' && val !== '0') {
      score += 1;
    }
  }
  return score;
}

export class DataAuditService {
  private static instance: DataAuditService;

  private constructor() {}

  public static getInstance(): DataAuditService {
    if (!DataAuditService.instance) {
      DataAuditService.instance = new DataAuditService();
    }
    return DataAuditService.instance;
  }

  /**
   * 1. Menarik data terbaru langsung dari Spreadsheet/Cloud Server,
   *    menjalankan kalkulasi ulang relasi, lalu memproduksi laporan konfirmasi audit untuk Data Siswa PKL.
   */
  public async syncAndAuditPlacements(): Promise<PlacementAuditReport> {
    const siswaSvc = SiswaService.getInstance();
    const dudiSvc = DudiService.getInstance();
    const guruSvc = GuruService.getInstance();
    const kelasSvc = KelasService.getInstance();
    const jurSvc = JurusanService.getInstance();
    const pltSvc = SiswaPklService.getInstance();
    const client = GoogleSheetClient.getInstance();

    const syncedSummary = await RelationSyncService.getInstance()
      .recalculateAllRelations({ backfillIds: true })
      .catch(() => null);

    // Fetch all relevant sheets in ONE batched roundtrip after server recalculation
    const batchOk = await client.fetchFreshBootstrapTables([
      'Master_Siswa_XI',
      'Master_DUDI',
      'Master_Guru_Pendamping',
      'Master_Kelas_Walas',
      'Master_Jurusan',
      'data_plotting',
    ]);
    if (!batchOk) {
      await Promise.all([
        siswaSvc.reloadFromSpreadsheet(),
        dudiSvc.reloadFromSpreadsheet(),
        guruSvc.reloadFromSpreadsheet(),
        kelasSvc.reloadFromSpreadsheet(),
        jurSvc.reloadFromSpreadsheet(),
        pltSvc.reloadFromSpreadsheet(),
      ]);
    }

    const [siswaList, dudiList, guruList, placements] = await Promise.all([
      siswaSvc.getAll(),
      dudiSvc.getAll(),
      guruSvc.getAll(),
      pltSvc.getAll(),
    ]);

    const siswaByNis = new Map<string, Siswa>();
    const siswaNameCount = new Map<string, number>();
    const siswaUniqueByName = new Map<string, Siswa>();
    for (const s of siswaList) {
      const nisDigits = getCanonicalNisDigits(s.nis);
      if (nisDigits && !siswaByNis.has(nisDigits)) {
        siswaByNis.set(nisDigits, s);
      }
      const normName = normalizeRelationText(s.nama);
      if (normName) {
        const cnt = (siswaNameCount.get(normName) || 0) + 1;
        siswaNameCount.set(normName, cnt);
        if (cnt === 1) siswaUniqueByName.set(normName, s);
        else siswaUniqueByName.delete(normName);
      }
    }

    const dudiById = new Map<string, Dudi>();
    const dudiByExactName = new Map<string, Dudi>();
    const dudiNormCount = new Map<string, number>();
    const dudiByNormKey = new Map<string, Dudi>();
    for (const d of dudiList) {
      if (d.id) dudiById.set(d.id, d);
      const exactKey = normalizeRelationText(d.namaDudi);
      if (exactKey && !dudiByExactName.has(exactKey)) {
        dudiByExactName.set(exactKey, d);
      }
      const normKey = normalizeDudiMatchKey(d.namaDudi);
      if (normKey) {
        const cnt = (dudiNormCount.get(normKey) || 0) + 1;
        dudiNormCount.set(normKey, cnt);
        if (cnt === 1) dudiByNormKey.set(normKey, d);
        else dudiByNormKey.delete(normKey);
      }
    }

    const guruById = new Map<string, Guru>();
    const guruByName = new Map<string, Guru>();
    const guruNameCount = new Map<string, number>();
    for (const g of guruList) {
      if (g.id) guruById.set(g.id, g);
      const gk = normalizeRelationText(g.nama);
      if (gk) {
        const cnt = (guruNameCount.get(gk) || 0) + 1;
        guruNameCount.set(gk, cnt);
        if (cnt === 1) guruByName.set(gk, g);
        else guruByName.delete(gk);
      }
    }

    const orphanPlacements: OrphanPlacementItem[] = [];
    const nonStandardStatuses: NonStandardStatusItem[] = [];
    const linkablePlacements: LinkablePlacementItem[] = [];
    const activeByStudentKey = new Map<string, PenempatanPKL[]>();

    for (const p of placements) {
      const nisDigits = getCanonicalNisDigits(p.nis);
      const namaNorm = normalizeRelationText(p.namaSiswa);

      // Condition 1: Match by NIS first
      let matchedSiswa = nisDigits ? siswaByNis.get(nisDigits) : undefined;
      // Condition 2: Fallback by Name ONLY when Name is unique in Master Siswa
      if (!matchedSiswa && namaNorm && siswaNameCount.get(namaNorm) === 1) {
        matchedSiswa = siswaUniqueByName.get(namaNorm);
      }

      if (!matchedSiswa) {
        const hasNameDuplicates = namaNorm && (siswaNameCount.get(namaNorm) || 0) > 1;
        orphanPlacements.push({
          row: p,
          reason: hasNameDuplicates
            ? 'NIS tidak ditemukan di Master Siswa dan terdapat lebih dari 1 siswa bernama sama'
            : nisDigits
              ? `NIS ${p.nis} tidak terdaftar di Master Siswa (kemungkinan sudah dihapus di Spreadsheet)`
              : 'NIS kosong & nama siswa tidak ditemukan di Master Siswa',
        });
      }

      // Check non-standard Status_Penempatan
      if (!isCanonicalPlacementStatus(p.statusPenempatan)) {
        const suggestedStatus = canonicalizePlacementStatus(p.statusPenempatan) || 'Sedang Berjalan';
        nonStandardStatuses.push({
          row: p,
          currentStatus: String(p.statusPenempatan || '').trim() || '(Kosong)',
          suggestedStatus,
        });
      }

      // Collect linkable student / DUDI / guru improvements
      const linkPatch: Partial<PenempatanPKL> = {};
      const changesSummary: string[] = [];

      if (matchedSiswa) {
        const masterNis = String(matchedSiswa.nis || '').trim();
        if (masterNis && getCanonicalNisDigits(masterNis) !== nisDigits) {
          linkPatch.nis = masterNis;
          changesSummary.push(`NIS → ${masterNis}`);
        }
        if (
          matchedSiswa.nama &&
          normalizeRelationText(matchedSiswa.nama) !== normalizeRelationText(p.namaSiswa)
        ) {
          linkPatch.namaSiswa = matchedSiswa.nama;
          changesSummary.push(`Nama → ${matchedSiswa.nama}`);
        }
      }

      const matchedDudi =
        (p.idDudi ? dudiById.get(p.idDudi) : undefined) ||
        (p.namaDudi ? dudiByExactName.get(normalizeRelationText(p.namaDudi)) : undefined) ||
        (p.namaDudi && dudiNormCount.get(normalizeDudiMatchKey(p.namaDudi)) === 1
          ? dudiByNormKey.get(normalizeDudiMatchKey(p.namaDudi))
          : undefined);

      if (matchedDudi) {
        if (p.idDudi !== matchedDudi.id) {
          linkPatch.idDudi = matchedDudi.id;
          changesSummary.push(`Tautan ID DUDI (${matchedDudi.id})`);
        }
        if (
          matchedDudi.namaDudi &&
          normalizeRelationText(matchedDudi.namaDudi) !== normalizeRelationText(p.namaDudi)
        ) {
          linkPatch.namaDudi = matchedDudi.namaDudi;
          changesSummary.push(`Nama DUDI → ${matchedDudi.namaDudi}`);
        }
      }

      const matchedGuru =
        (p.idGuruPendamping ? guruById.get(p.idGuruPendamping) : undefined) ||
        (p.guruPendamping && guruNameCount.get(normalizeRelationText(p.guruPendamping)) === 1
          ? guruByName.get(normalizeRelationText(p.guruPendamping))
          : undefined) ||
        (matchedDudi?.idGuruPendamping ? guruById.get(matchedDudi.idGuruPendamping) : undefined) ||
        (matchedDudi?.guruPendamping &&
        guruNameCount.get(normalizeRelationText(matchedDudi.guruPendamping)) === 1
          ? guruByName.get(normalizeRelationText(matchedDudi.guruPendamping))
          : undefined);

      if (matchedGuru) {
        if (p.idGuruPendamping !== matchedGuru.id) {
          linkPatch.idGuruPendamping = matchedGuru.id;
          changesSummary.push(`Tautan ID Guru`);
        }
        if (
          matchedGuru.nama &&
          (!p.guruPendamping ||
            p.guruPendamping === '-' ||
            normalizeRelationText(matchedGuru.nama) !== normalizeRelationText(p.guruPendamping))
        ) {
          linkPatch.guruPendamping = matchedGuru.nama;
          changesSummary.push(`Pendamping → ${matchedGuru.nama}`);
        }
      }

      if (Object.keys(linkPatch).length > 0) {
        linkablePlacements.push({
          row: p,
          updates: linkPatch,
          changesSummary,
        });
      }

      // Track potential duplicate active placements using 2-condition key (NIS + Nama)
      if (isActivePlacementStatus(p.statusPenempatan)) {
        const dupKey = nisDigits
          ? `nis:${nisDigits}`
          : namaNorm
            ? `nama:${namaNorm}`
            : '';
        if (dupKey) {
          const list = activeByStudentKey.get(dupKey) || [];
          list.push(p);
          activeByStudentKey.set(dupKey, list);
        }
      }
    }

    const duplicatePlacements: DuplicatePlacementGroup[] = [];
    for (const [key, list] of activeByStudentKey.entries()) {
      if (list.length < 2) continue;
      // Only flag true duplicates: same NIS OR if NIS missing, exact same name
      const sorted = [...list].sort((a, b) => {
        const aCanonical = isCanonicalPlacementStatus(a.statusPenempatan) ? 1 : 0;
        const bCanonical = isCanonicalPlacementStatus(b.statusPenempatan) ? 1 : 0;
        if (bCanonical !== aCanonical) return bCanonical - aCanonical;
        const aScore = scoreFilledFields(a, ['nis', 'idDudi', 'namaDudi', 'guruPendamping', 'tanggalBerangkat']);
        const bScore = scoreFilledFields(b, ['nis', 'idDudi', 'namaDudi', 'guruPendamping', 'tanggalBerangkat']);
        return bScore - aScore;
      });
      const first = sorted[0];
      duplicatePlacements.push({
        key,
        label: `${first.namaSiswa || '-'} (${first.nis || 'Tanpa NIS'})`,
        recommendedKeepId: first.id,
        rows: sorted,
      });
    }

    return {
      syncedSummary,
      totalPlacements: placements.length,
      orphanPlacements,
      duplicatePlacements,
      nonStandardStatuses,
      linkablePlacements,
    };
  }

  /**
   * 2. Cek Duplikat Master Siswa dengan 2 Kondisi (NIS & Nama):
   *    - Kelompok 1: NIS Sama (Duplikat Pasti) — baik nama identik maupun selisih penulisan.
   *    - Kelompok 2: Nama Sama tapi NIS Berbeda (Perlu Verifikasi Manual karena bisa 2 siswa kembar nama).
   */
  public async auditMasterSiswa(): Promise<SiswaDuplicateAuditReport> {
    const siswaSvc = SiswaService.getInstance();
    const pltSvc = SiswaPklService.getInstance();
    const pgSvc = PengajuanService.getInstance();
    const pzSvc = PerizinanService.getInstance();
    const client = GoogleSheetClient.getInstance();

    const batchOk = await client.fetchFreshBootstrapTables([
      'Master_Siswa_XI',
      'data_plotting',
      'Data_Pengajuan_PKL',
      'Data_Perizinan_PKL',
    ]);
    if (!batchOk) {
      await Promise.all([
        siswaSvc.reloadFromSpreadsheet(),
        pltSvc.reloadFromSpreadsheet(),
        pgSvc.reloadFromSpreadsheet(),
        pzSvc.reloadFromSpreadsheet(),
      ]);
    }

    const [siswaList, placements, pengajuanList, perizinanList] = await Promise.all([
      siswaSvc.getAll(),
      pltSvc.getAll(),
      pgSvc.getAll(),
      pzSvc.getAll(),
    ]);

    const activePltNis = new Set<string>();
    const usageCountByNis = new Map<string, number>();

    for (const p of placements) {
      const d = getCanonicalNisDigits(p.nis);
      if (!d) continue;
      usageCountByNis.set(d, (usageCountByNis.get(d) || 0) + 1);
      if (isActivePlacementStatus(p.statusPenempatan)) activePltNis.add(d);
    }
    for (const pg of pengajuanList) {
      const d = getCanonicalNisDigits(pg.nis);
      if (d) usageCountByNis.set(d, (usageCountByNis.get(d) || 0) + 1);
    }
    for (const pz of perizinanList) {
      const d = getCanonicalNisDigits(pz.nis);
      if (d) usageCountByNis.set(d, (usageCountByNis.get(d) || 0) + 1);
    }

    const buildEntry = (row: Siswa): SiswaDuplicateEntry => {
      const d = getCanonicalNisDigits(row.nis);
      return {
        row,
        usageCount: d ? usageCountByNis.get(d) || 0 : 0,
        hasActivePlacement: d ? activePltNis.has(d) : false,
        completenessScore: scoreFilledFields(row, [
          'nis',
          'nik',
          'nama',
          'kelas',
          'jurusan',
          'noHpSiswa',
          'alamatDomisili',
          'namaOrtuWali',
          'noOrtuWali',
        ]),
      };
    };

    const byNisMap = new Map<string, Siswa[]>();
    const byNameMap = new Map<string, Siswa[]>();

    for (const s of siswaList) {
      const nisDigits = getCanonicalNisDigits(s.nis);
      const namaNorm = normalizeRelationText(s.nama);
      if (nisDigits) {
        const arr = byNisMap.get(nisDigits) || [];
        arr.push(s);
        byNisMap.set(nisDigits, arr);
      }
      if (namaNorm) {
        const arr = byNameMap.get(namaNorm) || [];
        arr.push(s);
        byNameMap.set(namaNorm, arr);
      }
    }

    const nisDuplicates: SiswaDuplicateGroup[] = [];
    for (const [nisDigits, rows] of byNisMap.entries()) {
      if (rows.length < 2) continue;
      const entries = rows.map(buildEntry).sort((a, b) => {
        if (a.hasActivePlacement !== b.hasActivePlacement) return a.hasActivePlacement ? -1 : 1;
        if (b.completenessScore !== a.completenessScore) return b.completenessScore - a.completenessScore;
        return (
          ((a.row as any)._sheetRowNumber || 999999) -
          ((b.row as any)._sheetRowNumber || 999999)
        );
      });
      const distinctNames = new Set(rows.map((r) => normalizeRelationText(r.nama)).filter(Boolean));
      const allSameName = distinctNames.size <= 1;
      nisDuplicates.push({
        groupKey: `nis:${nisDigits}`,
        matchType: allSameName ? 'nis_and_nama' : 'nis_only',
        title: `${entries[0].row.nama || '-'} (${entries[0].row.nis || nisDigits})`,
        subtitle: allSameName
          ? `NIS & Nama identik (${rows.length} baris)`
          : `NIS identik namun penulisan Nama berbeda (${rows.length} baris)`,
        recommendedKeepId: entries[0].row.id,
        entries,
      });
    }

    const sameNameDiffNis: SiswaDuplicateGroup[] = [];
    for (const [namaNorm, rows] of byNameMap.entries()) {
      if (rows.length < 2) continue;
      const distinctNis = new Set(rows.map((r) => getCanonicalNisDigits(r.nis)));
      // Skip groups already fully explained by identical NIS
      if (distinctNis.size <= 1 && !distinctNis.has('')) continue;

      const entries = rows.map(buildEntry).sort((a, b) => {
        if (a.hasActivePlacement !== b.hasActivePlacement) return a.hasActivePlacement ? -1 : 1;
        return b.completenessScore - a.completenessScore;
      });
      sameNameDiffNis.push({
        groupKey: `name:${namaNorm}`,
        matchType: 'nama_diff_nis',
        title: entries[0].row.nama || namaNorm,
        subtitle: `Nama sama ditemukan di ${rows.length} baris dengan NIS berbeda / kosong — pastikan bukan 2 siswa berbeda`,
        recommendedKeepId: entries[0].row.id,
        entries,
      });
    }

    return {
      totalSiswa: siswaList.length,
      nisDuplicates,
      sameNameDiffNis,
    };
  }

  /**
   * 3. Cek Duplikat Master DUDI berdasarkan nama perusahaan ternormalisasi (PT./CV./UD., spasi, tanda baca)
   *    beserta hitungan relasi di Pengajuan, Perizinan, Plotting PKL, dan Monitoring.
   */
  public async auditMasterDudi(): Promise<DudiDuplicateAuditReport> {
    const dudiSvc = DudiService.getInstance();
    const pltSvc = SiswaPklService.getInstance();
    const pgSvc = PengajuanService.getInstance();
    const pzSvc = PerizinanService.getInstance();
    const monSvc = MonitoringService.getInstance();
    const client = GoogleSheetClient.getInstance();

    const batchOk = await client.fetchFreshBootstrapTables([
      'Master_DUDI',
      'data_plotting',
      'Data_Pengajuan_PKL',
      'Data_Perizinan_PKL',
      'Monitoring_5_Tahap',
    ]);
    if (!batchOk) {
      await Promise.all([
        dudiSvc.reloadFromSpreadsheet(),
        pltSvc.reloadFromSpreadsheet(),
        pgSvc.reloadFromSpreadsheet(),
        pzSvc.reloadFromSpreadsheet(),
        monSvc.reloadFromSpreadsheet(),
      ]);
    }

    const [dudiList, placements, pengajuanList, perizinanList, monitorings] = await Promise.all([
      dudiSvc.getAll(),
      pltSvc.getAll(),
      pgSvc.getAll(),
      pzSvc.getAll(),
      monSvc.getAll(),
    ]);

    const grouped = new Map<string, Dudi[]>();
    for (const d of dudiList) {
      const key = normalizeDudiMatchKey(d.namaDudi);
      if (!key) continue;
      const arr = grouped.get(key) || [];
      arr.push(d);
      grouped.set(key, arr);
    }

    const matchChildDudi = (child: any, d: Dudi, groupSize: number): boolean => {
      const cId = String(child?.idDudi ?? child?.ID_DUDI ?? '').trim();
      if (cId) return cId === d.id;
      if (groupSize > 1) {
        // When idDudi is missing, match exact raw namaDudi to distinguish distinct spellings in the group
        return (
          normalizeRelationText(child?.namaDudi ?? child?.dudiTujuan) ===
          normalizeRelationText(d.namaDudi)
        );
      }
      return false;
    };

    const duplicateGroups: DudiDuplicateGroup[] = [];
    for (const [key, rows] of grouped.entries()) {
      if (rows.length < 2) continue;
      const entries: DudiDuplicateEntry[] = rows
        .map((d) => {
          const placementCount = placements.filter((p) => matchChildDudi(p, d, rows.length)).length;
          const pengajuanCount = pengajuanList.filter((pg) => matchChildDudi(pg, d, rows.length)).length;
          const perizinanCount = perizinanList.filter((pz) => matchChildDudi(pz, d, rows.length)).length;
          const monitoringCount = monitorings.filter((m) => matchChildDudi(m, d, rows.length)).length;
          const totalLinks = placementCount + pengajuanCount + perizinanCount + monitoringCount;
          const completenessScore = scoreFilledFields(d, [
            'namaDudi',
            'alamat',
            'wilayahKota',
            'namaPemimpin',
            'namaPic',
            'noTelpDudi',
            'guruPendamping',
            'bidangKeahlian',
            'kuotaMaksimal',
          ]);
          return {
            row: d,
            placementCount,
            pengajuanCount,
            perizinanCount,
            monitoringCount,
            totalLinks,
            completenessScore,
          };
        })
        .sort((a, b) => {
          if (b.totalLinks !== a.totalLinks) return b.totalLinks - a.totalLinks;
          if (b.completenessScore !== a.completenessScore) return b.completenessScore - a.completenessScore;
          return (
            ((a.row as any)._sheetRowNumber || 999999) -
            ((b.row as any)._sheetRowNumber || 999999)
          );
        });

      duplicateGroups.push({
        groupKey: key,
        title: entries[0].row.namaDudi || key,
        recommendedKeepId: entries[0].row.id,
        entries,
      });
    }

    return {
      totalDudi: dudiList.length,
      duplicateGroups,
    };
  }

  public async applyPlacementDeletes(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const count = await SiswaPklService.getInstance().bulkDelete(ids, { silentToast: true });
    await RelationSyncService.getInstance()
      .syncAfterMutation('siswa_pkl', 'delete')
      .catch(() => {});
    return count;
  }

  public async applyPlacementPatches(
    patches: Array<{ id: string; updates: Partial<PenempatanPKL> }>
  ): Promise<number> {
    if (patches.length === 0) return 0;
    const count = await SiswaPklService.getInstance().bulkUpdateMany(patches, { silentToast: true });
    await RelationSyncService.getInstance()
      .syncAfterMutation('siswa_pkl', 'update')
      .catch(() => {});
    return count;
  }

  public async applySiswaDuplicateDeletes(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const count = await SiswaService.getInstance().bulkDelete(ids, { silentToast: true });
    await RelationSyncService.getInstance()
      .syncAfterMutation('siswa', 'delete')
      .catch(() => {});
    return count;
  }

  /**
   * Gabung & Hapus Duplikat DUDI:
   * - Memindahkan seluruh relasi Pengajuan, Perizinan, Data Siswa PKL, dan Monitoring ke DUDI Induk (`keepDudi`),
   * - Kemudian menghapus baris DUDI duplikat dengan aman.
   */
  public async mergeAndDeleteDuplicateDudis(
    groups: Array<{ keepDudi: Dudi; removeDudis: Dudi[] }>
  ): Promise<{ repointedRows: number; deletedDudis: number }> {
    const validGroups = groups.filter((g) => g.keepDudi && g.removeDudis.length > 0);
    if (validGroups.length === 0) return { repointedRows: 0, deletedDudis: 0 };

    const dudiSvc = DudiService.getInstance();
    const pltSvc = SiswaPklService.getInstance();
    const pgSvc = PengajuanService.getInstance();
    const pzSvc = PerizinanService.getInstance();
    const monSvc = MonitoringService.getInstance();

    const [placements, pengajuanList, perizinanList, monitorings] = await Promise.all([
      pltSvc.getAll(),
      pgSvc.getAll(),
      pzSvc.getAll(),
      monSvc.getAll(),
    ]);

    const pltPatches: Array<{ id: string; updates: Partial<PenempatanPKL> }> = [];
    const pgPatches: Array<{ id: string; updates: Partial<Pengajuan> }> = [];
    const pzPatches: Array<{ id: string; updates: Record<string, any> }> = [];
    const monPatches: Array<{ id: string; updates: Record<string, any> }> = [];
    const dudiIdsToDelete: string[] = [];

    for (const { keepDudi, removeDudis } of validGroups) {
      const removeIdSet = new Set(removeDudis.map((d) => d.id));
      const removeNameSet = new Set(
        removeDudis.map((d) => normalizeRelationText(d.namaDudi)).filter(Boolean)
      );
      for (const rd of removeDudis) dudiIdsToDelete.push(rd.id);

      const referencesRemoved = (row: any): boolean => {
        const rId = String(row?.idDudi ?? '').trim();
        if (rId && removeIdSet.has(rId)) return true;
        const rName = normalizeRelationText(row?.namaDudi ?? row?.dudiTujuan);
        return !rId && Boolean(rName) && removeNameSet.has(rName);
      };

      for (const p of placements) {
        if (!referencesRemoved(p)) continue;
        const updates: Partial<PenempatanPKL> = {
          idDudi: keepDudi.id,
          namaDudi: keepDudi.namaDudi,
        };
        if (keepDudi.idGuruPendamping && !p.idGuruPendamping) {
          updates.idGuruPendamping = keepDudi.idGuruPendamping;
        }
        if (keepDudi.guruPendamping && (!p.guruPendamping || p.guruPendamping === '-')) {
          updates.guruPendamping = keepDudi.guruPendamping;
        }
        pltPatches.push({ id: p.id, updates });
      }

      for (const pg of pengajuanList) {
        if (!referencesRemoved(pg)) continue;
        const updates: Partial<Pengajuan> = {
          idDudi: keepDudi.id,
          dudiTujuan: keepDudi.namaDudi,
        };
        if (keepDudi.alamat && (!pg.alamatDudi || pg.alamatDudi === '-')) {
          updates.alamatDudi = keepDudi.alamat;
        }
        if (keepDudi.idGuruPendamping && !pg.idGuruPendamping) {
          updates.idGuruPendamping = keepDudi.idGuruPendamping;
        }
        if (keepDudi.guruPendamping && (!pg.guruPendamping || pg.guruPendamping === '-')) {
          updates.guruPendamping = keepDudi.guruPendamping;
        }
        pgPatches.push({ id: pg.id, updates });
      }

      for (const pz of perizinanList) {
        if (!referencesRemoved(pz)) continue;
        const updates: Record<string, any> = {
          idDudi: keepDudi.id,
          dudiTujuan: keepDudi.namaDudi,
        };
        if (keepDudi.alamat && (!pz.alamatDudi || pz.alamatDudi === '-')) {
          updates.alamatDudi = keepDudi.alamat;
        }
        pzPatches.push({ id: pz.id, updates });
      }

      for (const m of monitorings) {
        if (!referencesRemoved(m)) continue;
        const updates: Record<string, any> = {
          idDudi: keepDudi.id,
          dudiTujuan: keepDudi.namaDudi,
        };
        if (keepDudi.alamat && (!m.alamatDudi || m.alamatDudi === '-')) {
          updates.alamatDudi = keepDudi.alamat;
        }
        monPatches.push({ id: m.id, updates });
      }
    }

    const silent = { silentToast: true };
    const [uPlt, uPg, uPz, uMon] = await Promise.all([
      pltPatches.length ? pltSvc.bulkUpdateMany(pltPatches, silent) : 0,
      pgPatches.length ? pgSvc.bulkUpdateMany(pgPatches, silent) : 0,
      pzPatches.length ? pzSvc.bulkUpdateMany(pzPatches, silent) : 0,
      monPatches.length ? monSvc.bulkUpdateMany(monPatches, silent) : 0,
    ]);

    const deletedDudis = dudiIdsToDelete.length
      ? await dudiSvc.bulkDelete(dudiIdsToDelete, silent)
      : 0;

    await RelationSyncService.getInstance()
      .syncAfterMutation('dudi', 'update')
      .catch(() => {});

    return {
      repointedRows: uPlt + uPg + uPz + uMon,
      deletedDudis,
    };
  }
}

export { CANONICAL_PLACEMENT_STATUSES };
