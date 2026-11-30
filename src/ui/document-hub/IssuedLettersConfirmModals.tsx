import React from 'react';
import { getStageValueByNumber } from '../../core/utils/monitoringHelpers';
import { AppleConfirmModal } from '../AppleConfirmModal';
import type { IssuedTargetDraft } from './useDocumentHubData';

interface IssuedLettersConfirmModalsProps {
  issuingBusy: boolean;
  pendingIssueTargets: IssuedTargetDraft[] | null;
  pendingRevokeTargets: IssuedTargetDraft[] | null;
  onCloseIssue: () => void;
  onConfirmIssue: (targets: IssuedTargetDraft[]) => void;
  onCloseRevoke: () => void;
  onConfirmRevoke: (targets: IssuedTargetDraft[]) => void;
}

export const IssuedLettersConfirmModals: React.FC<IssuedLettersConfirmModalsProps> = ({
  issuingBusy,
  pendingIssueTargets,
  pendingRevokeTargets,
  onCloseIssue,
  onConfirmIssue,
  onCloseRevoke,
  onConfirmRevoke,
}) => {
  return (
    <>
      <AppleConfirmModal
        isOpen={Boolean(pendingIssueTargets && pendingIssueTargets.length > 0)}
        onClose={() => !issuingBusy && onCloseIssue()}
        onConfirm={() => pendingIssueTargets && onConfirmIssue(pendingIssueTargets)}
        title="Tandai Surat Sudah Terbit?"
        description={
          pendingIssueTargets && pendingIssueTargets.length > 0
            ? pendingIssueTargets.length === 1
              ? `Surat ${getStageValueByNumber(pendingIssueTargets[0].tahap)} untuk DUDI "${pendingIssueTargets[0].namaDudi}" akan dicatat Sudah Terbit sehingga pengisian Portal Monitoring guru untuk tahap ini otomatis terbuka.`
              : `${pendingIssueTargets.length} DUDI untuk ${getStageValueByNumber(pendingIssueTargets[0].tahap)} akan dicatat Sudah Terbit sehingga pengisian Portal Monitoring guru untuk tahap tersebut otomatis terbuka.`
            : ''
        }
        sheetName="Log_Penerbitan_Surat"
        confirmText="Ya, Tandai Terbit"
        cancelText="Belum"
        variant="primary"
        loading={issuingBusy}
      />

      <AppleConfirmModal
        isOpen={Boolean(pendingRevokeTargets && pendingRevokeTargets.length > 0)}
        onClose={() => !issuingBusy && onCloseRevoke()}
        onConfirm={() => pendingRevokeTargets && onConfirmRevoke(pendingRevokeTargets)}
        title="Batalkan Status Surat Terbit?"
        description={
          pendingRevokeTargets && pendingRevokeTargets.length > 0
            ? pendingRevokeTargets.length === 1
              ? `Status terbit ${getStageValueByNumber(pendingRevokeTargets[0].tahap)} untuk DUDI "${pendingRevokeTargets[0].namaDudi}" akan dibatalkan sehingga input baru Portal Monitoring untuk tahap ini kembali terkunci.`
              : `Status terbit ${pendingRevokeTargets.length} DUDI untuk ${getStageValueByNumber(pendingRevokeTargets[0].tahap)} akan dibatalkan.`
            : ''
        }
        sheetName="Log_Penerbitan_Surat"
        confirmText="Ya, Batalkan Terbit"
        cancelText="Tutup"
        variant="danger"
        loading={issuingBusy}
      />
    </>
  );
};
