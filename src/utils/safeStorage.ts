/**
 * Crash-safe localStorage wrapper.
 * Safely absorbs SecurityError, QuotaExceededError, or missing storage in
 * private browsing modes, blocked third-party cookies, and sandboxed iframes.
 */
export function getItem(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function setItem(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.setItem(key, value);
  } catch {
    // Ignore storage quota/security errors safely
  }
}

export function removeItem(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.removeItem(key);
  } catch {
    // Ignore storage errors safely
  }
}

export function getStoredThemeMode(): 'light' | 'dark' | 'system' {
  const stored = getItem('briefready_theme');
  return stored === 'dark' || stored === 'light' || stored === 'system' ? stored : 'light';
}

export function getStoredUiLanguage(): 'en' | 'hi' | 'ar' {
  const stored = getItem('briefready_lang');
  return stored === 'en' || stored === 'hi' || stored === 'ar' ? stored : 'en';
}

export function isIntroSkipped(storageKey: string): boolean {
  return getItem(storageKey) === '1';
}
