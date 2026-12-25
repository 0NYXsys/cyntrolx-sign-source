import { NEXT_PUBLIC_WEBAPP_URL } from '@documenso/lib/constants/app';
import { env } from '@documenso/lib/utils/env';
import { Trans } from '@lingui/react/macro';
import { Fragment } from 'react';

import { Link, Section, Text } from '../components';
import { useBranding } from '../providers/branding';
import { getSafeBrandingUrl } from '../utils/branding-url';
import { CYNTROLX_EMAIL_COLORS, CYNTROLX_EMAIL_FOOTER_LINKS } from './cyntrolx-email';

// Postal address of the operator, shown under every e-mail when set. Never invented.
const EMAIL_FOOTER_ADDRESS = env('NEXT_PRIVATE_EMAIL_FOOTER_ADDRESS');

export type TemplateFooterProps = {
  isDocument?: boolean;
  reportUrl?: string;
};

const FOOTER_TEXT = 'mt-0 mb-[10px] text-muted-foreground text-xs leading-[1.6]';
const FOOTER_LAST = 'mt-0 mb-0 text-muted-foreground text-xs leading-[1.6]';

/**
 * The footer under the card of every CyntrolX Sign e-mail, in the CyntrolX e-mail design: the report
 * line when there is one, why the recipient got the e-mail, and (CyntrolX branding) the Trust center,
 * Status, Privacy and Terms links and the company line; a tenant with custom branding keeps its own
 * company details and website instead.
 */
export const TemplateFooter = ({ isDocument = true, reportUrl }: TemplateFooterProps) => {
  const branding = useBranding();

  const safeBrandingUrl = branding.brandingEnabled ? getSafeBrandingUrl(branding.brandingUrl) : null;

  return (
    <Section className="px-[6px] pt-[18px]">
      {reportUrl && (
        <Text className={FOOTER_TEXT}>
          <Trans>
            Did not expect this email?{' '}
            <Link className="text-primary underline" href={reportUrl}>
              Click here to report the sender
            </Link>
            . Never sign a document you don't recognize or weren't expecting.
          </Trans>
        </Text>
      )}

      {isDocument && !branding.brandingHidePoweredBy && (
        <Text className={FOOTER_TEXT}>
          <Trans>
            This document was sent using{' '}
            <Link className="text-primary underline" href={NEXT_PUBLIC_WEBAPP_URL()}>
              CyntrolX Sign
            </Link>
            .
          </Trans>
        </Text>
      )}

      <Text className={FOOTER_TEXT}>
        {isDocument ? (
          <Trans>You received this because this address is a sender or recipient of this document.</Trans>
        ) : (
          <Trans>You received this because this address is used on CyntrolX Sign.</Trans>
        )}
      </Text>

      {branding.brandingEnabled && branding.brandingCompanyDetails && (
        <Text className={FOOTER_TEXT}>
          {branding.brandingCompanyDetails.split('\n').map((line, idx) => {
            return (
              <Fragment key={idx}>
                {idx > 0 && <br />}
                {line}
              </Fragment>
            );
          })}
        </Text>
      )}

      {branding.brandingEnabled && safeBrandingUrl && (
        <Text className={FOOTER_TEXT}>
          <Link href={safeBrandingUrl} target="_blank">
            {safeBrandingUrl}
          </Link>
        </Text>
      )}

      {!branding.brandingEnabled && (
        <>
          <Text className={FOOTER_TEXT}>
            {CYNTROLX_EMAIL_FOOTER_LINKS.map(([label, href], idx) => (
              <Fragment key={href}>
                {idx > 0 && '  ·  '}
                <Link href={href} style={{ color: CYNTROLX_EMAIL_COLORS.link, textDecoration: 'underline' }}>
                  {label}
                </Link>
              </Fragment>
            ))}
          </Text>

          <Text className={FOOTER_LAST}>
            © {new Date().getUTCFullYear()} CyntrolX. All rights reserved.
            {EMAIL_FOOTER_ADDRESS && (
              <>
                <br />
                {EMAIL_FOOTER_ADDRESS}
              </>
            )}
          </Text>
        </>
      )}
    </Section>
  );
};

export default TemplateFooter;
