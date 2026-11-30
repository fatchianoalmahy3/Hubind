import { ToastManager } from './ToastManager';
import { GoogleDriveSheetService } from './GoogleDriveSheetService';
import {
  WorkspaceConfigStore,
  EMPTY_WORKSPACE_CONFIG,
  EMPTY_DEFAULT_TEMPLATES,
  PersistedWorkspaceConfig,
  normalizeMonitoringStageControl,
} from './firebase/WorkspaceConfigStore';
import { DEFAULT_MONITORING_STAGE_CONTROL, type MonitoringStageControl } from './types/schema';
import type { Unsubscribe } from 'firebase/firestore';
import { normalizeGasUrl } from './utils/safeFetchJson';
import { IndexedDbSheetCache } from './cache/IndexedDbSheetCache';
import { SheetSnapshotCache } from './sheets/SheetSnapshotCache';
import { SheetRestTransport, type SheetTransportContext } from './sheets/SheetRestTransport';
import {
  type AcademicYearConfig,
  type WorkspaceConfigMutableHost,
  type WorkspaceTemplateConfig,
  addNewAcademicYearAction,
  createYearlySpreadsheetWithRolloverAction,
  saveCentralConfigAction,
  switchAcademicYearAction,
  testConnectionAction,
  triggerAutoGenerateAllSheetsAndFormAction,
  updateCentralLinksAction,
  updateMonitoringStageControlAction,
  updateTemplatesAction,
} from './sheets/WorkspaceYearConfigActions';

export type { AcademicYearConfig, WorkspaceTemplateConfig };

export interface SheetConnectionConfig {
  activeYear: string;
  spreadsheetId: string;
  spreadsheetName: string;
  spreadsheetUrl: string;
  gasDeployUrl: string;
  driveFolderUrl: string;
  isLiveConnected: boolean;
  isFirestoreHydrated: boolean;
  lastTestedAt: string | null;
  academicYears: AcademicYearConfig[];
  templates: WorkspaceTemplateConfig[];
  monitoringStageControl: MonitoringStageControl;
}

export class GoogleSheetClient {
  private static instance: GoogleSheetClient;
  private activeYear: string = EMPTY_WORKSPACE_CONFIG.activeYear;
  private spreadsheetId: string = '';
  private spreadsheetName: string = '';
  private spreadsheetUrl: string = '';
  private gasDeployUrl: string = '';
  private driveFolderUrl: string = '';
  private isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private academicYears: AcademicYearConfig[] = [];
  private templates: WorkspaceTemplateConfig[] = [...EMPTY_DEFAULT_TEMPLATES];
  private monitoringStageControl: MonitoringStageControl = {
    ...DEFAULT_MONITORING_STAGE_CONTROL,
    unlockedStages: [...DEFAULT_MONITORING_STAGE_CONTROL.unlockedStages],
  };
  private isFirestoreHydrated: boolean = false;
  private lastTestedAt: string | null = null;
  private unsubscribeFirestore: Unsubscribe | null = null;
  private initFirestorePromise: Promise<void> | null = null;
  private listeners: Array<() => void> = [];

  private readonly snapshotCache: SheetSnapshotCache;
  private readonly transport: SheetRestTransport;

  private constructor() {
    this.snapshotCache = new SheetSnapshotCache((sheetName) => {
      this.invalidateClientSheetCache(sheetName, true);
    });
    this.transport = new SheetRestTransport(this.snapshotCache);

    const cachedCfg = WorkspaceConfigStore.readCachedConfigSync();
    if (cachedCfg) {
      this.hydrateSyncFromCachedConfig(cachedCfg);
      if (this.spreadsheetId) {
        IndexedDbSheetCache.getInstance()
          .preloadAll(this.spreadsheetId, this.activeYear)
          .catch(() => {});
      }
    }

    this.initFromFirestore();

    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.isOnline = true;
        ToastManager.getInstance().show(
          'Koneksi Internet Aktif',
          'info',
          'Sistem siap menyinkronkan data langsung ke Database Cloud Server.'
        );
      });

      window.addEventListener('offline', () => {
        this.isOnline = false;
        ToastManager.getInstance().show(
          'Koneksi Internet Terputus',
          'error',
          'Operasi baca/tulis Cloud Server membutuhkan koneksi internet aktif.'
        );
      });
    }
  }

  public static getInstance(): GoogleSheetClient {
    if (!GoogleSheetClient.instance) {
      GoogleSheetClient.instance = new GoogleSheetClient();
    }
    return GoogleSheetClient.instance;
  }

  private getTransportContext(): SheetTransportContext {
    return {
      activeYear: this.activeYear,
      spreadsheetId: this.spreadsheetId,
      gasDeployUrl: this.gasDeployUrl,
      isOnline: this.isOnline,
    };
  }

  private getConfigMutableHost(): WorkspaceConfigMutableHost {
    return {
      getState: () => ({
        activeYear: this.activeYear,
        spreadsheetId: this.spreadsheetId,
        spreadsheetName: this.spreadsheetName,
        spreadsheetUrl: this.spreadsheetUrl,
        gasDeployUrl: this.gasDeployUrl,
        driveFolderUrl: this.driveFolderUrl,
        isOnline: this.isOnline,
        academicYears: this.academicYears,
        templates: this.templates,
        monitoringStageControl: this.monitoringStageControl,
      }),
      setState: (patch) => {
        if (patch.activeYear !== undefined) this.activeYear = patch.activeYear;
        if (patch.spreadsheetId !== undefined) this.spreadsheetId = patch.spreadsheetId;
        if (patch.spreadsheetName !== undefined) this.spreadsheetName = patch.spreadsheetName;
        if (patch.spreadsheetUrl !== undefined) this.spreadsheetUrl = patch.spreadsheetUrl;
        if (patch.gasDeployUrl !== undefined) this.gasDeployUrl = patch.gasDeployUrl;
        if (patch.driveFolderUrl !== undefined) this.driveFolderUrl = patch.driveFolderUrl;
        if (patch.academicYears !== undefined) this.academicYears = patch.academicYears;
        if (patch.templates !== undefined) this.templates = patch.templates;
        if (patch.monitoringStageControl !== undefined) {
          this.monitoringStageControl = patch.monitoringStageControl;
        }
        if (patch.lastTestedAt !== undefined) this.lastTestedAt = patch.lastTestedAt;
      },
      persistToFirestoreAndNotify: () => this.persistToFirestoreAndNotify(),
      resolveAuthBearerToken: () => this.transport.resolveAuthBearerToken(),
      pingGasConnection: (customGasUrl, customSpreadsheetId) =>
        this.pingGasConnection(customGasUrl, customSpreadsheetId),
    };
  }

  public addChangeListener(cb: () => void): () => void {
    this.listeners.push(cb);
    return () => {
      this.listeners = this.listeners.filter((fn) => fn !== cb);
    };
  }

  public onSheetCacheInvalidate(cb: (sheetName?: string) => void): () => void {
    return this.snapshotCache.onSheetCacheInvalidate(cb);
  }

  public onBootstrapUpdated(cb: (tables: string[]) => void): () => void {
    return this.snapshotCache.onBootstrapUpdated(cb);
  }

  private notifyChange() {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch (e) {
        console.error('Error in config change listener', e);
      }
    });
  }

  private hydrateSyncFromCachedConfig(cfg: PersistedWorkspaceConfig) {
    this.activeYear = cfg.activeYear || '2026/2027';
    this.gasDeployUrl = normalizeGasUrl(cfg.gasDeployUrl || '');
    this.driveFolderUrl = cfg.driveFolderUrl || '';
    this.academicYears = Array.isArray(cfg.academicYears) ? cfg.academicYears : [];
    this.templates =
      Array.isArray(cfg.templates) && cfg.templates.length > 0
        ? cfg.templates
        : [...EMPTY_DEFAULT_TEMPLATES];
    this.monitoringStageControl = normalizeMonitoringStageControl(cfg.monitoringStageControl);

    const currentYearObj =
      this.academicYears.find((ay) => ay.year === this.activeYear) || this.academicYears[0];

    this.spreadsheetId = cfg.spreadsheetId || currentYearObj?.spreadsheetId || '';
    this.spreadsheetName = cfg.spreadsheetName || currentYearObj?.spreadsheetName || '';
    this.spreadsheetUrl =
      cfg.spreadsheetUrl ||
      currentYearObj?.spreadsheetUrl ||
      (this.spreadsheetId ? `https://docs.google.com/spreadsheets/d/${this.spreadsheetId}` : '');
  }

  private applyConfig(cfg: PersistedWorkspaceConfig) {
    const prevSpreadsheetId = this.spreadsheetId;
    const prevGasUrl = this.gasDeployUrl;
    const prevActiveYear = this.activeYear;
    const prevSpreadsheetName = this.spreadsheetName;
    const prevTemplatesSig = JSON.stringify(this.templates || []);
    const prevStageControlSig = JSON.stringify(this.monitoringStageControl);

    this.hydrateSyncFromCachedConfig(cfg);

    const coreChanged =
      prevSpreadsheetId !== this.spreadsheetId ||
      prevGasUrl !== this.gasDeployUrl ||
      prevActiveYear !== this.activeYear;

    if (coreChanged) {
      GoogleDriveSheetService.getInstance().clearSheetIdCache(prevSpreadsheetId);
      this.invalidateClientSheetCache(undefined, true);
      this.transport.clearInFlight();
      if (this.spreadsheetId) {
        IndexedDbSheetCache.getInstance()
          .preloadAll(this.spreadsheetId, this.activeYear)
          .catch(() => {});
      }
    }

    const anyVisualChanged =
      coreChanged ||
      prevSpreadsheetName !== this.spreadsheetName ||
      prevTemplatesSig !== JSON.stringify(this.templates || []) ||
      prevStageControlSig !== JSON.stringify(this.monitoringStageControl);

    const firstHydration = !this.isFirestoreHydrated;
    this.isFirestoreHydrated = true;
    if (anyVisualChanged || (firstHydration && !prevSpreadsheetId)) {
      this.notifyChange();
    }
  }

  private toPersistedPayload(): PersistedWorkspaceConfig {
    return {
      activeYear: this.activeYear,
      spreadsheetId: this.spreadsheetId,
      spreadsheetName: this.spreadsheetName,
      spreadsheetUrl: this.spreadsheetUrl,
      driveFolderUrl: this.driveFolderUrl,
      gasDeployUrl: this.gasDeployUrl,
      academicYears: this.academicYears,
      templates: this.templates,
      monitoringStageControl: normalizeMonitoringStageControl(this.monitoringStageControl),
    };
  }

  public async initFromFirestore(): Promise<void> {
    if (this.unsubscribeFirestore && this.isFirestoreHydrated) {
      return;
    }
    if (this.initFirestorePromise) {
      return this.initFirestorePromise;
    }

    this.initFirestorePromise = new Promise<void>((resolve) => {
      let settled = false;
      const settle = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        resolve();
      };

      const timeoutId = setTimeout(() => {
        console.warn('[GoogleSheetClient] Firestore initial snapshot timeout — continuing with cached/default config.');
        this.isFirestoreHydrated = true;
        this.notifyChange();
        settle();
      }, 8000);

      if (this.unsubscribeFirestore) {
        settle();
        return;
      }

      this.unsubscribeFirestore = WorkspaceConfigStore.subscribeToConfig(
        (config) => {
          this.applyConfig(config);
          settle();
        },
        (err) => {
          console.warn('[GoogleSheetClient] Firestore snapshot warning:', err?.message);
          this.isFirestoreHydrated = true;
          this.notifyChange();
          settle();
        }
      );
    });

    try {
      await this.initFirestorePromise;
    } finally {
      this.initFirestorePromise = null;
    }
  }

  public async initFromServer(): Promise<void> {
    await this.initFromFirestore();
  }

  public getConfig(): SheetConnectionConfig {
    return {
      activeYear: this.activeYear,
      spreadsheetId: this.spreadsheetId,
      spreadsheetName: this.spreadsheetName,
      spreadsheetUrl: this.spreadsheetUrl,
      gasDeployUrl: this.gasDeployUrl,
      driveFolderUrl: this.driveFolderUrl,
      isLiveConnected: Boolean(this.spreadsheetId && this.gasDeployUrl && this.isOnline),
      isFirestoreHydrated: this.isFirestoreHydrated,
      lastTestedAt: this.lastTestedAt,
      academicYears: this.academicYears,
      templates: this.templates,
      monitoringStageControl: normalizeMonitoringStageControl(this.monitoringStageControl),
    };
  }

  public isConfigured(): boolean {
    return Boolean(this.spreadsheetId && this.spreadsheetId.trim().length > 5);
  }

  public getActiveAcademicYearConfig(): AcademicYearConfig | undefined {
    return this.academicYears.find((ay) => ay.year === this.activeYear);
  }

  public getActiveYear(): string {
    return this.activeYear;
  }

  public getAcademicYears(): AcademicYearConfig[] {
    return this.academicYears;
  }

  public getTemplates(): WorkspaceTemplateConfig[] {
    return this.templates;
  }

  public getMonitoringStageControl(): MonitoringStageControl {
    return normalizeMonitoringStageControl(this.monitoringStageControl);
  }

  public getSpreadsheetId(): string {
    return this.spreadsheetId;
  }

  public getGasDeployUrl(): string {
    return this.gasDeployUrl;
  }

  private async persistToFirestoreAndNotify(): Promise<void> {
    const saved = await WorkspaceConfigStore.saveConfigToFirestore(this.toPersistedPayload());
    this.applyConfig(saved);
    const bearerToken = await this.transport.resolveAuthBearerToken();
    fetch('/api/cache/invalidate', {
      method: 'POST',
      headers: bearerToken ? { Authorization: `Bearer ${bearerToken}` } : undefined,
    }).catch(() => {});
  }

  public async updateCentralLinks(params: {
    spreadsheetId?: string;
    spreadsheetName?: string;
    spreadsheetUrl?: string;
    formUrl?: string;
    formEditUrl?: string;
    driveFolderUrl?: string;
  }): Promise<boolean> {
    return updateCentralLinksAction(this.getConfigMutableHost(), params);
  }

  public async switchAcademicYear(year: string): Promise<boolean> {
    return switchAcademicYearAction(this.getConfigMutableHost(), year);
  }

  public async addNewAcademicYear(
    year: string,
    spreadsheetId: string,
    spreadsheetUrl?: string,
    formUrl?: string,
    spreadsheetName?: string
  ): Promise<boolean> {
    return addNewAcademicYearAction(
      this.getConfigMutableHost(),
      year,
      spreadsheetId,
      spreadsheetUrl,
      formUrl,
      spreadsheetName
    );
  }

  public async createYearlySpreadsheetWithRollover(params: {
    year: string;
    copySheets: string[];
    targetSpreadsheetId?: string;
    spreadsheetTitle?: string;
    formUrl?: string;
    activateImmediately?: boolean;
  }) {
    return createYearlySpreadsheetWithRolloverAction(this.getConfigMutableHost(), params);
  }

  public async saveCentralConfig(
    spreadsheetId: string,
    gasDeployUrl: string,
    driveFolderUrl?: string,
    spreadsheetName?: string
  ): Promise<boolean> {
    return saveCentralConfigAction(
      this.getConfigMutableHost(),
      spreadsheetId,
      gasDeployUrl,
      driveFolderUrl,
      spreadsheetName
    );
  }

  public async updateTemplates(templates: WorkspaceTemplateConfig[]): Promise<boolean> {
    return updateTemplatesAction(this.getConfigMutableHost(), templates);
  }

  public async updateMonitoringStageControl(control: MonitoringStageControl): Promise<boolean> {
    return updateMonitoringStageControlAction(this.getConfigMutableHost(), control);
  }

  public async pingGasConnection(customGasUrl?: string, customSpreadsheetId?: string) {
    return this.transport.pingGasConnection(
      this.getTransportContext(),
      customGasUrl,
      customSpreadsheetId
    );
  }

  public async testConnection(
    customGasUrl?: string,
    customSpreadsheetId?: string
  ): Promise<{ success: boolean; message: string; title?: string; sheets?: string[] }> {
    return testConnectionAction(this.getConfigMutableHost(), customGasUrl, customSpreadsheetId);
  }

  public async triggerAutoGenerateAllSheetsAndForm(
    targetSpreadsheetId?: string
  ): Promise<{ success: boolean; message: string; formUrl?: string; spreadsheetUrl?: string }> {
    return triggerAutoGenerateAllSheetsAndFormAction(
      this.getConfigMutableHost(),
      targetSpreadsheetId
    );
  }

  public getCachedSnapshotSync(sheetName: string) {
    return this.snapshotCache.getCachedSnapshotSync(this.spreadsheetId, this.activeYear, sheetName);
  }

  public async getCachedSnapshot(sheetName: string) {
    return this.snapshotCache.getCachedSnapshot(this.spreadsheetId, this.activeYear, sheetName);
  }

  public async saveCachedSnapshot(sheetName: string, rows: any[], etag?: string) {
    return this.snapshotCache.saveCachedSnapshot(
      this.spreadsheetId,
      this.activeYear,
      sheetName,
      rows,
      etag
    );
  }

  public markSheetMutated(sheetName: string): void {
    this.snapshotCache.markSheetMutated(this.spreadsheetId, this.activeYear, sheetName);
  }

  public getSheetLastMutatedAt(sheetName: string): number {
    return this.snapshotCache.getSheetLastMutatedAt(sheetName);
  }

  public invalidateClientSheetCache(sheetName?: string, fromBroadcast: boolean = false): void {
    this.snapshotCache.invalidateClientSheetCache(
      this.spreadsheetId,
      this.activeYear,
      sheetName,
      fromBroadcast
    );
  }

  public async bootstrapAdminTables(forceFresh: boolean = false): Promise<boolean> {
    return this.transport.bootstrapAdminTables(this.getTransportContext(), forceFresh);
  }

  public async fetchFreshBootstrapTables(tables: string[]): Promise<boolean> {
    return this.transport.fetchFreshBootstrapTables(this.getTransportContext(), tables);
  }

  public async fetchSheetData(
    sheetName: string,
    forceFresh: boolean = false,
    options?: { fields?: string[] }
  ) {
    return this.transport.fetchSheetData(
      this.getTransportContext(),
      sheetName,
      forceFresh,
      options
    );
  }

  public async recalculateRelationsOnServer(
    scope: string = 'all',
    forceRefresh: boolean = true,
    mutationHint?: {
      mutatedId?: string;
      previousName?: string;
      nextName?: string;
      previousNis?: string;
      nextNis?: string;
      previousCode?: string;
      nextCode?: string;
    }
  ) {
    return this.transport.recalculateRelationsOnServer(
      this.getTransportContext(),
      scope,
      forceRefresh,
      mutationHint
    );
  }

  public async triggerMigrateRelationalFormulas() {
    return this.transport.triggerMigrateRelationalFormulas(this.getTransportContext());
  }

  public async commitToSpreadsheet(
    sheetName: string,
    action: 'CREATE' | 'UPDATE' | 'DELETE' | 'BULK_DELETE' | 'BULK_UPDATE' | 'IMPORT',
    payload: any,
    options?: { silentToast?: boolean }
  ): Promise<{
    success: boolean;
    fromLiveSheet: boolean;
    verified?: boolean;
    sheetRowNumber?: number;
    savedAt?: string;
    error?: string;
  }> {
    const silent = Boolean(options?.silentToast);

    if (!this.spreadsheetId) {
      const msg = 'Konfigurasi Database Cloud Server belum diatur.';
      if (!silent) ToastManager.getInstance().show('Server Belum Dikonfigurasi', 'error', msg);
      return { success: false, fromLiveSheet: false, error: msg };
    }

    if (!this.isOnline) {
      const msg = 'Tidak ada koneksi internet untuk menyimpan data ke Cloud Server.';
      if (!silent) ToastManager.getInstance().show('Koneksi Offline', 'error', msg);
      return { success: false, fromLiveSheet: false, error: msg };
    }

    const bearerToken = await this.transport.resolveAuthBearerToken().catch(() => null);
    if (!this.gasDeployUrl && !bearerToken) {
      const msg = 'URL Endpoint Cloud Server (/exec) belum dikonfigurasi.';
      if (!silent) ToastManager.getInstance().show('Endpoint Server Belum Diatur', 'error', msg);
      return { success: false, fromLiveSheet: false, error: msg };
    }

    const toastId = !silent
      ? ToastManager.getInstance().show(
          'Menyimpan ke Cloud Server...',
          'pending',
          `Memproses sinkronisasi data ke Cloud Server (TA ${this.activeYear})`,
          sheetName
        )
      : null;

    try {
      const receipt = await this.transport.postViaServerOrDirectGas(
        this.getTransportContext(),
        sheetName,
        action,
        payload
      );
      if (toastId) {
        ToastManager.getInstance().update(
          toastId,
          'Tersimpan di Cloud Server!',
          'success',
          receipt.sheetRowNumber
            ? `Data berhasil ditulis ke Spreadsheet (Baris #${receipt.sheetRowNumber}).`
            : 'Data berhasil ditulis dan disinkronkan ke Cloud Server.'
        );
      }
      return {
        success: true,
        fromLiveSheet: true,
        verified: receipt.verified,
        sheetRowNumber: receipt.sheetRowNumber,
        savedAt: receipt.savedAt,
      };
    } catch (err: any) {
      const errMsg = err?.message || 'Gagal menghubungi Cloud Server';
      if (toastId) {
        ToastManager.getInstance().update(toastId, 'Gagal Menyimpan ke Cloud Server', 'error', errMsg);
      }
      return { success: false, fromLiveSheet: false, error: errMsg };
    }
  }

  public async syncSheet(
    sheetName: string,
    rows: any[],
    options?: { silentToast?: boolean }
  ): Promise<{ success: boolean; message: string }> {
    return this.syncSheetFull(sheetName, rows, options);
  }

  public async syncSheetFull(
    sheetName: string,
    rows: any[],
    options?: { silentToast?: boolean }
  ): Promise<{ success: boolean; message: string }> {
    const silent = Boolean(options?.silentToast);

    if (!this.spreadsheetId) {
      const msg = 'Konfigurasi Database Cloud Server belum diatur.';
      if (!silent) ToastManager.getInstance().show('Server Belum Dikonfigurasi', 'error', msg);
      return { success: false, message: msg };
    }

    if (!this.gasDeployUrl || !this.isOnline) {
      const msg = 'Pastikan koneksi internet aktif dan Endpoint Cloud Server sudah terpasang.';
      if (!silent) ToastManager.getInstance().show('Koneksi Server Belum Siap', 'error', msg);
      return { success: false, message: msg };
    }

    const toastId = !silent
      ? ToastManager.getInstance().show(
          'Menyinkronkan ke Cloud Server...',
          'pending',
          `Menyegarkan data terbaru di Cloud Server (TA ${this.activeYear})`,
          sheetName
        )
      : null;

    try {
      await this.transport.postViaServerOrDirectGas(
        this.getTransportContext(),
        sheetName,
        'SYNC_ALL',
        rows
      );
      const now = new Date().toLocaleTimeString('id-ID');
      if (toastId) {
        ToastManager.getInstance().update(
          toastId,
          'Sinkronisasi Cloud Server Berhasil',
          'success',
          `${rows.length} baris tersinkron di Cloud Server (${now}).`
        );
      }
      return { success: true, message: 'Berhasil tersinkronisasi' };
    } catch (err: any) {
      if (toastId) {
        ToastManager.getInstance().update(
          toastId,
          'Gagal Sinkronisasi Cloud Server',
          'error',
          err?.message || 'Error'
        );
      }
      return { success: false, message: err?.message || 'Error' };
    }
  }
}
