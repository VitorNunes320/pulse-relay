export function timeAgo(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** "+1.2s" style offset between two timestamps, used in the attempt timeline. */
export function offsetFrom(startIso: string, iso: string): string {
  const ms = new Date(iso).getTime() - new Date(startIso).getTime();
  if (ms < 1000) return `+${Math.max(0, ms)}ms`;
  const s = ms / 1000;
  return s < 60 ? `+${s.toFixed(1)}s` : `+${Math.round(s / 60)}m`;
}
