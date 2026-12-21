'use client';

export function getStoredToken(): string {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem('twiggy_token') || '';
}

export function setStoredToken(token: string) {
  if (typeof window === 'undefined') return;
  if (token) localStorage.setItem('twiggy_token', token);
  else localStorage.removeItem('twiggy_token');
}

export async function apiFetch<T = unknown>(path: string, opts: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((opts.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { message?: string; error?: string }).message || 'Request failed');
  }
  return data as T;
}
