import React from 'react';
import { ArrowLeft, ExternalLink, MapPin, MessageCircle, Pencil } from 'lucide-react';
import { formatPhoneDisplay, getWhatsAppHref } from '../../core/utils/autoIdHelpers';

interface DudiContextHeaderStripProps {
  selectedDudi: any;
  selectedPetugasNama: string;
  studentCount: number;
  dudiPic: string;
  isDeliveryStage: boolean;
  isStageReadOnly: boolean;
  onChangeStepToDudiList: () => void;
  onOpenDudiPopupForEdit: () => void;
}

export const DudiContextHeaderStrip: React.FC<DudiContextHeaderStripProps> = ({
  selectedDudi,
  selectedPetugasNama,
  studentCount,
  dudiPic,
  isDeliveryStage,
  isStageReadOnly,
  onChangeStepToDudiList,
  onOpenDudiPopupForEdit,
}) => {
  return (
    <div className="flex items-center justify-between gap-2 p-2 sm:p-3 bg-slate-50 border border-slate-200/90 rounded-xl sm:rounded-2xl">
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <button
          type="button"
          onClick={onChangeStepToDudiList}
          aria-label="Kembali ke daftar DUDI"
          className="min-h-[34px] px-2 py-1 rounded-lg sm:rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 flex items-center gap-1 text-xs font-semibold cursor-pointer shrink-0 whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Ganti DUDI</span>
          <span className="sm:hidden">DUDI</span>
        </button>
        <div className="min-w-0 flex-1">
          <div className="font-bold text-xs sm:text-sm text-slate-900 truncate">
            {selectedDudi.nama}
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-500 flex items-center gap-1.5 tabular-nums truncate">
            <span className="font-semibold text-blue-700 shrink-0">{studentCount} Siswa</span>
            {!isDeliveryStage && dudiPic && (
              <>
                <span>·</span>
                <span className="truncate">
                  PIC: <b className="text-slate-700">{dudiPic}</b>
                </span>
              </>
            )}
            <span className="hidden sm:inline">·</span>
            <span className="hidden sm:inline truncate">
              Petugas: <b>{selectedPetugasNama}</b>
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {!isDeliveryStage && !isStageReadOnly && (
          <button
            type="button"
            onClick={onOpenDudiPopupForEdit}
            title="Ubah Pemimpin, PIC & Kontak DUDI"
            className="min-h-[34px] px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
          >
            <Pencil className="w-3 h-3 shrink-0" />
            <span className="hidden sm:inline">Kontak DUDI</span>
          </button>
        )}
        {selectedDudi.linkMaps && (
          <a
            href={selectedDudi.linkMaps}
            target="_blank"
            rel="noopener noreferrer"
            title="Buka Lokasi di Google Maps"
            className="min-h-[34px] px-2 sm:px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 whitespace-nowrap"
          >
            <MapPin className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Maps</span>
            <ExternalLink className="w-2.5 h-2.5 shrink-0" />
          </a>
        )}
        {getWhatsAppHref(selectedDudi.kontak) && (
          <a
            href={getWhatsAppHref(selectedDudi.kontak)!}
            target="_blank"
            rel="noopener noreferrer"
            title={`Chat WhatsApp ${formatPhoneDisplay(selectedDudi.kontak)}`}
            className="min-h-[34px] px-2 sm:px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-emerald-700 whitespace-nowrap"
          >
            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">{formatPhoneDisplay(selectedDudi.kontak)}</span>
            <span className="sm:hidden font-sans">WA</span>
          </a>
        )}
      </div>
    </div>
  );
};
