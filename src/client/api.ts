import type { DayStats, LockResult, Puzzle, Cell } from '../shared/types.ts';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(
      body?.error || 'The trail service is unavailable. Please try again.'
    );
  }
  return response.json() as Promise<T>;
}

export const getToday = () => request<Puzzle>('/api/today');
export const getStats = (date: string) =>
  request<DayStats>(`/api/stats?date=${encodeURIComponent(date)}`);
export const lockTrail = (date: string, path: readonly Cell[]) =>
  request<LockResult>('/api/lock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date, path }),
  });
