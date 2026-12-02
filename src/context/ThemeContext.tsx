import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { triggerHaptic, type HapticStyle } from '../utils/haptics';
import type { ThemeMode } from '../schemas/phase1';

const THEME_STORAGE_KEY = 'spendwise_theme_v1';
const HAPTICS_STORAGE_KEY = 'spendwise_haptics_v1';

interface ThemeContextValue {
  theme: ThemeMode;
  resolvedTheme: 'light' | 'dark';
  hapticsEnabled: boolean;
  setTheme: (mode: ThemeMode) => void;
  toggleDayNight: () => void;
  setHapticsEnabled: (enabled: boolean) => void;
  haptic: (style?: HapticStyle) => void;
  resetLocalPreferences: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function getSystemTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function readStoredTheme(): ThemeMode {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    if (val === 'light' || val === 'dark' || val === 'system') return val;
  } catch {
    // ignore storage errors
  }
  return 'system';
}

function readStoredHaptics(): boolean {
  try {
    const val = localStorage.getItem(HAPTICS_STORAGE_KEY);
    if (val === 'false') return false;
  } catch {
    // ignore storage errors
  }
  return true;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(readStoredTheme);
  const [systemTheme, setSystemTheme] = useState<'light' | 'dark'>(getSystemTheme);
  const [hapticsEnabled, setHapticsEnabledState] = useState<boolean>(readStoredHaptics);

  const resolvedTheme: 'light' | 'dark' = theme === 'system' ? systemTheme : theme;

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemTheme(e.matches ? 'dark' : 'light');
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (resolvedTheme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', resolvedTheme === 'dark' ? '#090C0B' : '#10B981');
    }
  }, [resolvedTheme]);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // ignore
    }
  }, []);

  const toggleDayNight = useCallback(() => {
    const next: ThemeMode = resolvedTheme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    triggerHaptic('selection', hapticsEnabled);
  }, [resolvedTheme, setTheme, hapticsEnabled]);

  const setHapticsEnabled = useCallback((enabled: boolean) => {
    setHapticsEnabledState(enabled);
    try {
      localStorage.setItem(HAPTICS_STORAGE_KEY, String(enabled));
    } catch {
      // ignore
    }
    if (enabled) {
      triggerHaptic('success', true);
    }
  }, []);

  const haptic = useCallback(
    (style: HapticStyle = 'light') => {
      triggerHaptic(style, hapticsEnabled);
    },
    [hapticsEnabled],
  );

  const resetLocalPreferences = useCallback(() => {
    setThemeState('system');
    setHapticsEnabledState(true);
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        resolvedTheme,
        hapticsEnabled,
        setTheme,
        toggleDayNight,
        setHapticsEnabled,
        haptic,
        resetLocalPreferences,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
