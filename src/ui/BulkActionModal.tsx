import React, { useState, useEffect } from 'react';
import {
  Layers,
  CheckCircle2,
  Trash2,
  Download,
  UserCheck,
  AlertTriangle,
  Printer,
  Loader2,
  ArrowRightLeft,
} from 'lucide-react';
import { GuruService } from '../services/GuruService';
import { KelasService } from '../services/KelasService';
import { Guru, Kelas } from '../core/types/schema';
import { AppButton, ModalShell } from './shared';

interface BulkActionModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedCount: number;
  onBulkDelete?: () => Promise<void>;
  onBulkApprove?: () => Promise<void>;
  onBulkAssignTeacher?: (teacherName: string) => Promise<void>;
  onBulkUpdateSiswaKelas?: (kelasName: string, jurusanName?: string) => Promise<void>;
  onBulkUpdatePlacementStatus?: (statusPenempatan: string) => Promise<void>;
  onBulkPrint?: () => void;
  onExportSelected: () => void;
  moduleTitle: string;
}

export const BulkActionModal: React.FC<BulkActionModalProps> = ({
  isOpen,
  onClose,
  selectedCount,
  onBulkDelete,
  onBulkApprove,
  onBulkAssignTeacher,
  onBulkUpdateSiswaKelas,
  onBulkUpdatePlacementStatus,
  onBulkPrint,
  onExportSelected,
  moduleTitle,
}) => {
  const [loading, setLoading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [guruList, setGuruList] = useState<Guru[]>([]);
  const [selectedTeacher, setSelectedTeacher] = useState('');
  const [kelasList, setKelasList] = useState<Kelas[]>([]);
  const [selectedKelas, setSelectedKelas] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('Sedang Berjalan');

  useEffect(() => {
    if (!isOpen) {
      setConfirmDelete(false);
      return;
    }
    if (onBulkAssignTeacher) {
      GuruService.getInstance()
        .getAll()
        .then((list) => {
          setGuruList(list);
          if (list.length > 0 && !selectedTeacher) {
            setSelectedTeacher(list[0].nama);
          }
        })
        .catch(() => setGuruList([]));
    }
    if (onBulkUpdateSiswaKelas) {
      KelasService.getInstance()
        .getAll()
        .then((list) => {
          setKelasList(list);
          if (list.length > 0 && !selectedKelas) {
            setSelectedKelas(list[0].namaKelas);
          }
        })
        .catch(() => setKelasList([]));
    }
  }, [isOpen, onBulkAssignTeacher, onBulkUpdateSiswaKelas]);

  const handleDelete = async () => {
    if (!onBulkDelete) return;
    setLoading(true);
    try {
      await onBulkDelete();
      onClose();
    } finally {
      setLoading(false);
    }
  };

  const handleApprove = async () => {
    if (!onBulkApprove) return;
    setLoading(true);
    try {
      await onBulkApprove();
      onClose();
    } finally {
      setLoading(false);
    }
  };

  const handleAssign = async () => {
    if (!onBulkAssignTeacher || !selectedTeacher.trim()) return;
    setLoading(true);
    try {
      await onBulkAssignTeacher(selectedTeacher.trim());
      onClose();
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateKelas = async () => {
    if (!onBulkUpdateSiswaKelas || !selectedKelas.trim()) return;
    const matched = kelasList.find((k) => k.namaKelas === selectedKelas.trim());
    setLoading(true);
    try {
      await onBulkUpdateSiswaKelas(selectedKelas.trim(), matched?.jurusan);
      onClose();
    } finally {
      setLoading(false);
    }
  };

  const handleUpdatePlacementStatus = async () => {
    if (!onBulkUpdatePlacementStatus || !selectedStatus) return;
    setLoading(true);
    try {
      await onBulkUpdatePlacementStatus(selectedStatus);
      onClose();
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title="Aksi Massal"
      subtitle={`${selectedCount} baris terpilih pada ${moduleTitle}`}
      icon={Layers}
      maxWidthClass="max-w-md"
      loading={loading}
      progressLabel="Memproses aksi massal di Cloud Server"
      overlayTone={confirmDelete ? 'rose' : 'blue'}
      overlayTitle={
        confirmDelete
          ? 'Menghapus Data Terpilih di Cloud Server...'
          : 'Memproses Aksi Massal di Cloud Server...'
      }
      bodyClassName="p-5 space-y-2.5 overflow-y-auto"
      footer={
        <AppButton variant="secondary" disabled={loading} onClick={onClose}>
          Tutup
        </AppButton>
      }
    >
      {onBulkApprove && (
        <button
          type="button"
          onClick={handleApprove}
          disabled={loading}
          className="w-full min-h-12 flex items-center gap-3 p-3.5 bg-white hover:bg-emerald-50/70 border border-slate-200 hover:border-emerald-300 rounded-xl text-left transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <div className="w-9 h-9 bg-emerald-50 text-emerald-600 rounded-lg flex items-center justify-center shrink-0">
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-900">Setujui Massal (ACC Kakomli)</div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Ubah status menjadi Disetujui &amp; kunci kuota DUDI
            </div>
          </div>
        </button>
      )}

      {onBulkAssignTeacher && (
        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
            <UserCheck className="w-4 h-4 text-blue-600 shrink-0" />
            <span>Tugaskan Guru Pendamping</span>
          </div>
          <div className="flex gap-2">
            {guruList.length > 0 ? (
              <select
                value={selectedTeacher}
                onChange={(e) => setSelectedTeacher(e.target.value)}
                className="flex-1 h-9 px-2.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              >
                {guruList.map((g, idx) => (
                  <option key={`${g.id || 'guru'}_${idx}`} value={g.nama}>
                    {g.nama} ({g.peranUtama || 'Guru'})
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={selectedTeacher}
                onChange={(e) => setSelectedTeacher(e.target.value)}
                placeholder="Nama guru pendamping..."
                className="flex-1 h-9 px-2.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-800"
              />
            )}
            <AppButton
              variant="primary"
              loading={loading}
              disabled={!selectedTeacher.trim()}
              onClick={handleAssign}
            >
              Terapkan
            </AppButton>
          </div>
        </div>
      )}

      {onBulkUpdateSiswaKelas && (
        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
            <Layers className="w-4 h-4 text-blue-600 shrink-0" />
            <span>Pindahkan Kelas / Jurusan Massal</span>
          </div>
          <div className="flex gap-2">
            {kelasList.length > 0 ? (
              <select
                value={selectedKelas}
                onChange={(e) => setSelectedKelas(e.target.value)}
                className="flex-1 h-9 px-2.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              >
                {kelasList.map((k, idx) => (
                  <option key={`${k.id || 'kls'}_${idx}`} value={k.namaKelas}>
                    {k.namaKelas}
                    {k.jurusan ? ` — ${k.jurusan}` : ''}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={selectedKelas}
                onChange={(e) => setSelectedKelas(e.target.value)}
                placeholder="Contoh: XI TKR 1..."
                className="flex-1 h-9 px-2.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-800"
              />
            )}
            <AppButton
              variant="primary"
              loading={loading}
              disabled={!selectedKelas.trim()}
              onClick={handleUpdateKelas}
            >
              Terapkan
            </AppButton>
          </div>
        </div>
      )}

      {onBulkUpdatePlacementStatus && (
        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
            <ArrowRightLeft className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Ubah Status PKL Massal</span>
          </div>
          <div className="flex gap-2">
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="flex-1 h-9 px-2.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            >
              <option value="Terjadwal">Terjadwal</option>
              <option value="Sedang Berjalan">Sedang Berjalan</option>
              <option value="Selesai PKL">Selesai PKL</option>
              <option value="Pindah DUDI">Pindah DUDI</option>
              <option value="Dibatalkan">Dibatalkan</option>
            </select>
            <AppButton
              variant="success"
              loading={loading}
              disabled={!selectedStatus}
              onClick={handleUpdatePlacementStatus}
            >
              Terapkan
            </AppButton>
          </div>
        </div>
      )}

      {onBulkPrint && (
        <button
          type="button"
          disabled={loading}
          onClick={() => {
            onBulkPrint();
            onClose();
          }}
          className="w-full min-h-12 flex items-center gap-3 p-3.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-left transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <div className="w-9 h-9 bg-amber-50 text-amber-600 rounded-lg flex items-center justify-center shrink-0">
            <Printer className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-900 tabular-nums">
              Cetak Dokumen Massal ({selectedCount} Siswa)
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Cetak Pengajuan, Permohonan DUDI, atau Blangko Sertifikat
            </div>
          </div>
        </button>
      )}

      <button
        type="button"
        disabled={loading}
        onClick={() => {
          onExportSelected();
          onClose();
        }}
        className="w-full min-h-12 flex items-center gap-3 p-3.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-left transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <div className="w-9 h-9 bg-slate-100 text-slate-700 rounded-lg flex items-center justify-center shrink-0">
          <Download className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <div className="text-xs font-bold text-slate-900">Ekspor Data Terpilih (.xlsx)</div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            Unduh {selectedCount} baris dalam format Excel (.xlsx)
          </div>
        </div>
      </button>

      {onBulkDelete && (
        <div className="pt-2 border-t border-slate-100">
          {!confirmDelete ? (
            <button
              type="button"
              disabled={loading}
              onClick={() => setConfirmDelete(true)}
              className="w-full min-h-12 flex items-center gap-3 p-3.5 bg-white hover:bg-rose-50 border border-rose-200 rounded-xl text-left transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <div className="w-9 h-9 bg-rose-50 text-rose-600 rounded-lg flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-rose-800 tabular-nums">
                  Hapus {selectedCount} Data Terpilih
                </div>
                <div className="text-[11px] text-rose-600 mt-0.5">
                  Memerlukan konfirmasi keamanan sebelum penghapusan
                </div>
              </div>
            </button>
          ) : (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-center space-y-3">
              <div className="flex items-center justify-center gap-1.5 text-rose-900 font-bold text-xs tabular-nums">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>Yakin ingin menghapus {selectedCount} baris?</span>
              </div>
              <p className="text-[11px] text-rose-700">
                Data yang dihapus akan disinkronkan ke Cloud Server.
              </p>
              <div className="flex items-center justify-center gap-2">
                <AppButton
                  variant="roseSoft"
                  disabled={loading}
                  onClick={() => setConfirmDelete(false)}
                >
                  Batal
                </AppButton>
                <AppButton
                  variant="danger"
                  loading={loading}
                  loadingLabel="Menghapus..."
                  onClick={handleDelete}
                >
                  Ya, Hapus Sekarang
                </AppButton>
              </div>
            </div>
          )}
        </div>
      )}
    </ModalShell>
  );
};
