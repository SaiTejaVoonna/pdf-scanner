/**
 * File sizes, one rule everywhere: 1 KB = 1,000 bytes and 1 MB = 1,000,000 bytes. That is what phones and Chrome show, and a file
 * that is within a limit counted this way is also within it counted in 1,024s, so a size limit can never be missed on a technicality.
 */
export const KB = 1000;
export const MB = 1_000_000;
export type SizeUnit = 'KB' | 'MB';

/** "812 B", "344.1 KB" or "1.37 MB": always the same unit rules, so two sizes can be compared by eye. */
export function formatBytes(n: number): string {
  const v = Math.max(0, Math.round(n));
  if (v < KB) return `${v} B`;
  if (v < MB) return `${(v / KB).toFixed(1)} KB`;
  return `${(v / MB).toFixed(2)} MB`;
}

/** The exact count, for the places that need no rounding: "344,064 bytes". */
export function formatExact(n: number): string {
  const v = Math.max(0, Math.round(n));
  return `${v.toLocaleString('en-US')} byte${v === 1 ? '' : 's'}`;
}

/** A typed limit in bytes (whole bytes, rounded down so the limit is never exceeded); null when it is not a positive number. */
export function limitBytes(value: number, unit: SizeUnit): number | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.floor(value * (unit === 'MB' ? MB : KB));
}

/** Short label for a limit: "50 KB", "1 MB", "1.5 MB". */
export function limitLabel(bytes: number): string {
  return bytes >= MB ? `${+(bytes / MB).toFixed(2)} MB` : `${+(bytes / KB).toFixed(1)} KB`;
}

/** The size limits offered as one tap (forms usually ask for one of these). */
export const SIZE_LIMITS: { id: string; bytes: number }[] = [
  { id: 'l50', bytes: 50 * KB }, { id: 'l100', bytes: 100 * KB }, { id: 'l200', bytes: 200 * KB }, { id: 'l500', bytes: 500 * KB },
  { id: 'l1m', bytes: 1 * MB }, { id: 'l2m', bytes: 2 * MB },
];
