import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Database,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { AdminSessionUser } from '../core/auth/LocalAccountAuthService';
import type { UserRole } from '../core/types/schema';
import { AppButton } from './shared';

export interface ConnectionVerificationState {
  checking: boolean;
  connected: boolean;
  spreadsheetId: string;
  spreadsheetTitle?: string;
  error?: string;
}

interface ConnectionGateViewProps {
  userRole: UserRole;
  currentUser: AdminSessionUser | null;
  activeYear: string;
  spreadsheetId: string;
  verification: ConnectionVerificationState;
  onRetryVerification: () => void;
  onOpenGas: () => void;
  onOpenSheetConfig: () => void;
  onOpenWizard: () => void;
  onOpenWorkspace: () => void;
}

export const ConnectionGateView: React.FC<ConnectionGateViewProps> = ({
  userRole,
  currentUser,
  activeYear,
  spreadsheetId,
  verification,
  onRetryVerification,
  onOpenGas,
  onOpenSheetConfig,
  onOpenWizard,
  onOpenWorkspace,
}) => {
  const isFirebaseAuthOk = Boolean(currentUser);
  const isSheetOk = verification.connected;
  const isSuperAdmin = userRole === 'SuperAdmin';

  if (!isSuperAdmin) {
    return (
      <div className="max-w-xl mx-auto py-8 animate-in fade-in duration-200">
        <div className="bg-white rounded-3xl border border-slate-200/90 shadow-lg overflow-hidden">
          <div className="px-6 py-5 border-b border-slate-100 bg-gradient-to-r from-slate-50 via-white to-blue-50/40 flex items-start justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-xs shrink-0">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  Layanan Cloud Server Sedang Disiapkan Super Admin
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Koneksi database utama belum aktif atau sedang dalam pemeliharaan. Silakan muat
                  ulang dalam beberapa saat atau hubungi Super Admin Sistem.
                </p>
              </div>
            </div>
          </div>
          <div className="p-6 flex items-center justify-between gap-3">
            <span className="text-xs text-slate-500">
              Tahun Ajaran Aktif: <strong className="text-slate-800">{activeYear}</strong>
            </span>
            <AppButton
              variant="primary"
              icon={RefreshCw}
              loading={verification.checking}
              spinIconWhenLoading
              onClick={onRetryVerification}
            >
              Cek Ulang
            </AppButton>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto py-4 sm:py-8 animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl border border-slate-200/90 shadow-lg overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-100 bg-gradient-to-r from-slate-50 via-white to-blue-50/40 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                Verifikasi Koneksi Cloud Server
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Aplikasi menggunakan 100% data langsung dari Cloud Server (tanpa data dummy).
                Pastikan 3 status berikut terhubung.
              </p>
            </div>
          </div>
          <AppButton
            variant="secondary"
            icon={RefreshCw}
            iconClassName={verification.checking ? 'text-blue-600' : ''}
            loading={verification.checking}
            spinIconWhenLoading
            onClick={onRetryVerification}
          >
            Cek Ulang
          </AppButton>
        </div>

        <div className="p-6 space-y-4">
          {/* Step 1: Username & Password Session */}
          <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {isFirebaseAuthOk ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
              )}
              <div>
                <div className="text-xs font-bold text-slate-900">
                  1. Sesi Akun Pengelola Aktif
                </div>
                <div className="text-[11px] text-slate-500">
                  {isFirebaseAuthOk && currentUser
                    ? `Masuk sebagai ${currentUser.name} (@${currentUser.username} · Role ${currentUser.role})`
                    : 'Sesi pengelola belum aktif.'}
                </div>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold self-start sm:self-auto ${
                isFirebaseAuthOk
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {isFirebaseAuthOk ? 'Terhubung' : 'Perlu Login'}
            </span>
          </div>

          {/* Step 2: Endpoint API Cloud Server */}
          <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {verification.connected ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
              )}
              <div>
                <div className="text-xs font-bold text-slate-900">
                  2. Endpoint API Cloud Server
                </div>
                <div className="text-[11px] text-slate-500">
                  {verification.connected
                    ? 'Terhubung otomatis lintas perangkat & tahan refresh ke Cloud Server.'
                    : 'Pasang URL endpoint API Cloud Server dengan akses publik agar aplikasi terhubung konsisten di semua perangkat.'}
                </div>
              </div>
            </div>

            {verification.connected ? (
              <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 self-start sm:self-auto">
                Cloud Server Aktif
              </span>
            ) : (
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <AppButton
                  variant="secondary"
                  icon={Code2}
                  iconClassName="text-purple-600"
                  onClick={onOpenGas}
                >
                  Integrasi API Server
                </AppButton>
                <AppButton variant="primary" onClick={onOpenSheetConfig}>
                  Konfigurasi Server
                </AppButton>
              </div>
            )}
          </div>

          {/* Step 3: Database Cloud Server */}
          <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {isSheetOk ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
              )}
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900">
                  3. Database Cloud Server (TA {activeYear})
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  {spreadsheetId
                    ? verification.spreadsheetTitle
                      ? `${verification.spreadsheetTitle} (${spreadsheetId})`
                      : `ID Database Tersimpan: ${spreadsheetId}`
                    : 'Belum ada ID Database Server tersimpan.'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <AppButton
                variant="secondary"
                icon={Database}
                iconClassName="text-emerald-600"
                onClick={onOpenSheetConfig}
              >
                {spreadsheetId ? 'Ganti / Atur Database' : 'Konfigurasi Server'}
              </AppButton>
              <AppButton variant="success" icon={Sparkles} onClick={onOpenWizard}>
                Setup Server (Wizard)
              </AppButton>
            </div>
          </div>

          {verification.error && (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <b>Catatan Koneksi:</b> {verification.error}
            </div>
          )}

          <div className="pt-2 flex items-center justify-between text-xs text-slate-500 border-t border-slate-100">
            <span>
              Ingin mengelola daftar tahun ajaran atau template dokumen terlebih dahulu?
            </span>
            <button
              type="button"
              onClick={onOpenWorkspace}
              className="text-blue-600 font-semibold hover:underline cursor-pointer"
            >
              Buka Pusat Berkas &amp; Konfigurasi Server &rarr;
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
