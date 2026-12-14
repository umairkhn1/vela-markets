type Level = 'info' | 'warn' | 'error' | 'debug';
const enabled = process.env.NODE_ENV !== 'test';

function emit(level: Level, msg: string, meta?: Record<string, unknown>) {
  if (!enabled) return;
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...(meta ?? {}) });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export const log = {
  info: (m: string, meta?: Record<string, unknown>) => emit('info', m, meta),
  warn: (m: string, meta?: Record<string, unknown>) => emit('warn', m, meta),
  error: (m: string, meta?: Record<string, unknown>) => emit('error', m, meta),
  debug: (m: string, meta?: Record<string, unknown>) => emit('debug', m, meta),
};
