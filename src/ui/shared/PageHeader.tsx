import React from 'react';

interface PageHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  badge?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  iconContainerClassName?: string;
  actions?: React.ReactNode;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  badge,
  icon: Icon,
  iconContainerClassName = 'w-9 h-9 rounded-lg bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center shrink-0',
  actions,
  className = '',
}) => {
  return (
    <div
      className={`flex flex-col lg:flex-row lg:items-end justify-between gap-3 pb-3 border-b border-slate-200 ${className}`}
    >
      <div className="flex items-start gap-3 min-w-0">
        {Icon && (
          <div className={iconContainerClassName}>
            <Icon className="w-4 h-4" />
          </div>
        )}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight leading-snug">
              {title}
            </h1>
            {badge && (
              <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-600">
                {badge}
              </span>
            )}
          </div>
          {subtitle && (
            <div className="text-xs text-slate-500 mt-1 leading-relaxed">{subtitle}</div>
          )}
        </div>
      </div>

      {actions && (
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 self-start lg:self-auto shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
};
