import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { FC, ReactNode } from 'react';
export type MiraTheme = 'light' | 'dark';
export type ThemePreference = MiraTheme | 'system';
interface ThemeContextValue { theme: MiraTheme; preference: ThemePreference; setPreference: (value: ThemePreference) => void; toggleTheme: () => void }
const ThemeContext = createContext<ThemeContextValue | null>(null);
const initial = (): ThemePreference => { try { const v = localStorage.getItem('mira.theme'); if (v === 'light' || v === 'dark' || v === 'system') return v; } catch {} return 'system'; };
export const MiraThemeProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const [preference, setPreference] = useState<ThemePreference>(initial);
  const [system, setSystem] = useState<MiraTheme>(() => matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const theme = preference === 'system' ? system : preference;
  useEffect(() => { const media = matchMedia('(prefers-color-scheme: dark)'); const change = () => setSystem(media.matches ? 'dark' : 'light'); media.addEventListener('change', change); return () => media.removeEventListener('change', change); }, []);
  useEffect(() => { document.documentElement.dataset.theme = theme; document.documentElement.style.colorScheme = theme; try { localStorage.setItem('mira.theme', preference); } catch {} }, [theme, preference]);
  const toggleTheme = useCallback(() => setPreference(theme === 'dark' ? 'light' : 'dark'), [theme]);
  const value = useMemo(() => ({ theme, preference, setPreference, toggleTheme }), [theme, preference, toggleTheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};
export const useMiraTheme = () => { const value = useContext(ThemeContext); if (!value) throw new Error('MiraThemeProvider required'); return value; };
