import { DEFAULT_BRAND_COLORS } from '@documenso/lib/constants/theme';
import type { EmailBrandingColors } from '@documenso/lib/utils/email-branding-colors';
import { resolveEmailBrandingColors } from '@documenso/lib/utils/email-branding-colors';
import type { I18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import * as ReactEmail from '@react-email/render';

import { Tailwind } from './components';
import { BrandingProvider, type BrandingSettings } from './providers/branding';
import { CYNTROLX_EMAIL_COLORS } from './template-components/cyntrolx-email';

export type RenderOptions = ReactEmail.Options & {
  branding?: BrandingSettings;
  i18n?: I18n;
};

/**
 * The default email token set: the shadcn theme tokens, sourced as hex from
 * `DEFAULT_BRAND_COLORS` (which mirrors `theme.css`). Emails can't use CSS
 * variables, so these are concrete hex values baked into the Tailwind config.
 *
 * Resolved through the same `resolveEmailBrandingColors` pipeline as tenant
 * colours so the default values live in exactly one place (`DEFAULT_BRAND_COLORS`)
 * and the default + tenant paths can't drift. Used when a tenant has no
 * (entitled) brand colours.
 */
const DEFAULT_EMAIL_BRANDING_COLORS: EmailBrandingColors =
  resolveEmailBrandingColors(DEFAULT_BRAND_COLORS) ?? DEFAULT_BRAND_COLORS;

/**
 * Map the resolved colour set to flat semantic Tailwind tokens. Templates use
 * these directly (`bg-primary`, `text-muted-foreground`, `border-border`, …),
 * mirroring the app's shadcn tokens, instead of bespoke `slate-*`/`documenso-*`
 * scale classes.
 *
 * Always defined: falls back to `DEFAULT_EMAIL_BRANDING_COLORS` when no tenant
 * colours are supplied, so the tokens resolve whether or not custom branding is
 * in play.
 */
const buildEmailColors = (brandingColors?: EmailBrandingColors): Record<string, string> => {
  const c = brandingColors ?? DEFAULT_EMAIL_BRANDING_COLORS;

  return {
    background: c.background,
    foreground: c.foreground,
    muted: c.muted,
    'muted-foreground': c.mutedForeground,
    primary: c.primary,
    'primary-foreground': c.primaryForeground,
    secondary: c.secondary,
    'secondary-foreground': c.secondaryForeground,
    accent: c.accent,
    'accent-foreground': c.accentForeground,
    destructive: c.destructive,
    'destructive-foreground': c.destructiveForeground,
    warning: c.warning,
    border: c.border,
    // The CyntrolX e-mail frame: a white card on #f5f4f8. A tenant with its own colours keeps one
    // background for page and card, as before.
    canvas: brandingColors ? c.background : CYNTROLX_EMAIL_COLORS.canvas,
    card: brandingColors ? c.background : CYNTROLX_EMAIL_COLORS.card,
    'card-border': brandingColors ? c.border : CYNTROLX_EMAIL_COLORS.cardBorder,
  };
};

/**
 * The Tailwind theme of every e-mail, the same for `render` and `renderWithI18N`: the colour tokens,
 * 8px cards and 5px buttons (templates use rounded-lg and rounded-md), Helvetica/Arial (no web font
 * in e-mail) and the type scale of the CyntrolX e-mail design (15px body, 22px headings).
 */
const buildEmailTailwindConfig = (brandingColors?: EmailBrandingColors) => ({
  theme: {
    extend: {
      colors: buildEmailColors(brandingColors),
      borderRadius: {
        lg: '8px',
        md: '5px',
      },
      fontFamily: {
        sans: ['Helvetica', 'Arial', 'sans-serif'],
      },
      fontSize: {
        xs: ['12px', '1.6'],
        sm: ['14px', '1.5'],
        base: ['15px', '1.6'],
        lg: ['22px', '1.3'],
      },
    },
  },
});

export const render = async (element: React.ReactNode, options?: RenderOptions) => {
  const { branding, ...otherOptions } = options ?? {};

  return ReactEmail.render(
    <BrandingProvider branding={branding}>
      <Tailwind config={buildEmailTailwindConfig(branding?.brandingColors)}>{element}</Tailwind>
    </BrandingProvider>,
    otherOptions,
  );
};

export const renderWithI18N = async (element: React.ReactNode, options?: RenderOptions) => {
  const { branding, i18n, ...otherOptions } = options ?? {};

  if (!i18n) {
    throw new Error('i18n is required');
  }

  return ReactEmail.render(
    <I18nProvider i18n={i18n}>
      <BrandingProvider branding={branding}>
        <Tailwind config={buildEmailTailwindConfig(branding?.brandingColors)}>{element}</Tailwind>
      </BrandingProvider>
    </I18nProvider>,
    otherOptions,
  );
};
