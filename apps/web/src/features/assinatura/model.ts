export function daysLeft(end: Date | null, now = Date.now()) {
  return end ? Math.max(0, Math.ceil((end.getTime() - now) / 86400000)) : 0;
}
