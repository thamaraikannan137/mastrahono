/**
 * HTTP utility functions
 * Helper functions for URL formatting and content processing
 */

/**
 * Format a URL template by replacing placeholders with values
 * 
 * @example
 * formatUrl('rest/api/space/{spaceKey}', { spaceKey: 'DEMO' })
 * // Returns: 'rest/api/space/DEMO'
 */
export function formatUrl(template: string, params: Record<string, any>): string {
  return template.replace(/{(\w+)}/g, (match, key) => {
    return params[key] !== undefined ? String(params[key]) : match;
  });
}

/**
 * Simple HTML to text conversion
 * Strips HTML tags and normalizes whitespace
 * 
 * For production use, consider using a library like jsdom or cheerio
 */
export function htmlToText(html: string): string {
  if (!html) return '';
  
  // Remove HTML tags
  let text = html.replace(/<[^>]*>/g, ' ');
  
  // Decode common HTML entities
  text = text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
  
  // Normalize whitespace
  text = text.replace(/\s+/g, ' ').trim();
  
  return text;
}

/**
 * Parse Retry-After header value
 * Can be either a number (seconds) or a date string
 */
export function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  
  // Try parsing as number (seconds)
  const seconds = parseInt(value, 10);
  if (!isNaN(seconds)) {
    return seconds;
  }
  
  // Try parsing as HTTP date
  const date = new Date(value);
  if (!isNaN(date.getTime())) {
    const now = Date.now();
    const delayMs = date.getTime() - now;
    return Math.max(0, Math.ceil(delayMs / 1000));
  }
  
  return null;
}

/**
 * Build URL by joining base and path, handling slashes
 */
export function joinUrl(base: string, path: string): string {
  const baseWithoutTrailing = base.replace(/\/$/, '');
  const pathWithoutLeading = path.replace(/^\//, '');
  return `${baseWithoutTrailing}/${pathWithoutLeading}`;
}
