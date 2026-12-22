import { createHash } from 'crypto';

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export type Level = 'GREEN' | 'AMBER' | 'RED';

/** Red: something serious in the last hour or a watched server is down. Amber: a few warnings. Green: calm. */
export function overallLevel(x: { high1h: number; sourcesDown: number }): Level {
  if (x.sourcesDown > 0 || x.high1h >= 5) return 'RED';
  if (x.high1h > 0) return 'AMBER';
  return 'GREEN';
}

/** Only urgent events wake phones, so alerts stay meaningful. */
export function shouldPush(severity: string, type: string): boolean {
  if (severity !== 'HIGH') return false;
  return !['ADMIN_BLOCK', 'ADMIN_UNBLOCK', 'SHIELD_PAIRED'].includes(type);
}
