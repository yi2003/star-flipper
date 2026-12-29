// Small numbers kept between visits. Storage can be blocked, in which case nothing is remembered.
const PREFIX = 'star-flipper-87:';

export function load(key: string, fallback: number): number {
  try {
    const stored = localStorage.getItem(PREFIX + key);
    const value = stored === null ? NaN : Number(stored);
    return Number.isFinite(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

export function save(key: string, value: number): void {
  try {
    localStorage.setItem(PREFIX + key, String(value));
  } catch {
    // Not remembered this time.
  }
}
