import React, { useEffect, useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Handshake,
  Square,
} from 'lucide-react';
import type { PenarikanKemitraanRating } from '../../core/types/schema';

interface WithdrawalSharedCardProps {
  dudiNama: string;
  studentCount: number;
  serahTerimaConfirmed: boolean;
  rekomendasiKemitraan: PenarikanKemitraanRating | '';
  disabled?: boolean;
  onChangeSerahTerimaConfirmed: (confirmed: boolean) => void;
  onChangeRekomendasiKemitraan: (rating: PenarikanKemitraanRating) => void;
}

const KEMITRAAN_OPTIONS: Array<{
  value: PenarikanKemitraanRating;
  label: string;
  description: string;
  activeClass: string;
}> = [
  {
    value: 'Bersedia',
    label: 'Bersedia',
    description: 'Siap menerima siswa angkatan berikutnya',
    activeClass: 'border-emerald-600 bg-emerald-600 text-white shadow-xs',
  },
  {
    value: 'Evaluasi',
    label: 'Evaluasi',
    description: 'Perlu evaluasi & perbaikan pembimbingan',
    activeClass: 'border-amber-500 bg-amber-500 text-white shadow-xs',
  },
  {
    value: 'Tidak Bersedia',
    label: 'Tidak Bersedia',
    description: 'Tidak direkomendasikan untuk angkatan depan',
    activeClass: 'border-rose-600 bg-rose-600 text-white shadow-xs',
  },
];

export const WithdrawalSharedCard: React.FC<WithdrawalSharedCardProps> = ({
  dudiNama,
  studentCount,
  serahTerimaConfirmed,
  rekomendasiKemitraan,
  disabled = false,
  onChangeSerahTerimaConfirmed,
  onChangeRekomendasiKemitraan,
}) => {
  const isWithdrawalComplete = Boolean(serahTerimaConfirmed && rekomendasiKemitraan);
  const contextKey = `${dudiNama}::8`;
  const prevContextRef = useRef(contextKey);
  const [isExpanded, setIsExpanded] = useState<boolean>(() => !isWithdrawalComplete);

  useEffect(() => {
    if (prevContextRef.current !== contextKey) {
      prevContextRef.current = contextKey;
      setIsExpanded(!isWithdrawalComplete);
    } else if (!isWithdrawalComplete) {
      setIsExpanded(true);
    }
  }, [contextKey, isWithdrawalComplete]);

  if (!isExpanded && isWithdrawalComplete) {
    return (
      <div className="px-3 py-2 sm:px-3.5 sm:py-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <div className="min-w-0">
            <div className="text-[11px] sm:text-xs font-bold text-emerald-900 truncate">
              Serah Terima &amp; Kemitraan Siap · {rekomendasiKemitraan}
            </div>
            <p className="hidden sm:block text-[11px] text-slate-600 truncate">
              Berita acara serah terima disahkan · Kemitraan: {rekomendasiKemitraan} · Berlaku{' '}
              {studentCount} Siswa
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setIsExpanded(true)}
          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-800 font-bold text-[11px] inline-flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap"
        >
          <span>{disabled ? 'Lihat' : 'Ubah'}</span>
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="p-3 sm:p-4 rounded-xl sm:rounded-2xl border border-indigo-200 bg-indigo-50/35 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
            <span className="inline-flex items-center gap-1 font-bold text-indigo-700">
              <Building2 className="w-3.5 h-3.5 shrink-0" />
              <span>Blok 1 · Serah Terima &amp; Penarikan (1× Per DUDI)</span>
            </span>
            {isWithdrawalComplete && (
              <>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Lengkap</span>
                </span>
              </>
            )}
          </div>
          <h5 className="text-xs sm:text-sm font-bold text-slate-900 mt-0.5 leading-snug">
            Serah Terima &amp; Rekomendasi Kemitraan ({dudiNama})
          </h5>
          <p className="text-[11px] text-slate-600 leading-snug mt-0.5">
            Cukup diisi 1× untuk penarikan resmi seluruh{' '}
            <span className="tabular-nums font-semibold">{studentCount}</span> siswa dari DUDI ini.
          </p>
        </div>

        {isWithdrawalComplete && (
          <button
            type="button"
            onClick={() => setIsExpanded(false)}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Ringkas</span>
            <ChevronUp className="w-3.5 h-3.5 shrink-0" />
          </button>
        )}
      </div>

      {/* Konfirmasi Serah Terima & Penarikan */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChangeSerahTerimaConfirmed(!serahTerimaConfirmed)}
        aria-pressed={serahTerimaConfirmed}
        className={`w-full p-3 rounded-xl border text-left transition-all flex items-start gap-2.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
          serahTerimaConfirmed
            ? 'border-emerald-400 bg-emerald-50/90 text-emerald-950'
            : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-800'
        }`}
      >
        {serahTerimaConfirmed ? (
          <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
        ) : (
          <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
        )}
        <div className="min-w-0 space-y-0.5">
          <div className="text-xs font-bold leading-snug">
            Konfirmasi Serah Terima &amp; Penarikan Siswa dengan Pihak DUDI *
          </div>
          <p className="text-[11px] text-slate-600 leading-snug">
            Menyatakan siswa telah berpamitan resmi, menyelesaikan masa PKL, dan diserahkan kembali
            kepada sekolah melalui Guru Pembimbing.
          </p>
        </div>
      </button>

      {/* Rekomendasi Kemitraan DUDI */}
      <div className="p-3 sm:p-3.5 bg-white border border-slate-200 rounded-xl space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
          <Handshake className="w-4 h-4 text-blue-600 shrink-0" />
          <span>Rekomendasi Kemitraan DUDI Angkatan Berikutnya *</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {KEMITRAAN_OPTIONS.map((opt) => {
            const isSelected = rekomendasiKemitraan === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                disabled={disabled}
                onClick={() => onChangeRekomendasiKemitraan(opt.value)}
                className={`min-h-[46px] px-3 py-2 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                  isSelected
                    ? opt.activeClass
                    : 'border-slate-300 bg-slate-50/70 hover:bg-slate-100 text-slate-800'
                }`}
              >
                <div className="text-xs font-bold leading-snug">{opt.label}</div>
                <div
                  className={`text-[10px] leading-snug mt-0.5 ${
                    isSelected ? 'text-white/90' : 'text-slate-500'
                  }`}
                >
                  {opt.description}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
