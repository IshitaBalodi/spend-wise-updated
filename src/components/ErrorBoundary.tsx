import React from 'react';
import { AlertTriangle, RefreshCw, ShieldAlert } from 'lucide-react';
import type { FirestoreErrorInfo } from '../lib/firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('SpendWise ErrorBoundary caught:', error, info);
  }

  private parseFirestoreInfo(): FirestoreErrorInfo | null {
    const msg = this.state.error?.message;
    if (!msg) return null;
    try {
      const parsed = JSON.parse(msg) as Partial<FirestoreErrorInfo>;
      if (parsed && typeof parsed.error === 'string' && parsed.operationType) {
        return parsed as FirestoreErrorInfo;
      }
    } catch {
      // not a JSON FirestoreErrorInfo
    }
    return null;
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const fsInfo = this.parseFirestoreInfo();
    const isPermissionIssue =
      fsInfo?.error?.toLowerCase().includes('permission') ||
      this.state.error?.message?.toLowerCase().includes('permission');

    return (
      <div className="ambient-backdrop min-h-dvh flex items-center justify-center p-5">
        <div className="glass-card w-full max-w-md p-6 text-center space-y-4">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-[#FF453A]/15 text-[#FF453A] flex items-center justify-center">
            {isPermissionIssue ? <ShieldAlert className="w-7 h-7" /> : <AlertTriangle className="w-7 h-7" />}
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold tracking-tight text-ink">
              {isPermissionIssue ? 'Access Restricted' : 'Something went wrong'}
            </h1>
            <p className="text-sm text-ink-secondary leading-relaxed">
              {isPermissionIssue
                ? 'Your session could not verify database permissions. Please refresh or sign in again.'
                : 'SpendWise ran into an unexpected error. Your saved cloud data is safe.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="w-full h-12 rounded-2xl bg-[#10B981] hover:bg-[#059669] active:scale-[0.99] text-white font-semibold text-sm flex items-center justify-center gap-2 transition"
          >
            <RefreshCw className="w-4 h-4" />
            Reload SpendWise
          </button>
        </div>
      </div>
    );
  }
}
