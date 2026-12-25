/**
 * CyntrolX Sign: the parts of the CyntrolX e-mail design shared by every CyntrolX product
 * (source of the design: cyntrolx-new-beta shared/lib/mail/engine.ts). A white card on #f5f4f8,
 * the CyntrolX logo PNG above it, Helvetica/Arial, the violet button with 5px corners, and a
 * footer with the reason line, the Trust center, Status, Privacy and Terms links and the company
 * line. No tracking pixel and no web font: the logo is the only image from outside this app.
 */

/** The logo every CyntrolX e-mail carries, served by the platform Worker with a year of immutable cache. */
export const CYNTROLX_EMAIL_LOGO = {
  src: 'https://platform.cyntrolx.com/media/email/cyntrolx-logo-light-v1-2x.png',
  width: 140,
  height: 30,
  alt: 'CyntrolX',
} as const;

export const CYNTROLX_EMAIL_FONT = 'Helvetica, Arial, sans-serif';

/** Light palette of the design; the Sign tokens (`DEFAULT_BRAND_COLORS`) already match the rest. */
export const CYNTROLX_EMAIL_COLORS = {
  canvas: '#f5f4f8',
  card: '#ffffff',
  cardBorder: '#e8e4ed',
  ink: '#191724',
  muted: '#6f6880',
  link: '#6937a6',
} as const;

export const CYNTROLX_EMAIL_FOOTER_LINKS: ReadonlyArray<readonly [label: string, href: string]> = [
  ['Trust center', 'https://trust.cyntrolx.com'],
  ['Status', 'https://status.cyntrolx.com'],
  ['Privacy', 'https://cyntrolx.com/privacy'],
  ['Terms', 'https://cyntrolx.com/terms'],
];

/** The alt text reads CYNTROLX in the logo's place when a mail client blocks images. */
export const CYNTROLX_EMAIL_LOGO_STYLE = {
  display: 'block',
  border: 0,
  outline: 'none',
  textDecoration: 'none',
  fontFamily: CYNTROLX_EMAIL_FONT,
  fontSize: '18px',
  lineHeight: '30px',
  fontWeight: 700,
  letterSpacing: '2px',
  textTransform: 'uppercase',
  color: CYNTROLX_EMAIL_COLORS.ink,
} as const;
