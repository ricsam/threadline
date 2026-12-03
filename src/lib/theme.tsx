import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from "react";

export type ThemePreference = "system" | "light" | "dark";
type Theme = Exclude<ThemePreference, "system">;
// Also used by the pre-paint script in public/theme.js.
const storageKey = "threadline:theme";
const systemQuery = "(prefers-color-scheme: dark)";
const parsePreference = (value: string | null): ThemePreference => value === "light" || value === "dark" ? value : "system";

function readPreference(): ThemePreference {
  try { return parsePreference(localStorage.getItem(storageKey)); }
  catch { return "system"; }
}

const ThemeContext = createContext<{
  preference: ThemePreference;
  theme: Theme;
  setPreference: (preference: ThemePreference) => void;
} | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, updatePreference] = useState(readPreference);
  const [systemDark, setSystemDark] = useState(() => matchMedia(systemQuery).matches);
  const theme = preference === "system" ? (systemDark ? "dark" : "light") : preference;

  useEffect(() => {
    const media = matchMedia(systemQuery);
    const updateSystem = () => setSystemDark(media.matches);
    const syncPreference = (event: StorageEvent) => {
      if (event.key !== storageKey && event.key !== null) return;
      // Ignore similarly named sessionStorage events. Access may be blocked.
      try { if (event.storageArea !== localStorage) return; } catch { return; }
      updatePreference(parsePreference(event.newValue));
    };
    updateSystem();
    media.addEventListener("change", updateSystem);
    window.addEventListener("storage", syncPreference);
    return () => {
      media.removeEventListener("change", updateSystem);
      window.removeEventListener("storage", syncPreference);
    };
  }, []);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  function setPreference(next: ThemePreference) {
    updatePreference(next);
    try { localStorage.setItem(storageKey, next); }
    catch { /* Keep the control usable for this tab when storage is unavailable. */ }
  }

  return <ThemeContext.Provider value={{ preference, theme, setPreference }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used within ThemeProvider");
  return context;
}
