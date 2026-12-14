import React from 'react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Eye,
  HelpCircle,
  Lightbulb,
  XCircle,
} from 'lucide-react';

export type StatusBadgeType =
  | 'confirmed'
  | 'unclear'
  | 'missing'
  | 'suggested'
  | 'needs_review'
  | 'unverified'
  | 'not_needed';

interface StatusBadgeProps {
  status: StatusBadgeType;
  label?: string;
  size?: 'xs' | 'sm';
  className?: string;
}

const STATUS_CONFIG: Record<
  StatusBadgeType,
  {
    defaultLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    classes: string;
  }
> = {
  confirmed: {
    defaultLabel: 'Confirmed',
    icon: CheckCircle2,
    classes:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800',
  },
  unclear: {
    defaultLabel: 'Unclear',
    icon: AlertCircle,
    classes:
      'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800',
  },
  missing: {
    defaultLabel: 'Missing',
    icon: HelpCircle,
    classes:
      'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800',
  },
  suggested: {
    defaultLabel: 'Suggested',
    icon: Lightbulb,
    classes:
      'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-800',
  },
  needs_review: {
    defaultLabel: 'Needs review',
    icon: Eye,
    classes:
      'bg-purple-50 text-purple-900 border-purple-200 dark:bg-purple-950/60 dark:text-purple-200 dark:border-purple-800',
  },
  unverified: {
    defaultLabel: 'Unverified',
    icon: XCircle,
    classes:
      'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800/80 dark:text-slate-200 dark:border-slate-700',
  },
  not_needed: {
    defaultLabel: 'Not needed',
    icon: Ban,
    classes:
      'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800/80 dark:text-slate-200 dark:border-slate-600',
  },
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  label,
  size = 'xs',
  className = '',
}) => {
  const cfg = STATUS_CONFIG[status] ?? STATUS_CONFIG.unclear;
  const Icon = cfg.icon;
  const sizeClass =
    size === 'sm' ? 'px-2.5 py-1 text-xs gap-1.5' : 'px-2 py-0.5 text-[11px] gap-1';

  return (
    <span
      data-status-badge={status}
      className={`inline-flex items-center font-semibold rounded-md border leading-none whitespace-nowrap ${sizeClass} ${cfg.classes} ${className}`}
    >
      <Icon className={size === 'sm' ? 'w-3.5 h-3.5 shrink-0' : 'w-3 h-3 shrink-0'} aria-hidden="true" />
      <span>{label ?? cfg.defaultLabel}</span>
    </span>
  );
};
