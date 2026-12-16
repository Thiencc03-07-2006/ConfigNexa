import { useEffect, useState } from 'react';
import { fetchApiHealth, type ApiHealthState } from './api/health';

const STATUS_BADGE_CLASSES: Record<ApiHealthState, string> = {
  checking: 'border-slate-700 bg-slate-800/80 text-slate-300',
  UP: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  DOWN: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  UNAVAILABLE: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
};

export function App() {
  const [healthState, setHealthState] = useState<ApiHealthState>('checking');
  const [httpStatus, setHttpStatus] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    void fetchApiHealth(controller.signal).then((result) => {
      if (!controller.signal.aborted) {
        setHealthState(result.state);
        setHttpStatus(result.httpStatus);
      }
    });

    return () => {
      controller.abort();
    };
  }, []);

  const badgeLabel = healthState === 'checking' ? 'Checking...' : healthState;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 py-12 text-slate-100">
      <section className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900/80 p-8 shadow-xl">
        <p className="text-xs font-medium tracking-[0.2em] text-cyan-400 uppercase">
          Foundation Bootstrap
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">ConfigNexa</h1>
        <p className="mt-2 text-sm text-slate-400">
          Configuration Lifecycle Management Platform — no product features are enabled in this
          foundation build.
        </p>

        <div className="mt-6 flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3">
          <div>
            <p className="text-xs text-slate-400">Backend API Health</p>
            <p className="font-mono text-xs text-slate-500">/actuator/health</p>
          </div>
          <div className="flex items-center gap-2">
            {httpStatus !== null ? (
              <span className="font-mono text-xs text-slate-500">HTTP {httpStatus}</span>
            ) : null}
            <span
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${STATUS_BADGE_CLASSES[healthState]}`}
            >
              {badgeLabel}
            </span>
          </div>
        </div>
      </section>
    </main>
  );
}
