import type { TCssVarsSchema } from '../types/css-vars';

/**
 * !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
 *
 * KEEP THIS FILE IN SYNC WITH `packages/ui/styles/theme.css`.
 *
 * These are the light-mode default values for the CSS custom properties
 * defined under `:root` in the theme stylesheet, exposed here as hex strings
 * so they can be used as defaults for colour-picker UI components and other
 * places that don't render through CSS variables.
 *
 * If you change a value in `theme.css`, update it here too. There is NO
 * automated check linking the two files; they have drifted historically
 * and will drift again unless you update both.
 *
 * Computed via `colord({ h, s, l }).toHex()` — see the inline HSL comments
 * for the source-of-truth values from `theme.css`.
 *
 * !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
 */
export const DEFAULT_BRAND_COLORS = {
  // CyntrolX Sign light tokens, mirrored from `packages/ui/styles/cyntrolx-theme.css`.
  background: '#ffffff',
  foreground: '#191724',
  muted: '#f5f4f8',
  mutedForeground: '#696575',
  popover: '#ffffff',
  popoverForeground: '#191724',
  card: '#ffffff',
  cardBorder: '#e8e4ed',
  cardForeground: '#191724',
  fieldCard: '#f0e9fc',
  fieldCardBorder: '#9164e5',
  fieldCardForeground: '#191724',
  widget: '#f5f4f8',
  widgetForeground: '#eeebf3',
  border: '#e4e1e9',
  input: '#e4e1e9',
  primary: '#713dff',
  primaryForeground: '#ffffff',
  secondary: '#f5f4f8',
  secondaryForeground: '#191724',
  accent: '#f0e9fc',
  accentForeground: '#191724',
  destructive: '#b73441',
  destructiveForeground: '#ffffff',
  ring: '#713dff',
  warning: '#d9a93a',
  envelopeEditorBackground: '#faf9fc',
  // `cardBorderTint` is intentionally excluded from the colour-picker UI:
  // unlike the rest of these tokens it is consumed via `rgb(var(--token))`
  // (not `hsl(...)`) and stored as raw RGB triplets in `theme.css`. It does
  // not flow through `toNativeCssVars` and is not user-customisable from the
  // branding form. `radius` is a length, not a colour, so it lives in
  // `DEFAULT_BRAND_RADIUS` below.
} as const satisfies Record<keyof Omit<TCssVarsSchema, 'radius' | 'cardBorderTint'>, string>;

export const DEFAULT_BRAND_RADIUS = '7px';
