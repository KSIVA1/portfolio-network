const encoder = new TextEncoder();
const dayMs = 86_400_000;

export function fnv1a32(value: string): number {
  let hash = 0x811c9dc5;
  for (const byte of encoder.encode(value)) hash = Math.imul(hash ^ byte, 0x01000193);
  return hash >>> 0;
}

export function isoWeek(time: number): string {
  const thursday = new Date(time);
  thursday.setUTCHours(0, 0, 0, 0);
  const weekday = thursday.getUTCDay() || 7;
  thursday.setUTCDate(thursday.getUTCDate() + 4 - weekday);
  const year = thursday.getUTCFullYear();
  const firstDay = new Date(thursday);
  firstDay.setUTCMonth(0, 1);
  const week = 1 + Math.floor((thursday.getTime() - firstDay.getTime()) / (7 * dayMs));
  return year + '-W' + String(week).padStart(2, '0');
}
