import React from 'react';
import { X } from 'lucide-react';
import { CrudLoadingOverlay, TopProgressBar } from '../CrudProgressFeedback';

interface ModalShellProps {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  iconContainerClassName?: string;
  maxWidthClass?: string;
  loading?: boolean;
  progressLabel?: string;
  overlayTone?: 'blue' | 'emerald' | 'rose';
  overlayTitle?: string;
  overlaySubtitle?: string;
  footer?: React.ReactNode;
  bodyClassName?: string;
  closeAriaLabel?: string;
  children: React.ReactNode;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  icon: Icon,
  iconContainerClassName = 'w-9 h-9 bg-blue-50 border border-blue-200 rounded-lg text-blue-600 flex items-center justify-center shrink-0',
  maxWidthClass = 'max-w-lg',
  loading = false,
  progressLabel = 'Memproses permintaan dengan Cloud Server',
  overlayTone = 'blue',
  overlayTitle,
  overlaySubtitle,
  footer,
  bodyClassName = 'p-5 overflow-y-auto',
  closeAriaLabel = 'Tutup modal',
  children,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-[2px]"
      onClick={!loading ? onClose : undefined}
    >
      <div
        className={`relative bg-white rounded-2xl shadow-2xl border border-slate-200 w-full ${maxWidthClass} max-h-[90vh] flex flex-col overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 pr-2">
            {Icon && (
              <div className={iconContainerClassName}>
                <Icon className="w-4 h-4" />
              </div>
            )}
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 leading-snug">{title}</h3>
              {subtitle && <p className="text-xs text-slate-500 mt-0.5 truncate">{subtitle}</p>}
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            aria-label={closeAriaLabel}
            className="w-9 h-9 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/80 flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <TopProgressBar active={loading} label={progressLabel} />

        <div className={bodyClassName}>{children}</div>

        {footer && (
          <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-end gap-2">
            {footer}
          </div>
        )}

        {overlayTitle && (
          <CrudLoadingOverlay
            visible={loading}
            tone={overlayTone}
            title={overlayTitle}
            subtitle={overlaySubtitle}
          />
        )}
      </div>
    </div>
  );
};
