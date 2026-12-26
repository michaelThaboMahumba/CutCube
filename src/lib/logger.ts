import { isTauri } from '@tauri-apps/api/core';
import {
  debug as logDebug,
  error as logError,
  info as logInfo,
  warn as logWarn,
} from '@tauri-apps/plugin-log';

export type LogLevel = 'error' | 'warn' | 'info' | 'debug';

const order: Record<LogLevel, number> = { error: 0, warn: 1, info: 2, debug: 3 };
let minLevel: LogLevel = import.meta.env.DEV ? 'debug' : 'info';

export function setLogLevel(level: LogLevel) {
  minLevel = level;
}

type Context = Record<string, unknown>;

function format(message: string, context?: Context) {
  if (!context || Object.keys(context).length === 0) return message;
  try {
    return `${message} ${JSON.stringify(context)}`;
  } catch (error) {
    console.warn('[warn] Could not serialize log context', error);
    return message;
  }
}

function write(level: LogLevel, message: string, context?: Context) {
  if (order[level] > order[minLevel]) return;
  const line = format(message, context);

  const consoleFn = level === 'debug' ? console.debug : console[level];
  consoleFn(`[${level}]`, line);

  if (!isTauri()) return;
  const fn =
    level === 'error'
      ? logError
      : level === 'warn'
        ? logWarn
        : level === 'debug'
          ? logDebug
          : logInfo;
  void fn(line).catch((error: unknown) => {
    console.warn('[warn] Could not write to the app log', error);
  });
}

export const logger = {
  error: (message: string, context?: Context) => write('error', message, context),
  warn: (message: string, context?: Context) => write('warn', message, context),
  info: (message: string, context?: Context) => write('info', message, context),
  debug: (message: string, context?: Context) => write('debug', message, context),
};
