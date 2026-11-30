import React, { useState, useEffect } from 'react';
import {
  Database,
  FileText,
  FolderSync,
  ExternalLink,
  Copy,
  Check,
  Plus,
  Calendar,
  Sparkles,
  ShieldCheck,
  CheckCircle2,
  Code2,
  AlertCircle,
} from 'lucide-react';
import { GoogleSheetClient } from '../core/GoogleSheetClient';
import { ToastManager } from '../core/ToastManager';
import { HUBIN_SHEETS_BLUEPRINT } from '../core/types/sheetBlueprint';
import { AcademicYearRolloverModal } from './AcademicYearRolloverModal';
import { AppButton, PageHeader, getAppButtonClass } from './shared';

interface WorkspaceHubPageProps {
  onOpenGasModal: () => void;
  onOpenSheetConfig: () => void;
  onOpenAutoGenerate?: () => void;
  onOpenWizard?: () => void;
  onOpenTemplateManager?: () => void;
}

export const WorkspaceHubPage: React.FC<WorkspaceHubPageProps> = ({
  onOpenGasModal,
  onOpenSheetConfig,
  onOpenAutoGenerate,
  onOpenWizard,
  onOpenTemplateManager,
}) => {
  const client = GoogleSheetClient.getInstance();
  const [config, setConfig] = useState(client.getConfig());

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isAddYearModalOpen, setIsAddYearModalOpen] = useState(false);

  useEffect(() => {
    const unsubscribe = client.addChangeListener(() => {
      setConfig(client.getConfig());
    });
    return () => unsubscribe();
  }, []);

  const copyToClipboard = (text: string, id: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    ToastManager.getInstance().show(
      'Tautan Berhasil Disalin',
      'info',
      'Link dokumen telah disalin ke clipboard Anda.'
    );
    setTimeout(() => setCopiedId(null), 2500);
  };

  const handleSwitchYear = async (year: string) => {
    await client.switchAcademicYear(year);
  };

  const activeYearConfig = config.academicYears.find((y) => y.year === config.activeYear);
  const activeFormUrl = activeYearConfig?.formUrl || '';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pusat Berkas & Konfigurasi Server"
        subtitle="Direktori berkas resmi Prakerin SMK PGRI 2 Ponorogo tersinkron ke Cloud Server"
        actions={
          <>
            <AppButton
              variant="secondary"
              icon={Code2}
              iconClassName="text-slate-500"
              iconOnlyOnMobile
              onClick={onOpenGasModal}
              title="Integrasi API Server"
              aria-label="Integrasi API Server"
            >
              Integrasi API Server
            </AppButton>

            {onOpenAutoGenerate && (
              <AppButton
                variant="secondary"
                icon={Database}
                iconClassName="text-emerald-600"
                iconOnlyOnMobile
                onClick={onOpenAutoGenerate}
                title={`Blueprint ${HUBIN_SHEETS_BLUEPRINT.length} Tabel Server`}
                aria-label={`Blueprint ${HUBIN_SHEETS_BLUEPRINT.length} Tabel Server`}
              >
                Blueprint {HUBIN_SHEETS_BLUEPRINT.length} Tabel Server
              </AppButton>
            )}

            <AppButton
              variant="secondary"
              icon={Plus}
              iconOnlyOnMobile
              onClick={() => setIsAddYearModalOpen(true)}
              title="Tambah Tahun Ajaran Baru"
              aria-label="Tahun Ajaran Baru"
            >
              Tahun Ajaran Baru
            </AppButton>

            {onOpenWizard && (
              <AppButton
                variant="primary"
                icon={Sparkles}
                onClick={onOpenWizard}
              >
                Konfigurasi Server
              </AppButton>
            )}
          </>
        }
      />

      {/* Active Year & Single Source of Truth Summary Bar */}
      <div className="p-4 bg-white border border-slate-200 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
              config.spreadsheetId
                ? 'bg-emerald-50 text-emerald-600 border border-emerald-200'
                : 'bg-amber-50 text-amber-600 border border-amber-200'
            }`}
          >
            {config.spreadsheetId ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <AlertCircle className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className="font-bold text-slate-900">
              Tahun Ajaran Aktif:{' '}
              <span className="text-blue-600 font-mono tabular-nums">
                {config.activeYear || 'Belum Diatur'}
              </span>
            </div>
            <div className="text-slate-500 text-xs mt-0.5 truncate">
              {config.spreadsheetId ? (
                <>
                  Database Cloud Server: <strong className="text-slate-700 font-medium">{config.spreadsheetName || config.spreadsheetId}</strong>
                </>
              ) : (
                'Belum ada Database Cloud Server aktif. Klik Konfigurasi Server.'
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-slate-500 text-xs font-medium">Ganti Database Tahun</span>
          {config.academicYears.length > 0 ? (
            <select
              value={config.activeYear}
              onChange={(e) => handleSwitchYear(e.target.value)}
              className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30 cursor-pointer tabular-nums"
            >
              {config.academicYears.map((ay) => (
                <option key={ay.year} value={ay.year}>
                  {ay.label || `TA ${ay.year}`}
                </option>
              ))}
            </select>
          ) : (
            <AppButton variant="primary" onClick={onOpenSheetConfig}>
              Konfigurasi Server
            </AppButton>
          )}
        </div>
      </div>

      {/* Section 1: Daftar Database Cloud Server Per Tahun Ajaran */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <h2 className="text-sm font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>01. Database Cloud Server Per Tahun Ajaran</span>
          </h2>
          <span className="text-xs text-slate-500">
            Setiap tahun ajaran memiliki node database mandiri di Cloud Server
          </span>
        </div>

        {config.academicYears.length === 0 ? (
          <div className="bg-white rounded-xl border border-dashed border-slate-300 p-8 text-center space-y-3">
            <Database className="w-8 h-8 text-slate-400 mx-auto" />
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-800">
                Belum Ada Cloud Server Terhubung
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Hubungkan atau inisialisasi Database Cloud Server resmi sekolah melalui tombol Konfigurasi Server.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-1">
              {onOpenWizard && (
                <AppButton variant="primary" onClick={onOpenWizard}>
                  Wizard Konfigurasi Server
                </AppButton>
              )}
              <AppButton variant="secondary" onClick={onOpenSheetConfig}>
                Konfigurasi ID Server
              </AppButton>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {config.academicYears.map((ay) => {
              const isCurrent = ay.year === config.activeYear;
              const sheetUrl =
                ay.spreadsheetUrl ||
                (ay.spreadsheetId
                  ? `https://docs.google.com/spreadsheets/d/${ay.spreadsheetId}`
                  : '');

              return (
                <div
                  key={ay.year}
                  className={`bg-white rounded-xl border p-4 flex flex-col justify-between transition-colors ${
                    isCurrent
                      ? 'border-blue-400 ring-1 ring-blue-500/20'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs mb-2">
                      <span
                        className={`font-semibold ${
                          isCurrent ? 'text-blue-700' : 'text-slate-500'
                        }`}
                      >
                        {isCurrent ? 'Aktif Digunakan' : 'Arsip Historis'}
                      </span>
                      <span className="text-slate-400 font-mono tabular-nums">
                        TA {ay.year}
                      </span>
                    </div>

                    <h3 className="text-sm font-bold text-slate-900 tracking-tight">
                      {ay.spreadsheetName || `Database PKL TA ${ay.year}`}
                    </h3>
                    <div className="mt-1 text-xs font-mono text-slate-500 truncate" title={ay.spreadsheetId}>
                      ID: {ay.spreadsheetId || 'Belum diatur'}
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {sheetUrl ? (
                        <>
                          <a
                            href={sheetUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={getAppButtonClass({ variant: 'secondary' })}
                          >
                            <Database className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>Buka Database</span>
                            <ExternalLink className="w-3 h-3 text-slate-400" />
                          </a>

                          <AppButton
                            variant="secondary"
                            icon={copiedId === ay.year ? Check : Copy}
                            iconClassName={copiedId === ay.year ? 'text-emerald-600' : ''}
                            iconOnly
                            onClick={() => copyToClipboard(sheetUrl, ay.year)}
                            title="Salin tautan database server"
                            aria-label="Salin tautan database server"
                          />
                        </>
                      ) : (
                        <AppButton variant="amberSoft" onClick={onOpenSheetConfig}>
                          Konfigurasi Server
                        </AppButton>
                      )}
                    </div>

                    {!isCurrent && (
                      <AppButton
                        variant="secondary"
                        className="bg-slate-50 hover:bg-slate-100"
                        onClick={() => handleSwitchYear(ay.year)}
                      >
                        Aktifkan Tahun Ini
                      </AppButton>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Google Form Siswa & Folder Google Drive */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Google Form Siswa */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="font-semibold text-slate-500">Pendaftaran Siswa Eksternal</span>
              <span className="text-slate-600 font-medium">
                {activeFormUrl ? 'Tautan Terpasang' : 'Belum Diatur'}
              </span>
            </div>
            <h3 className="text-sm font-bold text-slate-900 tracking-tight">
              Formulir Pengajuan PKL Siswa (Opsional)
            </h3>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Tautan Google Form eksternal di luar portal pengajuan berbasis NIS bawaan aplikasi.
            </p>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
            {activeFormUrl ? (
              <>
                <a
                  href={activeFormUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={getAppButtonClass({ variant: 'secondary' })}
                >
                  <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span>Buka Google Form</span>
                  <ExternalLink className="w-3 h-3 text-slate-400" />
                </a>

                <AppButton
                  variant="secondary"
                  icon={copiedId === 'form_siswa' ? Check : Copy}
                  iconClassName={copiedId === 'form_siswa' ? 'text-emerald-600' : ''}
                  iconOnly
                  onClick={() => copyToClipboard(activeFormUrl, 'form_siswa')}
                  title="Salin Link Form"
                  aria-label="Salin Link Form"
                />
              </>
            ) : (
              <AppButton
                variant="secondary"
                className="bg-slate-50 hover:bg-slate-100"
                onClick={() => setIsAddYearModalOpen(true)}
              >
                Atur Tautan Google Form
              </AppButton>
            )}
          </div>
        </div>

        {/* Google Drive Folder */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="font-semibold text-slate-500">Arsip Cloud Sekolah</span>
              <span className="text-slate-600 font-medium">
                {config.driveFolderUrl ? 'Folder Terhubung' : 'Belum Diatur'}
              </span>
            </div>
            <h3 className="text-sm font-bold text-slate-900 tracking-tight">
              Folder Utama: Arsip Hubin SMK PGRI 2 Ponorogo
            </h3>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Penyimpanan cloud untuk foto monitoring guru, scan dokumen stempel DUDI, dan arsip surat.
            </p>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
            {config.driveFolderUrl ? (
              <>
                <a
                  href={config.driveFolderUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={getAppButtonClass({ variant: 'secondary' })}
                >
                  <FolderSync className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span>Buka Google Drive</span>
                  <ExternalLink className="w-3 h-3 text-slate-400" />
                </a>

                <AppButton
                  variant="secondary"
                  icon={copiedId === 'drive_folder' ? Check : Copy}
                  iconClassName={copiedId === 'drive_folder' ? 'text-emerald-600' : ''}
                  iconOnly
                  onClick={() => copyToClipboard(config.driveFolderUrl, 'drive_folder')}
                  title="Salin Link Folder Drive"
                  aria-label="Salin Link Folder Drive"
                />
              </>
            ) : (
              <AppButton
                variant="secondary"
                className="bg-slate-50 hover:bg-slate-100"
                onClick={onOpenSheetConfig}
              >
                Pasang Link Folder Drive
              </AppButton>
            )}
          </div>
        </div>
      </section>

      {/* Section 3: Template Resmi Google Docs */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <FileText className="w-4 h-4 text-blue-600 shrink-0" />
            <span>02. Template Resmi Google Docs (Mail Merge to PDF)</span>
          </h2>
          {onOpenTemplateManager && (
            <AppButton
              variant="secondary"
              icon={FileText}
              iconClassName="text-slate-500"
              className="self-start sm:self-auto"
              onClick={onOpenTemplateManager}
            >
              Atur / Ganti ID Template
            </AppButton>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {config.templates.map((tpl) => {
            const hasUrl = Boolean(tpl.url && tpl.url.trim());
            return (
              <div
                key={tpl.id}
                className="bg-white rounded-xl border border-slate-200 p-4 hover:border-slate-300 transition-colors flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-mono text-slate-500 font-semibold">{tpl.type}</span>
                    {hasUrl ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Terpasang
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-amber-700">
                        Belum Diatur
                      </span>
                    )}
                  </div>
                  <h3 className="text-xs font-bold text-slate-900 leading-snug">{tpl.title}</h3>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">{tpl.description}</p>
                </div>

                <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  {hasUrl ? (
                    <>
                      <a
                        href={tpl.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-8 inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
                      >
                        <span>Buka Google Docs</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>

                      <button
                        type="button"
                        onClick={() => copyToClipboard(tpl.url, tpl.id)}
                        className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 inline-flex items-center justify-center transition-colors cursor-pointer"
                        title="Salin URL Dokumen"
                        aria-label="Salin URL Dokumen"
                      >
                        {copiedId === tpl.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </>
                  ) : onOpenTemplateManager ? (
                    <button
                      type="button"
                      onClick={onOpenTemplateManager}
                      className="h-8 text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                    >
                      Pasang ID / Link Google Docs &rarr;
                    </button>
                  ) : (
                    <span className="text-xs text-slate-400">Belum dikonfigurasi</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <AcademicYearRolloverModal
        isOpen={isAddYearModalOpen}
        onClose={() => setIsAddYearModalOpen(false)}
      />
    </div>
  );
};
