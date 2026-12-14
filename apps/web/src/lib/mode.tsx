'use client';

import { createContext, useContext, useEffect, useMemo, useState } from 'react';

export type Mode = 'DEMO' | 'REAL';

const ModeCtx = createContext<{ mode: Mode; setMode: (m: Mode) => void }>({ mode: 'DEMO', setMode: () => {} });

export function ModeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<Mode>('DEMO');

  useEffect(() => {
    const saved = window.localStorage.getItem('vela.mode');
    if (saved === 'REAL' || saved === 'DEMO') setModeState(saved);
  }, []);

  const setMode = (m: Mode) => {
    setModeState(m);
    window.localStorage.setItem('vela.mode', m);
  };

  const value = useMemo(() => ({ mode, setMode }), [mode]);
  return <ModeCtx.Provider value={value}>{children}</ModeCtx.Provider>;
}

export const useMode = () => useContext(ModeCtx);
