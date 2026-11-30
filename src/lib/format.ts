// Formatting shared by the build and the browser, so both render the same text.
export const TZ = 'America/Lima';

/** "Nov 28, 2026" in Lima time. */
export const fmtDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: TZ });

/** "Nov 28" in Lima time. */
export const fmtShort = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: TZ });

/** "2026-11-28" in Lima time, for datetime attributes that should match the shown day. */
export const isoDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ });

/** Plain text of an HTML string, without inline SVG (diagram labels aren't prose). */
export const textOf = (html: string) =>
  html.replace(/<svg[\s\S]*?<\/svg>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ');

/** Minutes to read, ~220 words a minute. */
export const readingTime = (html: string) =>
  Math.max(1, Math.round(textOf(html).split(/\s+/).filter(Boolean).length / 220));

export const slugify = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 64) || 'section';

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
