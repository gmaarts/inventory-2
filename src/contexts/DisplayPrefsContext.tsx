import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type ScreenLayoutMode = 'desktop_landscape' | 'auto';

export interface DisplayPreferences {
  layoutMode: ScreenLayoutMode;
  showShortcuts: boolean;
}

const STORAGE_KEY = 'gmaarts.displayPrefs.v1';

export const DEFAULT_DISPLAY_PREFS: DisplayPreferences = {
  layoutMode: 'desktop_landscape',
  showShortcuts: true,
};

export function loadDisplayPrefs(): DisplayPreferences {
  if (typeof window === 'undefined') return DEFAULT_DISPLAY_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_DISPLAY_PREFS;
    const parsed = JSON.parse(raw) as Partial<DisplayPreferences>;
    return {
      layoutMode: parsed.layoutMode === 'auto' ? 'auto' : 'desktop_landscape',
      showShortcuts: typeof parsed.showShortcuts === 'boolean' ? parsed.showShortcuts : true,
    };
  } catch {
    return DEFAULT_DISPLAY_PREFS;
  }
}

export function saveDisplayPrefs(prefs: DisplayPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

interface DisplayPrefsContextValue {
  prefs: DisplayPreferences;
  isDesktopView: boolean;
  updatePrefs: (patch: Partial<DisplayPreferences>) => void;
}

const DisplayPrefsContext = createContext<DisplayPrefsContextValue>({
  prefs: DEFAULT_DISPLAY_PREFS,
  isDesktopView: true,
  updatePrefs: () => undefined,
});

export function DisplayPrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<DisplayPreferences>(() => loadDisplayPrefs());

  const updatePrefs = useCallback((patch: Partial<DisplayPreferences>) => {
    setPrefs((prev) => {
      const next: DisplayPreferences = {
        layoutMode: patch.layoutMode === 'auto' ? 'auto' : patch.layoutMode === 'desktop_landscape' ? 'desktop_landscape' : prev.layoutMode,
        showShortcuts: typeof patch.showShortcuts === 'boolean' ? patch.showShortcuts : prev.showShortcuts,
      };
      saveDisplayPrefs(next);
      return next;
    });
  }, []);

  const value = useMemo<DisplayPrefsContextValue>(
    () => ({
      prefs,
      isDesktopView: prefs.layoutMode === 'desktop_landscape',
      updatePrefs,
    }),
    [prefs, updatePrefs],
  );

  return <DisplayPrefsContext.Provider value={value}>{children}</DisplayPrefsContext.Provider>;
}

export function useDisplayPrefs(): DisplayPrefsContextValue {
  return useContext(DisplayPrefsContext);
}
