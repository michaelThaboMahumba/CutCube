export function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

export function baseName(path: string) {
  return path.split(/[\\/]/).pop() ?? path;
}

function pad(value: number) {
  return String(Math.floor(value)).padStart(2, '0');
}

/** Formats seconds as `m:ss` or `h:mm:ss`. */
export function formatTimecode(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${minutes}:${pad(secs)}`;
}

/** Formats seconds as a short human duration, e.g. `22 seconds` or `1:48`. */
export function formatDuration(seconds: number) {
  if (seconds < 60) return `${Math.round(seconds)} seconds`;
  return formatTimecode(seconds);
}

/** Formats seconds with one decimal, e.g. `12:40.0`. */
export function formatPrecise(seconds: number) {
  const tenth = Math.floor((Math.max(0, seconds) % 1) * 10);
  return `${formatTimecode(seconds)}.${tenth}`;
}
