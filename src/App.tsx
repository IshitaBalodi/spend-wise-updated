import { useState } from 'react';
import { Wallet, Loader2 } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { FinanceProvider } from './context/FinanceContext';
import { WelcomeScreen } from './screens/WelcomeScreen';
import { AuthScreen, type AuthMode } from './screens/AuthScreen';
import { VerifyEmailScreen } from './screens/VerifyEmailScreen';
import { OnboardingScreen } from './screens/OnboardingScreen';
import { PinLockScreen } from './screens/PinLockScreen';
import { SpendWiseShell } from './screens/SpendWiseShell';

function SplashLoader({ label }: { label: string }) {
  return (
    <div className="ambient-backdrop min-h-dvh flex flex-col items-center justify-center px-5">
      <div className="glass-card px-8 py-7 flex flex-col items-center gap-4 text-center">
        <div className="w-14 h-14 rounded-[18px] bg-gradient-to-br from-[#10B981] to-[#059669] text-white flex items-center justify-center shadow-lg shadow-emerald-500/25">
          <Wallet className="w-7 h-7" />
        </div>
        <div className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Loader2 className="w-4 h-4 animate-spin text-[#10B981]" />
          <span>{label}</span>
        </div>
      </div>
    </div>
  );
}

function ProtectedRouter() {
  const { user, authLoading, dataLoading, profile, isPinLocked } = useAuth();
  const [unauthView, setUnauthView] = useState<'welcome' | AuthMode>('welcome');

  if (authLoading) {
    return <SplashLoader label="Checking secure session..." />;
  }

  if (!user) {
    if (unauthView === 'welcome') {
      return (
        <WelcomeScreen
          onStartSignUp={() => setUnauthView('signup')}
          onStartSignIn={() => setUnauthView('signin')}
        />
      );
    }
    return (
      <AuthScreen
        initialMode={unauthView}
        onBack={() => setUnauthView('welcome')}
      />
    );
  }

  if (!user.emailVerified) {
    return <VerifyEmailScreen />;
  }

  if (dataLoading) {
    return <SplashLoader label="Syncing your workspace..." />;
  }

  if (!profile || !profile.onboardingCompleted) {
    return <OnboardingScreen />;
  }

  if (isPinLocked) {
    return <PinLockScreen />;
  }

  return (
    <FinanceProvider>
      <SpendWiseShell />
    </FinanceProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <OfflineIndicator />
          <ProtectedRouter />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
