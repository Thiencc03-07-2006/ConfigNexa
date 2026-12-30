export type StateNoticeVariant = 'loading' | 'empty' | 'error';

export interface StateNoticeProps {
  variant: StateNoticeVariant;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}

const VARIANT_CLASSES: Record<StateNoticeVariant, string> = {
  loading: 'border-slate-800 bg-slate-900/70 text-slate-200',
  empty: 'border-slate-800 bg-slate-950/60 text-slate-200',
  error: 'border-rose-500/40 bg-rose-500/10 text-rose-100',
};

/**
 * Reusable loading, empty, and error state presentation banner (360px+ responsive).
 */
export function StateNotice({
  variant,
  title,
  description,
  actionLabel,
  onAction,
}: StateNoticeProps) {
  const role = variant === 'error' ? 'alert' : 'status';

  return (
    <div
      role={role}
      aria-live={variant === 'loading' ? 'polite' : undefined}
      className={`flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between ${VARIANT_CLASSES[variant]}`}
    >
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-medium">{title}</p>
        {description ? <p className="text-xs text-slate-400">{description}</p> : null}
      </div>
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="shrink-0 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 transition hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}
