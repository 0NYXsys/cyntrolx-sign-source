import { Column, Img, Link, Row } from '../components';
import { useBranding } from '../providers/branding';
import { getSafeBrandingUrl } from '../utils/branding-url';
import {
  CYNTROLX_EMAIL_COLORS,
  CYNTROLX_EMAIL_FONT,
  CYNTROLX_EMAIL_LOGO,
  CYNTROLX_EMAIL_LOGO_STYLE,
} from './cyntrolx-email';

export type TemplateBrandingLogoProps = {
  assetBaseUrl: string;
  className?: string;
  /** Always the CyntrolX logo, whatever the tenant branding (platform mails such as account notices). */
  cyntrolx?: boolean;
};

/**
 * The CyntrolX logo PNG (fixed 140 x 30, alt "CyntrolX") with "Sign" beside it, linking to cyntrolx.com.
 */
export const CyntrolxEmailLogo = () => (
  <Row>
    <Column style={{ width: `${CYNTROLX_EMAIL_LOGO.width}px`, verticalAlign: 'middle' }}>
      <Link href="https://cyntrolx.com" style={{ textDecoration: 'none', color: CYNTROLX_EMAIL_COLORS.ink }}>
        <Img
          src={CYNTROLX_EMAIL_LOGO.src}
          width={CYNTROLX_EMAIL_LOGO.width}
          height={CYNTROLX_EMAIL_LOGO.height}
          alt={CYNTROLX_EMAIL_LOGO.alt}
          style={CYNTROLX_EMAIL_LOGO_STYLE}
        />
      </Link>
    </Column>
    <Column
      style={{
        verticalAlign: 'middle',
        paddingLeft: '10px',
        fontFamily: CYNTROLX_EMAIL_FONT,
        fontSize: '15px',
        lineHeight: '30px',
        color: CYNTROLX_EMAIL_COLORS.muted,
      }}
    >
      Sign
    </Column>
  </Row>
);

/**
 * Renders the email logo.
 *
 * - When custom branding is enabled with a logo, the branding logo is shown.
 *   If a safe (http/https) Brand Website is configured, the logo links to it.
 * - Otherwise the CyntrolX logo is shown (the hosted PNG every CyntrolX e-mail carries).
 */
export const TemplateBrandingLogo = ({
  assetBaseUrl: _assetBaseUrl,
  className = 'h-6',
  cyntrolx = false,
}: TemplateBrandingLogoProps) => {
  const branding = useBranding();

  const hasCustomBrandingLogo = !cyntrolx && branding.brandingEnabled && Boolean(branding.brandingLogo);

  if (!hasCustomBrandingLogo) {
    return <CyntrolxEmailLogo />;
  }

  const brandingLogo = <Img src={branding.brandingLogo} alt="Branding Logo" className={className} />;

  const safeBrandingUrl = getSafeBrandingUrl(branding.brandingUrl);

  if (!safeBrandingUrl) {
    return brandingLogo;
  }

  return (
    <Link href={safeBrandingUrl} target="_blank">
      {brandingLogo}
    </Link>
  );
};

export default TemplateBrandingLogo;
