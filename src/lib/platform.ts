import { isTauri } from '@tauri-apps/api/core';
import { platform } from '@tauri-apps/plugin-os';

export type AppPlatform = 'macos' | 'windows' | 'linux' | 'other';

let cached: AppPlatform | null = null;

export function getPlatform(): AppPlatform {
  if (cached) return cached;
  if (isTauri()) {
    try {
      cached = platform() as AppPlatform;
      return cached;
    } catch {
      // Fall through to user-agent sniffing (for example in the browser dev server).
    }
  }
  const ua = navigator.userAgent.toLowerCase();
  cached = ua.includes('mac')
    ? 'macos'
    : ua.includes('win')
      ? 'windows'
      : ua.includes('linux')
        ? 'linux'
        : 'other';
  return cached;
}

export function platformLabel() {
  const platform = getPlatform();
  return platform === 'macos'
    ? 'macOS'
    : platform === 'windows'
      ? 'Windows'
      : platform === 'linux'
        ? 'Linux'
        : 'Desktop';
}
