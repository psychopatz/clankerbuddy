import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Copy, RefreshCw, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
  componentStack: string;
  copied: boolean;
}

function isChunkLoadError(err: Error | null): boolean {
  if (!err) return false;
  const msg = `${err.name} ${err.message}`.toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('loading chunk') ||
    msg.includes('importing a module script failed') ||
    msg.includes('dynamically imported module')
  );
}

/**
 * Root-level ErrorBoundary so ClankersRealm NEVER renders a silent blank black screen on
 * stale Vercel lazy-chunk loads or unexpected runtime/schema errors.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    error: null,
    componentStack: '',
    copied: false,
  };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.setState({ componentStack: info.componentStack || '' });
    // eslint-disable-next-line no-console
    console.error('[ClankersRealm ErrorBoundary]', error, info.componentStack);
  }

  private handleCopy = async () => {
    const { error, componentStack } = this.state;
    const text = `Error: ${error?.name || 'Error'}: ${error?.message || 'Unknown'}\n\nStack:\n${error?.stack || ''}\n\nComponent Stack:${componentStack}`;
    try {
      await navigator.clipboard.writeText(text);
      this.setState({ copied: true });
      setTimeout(() => this.setState({ copied: false }), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  private handleReturnToLobby = () => {
    try {
      window.location.hash = '';
    } catch {
      // ignore
    }
    window.location.reload();
  };

  render(): ReactNode {
    const { error, componentStack, copied } = this.state;
    if (!error) return this.props.children;

    const staleChunk = isChunkLoadError(error);

    return (
      <div className="flex min-h-dvh items-center justify-center bg-zinc-950 p-4 text-zinc-100">
        <div className="w-full max-w-lg space-y-4 rounded-2xl border border-amber-500/40 bg-zinc-900/90 p-6 shadow-2xl">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            <div>
              <h1 className="text-base font-bold text-zinc-50">
                {staleChunk ? 'App Updated — Reload Required' : 'Something Went Wrong'}
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                {staleChunk
                  ? 'A newer version of ClankersRealm was deployed while this tab was open. Reloading will load the latest files cleanly without losing your local saves.'
                  : 'ClankersRealm hit an unexpected rendering error. Your local saves are intact — reload or return to the lobby, or copy the error below to report it.'}
              </p>
            </div>
          </div>

          <div className="max-h-40 overflow-auto rounded-xl border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px] text-rose-300">
            <div className="font-semibold">
              {error.name}: {error.message}
            </div>
            {componentStack && (
              <pre className="mt-1.5 whitespace-pre-wrap text-[10px] text-zinc-400">
                {componentStack.trim().slice(0, 600)}
              </pre>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-zinc-950 transition hover:bg-amber-400"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reload App
            </button>
            <button
              type="button"
              onClick={this.handleReturnToLobby}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-zinc-200 transition hover:border-zinc-500"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Return to Lobby
            </button>
            <button
              type="button"
              onClick={() => void this.handleCopy()}
              className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-amber-500/50 hover:text-amber-200"
            >
              <Copy className="h-3.5 w-3.5" />
              {copied ? 'Copied!' : 'Copy Error'}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
