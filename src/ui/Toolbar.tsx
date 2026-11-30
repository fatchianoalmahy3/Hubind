import React, { useState, useRef, useEffect } from 'react';
import {
  Search,
  Filter,
  LayoutGrid,
  Table,
  MoreHorizontal,
  ChevronDown,
  X,
  RotateCcw,
} from 'lucide-react';
import { AppButton, AppButtonVariant } from './shared';

export interface ToolbarQuickFilter {
  key: string;
  label: string;
  value: string;
  options: Array<{ label: string; value: string }>;
}

export interface ToolbarActionItem {
  id: string;
  label: string;
  mobileLabel?: React.ReactNode;
  icon: React.ComponentType<{ className?: string }>;
  iconClassName?: string;
  onClick: () => void;
  variant?: AppButtonVariant;
  loading?: boolean;
  loadingLabel?: string;
  spinIconWhenLoading?: boolean;
  disabled?: boolean;
  title?: string;
  ariaLabel?: string;
  iconOnlyOnMobile?: boolean;
  hideOnMobile?: boolean;
  className?: string;
}

export interface ToolbarOverflowAction {
  id: string;
  label: string;
  description?: string;
  icon: React.ComponentType<{ className?: string }>;
  iconClassName?: string;
  onClick: () => void;
  disabled?: boolean;
  spinIconWhenDisabled?: boolean;
  dividerBefore?: boolean;
}

interface ToolbarProps {
  search: string;
  onSearchChange: (q: string) => void;
  searchPlaceholder?: string;
  activeFilterCount: number;
  onOpenFilterModal: () => void;
  quickFilters?: ToolbarQuickFilter[];
  onQuickFilterChange?: (key: string, value: string) => void;
  onResetAllFilters?: () => void;
  hasActiveSearchOrFilter?: boolean;
  leftActions?: ToolbarActionItem[];
  rightActions?: ToolbarActionItem[];
  overflowActions?: ToolbarOverflowAction[];
  primaryAction?: ToolbarActionItem | null;
  viewMode?: 'table' | 'card';
  onViewModeChange?: (mode: 'table' | 'card') => void;
  extraRightSlot?: React.ReactNode;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  search,
  onSearchChange,
  searchPlaceholder,
  activeFilterCount,
  onOpenFilterModal,
  quickFilters,
  onQuickFilterChange,
  onResetAllFilters,
  hasActiveSearchOrFilter = false,
  leftActions = [],
  rightActions = [],
  overflowActions = [],
  primaryAction = null,
  viewMode = 'card',
  onViewModeChange,
  extraRightSlot,
}) => {
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const toolsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!toolsMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setToolsMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setToolsMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [toolsMenuOpen]);

  const hasQuickFilters = Boolean(quickFilters && quickFilters.length > 0 && onQuickFilterChange);

  const filterButton = (
    <AppButton
      variant="secondary"
      active={activeFilterCount > 0}
      icon={Filter}
      iconOnlyOnMobile
      badge={activeFilterCount > 0 ? activeFilterCount : undefined}
      onClick={onOpenFilterModal}
      title="Filter Data Lanjutan"
      aria-label="Filter Data Lanjutan"
    >
      Filter
    </AppButton>
  );

  const resetButton =
    hasActiveSearchOrFilter && onResetAllFilters ? (
      <AppButton
        variant="roseSoft"
        icon={RotateCcw}
        iconOnlyOnMobile
        onClick={onResetAllFilters}
        className="sm:px-2.5"
        title="Reset pencarian dan semua filter"
        aria-label="Reset pencarian dan filter"
      >
        Reset
      </AppButton>
    ) : null;

  const renderActionItem = (act: ToolbarActionItem) => {
    const Icon = act.icon;
    if (act.mobileLabel !== undefined) {
      return (
        <button
          key={act.id}
          type="button"
          onClick={act.onClick}
          disabled={act.disabled || act.loading}
          className={`relative h-9 min-w-9 px-2 sm:px-3.5 text-xs font-semibold rounded-lg bg-slate-900 hover:bg-slate-800 text-white transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer tabular-nums disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/40 ${
            act.className || ''
          }`}
          title={act.title || act.label}
          aria-label={act.ariaLabel || act.label}
        >
          <Icon className={`w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0 ${act.iconClassName || ''}`} />
          <span className="sm:hidden text-[11px] font-bold">{act.mobileLabel}</span>
          <span className="hidden sm:inline">{act.label}</span>
        </button>
      );
    }

    return (
      <AppButton
        key={act.id}
        variant={act.variant || 'secondary'}
        icon={act.icon}
        iconClassName={act.iconClassName}
        loading={act.loading}
        loadingLabel={act.loadingLabel}
        spinIconWhenLoading={act.spinIconWhenLoading}
        disabled={act.disabled}
        iconOnlyOnMobile={act.iconOnlyOnMobile ?? true}
        onClick={act.onClick}
        title={act.title || act.label}
        aria-label={act.ariaLabel || act.label}
        className={[act.hideOnMobile ? 'hidden sm:inline-flex' : '', act.className || '']
          .filter(Boolean)
          .join(' ')}
      >
        {act.label}
      </AppButton>
    );
  };

  const hasActionRow =
    leftActions.length > 0 ||
    rightActions.length > 0 ||
    overflowActions.length > 0 ||
    Boolean(primaryAction) ||
    Boolean(extraRightSlot);

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-2.5 sm:p-3 flex flex-col gap-2">
      {/* Row 1: Search Input + Desktop Filter + Segmented View Switcher */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder || 'Cari data...'}
            className="w-full h-9 pl-9 pr-8 bg-slate-50 border border-slate-200 rounded-lg text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 focus:bg-white transition-colors placeholder:text-slate-400"
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="w-7 h-7 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 absolute right-1 top-1/2 -translate-y-1/2 flex items-center justify-center cursor-pointer transition-colors"
              title="Bersihkan pencarian"
              aria-label="Bersihkan pencarian"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* When there are NO quick filters, keep Filter + Reset right on Row 1 */}
        {!hasQuickFilters && (
          <>
            {resetButton}
            {filterButton}
          </>
        )}

        {/* On Desktop (sm+), inline quick filters sit cleanly on Row 1 */}
        {hasQuickFilters && (
          <div className="hidden sm:flex items-center gap-2 shrink-0">
            {quickFilters!.map((qf) => (
              <select
                key={qf.key}
                value={qf.value}
                onChange={(e) => onQuickFilterChange!(qf.key, e.target.value)}
                aria-label={`Filter cepat ${qf.label}`}
                className={`h-9 px-2.5 rounded-lg border text-xs font-medium transition-colors max-w-[175px] truncate cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500/30 ${
                  qf.value
                    ? 'bg-blue-50 border-blue-300 text-blue-800 font-semibold'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white'
                }`}
              >
                <option value="">Semua {qf.label}</option>
                {qf.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            ))}
            {resetButton}
            {filterButton}
          </div>
        )}

        {/* Segmented View Toggle (Uniform h-9; compact w-8 icon-only tabs on mobile) */}
        {onViewModeChange && (
          <div
            className="h-9 inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200 shrink-0"
            role="group"
            aria-label="Mode tampilan data"
          >
            <button
              type="button"
              onClick={() => onViewModeChange('table')}
              className={`h-full w-8 sm:w-auto sm:px-3 rounded-md text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Tampilan Tabel"
              aria-label="Tampilan Tabel"
            >
              <Table className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span className="hidden sm:inline">Tabel</span>
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('card')}
              className={`h-full w-8 sm:w-auto sm:px-3 rounded-md text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                viewMode === 'card'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Tampilan Kartu"
              aria-label="Tampilan Kartu"
            >
              <LayoutGrid className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span className="hidden sm:inline">Kartu</span>
            </button>
          </div>
        )}
      </div>

      {/* Row 2 (Smartphone Only when Quick Filters exist): Clean 1-row Quick Filter + Filter + Reset */}
      {hasQuickFilters && (
        <div className="flex sm:hidden items-center gap-1.5">
          <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto">
            {quickFilters!.map((qf) => (
              <select
                key={qf.key}
                value={qf.value}
                onChange={(e) => onQuickFilterChange!(qf.key, e.target.value)}
                aria-label={`Filter cepat ${qf.label}`}
                className={`h-9 flex-1 min-w-[110px] px-2.5 rounded-lg border text-xs font-medium transition-colors truncate cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500/30 ${
                  qf.value
                    ? 'bg-blue-50 border-blue-300 text-blue-800 font-semibold'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white'
                }`}
              >
                <option value="">Semua {qf.label}</option>
                {qf.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            ))}
          </div>
          {resetButton}
          {filterButton}
        </div>
      )}

      {/* Row 3: Standardized Action Bar (Uniform h-9; square w-9 h-9 icon-only on smartphone) */}
      {hasActionRow && (
        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5 sm:gap-2">
          {leftActions.length > 0 ? (
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 overflow-x-auto">
              {leftActions.map(renderActionItem)}
            </div>
          ) : (
            <div className="sm:hidden text-[11px] font-medium text-slate-400">
              Alat &amp; Sinkron
            </div>
          )}

          <div className="flex items-center gap-1.5 sm:gap-2 ml-auto shrink-0">
            {rightActions.map(renderActionItem)}

            {overflowActions.length > 0 && (
              <div className="relative shrink-0" ref={toolsMenuRef}>
                <AppButton
                  variant="secondary"
                  active={toolsMenuOpen}
                  icon={MoreHorizontal}
                  iconClassName={toolsMenuOpen ? 'text-slate-900' : 'text-slate-500'}
                  iconOnlyOnMobile
                  onClick={() => setToolsMenuOpen((prev) => !prev)}
                  aria-expanded={toolsMenuOpen}
                  aria-haspopup="menu"
                  title="Alat Lainnya"
                  aria-label="Alat Lainnya"
                  trailingIcon={
                    <ChevronDown
                      className={`hidden sm:block w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
                        toolsMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  }
                >
                  Alat Lainnya
                </AppButton>

                {toolsMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-1.5 w-64 bg-white rounded-xl border border-slate-200 shadow-lg py-1.5 z-30"
                  >
                    {overflowActions.map((tool) => {
                      const ToolIcon = tool.icon;
                      return (
                        <React.Fragment key={tool.id}>
                          {tool.dividerBefore && <div className="my-1 border-t border-slate-100" />}
                          <button
                            type="button"
                            role="menuitem"
                            disabled={tool.disabled}
                            onClick={() => {
                              setToolsMenuOpen(false);
                              tool.onClick();
                            }}
                            className="w-full min-h-10 px-3.5 py-2 text-left text-xs hover:bg-slate-50 flex items-center gap-2.5 text-slate-700 disabled:opacity-50 cursor-pointer"
                          >
                            <ToolIcon
                              className={`w-4 h-4 shrink-0 ${tool.iconClassName || 'text-slate-500'} ${
                                tool.disabled && tool.spinIconWhenDisabled ? 'animate-spin' : ''
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900">{tool.label}</div>
                              {tool.description && (
                                <div className="text-[11px] text-slate-500 truncate">
                                  {tool.description}
                                </div>
                              )}
                            </div>
                          </button>
                        </React.Fragment>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {extraRightSlot}

            {primaryAction &&
              renderActionItem({
                ...primaryAction,
                iconOnlyOnMobile: primaryAction.iconOnlyOnMobile ?? false,
              })}
          </div>
        </div>
      )}
    </div>
  );
};
