/**
 * lib/html.ts — HTML escaping utilities.
 *
 * escapeHtml transforms dangerous characters into their HTML entity
 * equivalents so user-controlled data can be safely interpolated into
 * server-rendered HTML pages without risk of Stored XSS.
 */

/**
 * Escape a string for safe insertion into HTML text content.
 *
 * Replaces: & < > " '
 * Returns empty string for null/undefined input.
 */
export function escapeHtml(unsafe: string | null | undefined): string {
  if (unsafe == null) return '';
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
