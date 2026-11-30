import React from 'react';
import { formatRangePair } from '../../core/utils/monitoringHelpers';
import { WorkScheduleRangeInputs } from './WorkScheduleRangeInputs';

interface DudiInlineContactEditorCardProps {
  shouldShowEditor: boolean;
  isStageReadOnly: boolean;
  dudiPemimpin: string;
  dudiPic: string;
  dudiTelp: string;
  dudiHariMulai: string;
  dudiHariSelesai: string;
  dudiJamMulai: string;
  dudiJamSelesai: string;
  onChangeDudiPemimpin: (val: string) => void;
  onChangeDudiPic: (val: string) => void;
  onChangeDudiTelp: (val: string) => void;
  onChangeDudiHariMulai: (val: string) => void;
  onChangeDudiHariSelesai: (val: string) => void;
  onChangeDudiJamMulai: (val: string) => void;
  onChangeDudiJamSelesai: (val: string) => void;
  onCloseDudiContactEditor: () => void;
}

export const DudiInlineContactEditorCard: React.FC<DudiInlineContactEditorCardProps> = ({
  shouldShowEditor,
  isStageReadOnly,
  dudiPemimpin,
  dudiPic,
  dudiTelp,
  dudiHariMulai,
  dudiHariSelesai,
  dudiJamMulai,
  dudiJamSelesai,
  onChangeDudiPemimpin,
  onChangeDudiPic,
  onChangeDudiTelp,
  onChangeDudiHariMulai,
  onChangeDudiHariSelesai,
  onChangeDudiJamMulai,
  onChangeDudiJamSelesai,
  onCloseDudiContactEditor,
}) => {
  if (!shouldShowEditor) {
    return (
      <div className="hidden sm:flex px-3.5 py-2 rounded-xl border border-slate-200 bg-white items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-600">
          <span>
            Pemimpin: <b className="text-slate-800">{dudiPemimpin || '-'}</b>
          </span>
          <span>
            PIC: <b className="text-slate-800">{dudiPic || '-'}</b>
          </span>
          <span>
            Telp: <b className="font-mono text-slate-800">{dudiTelp || '-'}</b>
          </span>
          <span>
            Hari:{' '}
            <b className="text-slate-800">
              {formatRangePair(dudiHariMulai, dudiHariSelesai) || '-'}
            </b>
          </span>
          <span>
            Jam:{' '}
            <b className="font-mono text-slate-800">
              {formatRangePair(dudiJamMulai, dudiJamSelesai) || '-'}
            </b>
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="p-3.5 sm:p-4 rounded-xl border border-blue-200 bg-blue-50/50 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700 mb-0.5">
            Pembaruan Kontak Resmi DUDI
          </div>
          <h5 className="text-xs sm:text-sm font-bold text-slate-900">
            Validasi Petugas &amp; Jadwal Kerja DUDI
          </h5>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            Data ini otomatis menyinkronkan profil Master DUDI &amp; berkas pengajuan siswa.
          </p>
        </div>
        <button
          type="button"
          onClick={onCloseDudiContactEditor}
          className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
        >
          Tutup
        </button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Nama Pemimpin DUDI *</label>
          <input
            type="text"
            disabled={isStageReadOnly}
            value={dudiPemimpin}
            onChange={(e) => onChangeDudiPemimpin(e.target.value)}
            placeholder="Direktur / Pemilik / Kepala"
            className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <div>
          <label className="block font-semibold text-slate-700 mb-1">
            Nama PIC / Pembimbing DUDI *
          </label>
          <input
            type="text"
            disabled={isStageReadOnly}
            value={dudiPic}
            onChange={(e) => onChangeDudiPic(e.target.value)}
            placeholder="Nama pembimbing lapangan"
            className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <div>
          <label className="block font-semibold text-slate-700 mb-1">
            No. Telp / WhatsApp DUDI *
          </label>
          <input
            type="tel"
            inputMode="tel"
            disabled={isStageReadOnly}
            value={dudiTelp}
            onChange={(e) => onChangeDudiTelp(e.target.value)}
            placeholder="08xxxxxxxxxx"
            className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 disabled:text-slate-500 font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
      </div>
      <WorkScheduleRangeInputs
        hariMulai={dudiHariMulai}
        hariSelesai={dudiHariSelesai}
        jamMulai={dudiJamMulai}
        jamSelesai={dudiJamSelesai}
        disabled={isStageReadOnly}
        required={false}
        onChangeHariMulai={onChangeDudiHariMulai}
        onChangeHariSelesai={onChangeDudiHariSelesai}
        onChangeJamMulai={onChangeDudiJamMulai}
        onChangeJamSelesai={onChangeDudiJamSelesai}
      />
    </div>
  );
};
