import { useEffect, useMemo, useState } from 'react';
import type { AdminSessionUser } from '../core/auth/LocalAccountAuthService';
import type { Guru, Jurusan, Siswa, UserRole } from '../core/types/schema';
import {
  matchAnyJurusanItem,
  matchJurusanItem,
  resolveKakomliJurusans,
} from '../core/utils/jurusanHelpers';
import { stripNisSymbols } from '../core/utils/nisHelpers';
import { GuruService } from '../services/GuruService';
import { JurusanService } from '../services/JurusanService';
import { SiswaService } from '../services/SiswaService';

interface UseKakomliScopeParams {
  userRole: UserRole;
  currentUser?: AdminSessionUser | null;
  enabled: boolean;
  matchMode?: 'jurusan_self' | 'student_jurusan';
}

export function useKakomliScope<T extends { id: string }>({
  userRole,
  currentUser = null,
  enabled,
  matchMode = 'student_jurusan',
}: UseKakomliScopeParams) {
  const isKakomliScopedModule = userRole === 'Kakomli' && enabled;

  const [scopeJurusanList, setScopeJurusanList] = useState<Jurusan[]>(() => {
    if (!isKakomliScopedModule) return [];
    const svc = JurusanService.getInstance();
    svc.tryHydrateSync();
    return svc.querySync({}, { column: null, direction: 'asc' }, 1, 1000, '').filteredData || [];
  });

  const [scopeGuruList, setScopeGuruList] = useState<Guru[]>(() => {
    if (!isKakomliScopedModule) return [];
    const svc = GuruService.getInstance();
    svc.tryHydrateSync();
    return svc.querySync({}, { column: null, direction: 'asc' }, 1, 1000, '').filteredData || [];
  });

  const [scopeSiswaList, setScopeSiswaList] = useState<Siswa[]>(() => {
    if (!isKakomliScopedModule) return [];
    const svc = SiswaService.getInstance();
    svc.tryHydrateSync();
    return svc.querySync({}, { column: null, direction: 'asc' }, 1, 5000, '').filteredData || [];
  });

  useEffect(() => {
    if (!isKakomliScopedModule) return;
    let active = true;
    const jurSvc = JurusanService.getInstance();
    const guruSvc = GuruService.getInstance();
    const siswaSvc = SiswaService.getInstance();

    const syncLocalFromRepos = () => {
      if (!active) return;
      jurSvc.tryHydrateSync();
      guruSvc.tryHydrateSync();
      siswaSvc.tryHydrateSync();
      setScopeJurusanList(
        jurSvc.querySync({}, { column: null, direction: 'asc' }, 1, 1000, '').filteredData || []
      );
      setScopeGuruList(
        guruSvc.querySync({}, { column: null, direction: 'asc' }, 1, 1000, '').filteredData || []
      );
      setScopeSiswaList(
        siswaSvc.querySync({}, { column: null, direction: 'asc' }, 1, 5000, '').filteredData || []
      );
    };

    Promise.all([
      jurSvc.getAll().catch(() => [] as Jurusan[]),
      guruSvc.getAll().catch(() => [] as Guru[]),
      siswaSvc.getAll().catch(() => [] as Siswa[]),
    ]).then(([jRows, gRows, sRows]) => {
      if (!active) return;
      setScopeJurusanList(jRows);
      setScopeGuruList(gRows);
      setScopeSiswaList(sRows);
    });

    const unsubJ = jurSvc.onDataUpdated(syncLocalFromRepos);
    const unsubG = guruSvc.onDataUpdated(syncLocalFromRepos);
    const unsubS = siswaSvc.onDataUpdated(syncLocalFromRepos);

    return () => {
      active = false;
      unsubJ();
      unsubG();
      unsubS();
    };
  }, [isKakomliScopedModule]);

  const matchedKakomliJurusans = useMemo(() => {
    if (!isKakomliScopedModule) return [];
    return resolveKakomliJurusans(currentUser, scopeJurusanList, scopeGuruList);
  }, [isKakomliScopedModule, currentUser, scopeJurusanList, scopeGuruList]);

  const siswaJurusanByNis = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of scopeSiswaList) {
      const jurVal = String(s.jurusan || s.idJurusan || '').trim();
      if (!jurVal) continue;
      const digits = stripNisSymbols(s.nis);
      if (digits && !map.has(digits)) map.set(digits, jurVal);
      const raw = String(s.nis || '').trim();
      if (raw && !map.has(raw)) map.set(raw, jurVal);
    }
    return map;
  }, [scopeSiswaList]);

  const kakomliRowPredicate = useMemo<((row: T) => boolean) | undefined>(() => {
    if (!isKakomliScopedModule || matchedKakomliJurusans.length === 0) return undefined;
    return (row: T) => {
      const item = row as Record<string, any>;
      if (matchMode === 'jurusan_self') {
        return matchedKakomliJurusans.some(
          (jur) =>
            (jur.id && item.id === jur.id) ||
            matchJurusanItem(item.kode || item.nama || item.id, jur)
        );
      }
      const nisDigits = stripNisSymbols(item.nis);
      const nisRaw = String(item.nis || '').trim();
      const rawJurusan =
        item.jurusan ||
        item.idJurusan ||
        (nisDigits ? siswaJurusanByNis.get(nisDigits) : undefined) ||
        (nisRaw ? siswaJurusanByNis.get(nisRaw) : undefined);
      return matchAnyJurusanItem(rawJurusan, matchedKakomliJurusans);
    };
  }, [isKakomliScopedModule, matchedKakomliJurusans, matchMode, siswaJurusanByNis]);

  return {
    isKakomliScopedModule,
    matchedKakomliJurusans,
    kakomliRowPredicate,
  };
}
