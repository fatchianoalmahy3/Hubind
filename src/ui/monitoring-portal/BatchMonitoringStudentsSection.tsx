import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Lock,
  Pencil,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { MonitoringStageControl } from '../../core/types/schema';
import {
  formatBukuLaporanLabel,
  getPreviousEnabledStage,
  normalizeMonitoringVerificationStatus,
  resolveMonitoringStagePolicy,
} from '../../core/utils/monitoringHelpers';
import { formatNisVisual } from '../../core/utils/nisHelpers';
import { BatchStudentFocusModal } from './BatchStudentFocusModal';
import {
  DEFAULT_DRAFT,
  getStudentKey,
  type GradeScoresDraft,
  type StudentStageDraft,
} from './types';

interface BatchMonitoringStudentsSectionProps {
  dudiStudents: any[];
  activeStageNum: number;
  stageControl: MonitoringStageControl;
  issuedStages: number[];
  draftsByKey: Record<string, StudentStageDraft>;
  batchSelectedKeys: string[];
  editUnlockedKeys: Record<string, boolean>;
  gradeEditDrafts: Record<string, GradeScoresDraft>;
  editingGradeByStudent: Record<string, boolean>;
  savingGradeEdit: boolean;
  activeFocusStudentKey: string | null;
  onOpenStudentFocus: (stuKey: string) => void;
  onCloseStudentFocus: () => void;
  onToggleBatchStudent: (stuKey: string) => void;
  onSelectAllPending: () => void;
  onClearBatchSelection: () => void;
  onApplyBatchStandardAll: () => void;
  onUpdateStudentDraft: (stuKey: string, patch: Partial<StudentStageDraft>) => void;
  onApplyStudentStandard: (stuKey: string) => void;
  onRequestUnlockStudentEdit: (stu: any, idx: number) => void;
  onStartEditGrade: (stu: any, stuKey: string) => void;
  onCancelEditGrade: (stuKey: string) => void;
  onUpdateGradeEditDraft: (
    stuKey: string,
    base: GradeScoresDraft,
    patch: Partial<GradeScoresDraft>
  ) => void;
  onSaveEditedGrades: (stu: any, idx: number, stuKey: string) => void;
  voiceSupported: boolean;
  voiceActiveFieldId: string | null;
  voiceInterimText: string;
  voiceError: string;
  onToggleVoice: (fieldId: string, onFinal: (spoken: string) => void) => void;
}

export const BatchMonitoringStudentsSection: React.FC<BatchMonitoringStudentsSectionProps> = ({
  dudiStudents,
  activeStageNum,
  stageControl,
  issuedStages,
  draftsByKey,
  batchSelectedKeys,
  editUnlockedKeys,
  gradeEditDrafts,
  editingGradeByStudent,
  savingGradeEdit,
  activeFocusStudentKey,
  onOpenStudentFocus,
  onCloseStudentFocus,
  onToggleBatchStudent,
  onSelectAllPending,
  onClearBatchSelection,
  onApplyBatchStandardAll,
  onUpdateStudentDraft,
  onApplyStudentStandard,
  onRequestUnlockStudentEdit,
  onStartEditGrade,
  onCancelEditGrade,
  onUpdateGradeEditDraft,
  onSaveEditedGrades,
  voiceSupported,
  voiceActiveFieldId,
  voiceInterimText,
  voiceError,
  onToggleVoice,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  const isWithdrawalStage = activeStageNum === 8;

  const studentMetaList = useMemo(() => {
    const isLetterIssued =
      stageControl.requireIssuedLetter === false || issuedStages.includes(activeStageNum);

    return dudiStudents.map((stu, idx) => {
      const stuKey = getStudentKey(stu, idx);
      const stuPolicy =
        stu.stagePolicy || resolveMonitoringStagePolicy(stageControl, stu.jurusan);
      const isEnabled = stuPolicy.enabledStages.includes(activeStageNum);
      const isGlobalUnlocked = isEnabled && stuPolicy.unlockedStages.includes(activeStageNum);
      const prevStage = getPreviousEnabledStage(stuPolicy.enabledStages, activeStageNum);
      const completedArr: number[] = Array.isArray(stu.completedStages)
        ? stu.completedStages
        : [];
      const isSequentialLocked =
        isGlobalUnlocked &&
        isLetterIssued &&
        stageControl.requireSequential &&
        prevStage !== null &&
        !completedArr.includes(prevStage);
      const isCompleted = completedArr.includes(activeStageNum);
      const lockKey = `${stuKey}::${activeStageNum}`;
      const isEditUnlocked = Boolean(editUnlockedKeys[lockKey]);
      const isEditable =
        isGlobalUnlocked &&
        isLetterIssued &&
        !isSequentialLocked &&
        (!isCompleted || isEditUnlocked);
      const isChecked = isEditable && batchSelectedKeys.includes(stuKey);
      const draft: StudentStageDraft =
        draftsByKey[`${stuKey}::${activeStageNum}`] || DEFAULT_DRAFT;
      const alreadyHasGrade = Boolean(stu.hasSubmittedGrades);
      const canInputGradeThisStage =
        !alreadyHasGrade && (isWithdrawalStage || activeStageNum >= stuPolicy.gradeStage);
      const needsGradeDecision =
        !isWithdrawalStage &&
        activeStageNum === stuPolicy.gradeStage &&
        !alreadyHasGrade &&
        draft.nilaiPklMuncul === null;
      const needsGradeScores =
        canInputGradeThisStage &&
        (isWithdrawalStage || draft.nilaiPklMuncul === true) &&
        [
          draft.nilaiK3lh,
          draft.nilaiSoftskill,
          draft.nilaiKompetensiTeknis,
          draft.nilaiAlurBisnis,
        ].some((v) => !Number.isFinite(v) || v < 1 || v > 100);
      const needsTtd =
        stageControl.requireStudentSignature === true &&
        (!draft.ttdSiswa || !draft.ttdSiswa.startsWith('svgpath:'));
      const needsChecklist = isWithdrawalStage
        ? !draft.jurnalStatus || !draft.sertifikatStatus
        : !draft.bukuLaporan ||
          !draft.aktivitasDp ||
          !draft.aktivitasMt ||
          !draft.aktivitasKrt;

      return {
        stu,
        idx,
        stuKey,
        isEnabled,
        isGlobalUnlocked,
        isLetterIssued,
        prevStage,
        isSequentialLocked,
        isCompleted,
        isEditUnlocked,
        isEditable,
        isChecked,
        draft,
        alreadyHasGrade,
        needsGradeDecision,
        needsGradeScores,
        needsTtd,
        needsChecklist,
      };
    });
  }, [
    dudiStudents,
    activeStageNum,
    isWithdrawalStage,
    stageControl,
    issuedStages,
    editUnlockedKeys,
    batchSelectedKeys,
    draftsByKey,
  ]);

  const editableList = studentMetaList.filter((m) => m.isEditable);
  const selectedEditableCount = studentMetaList.filter((m) => m.isChecked).length;

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return studentMetaList;
    return studentMetaList.filter((m) => {
      const hay = `${m.stu.nama || ''} ${m.stu.nis || ''} ${m.stu.kelas || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [studentMetaList, searchQuery]);

  return (
    <div className="space-y-2 sm:p-4 sm:rounded-2xl sm:border sm:border-slate-200 sm:bg-white sm:space-y-3">
      {/* Compact 1-Row Batch Toolbar */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs sm:text-sm font-bold text-slate-900 whitespace-nowrap tabular-nums">
            Siswa ({selectedEditableCount}/{dudiStudents.length})
          </span>
          {editableList.length > 0 && (
            <button
              type="button"
              onClick={
                selectedEditableCount < editableList.length
                  ? onSelectAllPending
                  : onClearBatchSelection
              }
              className="text-[11px] font-semibold text-blue-700 hover:text-blue-800 cursor-pointer underline-offset-2 hover:underline whitespace-nowrap"
            >
              {selectedEditableCount < editableList.length
                ? `Pilih Semua (${editableList.length})`
                : 'Reset'}
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {editableList.length > 0 && (
            <button
              type="button"
              onClick={onApplyBatchStandardAll}
              title={
                isWithdrawalStage
                  ? 'Isi semua siswa dipilih: Jurnal Sudah Disahkan & Sertifikat Sudah Diterima'
                  : 'Isi semua siswa dipilih: Sudah Dikerjakan & Sikap Baik'
              }
              className="min-h-[34px] px-2.5 py-1 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">
                {isWithdrawalStage ? 'Berkas Lengkap' : 'Semua Baik'}
              </span>
              <span className="hidden sm:inline">
                {isWithdrawalStage
                  ? 'Samakan: Berkas Lengkap'
                  : 'Samakan: Sudah Dikerjakan & Baik'}
              </span>
            </button>
          )}
        </div>
      </div>

      {dudiStudents.length > 5 && (
        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama / NIS siswa..."
            className="w-full min-h-[36px] pl-8 pr-7 py-1 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Hapus pencarian siswa"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Compact Bounded Student List — Zero Long Vertical Wall */}
      <div className="max-h-[260px] sm:max-h-[340px] overflow-y-auto space-y-1.5 pr-0.5">
        {filteredList.length === 0 ? (
          <div className="p-4 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-500">
            Tidak ada siswa yang cocok dengan pencarian &ldquo;{searchQuery}&rdquo;.
          </div>
        ) : (
          filteredList.map((m) => {
            const {
              stu,
              idx,
              stuKey,
              isEnabled,
              isGlobalUnlocked,
              isLetterIssued,
              prevStage,
              isSequentialLocked,
              isCompleted,
              isEditUnlocked,
              isEditable,
              isChecked,
              draft,
              alreadyHasGrade,
              needsGradeDecision,
              needsGradeScores,
              needsTtd,
              needsChecklist,
            } = m;

            const stageLog = stu.stageLogs?.[activeStageNum];
            const normStatus = isCompleted
              ? normalizeMonitoringVerificationStatus(stageLog?.status)
              : 'Belum Terlaksana';

            const isStudentReady =
              isChecked &&
              !needsChecklist &&
              !needsTtd &&
              !needsGradeDecision &&
              !needsGradeScores;

            return (
              <div
                key={stuKey}
                className={`px-2.5 py-2 sm:px-3 sm:py-2.5 rounded-xl border transition-all flex items-center justify-between gap-2 ${
                  isChecked
                    ? isStudentReady
                      ? 'border-emerald-300 bg-emerald-50/35'
                      : 'border-blue-300 bg-blue-50/30'
                    : isCompleted
                    ? 'border-slate-200 bg-slate-50/70'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {isEditable ? (
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => onToggleBatchStudent(stuKey)}
                      aria-label={`Pilih ${stu.nama}`}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4 shrink-0 cursor-pointer"
                    />
                  ) : (
                    <div className="w-4 h-4 flex items-center justify-center shrink-0 text-slate-400">
                      {isCompleted && !isEditUnlocked ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Lock className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenStudentFocus(stuKey)}
                    className="min-w-0 flex-1 text-left cursor-pointer group"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-900 group-hover:text-blue-700 transition-colors leading-snug truncate">
                        {stu.nama}
                      </span>
                      {!isEnabled ? (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-500">
                          Bukan jurusan ini
                        </span>
                      ) : !isGlobalUnlocked ? (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-800">
                          Dikunci Admin
                        </span>
                      ) : !isLetterIssued ? (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-800">
                          Surat Belum Terbit
                        </span>
                      ) : isSequentialLocked && prevStage !== null ? (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-800">
                          Selesaikan Tahap {prevStage}
                        </span>
                      ) : isCompleted && !isEditUnlocked ? (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700">
                          {normStatus === 'Tervalidasi Hubin'
                            ? 'Tervalidasi Hubin'
                            : normStatus === 'Tervalidasi Kakomli'
                            ? 'Tervalidasi Kakomli'
                            : 'Tersimpan'}
                        </span>
                      ) : isEditUnlocked ? (
                        <span className="px-1.5 py-0.5 rounded bg-blue-100 border border-blue-200 text-[10px] font-bold text-blue-800">
                          Mode Edit
                        </span>
                      ) : isStudentReady ? (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 border border-emerald-200 text-[10px] font-bold text-emerald-800">
                          Siap Simpan
                        </span>
                      ) : isChecked ? (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-800">
                          {needsChecklist
                            ? isWithdrawalStage
                              ? 'Perlu Berkas Akhir'
                              : 'Perlu Ceklist'
                            : needsTtd
                            ? 'Perlu TTD Siswa'
                            : isWithdrawalStage
                            ? 'Perlu Nilai Final'
                            : 'Perlu Nilai PKL'}
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-600">
                          Belum Dipilih
                        </span>
                      )}
                      {isWithdrawalStage &&
                        String(stu.statusPenempatan || stu.statusPKL || '')
                          .trim()
                          .toLowerCase() === 'selesai pkl' && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-100 border border-emerald-200 text-[10px] font-bold text-emerald-800">
                            Selesai PKL
                          </span>
                        )}
                    </div>

                    <div className="text-[11px] text-slate-500 mt-0.5 truncate tabular-nums">
                      <span className="font-mono">
                        {formatNisVisual(stu.nis)} · {stu.kelas}
                      </span>
                      {isWithdrawalStage
                        ? (draft.jurnalStatus || draft.sertifikatStatus) && (
                            <span className="text-slate-700 font-medium">
                              {' '}
                              · Jurnal: {draft.jurnalStatus || 'Belum Dipilih'} · Sertifikat:{' '}
                              {draft.sertifikatStatus || 'Belum Dipilih'}
                            </span>
                          )
                        : (draft.bukuLaporan || isCompleted) && (
                            <span className="text-slate-700 font-medium">
                              {' '}
                              · {draft.sakit}/{draft.izin}/{draft.alpha} ·{' '}
                              {formatBukuLaporanLabel(draft.bukuLaporan)}
                            </span>
                          )}
                      {alreadyHasGrade && stu.submittedGradeSummary?.rataRata && (
                        <span className="text-emerald-700 font-bold">
                          {' '}
                          · Nilai {stu.submittedGradeSummary.rataRata}
                        </span>
                      )}
                    </div>
                  </button>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {isCompleted && !isEditUnlocked && isGlobalUnlocked && isLetterIssued && (
                    <button
                      type="button"
                      onClick={() => onRequestUnlockStudentEdit(stu, idx)}
                      className="min-h-[32px] px-2 py-1 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenStudentFocus(stuKey)}
                    aria-label={`${isEditable ? 'Isi' : 'Lihat'} form ${stu.nama}`}
                    className={`min-h-[32px] px-2.5 py-1 rounded-lg border font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                      isEditable && !isStudentReady
                        ? 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
                        : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    <span>{isEditable ? (isStudentReady ? 'Ubah' : 'Isi') : 'Lihat'}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Focused 1-Student Modal Sheet */}
      <BatchStudentFocusModal
        isOpen={Boolean(activeFocusStudentKey)}
        dudiStudents={dudiStudents}
        activeStudentKey={activeFocusStudentKey}
        activeStageNum={activeStageNum}
        stageControl={stageControl}
        issuedStages={issuedStages}
        draftsByKey={draftsByKey}
        batchSelectedKeys={batchSelectedKeys}
        editUnlockedKeys={editUnlockedKeys}
        gradeEditDrafts={gradeEditDrafts}
        editingGradeByStudent={editingGradeByStudent}
        savingGradeEdit={savingGradeEdit}
        onClose={onCloseStudentFocus}
        onChangeFocusStudent={onOpenStudentFocus}
        onToggleBatchStudent={onToggleBatchStudent}
        onUpdateStudentDraft={onUpdateStudentDraft}
        onApplyStudentStandard={onApplyStudentStandard}
        onRequestUnlockStudentEdit={onRequestUnlockStudentEdit}
        onStartEditGrade={onStartEditGrade}
        onCancelEditGrade={onCancelEditGrade}
        onUpdateGradeEditDraft={onUpdateGradeEditDraft}
        onSaveEditedGrades={onSaveEditedGrades}
        voiceSupported={voiceSupported}
        voiceActiveFieldId={voiceActiveFieldId}
        voiceInterimText={voiceInterimText}
        voiceError={voiceError}
        onToggleVoice={onToggleVoice}
      />
    </div>
  );
};
