import { useEffect, useId, useRef } from 'react';

interface DialogEntry {
  dialog: HTMLElement;
  previous: HTMLElement | null;
  readonly activationOrder: number;
}

const openDialogStack: DialogEntry[] = [];
let nextActivationOrder = 0;

function focusDialog(dialog: HTMLElement) {
  const first = dialog.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
  (first ?? dialog).focus();
}

function restoreFocus(entry: DialogEntry, index: number) {
  const above = openDialogStack[index];
  if (above) {
    // Bypass the closing dialog in the return path without moving active focus.
    above.previous = entry.previous;
    return;
  }

  const remaining = openDialogStack.at(-1)?.dialog;
  const { previous } = entry;
  if (
    previous?.isConnected &&
    !previous.matches(':disabled, input[type="hidden"]') &&
    !previous.closest('[hidden], [inert]') &&
    (!remaining || remaining.contains(previous))
  ) {
    previous.focus();
  } else if (remaining?.isConnected) {
    focusDialog(remaining);
  }
}

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"]):not([disabled])',
].join(', ');

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Accessible confirmation modal with focus entry, Tab/Shift+Tab trapping, focus restoration,
 * and topmost-dialog stacking for Escape/keyboard handling.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'default',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const replayRef = useRef<DialogEntry | null>(null);
  const busyRef = useRef(busy);
  const onCancelRef = useRef(onCancel);

  useEffect(() => {
    busyRef.current = busy;
    onCancelRef.current = onCancel;
  }, [busy, onCancel]);

  useEffect(() => {
    const dialogEl = dialogRef.current;
    if (!open || !dialogEl) {
      return;
    }

    const replay = replayRef.current?.dialog === dialogEl ? replayRef.current : null;
    replayRef.current = null;
    const entry = replay ?? {
      dialog: dialogEl,
      previous: document.activeElement instanceof HTMLElement ? document.activeElement : null,
      activationOrder: nextActivationOrder++,
    };
    if (replay) {
      // StrictMode can replay only part of the stack. Other entries may also be
      // temporarily absent, so a cleanup-time index cannot identify our position.
      const above = openDialogStack.findIndex((item) => item.activationOrder > entry.activationOrder);
      openDialogStack.splice(above === -1 ? openDialogStack.length : above, 0, entry);
    } else {
      openDialogStack.push(entry);
      focusDialog(dialogEl);
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (openDialogStack.at(-1) !== entry) {
        return;
      }

      if (event.key === 'Escape') {
        if (!busyRef.current) {
          onCancelRef.current();
        }
        return;
      }

      if (event.key === 'Tab') {
        const focusables = Array.from(
          dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        );
        if (focusables.length === 0) {
          event.preventDefault();
          dialogEl.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        const boundary = event.shiftKey ? first : last;
        if (active === boundary || active === dialogEl || !dialogEl.contains(active)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      const index = openDialogStack.indexOf(entry);
      if (index === -1) {
        return;
      }
      openDialogStack.splice(index, 1);
      // StrictMode replays this effect with the same mounted DOM node.
      if (dialogEl.isConnected) {
        replayRef.current = entry;
      } else {
        restoreFocus(entry, index);
      }
    };
  }, [open]);

  if (!open) {
    return null;
  }

  const confirmClasses =
    tone === 'danger'
      ? 'bg-rose-600 text-white hover:bg-rose-500'
      : 'bg-cyan-600 text-white hover:bg-cyan-500';

  return (
    <div
      data-testid="confirm-dialog-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 px-4"
      onClick={() => {
        if (!busy) {
          onCancel();
        }
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 text-slate-100 shadow-2xl focus:outline-none"
      >
        <h2 id={titleId} className="text-lg font-semibold text-white">
          {title}
        </h2>
        <p id={descriptionId} className="mt-2 text-sm text-slate-300">
          {description}
        </p>

        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`rounded-lg px-3.5 py-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${confirmClasses}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
