import React from 'react';
import { Building2, Layers, Lock } from 'lucide-react';
import type { Dudi, Guru, Monitoring, Pengajuan, PenempatanPKL, Siswa } from '../../core/types/schema';
import { PrintPortal } from '../PrintPortal';
import { PreviewZoomMode, ResizablePaperPreview } from '../ResizablePaperPreview';
import { OfficialSchoolKop0708, SuratTugas0708Sheet } from '../DocumentPrintTemplates';
import type {
  BatchSuratTugasPage,
  BundlePrintPage,
  DocMetaEntry,
  DocumentHubKey,
  FilteredDocItem,
  SuratTugasAuditResult,
} from './documentHubConfig';
import {
  BundlePageRenderer,
  DocumentBodyRenderer,
  PreviewPaginationBar,
  SuratTugasMultiPreview,
} from './DocumentBodies';

interface DocumentPrintPreviewPaneProps {
  activeDocKey: DocumentHubKey;
  meta: DocMetaEntry;
  isSidebarCollapsed: boolean;
  paperSize: 'A4' | 'F4';
  previewZoomMode: PreviewZoomMode;
  onChangeZoomMode: (mode: PreviewZoomMode) => void;
  nomorSurat: string;
  tanggalSurat: string;
  kepalaSekolah: string;
  activeYear: string;
  includeGroupPeers: boolean;
  suratTugasStageNum: number;
  selectedSuratTugasDudi: string;
  suratTugasAudit: SuratTugasAuditResult;
  bundleStageNum: number;
  bundlePrintPages: BundlePrintPage[];
  bundlePreviewIdx: number;
  onChangeBundlePreviewIdx: React.Dispatch<React.SetStateAction<number>>;
  isMultiCheckedMode: boolean;
  batchSuratTugasPages: BatchSuratTugasPage[];
  checkedItems: FilteredDocItem[];
  multiPreviewIdx: number;
  onChangeMultiPreviewIdx: React.Dispatch<React.SetStateAction<number>>;
  activeRecord: any;
  penempatanList: PenempatanPKL[];
  dudiList: Dudi[];
  pengajuanList: Pengajuan[];
  monitoringList: Monitoring[];
  siswaByNis: Map<string, Siswa>;
}

export const DocumentPrintPreviewPane: React.FC<DocumentPrintPreviewPaneProps> = ({
  activeDocKey,
  meta,
  isSidebarCollapsed,
  paperSize,
  previewZoomMode,
  onChangeZoomMode,
  nomorSurat,
  tanggalSurat,
  kepalaSekolah,
  activeYear,
  includeGroupPeers,
  suratTugasStageNum,
  selectedSuratTugasDudi,
  suratTugasAudit,
  bundleStageNum,
  bundlePrintPages,
  bundlePreviewIdx,
  onChangeBundlePreviewIdx,
  isMultiCheckedMode,
  batchSuratTugasPages,
  checkedItems,
  multiPreviewIdx,
  onChangeMultiPreviewIdx,
  activeRecord,
  penempatanList,
  dudiList,
  pengajuanList,
  monitoringList,
  siswaByNis,
}) => {
  return (
    <>
      <div className={isSidebarCollapsed ? 'lg:col-span-12' : 'lg:col-span-8'}>
        <div className="bg-slate-200/70 rounded-2xl p-3 sm:p-5 border border-slate-200/80 flex flex-col items-center min-h-[600px]">
          {activeDocKey === 'doc_paket_monitoring' ? (
            bundlePrintPages.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-10 my-auto max-w-md text-center space-y-3">
                <Layers className="w-10 h-10 text-slate-300 mx-auto" />
                <h4 className="text-sm font-bold text-slate-800">
                  Centang Minimal 1 DUDI &amp; 1 Jenis Berkas
                </h4>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Pilih tahap monitoring, guru pendamping, dan DUDI yang siap di panel kiri untuk mencetak seluruh Surat Tugas, Lembar Monitoring, dan Penilaian Kurmer dalam satu langkah.
                </p>
              </div>
            ) : (
              <ResizablePaperPreview
                paperSize={paperSize}
                zoomMode={previewZoomMode}
                onChangeZoomMode={onChangeZoomMode}
                topSlot={
                  <PreviewPaginationBar
                    currentIdx={bundlePreviewIdx}
                    total={bundlePrintPages.length}
                    subtitle={
                      bundlePrintPages[Math.min(bundlePreviewIdx, bundlePrintPages.length - 1)]
                        .subtitle
                    }
                    onPrev={() => onChangeBundlePreviewIdx((p) => Math.max(0, p - 1))}
                    onNext={() =>
                      onChangeBundlePreviewIdx((p) =>
                        Math.min(bundlePrintPages.length - 1, p + 1)
                      )
                    }
                  />
                }
              >
                <BundlePageRenderer
                  page={bundlePrintPages[Math.min(bundlePreviewIdx, bundlePrintPages.length - 1)]}
                  nomorSurat={nomorSurat}
                  tanggalSurat={tanggalSurat}
                  kepalaSekolah={kepalaSekolah}
                  bundleStageNum={bundleStageNum}
                  activeYear={activeYear}
                />
              </ResizablePaperPreview>
            )
          ) : isMultiCheckedMode && activeDocKey === 'doc_surat_tugas' ? (
            batchSuratTugasPages.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-10 my-auto max-w-md text-center space-y-2">
                <Lock className="w-10 h-10 text-amber-400 mx-auto" />
                <h4 className="text-sm font-bold text-slate-800">
                  Belum Ada Surat Tugas Siap Cetak
                </h4>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Semua DUDI dari guru yang dicentang masih terkunci di tahap sebelumnya atau belum memiliki penempatan aktif.
                </p>
              </div>
            ) : (
              <ResizablePaperPreview
                paperSize={paperSize}
                zoomMode={previewZoomMode}
                onChangeZoomMode={onChangeZoomMode}
                topSlot={
                  <PreviewPaginationBar
                    currentIdx={multiPreviewIdx}
                    total={batchSuratTugasPages.length}
                    subtitle={
                      batchSuratTugasPages[
                        Math.min(multiPreviewIdx, batchSuratTugasPages.length - 1)
                      ].subtitle
                    }
                    onPrev={() => onChangeMultiPreviewIdx((p) => Math.max(0, p - 1))}
                    onNext={() =>
                      onChangeMultiPreviewIdx((p) =>
                        Math.min(batchSuratTugasPages.length - 1, p + 1)
                      )
                    }
                  />
                }
              >
                {(() => {
                  const pg =
                    batchSuratTugasPages[
                      Math.min(multiPreviewIdx, batchSuratTugasPages.length - 1)
                    ];
                  return (
                    <SuratTugas0708Sheet
                      nomorSurat={nomorSurat}
                      tanggalSurat={tanggalSurat}
                      kepalaSekolah={kepalaSekolah}
                      namaGuru={pg.guru.nama}
                      jabatanGuru={pg.guru.peranUtama || 'Guru SMK PGRI 2 Ponorogo'}
                      tahapNum={suratTugasStageNum}
                      namaDudi={pg.namaDudi}
                      alamatDudi={pg.alamatDudi}
                      namaPemimpinDudi={pg.pemimpinDudi}
                      tanggalPenugasan={tanggalSurat}
                    />
                  );
                })()}
              </ResizablePaperPreview>
            )
          ) : isMultiCheckedMode ? (
            <ResizablePaperPreview
              paperSize={paperSize}
              zoomMode={previewZoomMode}
              onChangeZoomMode={onChangeZoomMode}
              sheetId="doc-hub-print-area"
              sheetClassName="font-serif leading-[1.35] text-[12pt]"
              topSlot={
                <PreviewPaginationBar
                  currentIdx={multiPreviewIdx}
                  total={checkedItems.length}
                  subtitle={
                    checkedItems[Math.min(multiPreviewIdx, checkedItems.length - 1)].title
                  }
                  onPrev={() => onChangeMultiPreviewIdx((p) => Math.max(0, p - 1))}
                  onNext={() =>
                    onChangeMultiPreviewIdx((p) => Math.min(checkedItems.length - 1, p + 1))
                  }
                />
              }
            >
              {activeDocKey !== 'doc_monitoring' && <OfficialSchoolKop0708 variant="school" />}
              <DocumentBodyRenderer
                docKey={activeDocKey}
                record={checkedItems[Math.min(multiPreviewIdx, checkedItems.length - 1)].raw}
                activeYear={activeYear}
                nomorSurat={nomorSurat}
                tanggalSurat={tanggalSurat}
                kepalaSekolah={kepalaSekolah}
                includeGroupPeers={includeGroupPeers}
                penempatanList={penempatanList}
                dudiList={dudiList}
                pengajuanList={pengajuanList}
                monitoringList={monitoringList}
                siswaByNis={siswaByNis}
                suratTugasStageNum={suratTugasStageNum}
              />
            </ResizablePaperPreview>
          ) : !activeRecord ? (
            <div className="bg-white rounded-xl border border-slate-200 p-10 my-auto max-w-md text-center space-y-3">
              <Building2 className="w-10 h-10 text-slate-300 mx-auto" />
              <h4 className="text-sm font-bold text-slate-800">
                Pilih Data untuk Pratinjau {meta.shortTitle}
              </h4>
              <p className="text-xs text-slate-500 leading-relaxed">
                Dokumen ini menarik data langsung dari {meta.sourceLabel} di Cloud Server. Tambahkan data pada modul terkait atau pilih salah satu baris di panel kiri.
              </p>
            </div>
          ) : activeDocKey === 'doc_surat_tugas' ? (
            <SuratTugasMultiPreview
              guru={activeRecord as Guru}
              nomorSurat={nomorSurat}
              tanggalSurat={tanggalSurat}
              kepalaSekolah={kepalaSekolah}
              suratTugasStageNum={suratTugasStageNum}
              selectedSuratTugasDudi={selectedSuratTugasDudi}
              suratTugasAudit={suratTugasAudit}
              paperSize={paperSize}
              zoomMode={previewZoomMode}
              onChangeZoomMode={onChangeZoomMode}
            />
          ) : (
            <ResizablePaperPreview
              paperSize={paperSize}
              zoomMode={previewZoomMode}
              onChangeZoomMode={onChangeZoomMode}
              sheetId="doc-hub-print-area"
              sheetClassName="font-serif leading-[1.35] text-[12pt]"
            >
              {activeDocKey !== 'doc_monitoring' && <OfficialSchoolKop0708 variant="school" />}
              <DocumentBodyRenderer
                docKey={activeDocKey}
                record={activeRecord}
                activeYear={activeYear}
                nomorSurat={nomorSurat}
                tanggalSurat={tanggalSurat}
                kepalaSekolah={kepalaSekolah}
                includeGroupPeers={includeGroupPeers}
                penempatanList={penempatanList}
                dudiList={dudiList}
                pengajuanList={pengajuanList}
                monitoringList={monitoringList}
                siswaByNis={siswaByNis}
                suratTugasStageNum={suratTugasStageNum}
              />
            </ResizablePaperPreview>
          )}
        </div>
      </div>

      {/* Top-level Print Portal rendered directly under document.body */}
      {activeDocKey === 'doc_paket_monitoring' && bundlePrintPages.length > 0 && (
        <PrintPortal paperSize={paperSize}>
          {bundlePrintPages.map((page) => (
            <div key={page.id} className="print-sheet text-slate-950">
              <BundlePageRenderer
                page={page}
                nomorSurat={nomorSurat}
                tanggalSurat={tanggalSurat}
                kepalaSekolah={kepalaSekolah}
                bundleStageNum={bundleStageNum}
                activeYear={activeYear}
              />
            </div>
          ))}
        </PrintPortal>
      )}

      {isMultiCheckedMode && activeDocKey === 'doc_surat_tugas' && batchSuratTugasPages.length > 0 && (
        <PrintPortal paperSize={paperSize}>
          {batchSuratTugasPages.map((pg) => (
            <div key={pg.id} className="print-sheet text-slate-950">
              <SuratTugas0708Sheet
                nomorSurat={nomorSurat}
                tanggalSurat={tanggalSurat}
                kepalaSekolah={kepalaSekolah}
                namaGuru={pg.guru.nama}
                jabatanGuru={pg.guru.peranUtama || 'Guru SMK PGRI 2 Ponorogo'}
                tahapNum={suratTugasStageNum}
                namaDudi={pg.namaDudi}
                alamatDudi={pg.alamatDudi}
                namaPemimpinDudi={pg.pemimpinDudi}
                tanggalPenugasan={tanggalSurat}
              />
            </div>
          ))}
        </PrintPortal>
      )}

      {isMultiCheckedMode && activeDocKey !== 'doc_surat_tugas' && checkedItems.length > 0 && (
        <PrintPortal paperSize={paperSize}>
          {checkedItems.map((it) => (
            <div
              key={`print_batch_${it.id}`}
              className="print-sheet font-serif text-slate-950 leading-[1.35] text-[12pt]"
            >
              {activeDocKey !== 'doc_monitoring' && <OfficialSchoolKop0708 variant="school" />}
              <DocumentBodyRenderer
                docKey={activeDocKey}
                record={it.raw}
                activeYear={activeYear}
                nomorSurat={nomorSurat}
                tanggalSurat={tanggalSurat}
                kepalaSekolah={kepalaSekolah}
                includeGroupPeers={includeGroupPeers}
                penempatanList={penempatanList}
                dudiList={dudiList}
                pengajuanList={pengajuanList}
                monitoringList={monitoringList}
                siswaByNis={siswaByNis}
                suratTugasStageNum={suratTugasStageNum}
              />
            </div>
          ))}
        </PrintPortal>
      )}

      {!isMultiCheckedMode &&
        activeDocKey === 'doc_surat_tugas' &&
        activeRecord &&
        !suratTugasAudit.isPrintBlocked && (
          <PrintPortal paperSize={paperSize}>
            {(() => {
              const guru = activeRecord as Guru;
              const activeGroups =
                selectedSuratTugasDudi === 'ALL_UNLOCKED'
                  ? suratTugasAudit.unlockedGroups
                  : suratTugasAudit.unlockedGroups.filter(
                      (g) => g.key === selectedSuratTugasDudi
                    );
              if (activeGroups.length === 0) return null;
              return activeGroups.map((grp) => (
                <div key={grp.key} className="print-sheet text-slate-950">
                  <SuratTugas0708Sheet
                    nomorSurat={nomorSurat}
                    tanggalSurat={tanggalSurat}
                    kepalaSekolah={kepalaSekolah}
                    namaGuru={guru.nama}
                    jabatanGuru={guru.peranUtama || 'Guru SMK PGRI 2 Ponorogo'}
                    tahapNum={suratTugasStageNum}
                    namaDudi={grp.namaDudi}
                    alamatDudi={grp.alamatDudi}
                    namaPemimpinDudi={grp.pemimpinDudi}
                    tanggalPenugasan={tanggalSurat}
                  />
                </div>
              ));
            })()}
          </PrintPortal>
        )}

      {!isMultiCheckedMode &&
        activeDocKey !== 'doc_paket_monitoring' &&
        activeDocKey !== 'doc_surat_tugas' &&
        activeRecord && (
          <PrintPortal paperSize={paperSize}>
            <div className="print-sheet font-serif text-slate-950 leading-[1.35] text-[12pt]">
              {activeDocKey !== 'doc_monitoring' && <OfficialSchoolKop0708 variant="school" />}
              <DocumentBodyRenderer
                docKey={activeDocKey}
                record={activeRecord}
                activeYear={activeYear}
                nomorSurat={nomorSurat}
                tanggalSurat={tanggalSurat}
                kepalaSekolah={kepalaSekolah}
                includeGroupPeers={includeGroupPeers}
                penempatanList={penempatanList}
                dudiList={dudiList}
                pengajuanList={pengajuanList}
                monitoringList={monitoringList}
                siswaByNis={siswaByNis}
                suratTugasStageNum={suratTugasStageNum}
              />
            </div>
          </PrintPortal>
        )}
    </>
  );
};
