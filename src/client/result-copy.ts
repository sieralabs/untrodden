import type { LockResult } from '../shared/types.ts';
import { formatDuration } from '../shared/time.ts';

export function resultSummary(
  result: Pick<
    LockResult,
    'date' | 'rarityScore' | 'streak' | 'elapsedMs' | 'hinted'
  >,
  postId?: string
) {
  const lines = [
    `UNTRODDEN — ${result.date}`,
    `Rarity score: ${Math.round(result.rarityScore)}/100`,
    `Streak: ${result.streak} ${result.streak === 1 ? 'day' : 'days'}`,
  ];
  if (result.elapsedMs !== undefined)
    lines.push(`Time: ${formatDuration(result.elapsedMs)}`);
  if (result.hinted) lines.push('Hint used');
  if (postId && /^t3_[a-z0-9]+$/i.test(postId))
    lines.push(`https://www.reddit.com/comments/${postId.slice(3)}`);
  return lines.join('\n');
}

export async function copyResult(text: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Embedded browsers can deny the Clipboard API.
  }

  const focused = document.activeElement;
  const field = document.createElement('textarea');
  field.value = text;
  field.readOnly = true;
  field.className = 'sr-only';
  document.body.append(field);
  try {
    field.focus({ preventScroll: true });
    field.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  }
}
