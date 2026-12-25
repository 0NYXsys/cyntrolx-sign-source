import { Container, Section } from '../components';
import { TemplateBrandingLogo } from './template-branding-logo';

export type TemplateHeaderProps = {
  /** Kept for the tenant logo component; the CyntrolX logo is an absolute URL. */
  assetBaseUrl?: string;
  /** Always the CyntrolX logo, whatever the tenant branding (platform mails such as account notices). */
  cyntrolx?: boolean;
};

/**
 * The header above the card of every CyntrolX Sign e-mail: the CyntrolX logo with "Sign" beside it,
 * or the tenant's logo when custom branding is enabled.
 */
export const TemplateHeader = ({ assetBaseUrl, cyntrolx }: TemplateHeaderProps) => (
  <Container className="mx-auto max-w-xl">
    <Section className="px-1 pb-[18px]">
      <TemplateBrandingLogo assetBaseUrl={assetBaseUrl ?? ''} className="h-8" cyntrolx={cyntrolx} />
    </Section>
  </Container>
);

export default TemplateHeader;
