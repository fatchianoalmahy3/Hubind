import React, { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { RefreshCw } from 'lucide-react';
import { Navbar } from './ui/Navbar';
import { Sidebar } from './ui/Sidebar';
import { UserRole } from './core/types/schema';
import { GoogleSheetClient } from './core/GoogleSheetClient';
import { IndexedDbSheetCache } from './core/cache/IndexedDbSheetCache';
import {
  getStoredAdminSession,
  clearAdminSession,
  AdminSessionUser,
} from './core/auth/LocalAccountAuthService';
import {
  CRUD_MODULE_NAMES,
  getDefaultModuleForRole,
  getDocumentHubDependencies,
  getModuleEntry,
  getRepositoryForModule,
  isModuleAllowedForRole,
} from './core/moduleRegistry';
import { AppleToastContainer } from './ui/AppleToastContainer';
import { OfflineIndicator } from './ui/OfflineIndicator';
import { PublicLandingPage } from './ui/PublicLandingPage';
import { PWAInstallGate } from './ui/PWAInstallGate';
import { PWAStartupSplash } from './ui/PWAStartupSplash';
import { usePWAInstall } from './hooks/usePWAInstall';
import type { DocumentHubKey } from './ui/DocumentHubPage';
import { ToastManager } from './core/ToastManager';
import {
  ConnectionGateView,
  type ConnectionVerificationState,
} from './ui/ConnectionGateView';
import { GlobalModalHost, useGlobalModals } from './ui/GlobalModalHost';

// Code-split heavy views for instant initial load
const ModulePage = lazy(() =>
  import('./ui/ModulePage').then((m) => ({ default: m.ModulePage }))
);
const WorkspaceHubPage = lazy(() =>
  import('./ui/WorkspaceHubPage').then((m) => ({ default: m.WorkspaceHubPage }))
);
const DocumentHubPage = lazy(() =>
  import('./ui/DocumentHubPage').then((m) => ({ default: m.DocumentHubPage }))
);
const DudiMonitoringRecapPage = lazy(() =>
  import('./ui/DudiMonitoringRecapPage').then((m) => ({ default: m.DudiMonitoringRecapPage }))
);

const UI_SESSION_KEY = 'hubin_ui_session';

interface SavedUiSession {
  appMode?: 'landing' | 'admin';
  currentModule?: string;
  userRole?: UserRole;
  activePortal?: 'monitoring' | 'pengajuan' | null;
}

function readSavedUiSession(): SavedUiSession {
  if (typeof window === 'undefined') return {};
  try {
    const raw =
      window.sessionStorage.getItem(UI_SESSION_KEY) ||
      window.localStorage.getItem(UI_SESSION_KEY);
    return raw ? (JSON.parse(raw) as SavedUiSession) : {};
  } catch {
    return {};
  }
}

function writeSavedUiSession(data: SavedUiSession) {
  if (typeof window === 'undefined') return;
  try {
    const serialized = JSON.stringify(data);
    window.sessionStorage.setItem(UI_SESSION_KEY, serialized);
    window.localStorage.setItem(UI_SESSION_KEY, serialized);
  } catch {
    // ignore storage quota issues
  }
}

function clearSavedUiSession() {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(UI_SESSION_KEY);
    window.localStorage.removeItem(UI_SESSION_KEY);
  } catch {
    // ignore
  }
}

function resolveInitialUiState() {
  const savedSession = typeof window !== 'undefined' ? getStoredAdminSession() : null;
  const savedUi = readSavedUiSession();
  const hash = typeof window !== 'undefined' ? window.location.hash || '' : '';

  const initialUser: AdminSessionUser | null = savedSession?.user || null;
  const initialRole: UserRole =
    (initialUser?.role as UserRole) || savedUi.userRole || 'Hubin';

  let initialPortal: 'monitoring' | 'pengajuan' | null = null;
  let initialAppMode: 'landing' | 'admin' = 'landing';
  let initialModule: string = savedUi.currentModule || getDefaultModuleForRole(initialRole);

  if (hash === '#/monitoring') {
    initialPortal = 'monitoring';
  } else if (hash === '#/pengajuan') {
    initialPortal = 'pengajuan';
  } else if (hash.startsWith('#/admin')) {
    const hashMod = hash.replace(/^#\/admin\/?/, '').split('?')[0].trim();
    if (initialUser) {
      initialAppMode = 'admin';
      if (hashMod) {
        initialModule = hashMod;
      }
    }
  } else if (savedUi.activePortal === 'monitoring' || savedUi.activePortal === 'pengajuan') {
    initialPortal = savedUi.activePortal;
  } else if (initialUser && savedUi.appMode === 'admin') {
    initialAppMode = 'admin';
  }

  if (initialUser && !isModuleAllowedForRole(initialModule, initialRole)) {
    initialModule = getDefaultModuleForRole(initialRole);
  }

  return {
    initialUser,
    initialRole,
    initialAppMode,
    initialModule,
    initialPortal,
  };
}

const MODULE_NAMES: Record<string, string> = {
  ...CRUD_MODULE_NAMES,
  rekap_monitoring_dudi: 'Rekap Monitoring DUDI / Kelas',
  doc_paket_monitoring: 'Paket Cetak Monitoring (1-Langkah)',
  doc_mou: 'Dokumen MOU DUDI',
  doc_surat_tugas: 'Dokumen Surat Tugas',
  doc_pengajuan: 'Dokumen Pengajuan PKL',
  doc_pengantaran: 'Dokumen Pengantaran PKL',
  doc_monitoring: 'Dokumen Monitoring PKL',
  doc_penarikan: 'Dokumen Penarikan PKL',
  workspace: 'Pusat Berkas & Konfigurasi Server',
};

export default function App() {
  const [initialState] = useState(resolveInitialUiState);
  const [appMode, setAppMode] = useState<'landing' | 'admin'>(initialState.initialAppMode);
  const [authReady, setAuthReady] = useState(true);
  const [currentUser, setCurrentUser] = useState<AdminSessionUser | null>(
    initialState.initialUser
  );
  const [currentModule, setCurrentModule] = useState<string>(initialState.initialModule);
  const [userRole, setUserRole] = useState<UserRole>(initialState.initialRole);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const modals = useGlobalModals(initialState.initialPortal);

  const [globalSyncing, setGlobalSyncing] = useState(false);
  const [refreshState, setRefreshState] = useState(0);
  const [moduleDrillFilter, setModuleDrillFilter] = useState<{
    targetModuleId: string;
    filter?: Record<string, any>;
    search?: string;
    nonce: number;
  } | null>(null);
  const { requiresMobileInstallGate } = usePWAInstall();

  const handleNavigateModuleWithFilter = useCallback(
    (targetModuleId: string, opts?: { filter?: Record<string, any>; search?: string }) => {
      if (!isModuleAllowedForRole(targetModuleId, userRole)) return;
      setModuleDrillFilter({
        targetModuleId,
        filter: opts?.filter,
        search: opts?.search,
        nonce: Date.now(),
      });
      setCurrentModule(targetModuleId);
    },
    [userRole]
  );

  const handleSelectModule = useCallback((moduleId: string) => {
    setModuleDrillFilter(null);
    setCurrentModule(moduleId);
  }, []);

  const googleClient = GoogleSheetClient.getInstance();
  const [configSnapshot, setConfigSnapshot] = useState(() => googleClient.getConfig());
  const [verification, setVerification] = useState<ConnectionVerificationState>(() => {
    const cfg = googleClient.getConfig();
    const hasConfigured = Boolean(cfg.spreadsheetId && cfg.gasDeployUrl);
    return {
      checking: false,
      connected: hasConfigured,
      spreadsheetId: cfg.spreadsheetId,
      spreadsheetTitle: cfg.spreadsheetName || undefined,
    };
  });

  useEffect(() => {
    writeSavedUiSession({
      appMode,
      currentModule,
      userRole,
      activePortal: modals.activePortal,
    });

    if (typeof window === 'undefined') return;
    let targetHash = '';
    if (modals.activePortal === 'monitoring') {
      targetHash = '#/monitoring';
    } else if (modals.activePortal === 'pengajuan') {
      targetHash = '#/pengajuan';
    } else if (appMode === 'admin' && currentUser) {
      targetHash = `#/admin/${currentModule}`;
    } else {
      const curr = window.location.hash || '';
      if (curr.startsWith('#/admin') || curr === '#/monitoring' || curr === '#/pengajuan') {
        targetHash = '#/';
      }
    }

    if (targetHash && window.location.hash !== targetHash) {
      try {
        window.history.replaceState(null, '', targetHash);
      } catch {
        window.location.hash = targetHash;
      }
    }
  }, [appMode, currentModule, userRole, currentUser, modals.activePortal]);

  useEffect(() => {
    const initialCfg = googleClient.getConfig();
    if (initialCfg.spreadsheetId) {
      IndexedDbSheetCache.getInstance()
        .preloadAll(initialCfg.spreadsheetId, initialCfg.activeYear)
        .catch(() => {});
    }

    googleClient.initFromFirestore();

    const unsubConfig = googleClient.addChangeListener(() => {
      setConfigSnapshot(googleClient.getConfig());
    });

    const savedSession = getStoredAdminSession();
    if (savedSession?.user) {
      setCurrentUser(savedSession.user);
      setUserRole(savedSession.user.role);
    } else {
      setCurrentUser(null);
      setAppMode('landing');
    }
    setAuthReady(true);

    return () => {
      unsubConfig();
    };
  }, []);

  const runConnectionVerification = useCallback(async () => {
    if (appMode !== 'admin' || !currentUser) return;

    const activeId = configSnapshot.spreadsheetId;
    if (!activeId) {
      setVerification({
        checking: false,
        connected: false,
        spreadsheetId: '',
        error:
          'ID Database Cloud Server untuk tahun ajaran aktif belum diatur. Masukkan konfigurasi server pada menu Konfigurasi Server.',
      });
      return;
    }

    if (!configSnapshot.gasDeployUrl) {
      setVerification({
        checking: false,
        connected: false,
        spreadsheetId: activeId,
        error:
          'Endpoint API Cloud Server ("/exec") belum diatur. Pasang endpoint API Server agar seluruh perangkat membaca dan menulis data secara konsisten.',
      });
      return;
    }

    setVerification((prev) => ({
      ...prev,
      checking: true,
      connected: true,
      spreadsheetId: activeId,
      error: undefined,
    }));

    const bootstrapped = await googleClient.bootstrapAdminTables(false).catch(() => false);
    if (bootstrapped) {
      setVerification({
        checking: false,
        connected: true,
        spreadsheetId: activeId,
        spreadsheetTitle: configSnapshot.spreadsheetName || activeId,
      });
      return;
    }

    const gasRes = await googleClient.pingGasConnection();
    if (gasRes.connected) {
      setVerification({
        checking: false,
        connected: true,
        spreadsheetId: activeId,
        spreadsheetTitle: gasRes.title || configSnapshot.spreadsheetName || activeId,
      });
      return;
    }

    setVerification({
      checking: false,
      connected: false,
      spreadsheetId: activeId,
      error:
        gasRes.error ||
        'Gagal terhubung ke Endpoint API Cloud Server. Periksa URL "/exec" dan pastikan akses endpoint tersedia.',
    });
  }, [
    appMode,
    currentUser,
    configSnapshot.spreadsheetId,
    configSnapshot.gasDeployUrl,
    configSnapshot.spreadsheetName,
  ]);

  useEffect(() => {
    runConnectionVerification();
  }, [runConnectionVerification]);

  useEffect(() => {
    if (!currentUser) return;
    if (!isModuleAllowedForRole(currentModule, userRole)) {
      setCurrentModule(getDefaultModuleForRole(userRole));
    }
  }, [currentUser, currentModule, userRole]);

  const handleLoginSuccess = (user: AdminSessionUser) => {
    const nextRole = user.role as UserRole;
    setCurrentUser(user);
    setUserRole(nextRole);
    setCurrentModule((prev) =>
      isModuleAllowedForRole(prev, nextRole) ? prev : getDefaultModuleForRole(nextRole)
    );
    setAppMode('admin');
    void googleClient.bootstrapAdminTables(false).catch(() => false);
  };

  const handleLogout = async () => {
    clearAdminSession();
    try {
      const { signOutFirebaseAdmin } = await import('./core/auth/GoogleAuthService');
      await signOutFirebaseAdmin();
    } catch {
      // ignore if auth chunk fails or already signed out
    }
    clearSavedUiSession();
    setCurrentUser(null);
    setAppMode('landing');
    ToastManager.getInstance().show(
      'Sesi Berakhir',
      'info',
      'Anda telah keluar dari portal pengelola.'
    );
  };

  const handleSyncAll = async () => {
    setGlobalSyncing(true);
    try {
      await Promise.all([
        runConnectionVerification(),
        googleClient.bootstrapAdminTables(true),
      ]);
      if (currentModule.startsWith('doc_')) {
        await Promise.all(
          getDocumentHubDependencies().map((repo) => repo.reloadFromSpreadsheet().catch(() => null))
        );
      } else if (currentModule === 'rekap_monitoring_dudi') {
        await Promise.all(
          ['dudi', 'siswa_pkl', 'siswa', 'jurusan', 'monitoring', 'sertifikat'].map((id) =>
            getModuleEntry(id).getRepository().reloadFromSpreadsheet().catch(() => null)
          )
        );
      } else if (currentModule !== 'workspace') {
        const repo = getRepositoryForModule(currentModule);
        await repo.reloadFromSpreadsheet();
      }
      setRefreshState((prev) => prev + 1);
      ToastManager.getInstance().show(
        'Data Diperbarui dari Cloud Server',
        'success',
        `Tersinkron langsung dengan Cloud Server (${verification.spreadsheetTitle || `TA ${configSnapshot.activeYear}`}).`
      );
    } catch (err: any) {
      ToastManager.getInstance().show(
        'Gagal Sinkronisasi',
        'error',
        err?.message || 'Periksa koneksi Cloud Server dan konfigurasi server.'
      );
    } finally {
      setGlobalSyncing(false);
    }
  };

  const renderActiveModule = () => {
    if (currentModule === 'workspace' && userRole === 'SuperAdmin') {
      return (
        <Suspense
          fallback={
            <div className="py-12 flex items-center justify-center text-xs text-slate-500">
              Memuat Pusat Berkas &amp; Konfigurasi Server...
            </div>
          }
        >
          <WorkspaceHubPage
            onOpenGasModal={() => modals.openModal('gas')}
            onOpenSheetConfig={() => modals.openModal('sheet_config')}
            onOpenAutoGenerate={() => modals.openModal('auto_generate')}
            onOpenWizard={() => modals.openModal('wizard')}
            onOpenTemplateManager={() => modals.openModal('template_manager')}
          />
        </Suspense>
      );
    }

    const hasConfiguredServer = Boolean(configSnapshot.spreadsheetId && configSnapshot.gasDeployUrl);
    if (!hasConfiguredServer || (!verification.checking && !verification.connected)) {
      return (
        <ConnectionGateView
          userRole={userRole}
          currentUser={currentUser}
          activeYear={configSnapshot.activeYear}
          spreadsheetId={configSnapshot.spreadsheetId}
          verification={verification}
          onRetryVerification={runConnectionVerification}
          onOpenGas={() => modals.openModal('gas')}
          onOpenSheetConfig={() => modals.openModal('sheet_config')}
          onOpenWizard={() => modals.openModal('wizard')}
          onOpenWorkspace={() => setCurrentModule('workspace')}
        />
      );
    }

    if (currentModule.startsWith('doc_')) {
      return (
        <Suspense
          fallback={
            <div className="py-12 flex items-center justify-center text-xs text-slate-500">
              Memuat Pusat Dokumen...
            </div>
          }
        >
          <DocumentHubPage
            key={`${currentModule}_${configSnapshot.spreadsheetId}`}
            activeDocKey={currentModule as DocumentHubKey}
            onSelectDocKey={(k) => setCurrentModule(k)}
            userRole={userRole}
            currentUser={currentUser}
            onOpenTemplateManager={
              userRole === 'SuperAdmin' ? () => modals.openModal('template_manager') : undefined
            }
          />
        </Suspense>
      );
    }

    if (currentModule === 'rekap_monitoring_dudi') {
      return (
        <Suspense
          fallback={
            <div className="py-12 flex items-center justify-center text-xs text-slate-500">
              Memuat Rekap Monitoring DUDI &amp; Kelas...
            </div>
          }
        >
          <DudiMonitoringRecapPage
            key={`rekap_${configSnapshot.spreadsheetId}`}
            userRole={userRole}
            currentUser={currentUser}
            refreshSignal={refreshState}
          />
        </Suspense>
      );
    }

    const safeModuleId = isModuleAllowedForRole(currentModule, userRole)
      ? currentModule
      : getDefaultModuleForRole(userRole);
    const entry = getModuleEntry(safeModuleId);

    return (
      <Suspense
        fallback={
          <div className="py-12 flex items-center justify-center text-xs text-slate-500">
            Memuat Modul {entry.metadata.title}...
          </div>
        }
      >
        <ModulePage
          key={`${entry.id}_${configSnapshot.spreadsheetId}`}
          metadata={entry.metadata}
          repository={entry.getRepository()}
          userRole={userRole}
          currentUser={currentUser}
          initialFilter={
            moduleDrillFilter && moduleDrillFilter.targetModuleId === entry.id
              ? moduleDrillFilter.filter
              : undefined
          }
          initialSearch={
            moduleDrillFilter && moduleDrillFilter.targetModuleId === entry.id
              ? moduleDrillFilter.search
              : undefined
          }
          initialQueryNonce={
            moduleDrillFilter && moduleDrillFilter.targetModuleId === entry.id
              ? moduleDrillFilter.nonce
              : 0
          }
          onNavigateModuleWithFilter={handleNavigateModuleWithFilter}
          onOpenDocsForStudent={
            entry.docShortcutModule
              ? () => setCurrentModule(entry.docShortcutModule!)
              : entry.supportsStudentDocs
                ? modals.openDocsForStudent
                : undefined
          }
          onOpenMonitoringBundle={
            entry.supportsMonitoringBundle ? () => setCurrentModule('doc_paket_monitoring') : undefined
          }
          onOpenSimulator={() => modals.openModal('simulator')}
          onOpenGas={() => modals.openModal('gas')}
          onOpenSheetConfig={() => modals.openModal('sheet_config')}
        />
      </Suspense>
    );
  };

  return (
    <div
      className={`${
        appMode === 'admin' && authReady && currentUser
          ? 'h-screen overflow-hidden'
          : 'min-h-screen'
      } bg-white flex flex-col font-sans text-slate-800 antialiased selection:bg-blue-600 selection:text-white`}
    >
      <PWAStartupSplash />
      <AppleToastContainer />
      <OfflineIndicator />

      {requiresMobileInstallGate &&
      ((appMode === 'admin' && currentUser) || modals.activeOverlay === 'login') ? (
        <PWAInstallGate
          targetTitle="Portal Pengelola Hubin"
          targetDescription="Akses Dashboard Pengelola dari perangkat mobile wajib melalui aplikasi terpasang Hubind PKL di layar utama HP Anda."
          onBack={() => {
            modals.closeOverlay();
            setAppMode('landing');
          }}
        />
      ) : appMode === 'admin' && !authReady ? (
        <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-slate-50 text-slate-600">
          <RefreshCw className="w-6 h-6 animate-spin text-blue-600" />
          <span className="text-xs font-semibold">Memulihkan sesi Admin Hubin...</span>
        </div>
      ) : appMode === 'landing' || !currentUser ? (
        <PublicLandingPage
          onOpenLogin={() => modals.openModal('login')}
          onOpenPengajuan={() => modals.openModal('student_wizard')}
          onOpenMonitoring={() => modals.openModal('teacher_monitoring')}
          currentUser={currentUser}
          onGoToDashboard={() => setAppMode('admin')}
          activeYear={configSnapshot.activeYear}
        />
      ) : (
        <>
          <Navbar
            onToggleMobileSidebar={() => setIsMobileSidebarOpen(!isMobileSidebarOpen)}
            userRole={userRole}
            onChangeUserRole={setUserRole}
            onOpenSpreadsheetConfig={() => modals.openModal('sheet_config')}
            onOpenTemplateManager={() => modals.openModal('template_manager')}
            onSyncAll={handleSyncAll}
            syncing={globalSyncing}
            onGoToLanding={() => setAppMode('landing')}
            currentUser={currentUser}
            onLogout={handleLogout}
            currentModuleName={MODULE_NAMES[currentModule] || 'Portal Pengelola'}
            isConnected={verification.connected}
          />

          <div className="flex-1 min-h-0 flex overflow-hidden">
            <Sidebar
              currentModule={currentModule}
              onSelectModule={handleSelectModule}
              userRole={userRole}
              onOpenSimulator={() => modals.openModal('simulator')}
              onOpenDocs={() => setCurrentModule('doc_paket_monitoring')}
              onOpenGas={() => modals.openModal('gas')}
              onOpenAutoGenerate={() => modals.openModal('auto_generate')}
              onOpenWizard={() => modals.openModal('wizard')}
              onOpenSheetConfig={() => modals.openModal('sheet_config')}
              onOpenTemplateManager={() => modals.openModal('template_manager')}
              onOpenAccountManager={() => modals.openModal('account')}
              isOpenMobile={isMobileSidebarOpen}
              onCloseMobile={() => setIsMobileSidebarOpen(false)}
            />

            <main className="flex-1 min-w-0 h-full overflow-y-auto bg-white px-4 sm:px-6 py-4 lg:py-5">
              <div className="max-w-[1440px] mx-auto w-full">{renderActiveModule()}</div>
            </main>
          </div>
        </>
      )}

      <GlobalModalHost
        activeOverlay={modals.activeOverlay}
        docsPreview={modals.docsPreview}
        userRole={userRole}
        currentUser={currentUser}
        onCloseOverlay={modals.closeOverlay}
        onCloseDocsPreview={modals.closeDocsPreview}
        onOpenDocsForStudent={modals.openDocsForStudent}
        onLoginSuccess={handleLoginSuccess}
        onRefreshData={() => setRefreshState((prev) => prev + 1)}
        onConfigUpdated={() => {
          runConnectionVerification();
          setRefreshState((prev) => prev + 1);
        }}
        onNavigatePengajuan={() => setCurrentModule('pengajuan')}
        onCurrentUserUpdated={(updatedUser) => {
          setCurrentUser(updatedUser);
          setUserRole(updatedUser.role);
        }}
      />
    </div>
  );
}
