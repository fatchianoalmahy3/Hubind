import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Lock,
  Pencil,
  Save,
  Users,
} from 'lucide-react';
import type {
  IssuedStageDetail,
  MonitoringStageControl,
} from '../../core/types/schema';
import type { ResolvedMonitoringStagePolicy } from '../../core/utils/monitoringHelpers';
import { useVoiceDictation } from '../../hooks/useVoiceDictation';
import { BatchMonitoringStudentsSection } from './BatchMonitoringStudentsSection';
import { DeliveryStageSection } from './DeliveryStageSection';
import { DudiContextHeaderStrip } from './DudiContextHeaderStrip';
import { DudiInlineContactEditorCard } from './DudiInlineContactEditorCard';
import {
  MonitoringStageSelectorBar,
  computeActiveStageStatusMeta,
} from './MonitoringStageSelectorBar';
import { WithdrawalSharedCard } from './WithdrawalSharedCard';
import { WorkshopSharedInspectionCard } from './WorkshopSharedInspectionCard';
import type {
  GradeScoresDraft,
  StudentStageDraft,
  WithdrawalSharedDraft,
  WorkshopStageDraft,
} from './types';

interface MonitoringEntryStepProps {
  selectedDudi: any;
  selectedPetugasNama: string;
  dudiStudents: any[];
  loadingStudents: boolean;
  studentsError: string;
  dudiStagePolicy: ResolvedMonitoringStagePolicy;
  activeStageNum: number;
  stageControl: MonitoringStageControl;
  issuedStages: number[];
  issuedStageDetails: Record<number, IssuedStageDetail>;
  isStageLetterIssued: boolean;
  isStageReadOnly: boolean;
  isCompletedReadOnly: boolean;
  isStageCompleted: boolean;
  draftsByKey: Record<string, StudentStageDraft>;
  activeWorkshopDraft: WorkshopStageDraft;
  withdrawalDraft: WithdrawalSharedDraft;
  editUnlockedKeys: Record<string, boolean>;
  batchSelectedKeys: string[];
  gradeEditDrafts: Record<string, GradeScoresDraft>;
  editingGradeByStudent: Record<string, boolean>;
  activeFocusStudentKey: string | null;
  savingGradeEdit: boolean;
  submitting: boolean;
  formError: string;
  formErrorTrigger?: number;
  dudiPemimpin: string;
  dudiPic: string;
  dudiTelp: string;
  dudiHariMulai: string;
  dudiHariSelesai: string;
  dudiJamMulai: string;
  dudiJamSelesai: string;
  showDudiContactEditor: boolean;
  deliveryTtdByKey: Record<string, string>;
  deliveryCatatan: string;
  deliveryContactConfirmed: boolean;
  deliverySelectedKeys: string[];
  canCopyWorkshopFromPrevStage: boolean;
  isOnline?: boolean;
  onChangeStepToDudiList: () => void;
  onSelectStage: (stageNum: number) => void;
  onUpdateWorkshopDraft: (patch: Partial<WorkshopStageDraft>) => void;
  onUpdateWithdrawalDraft: (patch: Partial<WithdrawalSharedDraft>) => void;
  onCopyWorkshopFromPrevStage: () => void;
  onMarkAllBengkelBaik: () => void;
  onToggleBatchStudent: (stuKey: string) => void;
  onSelectAllPending: () => void;
  onClearBatchSelection: () => void;
  onApplyBatchStandardAll: () => void;
  onUpdateStudentDraft: (stuKey: string, patch: Partial<StudentStageDraft>) => void;
  onApplyStudentStandard: (stuKey: string) => void;
  onOpenStudentFocus: (stuKey: string) => void;
  onCloseStudentFocus: () => void;
  onRequestUnlockStudentEdit: (stu: any, idx: number) => void;
  onStartEditGradeFor: (stu: any, stuKey: string) => void;
  onCancelEditGradeFor: (stuKey: string) => void;
  onUpdateGradeEditDraftFor: (
    stuKey: string,
    base: GradeScoresDraft,
    patch: Partial<GradeScoresDraft>
  ) => void;
  onSaveEditedGradesFor: (stu: any, idx: number, stuKey: string) => void;
  onChangeDudiPemimpin: (val: string) => void;
  onChangeDudiPic: (val: string) => void;
  onChangeDudiTelp: (val: string) => void;
  onChangeDudiHariMulai: (val: string) => void;
  onChangeDudiHariSelesai: (val: string) => void;
  onChangeDudiJamMulai: (val: string) => void;
  onChangeDudiJamSelesai: (val: string) => void;
  onCloseDudiContactEditor: () => void;
  onOpenDudiPopupForEdit: () => void;
  onChangeDeliveryStudentTtd: (stuKey: string, val: string) => void;
  onChangeDeliveryCatatan: (val: string) => void;
  onChangeDeliveryContactConfirmed: (val: boolean) => void;
  onToggleDeliveryStudentKey: (stuKey: string) => void;
  onRequestUnlockEdit: () => void;
  onSaveSupervision: () => void;
}

export const MonitoringEntryStep: React.FC<MonitoringEntryStepProps> = ({
  selectedDudi,
  selectedPetugasNama,
  dudiStudents,
  loadingStudents,
  studentsError,
  dudiStagePolicy,
  activeStageNum,
  stageControl,
  issuedStages,
  issuedStageDetails,
  isStageLetterIssued,
  isStageReadOnly,
  isCompletedReadOnly,
  draftsByKey,
  activeWorkshopDraft,
  withdrawalDraft,
  editUnlockedKeys,
  batchSelectedKeys,
  gradeEditDrafts,
  editingGradeByStudent,
  activeFocusStudentKey,
  savingGradeEdit,
  submitting,
  formError,
  formErrorTrigger = 0,
  dudiPemimpin,
  dudiPic,
  dudiTelp,
  dudiHariMulai,
  dudiHariSelesai,
  dudiJamMulai,
  dudiJamSelesai,
  showDudiContactEditor,
  deliveryTtdByKey,
  deliveryCatatan,
  deliveryContactConfirmed,
  deliverySelectedKeys,
  canCopyWorkshopFromPrevStage,
  isOnline = true,
  onChangeStepToDudiList,
  onSelectStage,
  onUpdateWorkshopDraft,
  onUpdateWithdrawalDraft,
  onCopyWorkshopFromPrevStage,
  onMarkAllBengkelBaik,
  onToggleBatchStudent,
  onSelectAllPending,
  onClearBatchSelection,
  onApplyBatchStandardAll,
  onUpdateStudentDraft,
  onApplyStudentStandard,
  onOpenStudentFocus,
  onCloseStudentFocus,
  onRequestUnlockStudentEdit,
  onStartEditGradeFor,
  onCancelEditGradeFor,
  onUpdateGradeEditDraftFor,
  onSaveEditedGradesFor,
  onChangeDudiPemimpin,
  onChangeDudiPic,
  onChangeDudiTelp,
  onChangeDudiHariMulai,
  onChangeDudiHariSelesai,
  onChangeDudiJamMulai,
  onChangeDudiJamSelesai,
  onCloseDudiContactEditor,
  onOpenDudiPopupForEdit,
  onChangeDeliveryStudentTtd,
  onChangeDeliveryCatatan,
  onChangeDeliveryContactConfirmed,
  onToggleDeliveryStudentKey,
  onRequestUnlockEdit,
  onSaveSupervision,
}) => {
  const errorRef = useRef<HTMLDivElement | null>(null);
  const mobileActiveStageRef = useRef<HTMLButtonElement | null>(null);
  const voice = useVoiceDictation('id-ID');
  const [lastVoiceZone, setLastVoiceZone] = useState<'kompetensi' | 'catatan' | null>(null);

  useEffect(() => {
    if (formError && errorRef.current) {
      errorRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [formError, formErrorTrigger]);

  useEffect(() => {
    voice.stopListening();
  }, [activeStageNum, selectedDudi?.nama, voice.stopListening]);

  useEffect(() => {
    if (mobileActiveStageRef.current) {
      mobileActiveStageRef.current.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [activeStageNum]);

  const isDeliveryStage = activeStageNum === 1;
  const isWithdrawalStage = activeStageNum === 8;
  const shouldShowDudiEditor = showDudiContactEditor && !isDeliveryStage;

  const statusMeta = computeActiveStageStatusMeta(
    dudiStudents,
    activeStageNum,
    stageControl,
    isStageLetterIssued,
    editUnlockedKeys
  );

  return (
    <div className="space-y-2.5 sm:space-y-4 animate-in fade-in duration-150">
      <DudiContextHeaderStrip
        selectedDudi={selectedDudi}
        selectedPetugasNama={selectedPetugasNama}
        studentCount={dudiStudents.length}
        dudiPic={dudiPic}
        isDeliveryStage={isDeliveryStage}
        isStageReadOnly={isStageReadOnly}
        onChangeStepToDudiList={onChangeStepToDudiList}
        onOpenDudiPopupForEdit={onOpenDudiPopupForEdit}
      />

      {loadingStudents ? (
        <div className="space-y-4" aria-busy="true" aria-live="polite">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center gap-2.5 text-xs font-medium text-slate-600">
            <Loader2 className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
            <span>Memuat daftar siswa &amp; riwayat tahap monitoring dari Cloud Server...</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="min-h-[64px] p-3 rounded-xl border border-slate-200 bg-white space-y-2"
              >
                <div className="flex justify-between gap-2">
                  <div className="h-3 skeleton-shimmer rounded w-16" />
                  <div className="h-3 skeleton-shimmer rounded w-14" />
                </div>
                <div className="h-4 skeleton-shimmer rounded w-4/5" />
                <div className="h-3 skeleton-shimmer rounded w-1/2" />
              </div>
            ))}
          </div>
          <div className="p-4 sm:p-5 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-4">
            <div className="h-5 skeleton-shimmer rounded w-1/2" />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="h-11 skeleton-shimmer rounded-xl" />
              ))}
            </div>
            <div className="h-24 skeleton-shimmer rounded-xl" />
          </div>
        </div>
      ) : studentsError ? (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-800">
          {studentsError}
        </div>
      ) : dudiStudents.length === 0 ? (
        <div className="p-6 bg-slate-50 border border-slate-200 rounded-2xl text-center text-xs text-slate-600">
          Belum ada siswa yang tercatat di-plotting pada DUDI <b>{selectedDudi.nama}</b>.
        </div>
      ) : (
        <div className="space-y-2.5 sm:p-5 sm:rounded-2xl sm:border sm:border-slate-200 sm:bg-slate-50/50 sm:space-y-4">
          {isDeliveryStage && (
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200">
              <div className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-900">
                <Users className="w-4 h-4 text-blue-600 shrink-0" />
                <span>Pengantaran · {dudiStudents.length} Siswa</span>
              </div>
              <span className="text-[11px] font-semibold text-blue-700 tabular-nums">
                Tahap 1/{dudiStagePolicy.totalStages}
              </span>
            </div>
          )}

          <MonitoringStageSelectorBar
            selectedDudi={selectedDudi}
            dudiStudents={dudiStudents}
            dudiStagePolicy={dudiStagePolicy}
            activeStageNum={activeStageNum}
            stageControl={stageControl}
            issuedStages={issuedStages}
            issuedStageDetails={issuedStageDetails}
            isStageLetterIssued={isStageLetterIssued}
            isStageReadOnly={isStageReadOnly}
            isCompletedReadOnly={isCompletedReadOnly}
            isDeliveryStage={isDeliveryStage}
            statusMeta={statusMeta}
            mobileActiveStageRef={mobileActiveStageRef}
            onSelectStage={onSelectStage}
            onRequestUnlockEdit={onRequestUnlockEdit}
          />

          {!isDeliveryStage && (
            <DudiInlineContactEditorCard
              shouldShowEditor={shouldShowDudiEditor}
              isStageReadOnly={isStageReadOnly}
              dudiPemimpin={dudiPemimpin}
              dudiPic={dudiPic}
              dudiTelp={dudiTelp}
              dudiHariMulai={dudiHariMulai}
              dudiHariSelesai={dudiHariSelesai}
              dudiJamMulai={dudiJamMulai}
              dudiJamSelesai={dudiJamSelesai}
              onChangeDudiPemimpin={onChangeDudiPemimpin}
              onChangeDudiPic={onChangeDudiPic}
              onChangeDudiTelp={onChangeDudiTelp}
              onChangeDudiHariMulai={onChangeDudiHariMulai}
              onChangeDudiHariSelesai={onChangeDudiHariSelesai}
              onChangeDudiJamMulai={onChangeDudiJamMulai}
              onChangeDudiJamSelesai={onChangeDudiJamSelesai}
              onCloseDudiContactEditor={onCloseDudiContactEditor}
            />
          )}

          {isDeliveryStage ? (
            <DeliveryStageSection
              selectedDudi={selectedDudi}
              dudiStudents={dudiStudents}
              stageControl={stageControl}
              isStageReadOnly={isStageReadOnly}
              dudiPemimpin={dudiPemimpin}
              dudiPic={dudiPic}
              dudiTelp={dudiTelp}
              dudiHariMulai={dudiHariMulai}
              dudiHariSelesai={dudiHariSelesai}
              dudiJamMulai={dudiJamMulai}
              dudiJamSelesai={dudiJamSelesai}
              deliveryTtdByKey={deliveryTtdByKey}
              deliveryCatatan={deliveryCatatan}
              deliveryContactConfirmed={deliveryContactConfirmed}
              deliverySelectedKeys={deliverySelectedKeys}
              onChangeDudiPemimpin={onChangeDudiPemimpin}
              onChangeDudiPic={onChangeDudiPic}
              onChangeDudiTelp={onChangeDudiTelp}
              onChangeDudiHariMulai={onChangeDudiHariMulai}
              onChangeDudiHariSelesai={onChangeDudiHariSelesai}
              onChangeDudiJamMulai={onChangeDudiJamMulai}
              onChangeDudiJamSelesai={onChangeDudiJamSelesai}
              onChangeDeliveryStudentTtd={onChangeDeliveryStudentTtd}
              onChangeDeliveryCatatan={onChangeDeliveryCatatan}
              onChangeDeliveryContactConfirmed={onChangeDeliveryContactConfirmed}
              onToggleDeliveryStudentKey={onToggleDeliveryStudentKey}
              voiceSupported={voice.isSupported}
              voiceActiveFieldId={voice.activeFieldId}
              voiceInterimText={voice.interimText}
              voiceError={lastVoiceZone === 'catatan' ? voice.voiceError : ''}
              onToggleVoice={(fieldId, onFinal) => {
                setLastVoiceZone('catatan');
                voice.toggleListening(fieldId, onFinal);
              }}
            />
          ) : (
            <>
              {isWithdrawalStage ? (
                <WithdrawalSharedCard
                  dudiNama={selectedDudi.nama}
                  studentCount={dudiStudents.length}
                  serahTerimaConfirmed={withdrawalDraft.serahTerimaConfirmed}
                  rekomendasiKemitraan={withdrawalDraft.rekomendasiKemitraan}
                  disabled={isStageReadOnly}
                  onChangeSerahTerimaConfirmed={(confirmed) =>
                    onUpdateWithdrawalDraft({ serahTerimaConfirmed: confirmed })
                  }
                  onChangeRekomendasiKemitraan={(rating) =>
                    onUpdateWithdrawalDraft({ rekomendasiKemitraan: rating })
                  }
                />
              ) : (
                <WorkshopSharedInspectionCard
                  dudiNama={selectedDudi.nama}
                  stageNum={activeStageNum}
                  studentCount={dudiStudents.length}
                  kompetensiList={activeWorkshopDraft.kompetensiList}
                  kondisiBengkel={activeWorkshopDraft.kondisiBengkel}
                  disabled={isStageReadOnly}
                  canCopyFromPrevStage={canCopyWorkshopFromPrevStage}
                  onCopyFromPrevStage={onCopyWorkshopFromPrevStage}
                  onMarkAllBaik={onMarkAllBengkelBaik}
                  onChangeKompetensiList={(nextList) =>
                    onUpdateWorkshopDraft({ kompetensiList: nextList })
                  }
                  onChangeKondisiBengkel={(nextCheck) =>
                    onUpdateWorkshopDraft({ kondisiBengkel: nextCheck })
                  }
                  voiceSupported={voice.isSupported}
                  voiceActiveFieldId={voice.activeFieldId}
                  voiceInterimText={voice.interimText}
                  voiceError={lastVoiceZone === 'kompetensi' ? voice.voiceError : ''}
                  onToggleVoice={(fieldId, onFinal) => {
                    setLastVoiceZone('kompetensi');
                    voice.toggleListening(fieldId, onFinal);
                  }}
                />
              )}

              <BatchMonitoringStudentsSection
                dudiStudents={dudiStudents}
                activeStageNum={activeStageNum}
                stageControl={stageControl}
                issuedStages={issuedStages}
                draftsByKey={draftsByKey}
                batchSelectedKeys={batchSelectedKeys}
                editUnlockedKeys={editUnlockedKeys}
                gradeEditDrafts={gradeEditDrafts}
                editingGradeByStudent={editingGradeByStudent}
                savingGradeEdit={savingGradeEdit}
                activeFocusStudentKey={activeFocusStudentKey}
                onOpenStudentFocus={onOpenStudentFocus}
                onCloseStudentFocus={onCloseStudentFocus}
                onToggleBatchStudent={onToggleBatchStudent}
                onSelectAllPending={onSelectAllPending}
                onClearBatchSelection={onClearBatchSelection}
                onApplyBatchStandardAll={onApplyBatchStandardAll}
                onUpdateStudentDraft={onUpdateStudentDraft}
                onApplyStudentStandard={onApplyStudentStandard}
                onRequestUnlockStudentEdit={onRequestUnlockStudentEdit}
                onStartEditGrade={onStartEditGradeFor}
                onCancelEditGrade={onCancelEditGradeFor}
                onUpdateGradeEditDraft={onUpdateGradeEditDraftFor}
                onSaveEditedGrades={onSaveEditedGradesFor}
                voiceSupported={voice.isSupported}
                voiceActiveFieldId={voice.activeFieldId}
                voiceInterimText={voice.interimText}
                voiceError={lastVoiceZone === 'catatan' ? voice.voiceError : ''}
                onToggleVoice={(fieldId, onFinal) => {
                  setLastVoiceZone('catatan');
                  voice.toggleListening(fieldId, onFinal);
                }}
              />
            </>
          )}

          {formError && (
            <div
              ref={errorRef}
              role="alert"
              className="p-3 bg-rose-50 border border-rose-300 rounded-xl flex items-start gap-2 text-xs font-medium text-rose-800 shadow-xs"
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {!isOnline && (
            <div
              role="alert"
              className="p-3 bg-rose-50 border border-rose-300 rounded-xl flex items-start gap-2 text-xs font-semibold text-rose-800"
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
              <span>
                Koneksi internet terputus. Data belum bisa dikirim agar tidak gagal tersimpan di server. Hubungkan internet terlebih dahulu sebelum menekan Simpan.
              </span>
            </div>
          )}

          {/* Primary Save CTA OR Read-Only Notice */}
          <div className="sticky bottom-0 z-10 -mx-3 -mb-3 sm:static sm:mx-0 sm:mb-0 px-3 pt-2 pb-[max(0.6rem,env(safe-area-inset-bottom))] sm:p-0 bg-white/95 sm:bg-transparent backdrop-blur-xs sm:backdrop-blur-none border-t border-slate-200 sm:border-t-0 flex justify-end">
            {isStageReadOnly ? (
              !dudiStagePolicy.unlockedStages.includes(activeStageNum) || !isStageLetterIssued ? (
                <div className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 font-semibold text-xs flex items-center justify-center gap-2">
                  <Lock className="w-4 h-4 text-amber-600 shrink-0" />
                  <span className="truncate">
                    {!dudiStagePolicy.unlockedStages.includes(activeStageNum)
                      ? 'Baca-Saja (Tahap Dikunci Admin)'
                      : 'Baca-Saja (Surat Belum Terbit)'}
                  </span>
                </div>
              ) : isDeliveryStage ? (
                <div className="w-full sm:w-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <div
                    className={`min-h-[40px] px-3 py-1.5 rounded-xl border font-semibold text-[11px] sm:text-xs flex items-center justify-center gap-2 ${
                      statusMeta.activeNormStatus === 'Tervalidasi Hubin'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-blue-50 border-blue-200 text-blue-800'
                    }`}
                  >
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${
                        statusMeta.activeNormStatus === 'Tervalidasi Hubin'
                          ? 'text-emerald-600'
                          : 'text-blue-600'
                      }`}
                    />
                    <span className="truncate">{statusMeta.activeStatusText}</span>
                  </div>
                  <button
                    type="button"
                    onClick={onRequestUnlockEdit}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98]"
                  >
                    <Pencil className="w-4 h-4" />
                    <span>Edit Tahap 1</span>
                  </button>
                </div>
              ) : (
                <div
                  className={`w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl border font-semibold text-[11px] sm:text-xs flex items-center justify-center gap-2 ${
                    statusMeta.activeNormStatus === 'Tervalidasi Hubin'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-blue-50 border-blue-200 text-blue-800'
                  }`}
                >
                  <CheckCircle2
                    className={`w-4 h-4 shrink-0 ${
                      statusMeta.activeNormStatus === 'Tervalidasi Hubin'
                        ? 'text-emerald-600'
                        : 'text-blue-600'
                    }`}
                  />
                  <span>
                    Semua Siswa Tahap {activeStageNum} Tersimpan (Ketuk Edit pada siswa di atas bila revisi)
                  </span>
                </div>
              )
            ) : (
              <button
                type="button"
                onClick={onSaveSupervision}
                disabled={
                  submitting ||
                  !isOnline ||
                  (isDeliveryStage
                    ? deliverySelectedKeys.length === 0
                    : batchSelectedKeys.length === 0)
                }
                className="w-full sm:w-auto min-h-[46px] px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>Menyimpan ke Server...</span>
                  </>
                ) : !isOnline ? (
                  <>
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>Offline — Hubungkan Internet</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4 shrink-0" />
                    <span>
                      {isDeliveryStage
                        ? `Simpan Pengantaran (${deliverySelectedKeys.length})`
                        : isWithdrawalStage
                        ? `Simpan Penarikan (${batchSelectedKeys.length} Siswa)`
                        : `Simpan Monitoring (${batchSelectedKeys.length} Siswa)`}
                    </span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
