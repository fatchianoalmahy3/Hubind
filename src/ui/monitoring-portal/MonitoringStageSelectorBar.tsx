import React, { useState } from 'react';
import { CheckCircle2, Clock, HelpCircle, Lock, Pencil } from 'lucide-react';
import {
  MONITORING_STAGES,
  type IssuedStageDetail,
  type MonitoringStageControl,
} from '../../core/types/schema';
import { formatIndonesianDate } from '../../core/utils/dateHelpers';
import {
  getPreviousEnabledStage,
  getStageValueByNumber,
  isStageFullyVerified,
  normalizeMonitoringVerificationStatus,
  resolveMonitoringStagePolicy,
  type ResolvedMonitoringStagePolicy,
} from '../../core/utils/monitoringHelpers';
import { getStudentKey } from './types';

export interface ActiveStageStatusMeta {
  completedCount: number;
  verifiedCount: number;
  editableCount: number;
  activeNormStatus: ReturnType<typeof normalizeMonitoringVerificationStatus>;
  activeStatusText: string;
}

export function computeActiveStageStatusMeta(
  dudiStudents: any[],
  activeStageNum: number,
  stageControl: MonitoringStageControl,
  isStageLetterIssued: boolean,
  editUnlockedKeys: Record<string, boolean>
): ActiveStageStatusMeta {
  let completedCount = 0;
  let verifiedCount = 0;
  let editableCount = 0;

  dudiStudents.forEach((stu, idx) => {
    const sKey = getStudentKey(stu, idx);
    const comp: number[] = Array.isArray(stu.completedStages) ? stu.completedStages : [];
    if (comp.includes(activeStageNum)) {
      completedCount++;
      if (isStageFullyVerified(stu.stageLogs?.[activeStageNum]?.status)) {
        verifiedCount++;
      }
      if (editUnlockedKeys[`${sKey}::${activeStageNum}`]) {
        editableCount++;
      }
    } else {
      const sPol = stu.stagePolicy || resolveMonitoringStagePolicy(stageControl, stu.jurusan);
      const prevSt = getPreviousEnabledStage(sPol.enabledStages, activeStageNum);
      const seqOk =
        !stageControl.requireSequential || prevSt === null || comp.includes(prevSt);
      if (
        sPol.enabledStages.includes(activeStageNum) &&
        sPol.unlockedStages.includes(activeStageNum) &&
        isStageLetterIssued &&
        seqOk
      ) {
        editableCount++;
      }
    }
  });

  const activeFirstLog = dudiStudents.find((s) => s.stageLogs?.[activeStageNum])?.stageLogs?.[
    activeStageNum
  ];
  const activeNormStatus =
    completedCount > 0
      ? normalizeMonitoringVerificationStatus(activeFirstLog?.status)
      : 'Belum Terlaksana';
  const activeStatusText =
    verifiedCount === dudiStudents.length && dudiStudents.length > 0
      ? 'Terverifikasi Kakomli & Hubin'
      : activeNormStatus === 'Tervalidasi Kakomli'
      ? 'Tervalidasi Kakomli · Menunggu Hubin'
      : 'Tersimpan · Menunggu Verifikasi';

  return {
    completedCount,
    verifiedCount,
    editableCount,
    activeNormStatus,
    activeStatusText,
  };
}

interface MonitoringStageSelectorBarProps {
  selectedDudi: any;
  dudiStudents: any[];
  dudiStagePolicy: ResolvedMonitoringStagePolicy;
  activeStageNum: number;
  stageControl: MonitoringStageControl;
  issuedStages: number[];
  issuedStageDetails: Record<number, IssuedStageDetail>;
  isStageLetterIssued: boolean;
  isStageReadOnly: boolean;
  isCompletedReadOnly: boolean;
  isDeliveryStage: boolean;
  statusMeta: ActiveStageStatusMeta;
  mobileActiveStageRef: React.RefObject<HTMLButtonElement | null>;
  onSelectStage: (stageNum: number) => void;
  onRequestUnlockEdit: () => void;
}

export const MonitoringStageSelectorBar: React.FC<MonitoringStageSelectorBarProps> = ({
  selectedDudi,
  dudiStudents,
  dudiStagePolicy,
  activeStageNum,
  stageControl,
  issuedStages,
  issuedStageDetails,
  isStageLetterIssued,
  isStageReadOnly,
  isCompletedReadOnly,
  isDeliveryStage,
  statusMeta,
  mobileActiveStageRef,
  onSelectStage,
  onRequestUnlockEdit,
}) => {
  const [showStageInfo, setShowStageInfo] = useState(false);

  const visibleStages = MONITORING_STAGES.filter((st) =>
    dudiStagePolicy.enabledStages.includes(st.num)
  );

  const getStageButtonMeta = (stNum: number) => {
    let completedCount = 0;
    let verifiedCount = 0;
    let anyReady = false;
    dudiStudents.forEach((stu) => {
      const stuPol = stu.stagePolicy || resolveMonitoringStagePolicy(stageControl, stu.jurusan);
      const comp: number[] = Array.isArray(stu.completedStages) ? stu.completedStages : [];
      if (comp.includes(stNum)) {
        completedCount++;
        if (isStageFullyVerified(stu.stageLogs?.[stNum]?.status)) {
          verifiedCount++;
        }
      } else if (stuPol.enabledStages.includes(stNum) && stuPol.unlockedStages.includes(stNum)) {
        const prevSt = getPreviousEnabledStage(stuPol.enabledStages, stNum);
        if (!stageControl.requireSequential || prevSt === null || comp.includes(prevSt)) {
          anyReady = true;
        }
      }
    });
    const allCompleted = dudiStudents.length > 0 && completedCount === dudiStudents.length;
    const anyCompleted = completedCount > 0;
    const isVerifiedFull = allCompleted && verifiedCount === dudiStudents.length;
    const isGlobalUnlocked = dudiStagePolicy.unlockedStages.includes(stNum);
    const isLetterIssued =
      stageControl.requireIssuedLetter === false || issuedStages.includes(stNum);
    const prevStage = getPreviousEnabledStage(dudiStagePolicy.enabledStages, stNum);
    const isSequentialLocked =
      stNum > 1 &&
      isGlobalUnlocked &&
      isLetterIssued &&
      stageControl.requireSequential &&
      !anyCompleted &&
      !anyReady;
    const isReadOnlyHistory = (!isGlobalUnlocked || !isLetterIssued) && anyCompleted;
    const isDisabled =
      ((!isGlobalUnlocked || !isLetterIssued) && !anyCompleted) || isSequentialLocked;
    const countBadge =
      !allCompleted && anyCompleted && dudiStudents.length > 1
        ? ` (${completedCount}/${dudiStudents.length})`
        : '';
    return {
      completedCount,
      allCompleted,
      anyCompleted,
      isVerifiedFull,
      isGlobalUnlocked,
      isLetterIssued,
      prevStage,
      isSequentialLocked,
      isReadOnlyHistory,
      isDisabled,
      countBadge,
    };
  };

  return (
    <div className="space-y-1.5 sm:space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-bold text-slate-800 truncate">
            Tahap ({visibleStages.findIndex((s) => s.num === activeStageNum) + 1}/
            {dudiStagePolicy.totalStages}):
          </span>
          <button
            type="button"
            onClick={() => setShowStageInfo((v) => !v)}
            aria-expanded={showStageInfo}
            title="Lihat aturan tahapan & info surat"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-[10px] font-semibold text-slate-600 cursor-pointer shrink-0"
          >
            <HelpCircle className="w-3 h-3 text-blue-600" />
            <span className="hidden sm:inline">Info</span>
          </button>
        </div>
        <span
          className={`text-[10px] sm:text-[11px] font-semibold shrink-0 ${
            !dudiStagePolicy.unlockedStages.includes(activeStageNum) || !isStageLetterIssued
              ? 'text-amber-700'
              : isCompletedReadOnly
              ? 'text-emerald-700'
              : statusMeta.completedCount > 0
              ? 'text-blue-700'
              : 'text-slate-500'
          }`}
        >
          {!dudiStagePolicy.unlockedStages.includes(activeStageNum)
            ? 'Dikunci Admin'
            : !isStageLetterIssued
            ? 'Surat Belum Terbit'
            : isCompletedReadOnly
            ? 'Semua Tersimpan · Baca-Saja'
            : statusMeta.completedCount > 0
            ? `${statusMeta.completedCount}/${dudiStudents.length} Tersimpan`
            : 'Siap Diisi'}
        </span>
      </div>

      {/* Mobile: 1-Row Horizontal Scrollable Stage Selector */}
      <div className="flex sm:hidden gap-1.5 overflow-x-auto pb-0.5 snap-x">
        {visibleStages.map((st) => {
          const meta = getStageButtonMeta(st.num);
          const isActive = activeStageNum === st.num;
          const mobileStageLabel =
            st.num === 1
              ? '1. Pengantaran'
              : st.num === 8
              ? '8. Penarikan'
              : `${st.num}. Mon ${st.num - 1}`;

          return (
            <button
              key={`mob_st_${st.num}`}
              ref={isActive ? mobileActiveStageRef : undefined}
              type="button"
              disabled={meta.isDisabled}
              onClick={() => onSelectStage(st.num)}
              className={`snap-start shrink-0 min-h-[36px] px-2.5 py-1 rounded-xl border text-[11px] font-semibold transition-all flex items-center gap-1 whitespace-nowrap ${
                meta.isDisabled && isActive
                  ? 'border-amber-500 bg-amber-50 text-amber-900 ring-2 ring-amber-400/40 cursor-not-allowed'
                  : meta.isDisabled
                  ? 'border-slate-200 bg-slate-100/80 text-slate-400 cursor-not-allowed'
                  : isActive && meta.isReadOnlyHistory
                  ? 'border-amber-600 bg-amber-600 text-white shadow-xs cursor-pointer'
                  : isActive
                  ? 'border-blue-600 bg-blue-600 text-white shadow-xs cursor-pointer'
                  : meta.isReadOnlyHistory
                  ? 'border-amber-300 bg-amber-50 text-amber-800 cursor-pointer'
                  : meta.isVerifiedFull
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 cursor-pointer'
                  : meta.allCompleted
                  ? 'border-sky-300 bg-sky-50 text-sky-800 cursor-pointer'
                  : 'border-slate-200 bg-white text-slate-700 cursor-pointer'
              }`}
            >
              <span>
                {mobileStageLabel}
                {st.num === dudiStagePolicy.gradeStage ? ' · Nilai' : ''}
                {meta.countBadge}
              </span>
              {meta.isDisabled ? (
                <Lock
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive ? 'text-amber-600' : 'text-slate-400'
                  }`}
                />
              ) : meta.isReadOnlyHistory ? (
                <Lock
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive ? 'text-white' : 'text-amber-600'
                  }`}
                />
              ) : meta.isVerifiedFull ? (
                <CheckCircle2
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive ? 'text-white' : 'text-emerald-600'
                  }`}
                />
              ) : meta.allCompleted ? (
                <Clock
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive ? 'text-white' : 'text-sky-600'
                  }`}
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Desktop / Tablet: Multi-Column Stage Grid */}
      <div className="hidden sm:grid sm:grid-cols-4 gap-2">
        {visibleStages.map((st) => {
          const meta = getStageButtonMeta(st.num);
          const isActive = activeStageNum === st.num;

          return (
            <button
              key={st.num}
              type="button"
              disabled={meta.isDisabled}
              title={
                !meta.isGlobalUnlocked && !meta.anyCompleted
                  ? `Tahap dikunci oleh SuperAdmin${stageControl.lockedReason ? `: ${stageControl.lockedReason}` : ''}`
                  : !meta.isLetterIssued && !meta.anyCompleted
                  ? `Surat ${st.value} untuk DUDI "${selectedDudi?.nama || ''}" belum diterbitkan Admin Hubin di Pusat Dokumen`
                  : meta.isReadOnlyHistory
                  ? `${st.value} — Mode Baca-Saja`
                  : meta.isSequentialLocked && meta.prevStage !== null
                  ? `Terkunci — selesaikan ${getStageValueByNumber(meta.prevStage)} terlebih dahulu`
                  : meta.isVerifiedFull
                  ? `${st.value} — Terverifikasi Kakomli & Hubin`
                  : meta.allCompleted
                  ? `${st.value} — Tersimpan (${meta.completedCount}/${dudiStudents.length})`
                  : st.value
              }
              onClick={() => onSelectStage(st.num)}
              className={`min-h-[44px] px-3 py-2 rounded-xl border text-left text-xs font-semibold transition-all flex items-center justify-between gap-1.5 ${
                meta.isDisabled && isActive
                  ? 'border-amber-500 bg-amber-50 text-amber-900 ring-2 ring-amber-400/40 cursor-not-allowed'
                  : meta.isDisabled
                  ? 'border-slate-200 bg-slate-100/80 text-slate-400 cursor-not-allowed'
                  : isActive && meta.isReadOnlyHistory
                  ? 'border-amber-600 bg-amber-600 text-white shadow-xs cursor-pointer'
                  : isActive
                  ? 'border-blue-600 bg-blue-600 text-white shadow-xs cursor-pointer'
                  : meta.isReadOnlyHistory
                  ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100/70 cursor-pointer'
                  : meta.isVerifiedFull
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/70 cursor-pointer'
                  : meta.allCompleted
                  ? 'border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100/70 cursor-pointer'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 cursor-pointer'
              }`}
            >
              <span className="truncate">
                {st.label}
                {st.num === dudiStagePolicy.gradeStage ? ' · Nilai' : ''}
                {meta.countBadge}
              </span>
              {meta.isDisabled ? (
                <Lock
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive ? 'text-amber-600' : 'text-slate-400'
                  }`}
                />
              ) : meta.isReadOnlyHistory ? (
                <Lock
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive ? 'text-white' : 'text-amber-600'
                  }`}
                />
              ) : meta.isVerifiedFull ? (
                <CheckCircle2
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive ? 'text-white' : 'text-emerald-600'
                  }`}
                />
              ) : meta.allCompleted ? (
                <Clock
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive ? 'text-white' : 'text-sky-600'
                  }`}
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {showStageInfo && (
        <div className="p-2.5 rounded-xl bg-slate-100/90 border border-slate-200 text-[11px] text-slate-600 space-y-1">
          <p>
            {stageControl.requireSequential
              ? `Urutan ${dudiStagePolicy.totalStages} tahap aktif: tahap berikut terbuka otomatis setelah tahap sebelumnya disimpan.`
              : 'Mode Transisi aktif: tahap berstatus Terbuka dapat langsung dipilih.'}
            {stageControl.requireIssuedLetter !== false &&
              ' Pengisian aktif untuk tahap yang suratnya sudah diterbitkan Admin Hubin.'}
            {` Input nilai PKL dibuka mulai ${getStageValueByNumber(dudiStagePolicy.gradeStage)}.`}
          </p>
          {stageControl.requireIssuedLetter !== false &&
            isStageLetterIssued &&
            issuedStageDetails[activeStageNum] && (
              <div className="text-emerald-700 flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-0.5">
                <span className="inline-flex items-center gap-1 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Surat Tahap {activeStageNum} Sudah Terbit</span>
                </span>
                {issuedStageDetails[activeStageNum].nomorSurat && (
                  <span className="font-mono text-slate-600">
                    · No. {issuedStageDetails[activeStageNum].nomorSurat}
                  </span>
                )}
                {issuedStageDetails[activeStageNum].tanggalTerbit && (
                  <span className="text-slate-500">
                    · {formatIndonesianDate(issuedStageDetails[activeStageNum].tanggalTerbit)}
                  </span>
                )}
              </div>
            )}
        </div>
      )}

      {isStageReadOnly &&
        (!dudiStagePolicy.unlockedStages.includes(activeStageNum) || !isStageLetterIssued ? (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900">
            <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">
                {!dudiStagePolicy.unlockedStages.includes(activeStageNum)
                  ? `Tahap ${activeStageNum} Dikunci oleh SuperAdmin (Mode Baca-Saja)`
                  : `Surat Tahap ${activeStageNum} Belum Diterbitkan Admin (Mode Baca-Saja)`}
              </div>
              <p className="text-[11px] text-amber-800 mt-0.5 leading-relaxed">
                {!dudiStagePolicy.unlockedStages.includes(activeStageNum)
                  ? `${stageControl.lockedReason ? `${stageControl.lockedReason}. ` : ''}Riwayat yang sudah tersimpan tetap ditampilkan untuk ditinjau, namun tidak dapat diubah atau disimpan ulang.`
                  : `Admin Hubin / Pokja perlu mencetak atau menandai surat ${getStageValueByNumber(activeStageNum)} untuk DUDI "${selectedDudi?.nama || 'ini'}" sebagai Terbit di Pusat Dokumen sebelum pengisian dibuka.`}
              </p>
            </div>
          </div>
        ) : (
          <div
            className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${
              statusMeta.activeNormStatus === 'Tervalidasi Hubin'
                ? 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
                : 'bg-blue-50/80 border-blue-200 text-blue-950'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  statusMeta.activeNormStatus === 'Tervalidasi Hubin'
                    ? 'text-emerald-600'
                    : 'text-blue-600'
                }`}
              />
              <div>
                <div className="font-bold">
                  {getStageValueByNumber(activeStageNum)} · {statusMeta.activeStatusText} (Mode Baca-Saja)
                </div>
                <p
                  className={`text-[11px] mt-0.5 leading-relaxed ${
                    statusMeta.activeNormStatus === 'Tervalidasi Hubin'
                      ? 'text-emerald-800'
                      : 'text-blue-800'
                  }`}
                >
                  {isDeliveryStage
                    ? 'Data pengantaran seluruh siswa sudah tersimpan. Tekan Edit Data bila perlu merevisi.'
                    : 'Seluruh siswa pada tahap ini sudah tersimpan. Ketuk tombol Edit pada baris siswa di Blok 2 bila ingin merevisi.'}
                </p>
              </div>
            </div>
            {isDeliveryStage && (
              <button
                type="button"
                onClick={onRequestUnlockEdit}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg bg-white border font-bold text-xs inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors whitespace-nowrap ${
                  statusMeta.activeNormStatus === 'Tervalidasi Hubin'
                    ? 'border-emerald-300 hover:bg-emerald-100 text-emerald-800'
                    : 'border-blue-300 hover:bg-blue-100 text-blue-800'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit Data</span>
              </button>
            )}
          </div>
        ))}
    </div>
  );
};
