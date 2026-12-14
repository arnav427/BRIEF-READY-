import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';

export type IconComponent = React.ComponentType<{ className?: string }>;

/* -------------------------------------------------------------------------- */
/*                                   Button                                   */
/* -------------------------------------------------------------------------- */

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'xs' | 'sm' | 'md';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  leadingIcon?: IconComponent;
  trailingIcon?: IconComponent;
}

const BUTTON_VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary:
    'bg-gradient-to-r from-[#2563EB] to-[#3B82F6] text-white border border-transparent shadow-[0_1px_2px_rgba(37,99,235,0.22),0_4px_12px_-2px_rgba(37,99,235,0.32)] hover:brightness-105 active:brightness-95',
  secondary:
    'bg-[#071A33] dark:bg-[#13325C] text-white border border-transparent hover:bg-[#0B2545] dark:hover:bg-[#1A4276]',
  outline:
    'bg-white dark:bg-[#0B2545] text-[#10213D] dark:text-slate-100 border border-[#E2E8F0] dark:border-[#1E3A5F] hover:border-[#93C5FD] dark:hover:border-[#3B82F6]/70 hover:text-[#2563EB] dark:hover:text-white hover:bg-[#F5F8FD] dark:hover:bg-[#13325C]',
  ghost:
    'bg-transparent text-[#475569] dark:text-slate-300 border border-transparent hover:text-[#10213D] dark:hover:text-white hover:bg-[#F5F8FD] dark:hover:bg-[#13325C]',
  danger:
    'bg-rose-600 text-white border border-transparent shadow-xs hover:bg-rose-700',
};

const BUTTON_SIZE_CLASS: Record<ButtonSize, string> = {
  xs: 'px-3 py-1.5 text-xs rounded-lg gap-1.5',
  sm: 'px-3.5 py-2 text-xs rounded-xl gap-1.5',
  md: 'px-4.5 py-2.5 text-xs sm:text-sm rounded-xl gap-2',
};

export const Button: React.FC<ButtonProps> = ({
  variant = 'outline',
  size = 'sm',
  leadingIcon: LeadingIcon,
  trailingIcon: TrailingIcon,
  className = '',
  children,
  type = 'button',
  ...props
}) => (
  <button
    type={type}
    className={`inline-flex items-center justify-center font-semibold whitespace-nowrap shrink-0 transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:pointer-events-none ${BUTTON_VARIANT_CLASS[variant]} ${BUTTON_SIZE_CLASS[size]} ${className}`}
    {...props}
  >
    {LeadingIcon && <LeadingIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
    <span>{children}</span>
    {TrailingIcon && <TrailingIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
  </button>
);

/* -------------------------------------------------------------------------- */
/*                                 IconButton                                 */
/* -------------------------------------------------------------------------- */

interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  icon: IconComponent;
}

export const IconButton: React.FC<IconButtonProps> = ({
  label,
  icon: Icon,
  className = '',
  type = 'button',
  ...props
}) => (
  <button
    type={type}
    aria-label={label}
    title={props.title ?? label}
    className={`inline-flex items-center justify-center p-2 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] text-[#475569] dark:text-slate-300 hover:text-[#10213D] dark:hover:text-white hover:border-[#BFDBFE] dark:hover:border-[#3B82F6]/60 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors duration-150 shrink-0 cursor-pointer disabled:opacity-50 ${className}`}
    {...props}
  >
    <Icon className="w-4 h-4" aria-hidden="true" />
  </button>
);

/* -------------------------------------------------------------------------- */
/*                                    Card                                    */
/* -------------------------------------------------------------------------- */

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padded?: boolean;
}

export const Card: React.FC<CardProps> = ({
  padded = true,
  className = '',
  children,
  ...props
}) => (
  <div
    className={`rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] shadow-[0_1px_2px_rgba(16,33,61,0.04),0_4px_14px_-2px_rgba(16,33,61,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.25),0_6px_16px_-4px_rgba(0,0,0,0.25)] ${padded ? 'p-5 sm:p-6' : ''} ${className}`}
    {...props}
  >
    {children}
  </div>
);

/* -------------------------------------------------------------------------- */
/*                                 ClarityRing                                */
/* -------------------------------------------------------------------------- */

interface ClarityRingProps {
  score: number | null;
  size?: number;
  strokeWidth?: number;
  className?: string;
}

export const ClarityRing: React.FC<ClarityRingProps> = ({
  score,
  size = 40,
  strokeWidth = 3.5,
  className = '',
}) => {
  const clamped = score === null ? 0 : Math.max(0, Math.min(100, Math.round(score)));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  const strokeColor =
    score === null
      ? 'stroke-slate-300 dark:stroke-slate-600'
      : clamped >= 75
        ? 'stroke-emerald-500 dark:stroke-emerald-400'
        : clamped >= 50
          ? 'stroke-amber-500 dark:stroke-amber-400'
          : 'stroke-rose-500 dark:stroke-rose-400';

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 ${className}`}
      style={{ width: size, height: size }}
      aria-label={score !== null ? `${clamped}% clarity score` : 'Unscored clarity'}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className="stroke-[#E2E8F0] dark:stroke-[#1E3A5F]"
        />
        {score !== null && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className={strokeColor}
          />
        )}
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold tabular-nums text-[#10213D] dark:text-white">
        {score !== null ? `${clamped}%` : '—'}
      </span>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*                                  StatCard                                  */
/* -------------------------------------------------------------------------- */

export type StatTone = 'default' | 'brand' | 'success' | 'warning' | 'danger';

interface StatCardProps {
  label: string;
  value: string | number;
  sublabel?: string;
  icon?: IconComponent;
  tone?: StatTone;
  onClick?: () => void;
}

const STAT_VALUE_TONE: Record<StatTone, string> = {
  default: 'text-[#10243A] dark:text-white',
  brand: 'text-[#2563EB] dark:text-[#38BDF8]',
  success: 'text-[#10B981] dark:text-emerald-400',
  warning: 'text-[#F59E0B] dark:text-amber-400',
  danger: 'text-[#EF4444] dark:text-rose-400',
};

const STAT_ICON_TONE: Record<StatTone, string> = {
  default: 'text-[#475569] dark:text-slate-400 bg-[#F5F8FD] dark:bg-[#071A33]',
  brand: 'text-[#2563EB] dark:text-[#22D3EE] bg-[#2563EB]/10 dark:bg-[#22D3EE]/10',
  success: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50',
  warning: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50',
  danger: 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50',
};

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  sublabel,
  icon: Icon,
  tone = 'default',
  onClick,
}) => {
  const inner = (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium text-[#475569] dark:text-slate-400">
          {label}
        </span>
        {Icon && (
          <span
            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${STAT_ICON_TONE[tone]}`}
          >
            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
        )}
      </div>
      <div className={`text-2xl font-bold tabular-nums tracking-tight mt-2 ${STAT_VALUE_TONE[tone]}`}>
        {value}
      </div>
      {sublabel && (
        <div className="text-[11px] text-[#475569] dark:text-slate-400 mt-1 truncate">
          {sublabel}
        </div>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="w-full text-left rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] p-4 sm:p-5 shadow-xs hover:border-[#2563EB]/50 dark:hover:border-[#3B82F6]/60 transition-colors"
      >
        {inner}
      </button>
    );
  }

  return (
    <div className="rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] p-4 sm:p-5 shadow-xs">
      {inner}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*                                 PageHeader                                 */
/* -------------------------------------------------------------------------- */

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  meta?: string[];
  icon?: IconComponent;
  actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  meta,
  icon: Icon,
  actions,
}) => (
  <div className="rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] p-5 sm:p-6 shadow-[0_1px_2px_rgba(16,33,61,0.04),0_4px_14px_-2px_rgba(16,33,61,0.04)]">
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div className="min-w-0 space-y-1.5">
        <div className="flex items-center gap-3">
          {Icon && (
            <span className="w-10 h-10 rounded-xl bg-[#EFF6FF] dark:bg-[#13325C] text-[#2563EB] dark:text-[#38BDF8] border border-[#DBEAFE] dark:border-[#1E3A5F] flex items-center justify-center shrink-0">
              <Icon className="w-5 h-5" aria-hidden="true" />
            </span>
          )}
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#10213D] dark:text-white">
            {title}
          </h1>
        </div>
        {subtitle && (
          <p className="text-xs sm:text-sm text-[#475569] dark:text-slate-300 leading-relaxed max-w-3xl">
            {subtitle}
          </p>
        )}
        {meta && meta.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#64748B] dark:text-slate-400 pt-0.5 tabular-nums">
            {meta.map((entry, idx) => (
              <React.Fragment key={`${entry}-${idx}`}>
                {idx > 0 && <span aria-hidden="true">·</span>}
                <span>{entry}</span>
              </React.Fragment>
            ))}
          </div>
        )}
      </div>

      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
      )}
    </div>
  </div>
);

/* -------------------------------------------------------------------------- */
/*                                SectionHeader                               */
/* -------------------------------------------------------------------------- */

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

export const SectionHeader: React.FC<SectionHeaderProps> = ({
  title,
  subtitle,
  actions,
}) => (
  <div className="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h2 className="text-base sm:text-lg font-bold tracking-tight text-[#10213D] dark:text-white">
        {title}
      </h2>
      {subtitle && (
        <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">{subtitle}</p>
      )}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
);

/* -------------------------------------------------------------------------- */
/*                                    Badge                                   */
/* -------------------------------------------------------------------------- */

export type BadgeTone =
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'purple'
  | 'neutral';

interface BadgeProps {
  tone?: BadgeTone;
  icon?: IconComponent;
  children: React.ReactNode;
  className?: string;
}

const BADGE_TONE_CLASS: Record<BadgeTone, string> = {
  success:
    'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/45 border-emerald-200 dark:border-emerald-800/70',
  warning:
    'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/45 border-amber-200 dark:border-amber-800/70',
  danger:
    'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/45 border-rose-200 dark:border-rose-800/70',
  info:
    'text-[#2563EB] dark:text-[#38BDF8] bg-[#2563EB]/[0.08] dark:bg-[#06B6D4]/15 border-[#2563EB]/20 dark:border-[#06B6D4]/30',
  purple:
    'text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/45 border-purple-200 dark:border-purple-800/70',
  neutral:
    'text-[#475569] dark:text-slate-300 bg-[#F5F8FD] dark:bg-[#071A33]/80 border-[#E2E8F0] dark:border-[#1E3A5F]',
};

export const Badge: React.FC<BadgeProps> = ({
  tone = 'neutral',
  icon: Icon,
  children,
  className = '',
}) => (
  <span
    className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md border whitespace-nowrap shrink-0 tabular-nums ${BADGE_TONE_CLASS[tone]} ${className}`}
  >
    {Icon && <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />}
    <span>{children}</span>
  </span>
);

/* -------------------------------------------------------------------------- */
/*                                    Tabs                                    */
/* -------------------------------------------------------------------------- */

export interface TabOption<T extends string> {
  id: T;
  label: string;
  count?: number;
  icon?: IconComponent;
}

interface TabsProps<T extends string> {
  items: Array<TabOption<T>>;
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
}

export function Tabs<T extends string>({
  items,
  activeId,
  onChange,
  ariaLabel = 'Section tabs',
}: TabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="flex items-center gap-1 p-1 rounded-xl bg-[#F5F8FD] dark:bg-[#071A33] border border-[#E2E8F0] dark:border-[#1E3A5F] overflow-x-auto"
    >
      {items.map((item) => {
        const active = item.id === activeId;
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-all duration-150 ${
              active
                ? 'bg-white dark:bg-[#0B2545] text-[#10243A] dark:text-white shadow-xs border border-[#E2E8F0]/80 dark:border-[#1E3A5F]'
                : 'text-[#475569] dark:text-slate-400 hover:text-[#10243A] dark:hover:text-white border border-transparent'
            }`}
          >
            {Icon && <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
            <span>{item.label}</span>
            {typeof item.count === 'number' && (
              <span
                className={`text-[11px] font-mono tabular-nums ${
                  active
                    ? 'text-[#2563EB] dark:text-[#22D3EE]'
                    : 'text-[#475569] dark:text-slate-500'
                }`}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                           Form Inputs (Input/Select)                       */
/* -------------------------------------------------------------------------- */

const BASE_FIELD_CLASS =
  'w-full px-3.5 py-2 text-xs sm:text-sm rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33] text-[#10213D] dark:text-slate-100 placeholder:text-[#64748B] dark:placeholder:text-slate-400 focus:bg-white dark:focus:bg-[#071A33] focus:border-[#3B82F6] transition-colors';

export const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({
  className = '',
  ...props
}) => <input className={`${BASE_FIELD_CLASS} ${className}`} {...props} />;

export const Textarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({
  className = '',
  ...props
}) => <textarea className={`${BASE_FIELD_CLASS} ${className}`} {...props} />;

export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({
  className = '',
  children,
  ...props
}) => (
  <select className={`${BASE_FIELD_CLASS} cursor-pointer ${className}`} {...props}>
    {children}
  </select>
);

/* -------------------------------------------------------------------------- */
/*                                    Modal                                   */
/* -------------------------------------------------------------------------- */

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-lg',
  children,
  footer,
}) => {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [open]);

  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-[#071A33]/70 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        className={`w-full ${maxWidthClass} rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]`}
      >
        <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-[#1E3A5F] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-[#10243A] dark:text-white">
              {title}
            </h3>
            {subtitle && (
              <p className="text-xs text-[#475569] dark:text-slate-400 mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-[#475569] hover:text-[#10243A] dark:text-slate-400 dark:hover:text-white hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">{children}</div>

        {footer && (
          <div className="px-5 py-3.5 border-t border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD]/70 dark:bg-[#071A33]/60 flex flex-wrap items-center justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*                               ExpandablePanel                              */
/* -------------------------------------------------------------------------- */

interface ExpandablePanelProps {
  title: string;
  summary?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
  className?: string;
}

export const ExpandablePanel: React.FC<ExpandablePanelProps> = ({
  title,
  summary,
  defaultOpen = false,
  children,
  className = '',
}) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`border-t border-[#E2E8F0]/80 dark:border-[#1E3A5F] pt-2.5 mt-2.5 ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] dark:text-[#38BDF8] hover:underline"
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>{title}</span>
        {summary && !open && (
          <span className="font-normal text-[#475569] dark:text-slate-400 ml-1">
            · {summary}
          </span>
        )}
      </button>
      {open && (
        <div className="mt-2.5 text-xs text-[#475569] dark:text-slate-300 leading-relaxed space-y-2">
          {children}
        </div>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*                                 EmptyState                                 */
/* -------------------------------------------------------------------------- */

interface EmptyStateProps {
  icon?: IconComponent;
  title: string;
  description: string;
  action?: React.ReactNode;
  secondaryAction?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon: Icon,
  title,
  description,
  action,
  secondaryAction,
}) => (
  <div className="rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] p-8 sm:p-10 text-center space-y-4 shadow-xs">
    {Icon && (
      <div className="w-11 h-11 rounded-2xl bg-[#2563EB]/10 dark:bg-[#06B6D4]/15 text-[#2563EB] dark:text-[#22D3EE] flex items-center justify-center mx-auto">
        <Icon className="w-5 h-5" aria-hidden="true" />
      </div>
    )}
    <div className="max-w-lg mx-auto space-y-1.5">
      <h2 className="text-base sm:text-lg font-bold text-[#10243A] dark:text-white">
        {title}
      </h2>
      <p className="text-xs sm:text-sm text-[#475569] dark:text-slate-400 leading-relaxed">
        {description}
      </p>
    </div>
    {(action || secondaryAction) && (
      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
        {action}
        {secondaryAction}
      </div>
    )}
  </div>
);

/* -------------------------------------------------------------------------- */
/*                               LoadingSkeleton                              */
/* -------------------------------------------------------------------------- */

interface LoadingSkeletonProps {
  rows?: number;
}

export const LoadingSkeleton: React.FC<LoadingSkeletonProps> = ({ rows = 3 }) => (
  <div className="rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] p-5 sm:p-6 space-y-4">
    <div className="h-4 w-40 rounded-md bg-slate-200/80 dark:bg-[#16345C] animate-pulse" />
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-14 rounded-xl bg-[#F5F8FD] dark:bg-[#071A33]/70 border border-[#E2E8F0]/60 dark:border-[#1E3A5F]/60 animate-pulse"
        />
      ))}
    </div>
  </div>
);

/* -------------------------------------------------------------------------- */
/*                                    Toast                                   */
/* -------------------------------------------------------------------------- */

interface ToastProps {
  message: string;
  tone?: 'info' | 'success' | 'warning' | 'danger';
  onDismiss?: () => void;
}

export const Toast: React.FC<ToastProps> = ({
  message,
  tone = 'info',
  onDismiss,
}) => {
  const toneStyle =
    tone === 'success'
      ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-200'
      : tone === 'warning'
        ? 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/80 text-amber-800 dark:text-amber-200'
        : tone === 'danger'
          ? 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/80 text-rose-800 dark:text-rose-200'
          : 'border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] text-[#10243A] dark:text-white';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl border shadow-lg text-xs font-medium ${toneStyle}`}
    >
      <span>{message}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="opacity-70 hover:opacity-100"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};
