import { useEffect, useRef, useState } from 'react';

const MASKED_PLACEHOLDER = '••••••••';

export interface SecretValueCellProps {
  variableKey: string;
  value: string | null;
  /**
   * Invoked only when the user explicitly clicks Reveal/Hide.
   * Not guaranteed to fire on unmount, remount, or automatic mask resets when variableKey/value changes.
   */
  onRevealChange?: (revealed: boolean) => void;
  onCopy?: (value: string) => void | Promise<void>;
}

/**
 * Renders a configuration value masked by default; plaintext is omitted from the DOM until revealed.
 * Keying the inner state by (variableKey, value) prevents stale reveal across identity/value changes
 * on the very first render frame.
 */
export function SecretValueCell(props: SecretValueCellProps) {
  const stateBoundaryKey = JSON.stringify([props.variableKey, props.value]);

  return <SecretValueCellInner key={stateBoundaryKey} {...props} />;
}

function SecretValueCellInner({
  variableKey,
  value,
  onRevealChange,
  onCopy,
}: SecretValueCellProps) {
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const isUnset = value === null;

  function handleToggleReveal() {
    if (isUnset) {
      return;
    }
    const next = !revealed;
    setRevealed(next);
    onRevealChange?.(next);
  }

  function markCopied() {
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 1500);
  }

  function handleCopy() {
    if (value === null || !onCopy) {
      return;
    }
    try {
      const result = onCopy(value);
      if (result && typeof (result as Promise<void>).then === 'function') {
        void (result as Promise<void>).then(markCopied, () => {
          setCopied(false);
        });
        return;
      }
      markCopied();
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
      <div className="min-w-0 flex-1 font-mono text-xs">
        {isUnset ? (
          <span className="italic text-slate-500">Not set</span>
        ) : revealed ? (
          <code className="break-all text-slate-100">{value}</code>
        ) : (
          <span aria-label={`${variableKey} hidden`} className="tracking-widest text-slate-400">
            {MASKED_PLACEHOLDER}
          </span>
        )}
      </div>

      <span className="sr-only" role="status" aria-live="polite">
        {copied ? `Copied ${variableKey}` : ''}
      </span>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          disabled={isUnset}
          aria-pressed={revealed}
          aria-label={revealed ? `Hide ${variableKey}` : `Reveal ${variableKey}`}
          onClick={handleToggleReveal}
          className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {revealed ? 'Hide' : 'Reveal'}
        </button>

        {onCopy ? (
          <button
            type="button"
            disabled={isUnset}
            aria-label={`Copy ${variableKey}`}
            onClick={handleCopy}
            className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        ) : null}
      </div>
    </div>
  );
}
