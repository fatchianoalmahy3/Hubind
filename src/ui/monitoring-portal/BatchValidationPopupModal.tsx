import React from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, X } from 'lucide-react';
import { formatNisVisual } from '../../core/utils/nisHelpers';

export interface IncompleteBatchStudentItem {
  stuKey: string;
  nama: string;
  nis: string;
  kelas: string;
  missingLabels: string[];
  isUncheckedPending: boolean;
}

export interface PendingBatchValidationPopup {
  stageNum: number;
  stageLabel: string;
  hasIncompleteChecked: boolean;
  items: IncompleteBatchStudentItem[];
  readyCount: number;
}

interface BatchValidationPopupModalProps {
  pending: PendingBatchValidationPopup | null;
  onRedirectToStudent: (stuKey: string) => void;
  onProceedSelectedOnly: () => void;
  onClose: () => void;
}

export const BatchValidationPopupModal: React.FC<BatchValidationPopupModalProps> = ({
  pending,
  onRedirectToStudent,
  onProceedSelectedOnly,
  onClose,
}) => {
  if (!pending || pending.items.length === 0) return null;

  const firstItem = pending.items[0];
  const canProceedPartial = !pending.hasIncompleteChecked && pending.readyCount > 0;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4 bg-slate-900/65 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label="Validasi Siswa Belum Terisi"
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-amber-200 bg-amber-50 flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center shrink-0 mt-0.5">
              <AlertTriangle className="w-4 h-4 text-amber-700" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-amber-950">
                {pending.hasIncompleteChecked || pending.readyCount === 0
                  ? 'Ada Siswa yang Belum Lengkap Diisi'
                  : 'Masih Ada Siswa yang Belum Diisi'}
              </h4>
              <p className="text-[11px] text-amber-800 mt-0.5">
                {pending.items.length} siswa pada <b>{pending.stageLabel}</b> masih memerlukan
                pengisian sebelum disimpan. Ketuk nama siswa untuk langsung mengisi.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup popup validasi"
            className="p-1 rounded-lg hover:bg-amber-100 text-amber-700 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 sm:p-4 max-h-[50dvh] overflow-y-auto space-y-2">
          {pending.items.map((item) => (
            <button
              key={item.stuKey}
              type="button"
              onClick={() => onRedirectToStudent(item.stuKey)}
              className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:border-blue-400 hover:bg-blue-50/40 text-left transition-all flex items-center justify-between gap-2 cursor-pointer group"
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 group-hover:text-blue-700 truncate">
                  {item.nama}
                </div>
                <div className="text-[10px] text-slate-500 font-mono truncate">
                  NIS: {formatNisVisual(item.nis)} · {item.kelas}
                </div>
                <div className="flex flex-wrap gap-1 mt-1">
                  {item.missingLabels.map((lbl) => (
                    <span
                      key={lbl}
                      className="px-1.5 py-0.5 rounded bg-amber-100/80 border border-amber-200 text-[10px] font-semibold text-amber-900"
                    >
                      {lbl}
                    </span>
                  ))}
                </div>
              </div>
              <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 text-white font-bold text-[11px]">
                <span>Isi</span>
                <ArrowRight className="w-3 h-3" />
              </span>
            </button>
          ))}
        </div>

        <div className="px-4 py-3 border-t border-slate-100 bg-slate-50 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => onRedirectToStudent(firstItem.stuKey)}
            className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
          >
            <span>Lengkapi Sekarang: {firstItem.nama}</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>

          {canProceedPartial && (
            <button
              type="button"
              onClick={onProceedSelectedOnly}
              className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-[11px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>Simpan Hanya {pending.readyCount} Siswa yang Sudah Siap</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
