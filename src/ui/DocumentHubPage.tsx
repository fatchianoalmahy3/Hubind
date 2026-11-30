import React from 'react';
import {
  Printer,
  ExternalLink,
  RefreshCw,
  AlertCircle,
  Settings2,
  Lock,
  FileDown,
  SlidersHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  CheckCircle2,
} from 'lucide-react';
import type { AdminSessionUser } from '../core/auth/LocalAccountAuthService';
import type { UserRole } from '../core/types/schema';
import type { DocumentHubKey } from './document-hub/documentHubConfig';
import { useDocumentHubData } from './document-hub/useDocumentHubData';
import { DocumentPickerSidebar } from './document-hub/DocumentPickerSidebar';
import { DocumentPrintPreviewPane } from './document-hub/DocumentPrintPreviewPane';
import { DocumentParametersModal } from './document-hub/DocumentParametersModal';
import { IssuedLettersConfirmModals } from './document-hub/IssuedLettersConfirmModals';
import { TopProgressBar } from './CrudProgressFeedback';
import { AppButton, PageHeader, getAppButtonClass } from './shared';

export type { DocumentHubKey };

interface DocumentHubPageProps {
  activeDocKey: DocumentHubKey;
  onSelectDocKey: (key: DocumentHubKey) => void;
  onOpenTemplateManager?: () => void;
  userRole?: UserRole;
  currentUser?: AdminSessionUser | null;
}

export const DocumentHubPage: React.FC<DocumentHubPageProps> = ({
  activeDocKey,
  onOpenTemplateManager,
  userRole,
  currentUser,
}) => {
  const hub = useDocumentHubData({ activeDocKey, userRole, currentUser });
  const { meta, templateConfig } = hub;

  return (
    <div className="space-y-4 animate-in fade-in duration-150">
      <PageHeader
        className="no-print"
        icon={meta.icon}
        title={meta.label}
        subtitle={
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-slate-500">
            <span>{meta.description}</span>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-slate-600 font-medium">{meta.sourceLabel}</span>
          </div>
        }
        actions={
          <>
            <AppButton
              variant="secondary"
              icon={hub.isSidebarCollapsed ? PanelLeftOpen : PanelLeftClose}
              iconClassName={hub.isSidebarCollapsed ? 'text-blue-600' : 'text-slate-500'}
              className="hidden lg:inline-flex"
              onClick={() => hub.setIsSidebarCollapsed((prev) => !prev)}
              title={
                hub.isSidebarCollapsed
                  ? 'Tampilkan panel pilih data'
                  : 'Sembunyikan panel agar pratinjau penuh'
              }
            >
              {hub.isSidebarCollapsed ? 'Tampilkan Panel' : 'Sembunyikan Panel'}
            </AppButton>

            {activeDocKey !== 'doc_paket_monitoring' && templateConfig?.url ? (
              <a
                href={templateConfig.url}
                target="_blank"
                rel="noopener noreferrer"
                title="Buka Master Template Google Docs"
                aria-label="Master Docs"
                className={getAppButtonClass({ variant: 'secondary', iconOnlyOnMobile: true })}
              >
                <ExternalLink className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-blue-600 shrink-0" />
                <span className="hidden sm:inline">Master Docs</span>
              </a>
            ) : (
              onOpenTemplateManager && (
                <AppButton
                  variant="secondary"
                  icon={Settings2}
                  iconClassName="text-amber-600"
                  iconOnlyOnMobile
                  onClick={onOpenTemplateManager}
                  title="Atur Template Google Docs"
                  aria-label="Atur Template"
                >
                  Atur Template
                </AppButton>
              )
            )}

            <AppButton
              variant="secondary"
              icon={SlidersHorizontal}
              iconClassName="text-blue-600"
              iconOnlyOnMobile
              onClick={() => hub.setIsParamModalOpen(true)}
              title="Ubah Nomor Surat, Tanggal, Ukuran Kertas, Penandatangan & Tahap"
              aria-label="Parameter Surat & Cetak"
            >
              Parameter Surat &amp; Cetak
            </AppButton>

            <AppButton
              variant="secondary"
              icon={RefreshCw}
              iconClassName={hub.loading ? 'text-blue-600' : 'text-slate-500'}
              loading={hub.loading}
              spinIconWhenLoading
              iconOnlyOnMobile
              onClick={() => hub.loadDataForDoc(true)}
              title="Muat ulang data dokumen"
              aria-label="Muat Ulang"
            >
              Muat Ulang
            </AppButton>

            {activeDocKey === 'doc_paket_monitoring' && (
              <AppButton
                variant="emeraldSoft"
                icon={FileDown}
                loading={hub.generatingDocsPdf}
                loadingLabel="Memproses..."
                iconOnlyOnMobile
                disabled={
                  hub.selectedBundles.length === 0 ||
                  (!hub.bundleIncludeSt && !hub.bundleIncludeMon && !hub.bundleIncludeNilai) ||
                  hub.missingBundleTemplates.length > 0
                }
                onClick={hub.handleGenerateDocsPdfBundle}
                title={
                  hub.missingBundleTemplates.length > 0
                    ? `Pasang template Google Docs dahulu untuk: ${hub.missingBundleTemplates.join(', ')}`
                    : 'Buat 1 file PDF di Google Drive memakai Master Template Google Docs'
                }
                aria-label="PDF Drive"
              >
                PDF Drive
              </AppButton>
            )}

            {hub.canManageIssuedStatus && hub.currentSupervisionTargets.length > 0 && (
              hub.allCurrentTargetsIssued ? (
                <AppButton
                  variant="emeraldSoft"
                  icon={CheckCircle2}
                  disabled={hub.issuingBusy}
                  iconOnlyOnMobile
                  onClick={() => hub.setPendingRevokeTargets(hub.currentSupervisionTargets)}
                  className="hover:bg-rose-50 hover:border-rose-300 hover:text-rose-700"
                  title="Surat DUDI & tahap ini sudah ditandai Terbit. Klik untuk membatalkan status terbit."
                  aria-label="Terbit, klik untuk batalkan"
                >
                  Terbit ✓ · Batalkan
                </AppButton>
              ) : (
                <AppButton
                  variant="emeraldSoft"
                  icon={CheckCircle2}
                  loading={hub.issuingBusy}
                  iconOnlyOnMobile
                  onClick={() => hub.setPendingIssueTargets(hub.unissuedCurrentTargets)}
                  title="Tandai surat DUDI & tahap terpilih sudah diterbitkan agar Portal Monitoring guru terbuka"
                  aria-label="Tandai Terbit"
                >
                  Tandai Terbit
                  {hub.unissuedCurrentTargets.length > 1
                    ? ` (${hub.unissuedCurrentTargets.length})`
                    : ''}
                </AppButton>
              )
            )}

            <AppButton
              variant="primary"
              icon={hub.isSuratTugasBlocked ? Lock : Printer}
              disabled={!hub.canPrintNow}
              onClick={hub.handlePrint}
              className="tabular-nums"
              title={
                hub.isSuratTugasBlocked
                  ? hub.suratTugasAudit.blockReason
                  : `Cetak dokumen (${hub.paperSize})`
              }
            >
              {hub.printCtaLabel}
            </AppButton>
          </>
        }
      />

      <TopProgressBar
        active={hub.loading || hub.issuingBusy || hub.generatingDocsPdf}
        label="Memproses dokumen dengan Cloud Server"
        className="rounded-full no-print"
      />

      {hub.error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2 no-print">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{hub.error}</span>
        </div>
      )}

      {/* Workspace Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <DocumentPickerSidebar
          activeDocKey={activeDocKey}
          meta={meta}
          loading={hub.loading}
          isSidebarCollapsed={hub.isSidebarCollapsed}
          isMobilePickerModalOpen={hub.isMobilePickerModalOpen}
          paperSize={hub.paperSize}
          nomorSurat={hub.nomorSurat}
          searchQuery={hub.searchQuery}
          guruFilter={hub.guruFilter}
          jurusanFilter={hub.jurusanFilter}
          statusFilter={hub.statusFilter}
          subFilter={hub.subFilter}
          guruList={hub.guruList}
          filterMeta={hub.filterMeta}
          filteredItems={hub.filteredItems}
          activeItem={hub.activeItem}
          checkedItemIds={hub.checkedItemIds}
          checkedItems={hub.checkedItems}
          isMultiCheckedMode={hub.isMultiCheckedMode}
          batchSuratTugasPages={hub.batchSuratTugasPages}
          bundleStageNum={hub.bundleStageNum}
          suratTugasStageNum={hub.suratTugasStageNum}
          bundleGuruFilter={hub.bundleGuruFilter}
          bundleIncludeSt={hub.bundleIncludeSt}
          bundleIncludeMon={hub.bundleIncludeMon}
          bundleIncludeNilai={hub.bundleIncludeNilai}
          bundleDudiItems={hub.bundleDudiItems}
          selectedBundles={hub.selectedBundles}
          checkedBundleKeys={hub.checkedBundleKeys}
          bundlePrintPages={hub.bundlePrintPages}
          missingBundleTemplates={hub.missingBundleTemplates}
          generatedBundlePdf={hub.generatedBundlePdf}
          isTargetIssued={hub.isTargetIssued}
          onChangeSearchQuery={hub.setSearchQuery}
          onChangeGuruFilter={hub.setGuruFilter}
          onChangeJurusanFilter={hub.setJurusanFilter}
          onChangeStatusFilter={hub.setStatusFilter}
          onChangeSubFilter={hub.setSubFilter}
          onChangeBundleStage={hub.handleChangeBundleStage}
          onChangeBundleGuruFilter={hub.setBundleGuruFilter}
          onChangeBundleIncludeSt={hub.setBundleIncludeSt}
          onChangeBundleIncludeMon={hub.setBundleIncludeMon}
          onChangeBundleIncludeNilai={hub.setBundleIncludeNilai}
          onSetCheckedBundleKeys={hub.setCheckedBundleKeys}
          onSetCheckedItemIds={hub.setCheckedItemIds}
          onSelectId={hub.setSelectedId}
          onChangeMultiPreviewIdx={hub.setMultiPreviewIdx}
          onOpenParamModal={() => hub.setIsParamModalOpen(true)}
          onOpenMobilePickerModal={() => hub.setIsMobilePickerModalOpen(true)}
          onCloseMobilePickerModal={() => hub.setIsMobilePickerModalOpen(false)}
          onResetAllFilters={hub.resetAllFilters}
        />

        <DocumentPrintPreviewPane
          activeDocKey={activeDocKey}
          meta={meta}
          isSidebarCollapsed={hub.isSidebarCollapsed}
          paperSize={hub.paperSize}
          previewZoomMode={hub.previewZoomMode}
          onChangeZoomMode={hub.setPreviewZoomMode}
          nomorSurat={hub.nomorSurat}
          tanggalSurat={hub.tanggalSurat}
          kepalaSekolah={hub.kepalaSekolah}
          activeYear={hub.activeYear}
          includeGroupPeers={hub.includeGroupPeers}
          suratTugasStageNum={hub.suratTugasStageNum}
          selectedSuratTugasDudi={hub.selectedSuratTugasDudi}
          suratTugasAudit={hub.suratTugasAudit}
          bundleStageNum={hub.bundleStageNum}
          bundlePrintPages={hub.bundlePrintPages}
          bundlePreviewIdx={hub.bundlePreviewIdx}
          onChangeBundlePreviewIdx={hub.setBundlePreviewIdx}
          isMultiCheckedMode={hub.isMultiCheckedMode}
          batchSuratTugasPages={hub.batchSuratTugasPages}
          checkedItems={hub.checkedItems}
          multiPreviewIdx={hub.multiPreviewIdx}
          onChangeMultiPreviewIdx={hub.setMultiPreviewIdx}
          activeRecord={hub.activeRecord}
          penempatanList={hub.penempatanList}
          dudiList={hub.dudiList}
          pengajuanList={hub.pengajuanList}
          monitoringList={hub.monitoringList}
          siswaByNis={hub.siswaByNis}
        />
      </div>

      <DocumentParametersModal
        isOpen={hub.isParamModalOpen}
        activeDocKey={activeDocKey}
        meta={meta}
        nomorSurat={hub.nomorSurat}
        tanggalSurat={hub.tanggalSurat}
        paperSize={hub.paperSize}
        kepalaSekolah={hub.kepalaSekolah}
        includeGroupPeers={hub.includeGroupPeers}
        suratTugasStageNum={hub.suratTugasStageNum}
        selectedSuratTugasDudi={hub.selectedSuratTugasDudi}
        suratTugasAudit={hub.suratTugasAudit}
        onChangeNomorSurat={hub.setNomorSurat}
        onChangeTanggalSurat={hub.setTanggalSurat}
        onChangePaperSize={hub.setPaperSize}
        onChangeKepalaSekolah={hub.setKepalaSekolah}
        onChangeIncludeGroupPeers={hub.setIncludeGroupPeers}
        onChangeSuratTugasStageNum={hub.setSuratTugasStageNum}
        onChangeSelectedSuratTugasDudi={hub.setSelectedSuratTugasDudi}
        onSaveKepalaSekolahToCloud={hub.handleSaveKepalaSekolahToCloud}
        syncingKepalaSekolah={hub.syncingKepalaSekolah}
        onClose={() => hub.setIsParamModalOpen(false)}
      />

      <IssuedLettersConfirmModals
        issuingBusy={hub.issuingBusy}
        pendingIssueTargets={hub.pendingIssueTargets}
        pendingRevokeTargets={hub.pendingRevokeTargets}
        onCloseIssue={() => hub.setPendingIssueTargets(null)}
        onConfirmIssue={hub.handleConfirmMarkIssued}
        onCloseRevoke={() => hub.setPendingRevokeTargets(null)}
        onConfirmRevoke={hub.handleConfirmRevokeIssued}
      />
    </div>
  );
};
