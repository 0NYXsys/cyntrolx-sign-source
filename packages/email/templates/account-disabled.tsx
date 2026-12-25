import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';

import { Body, Container, Head, Html, Preview, Section } from '../components';
import type { TemplateAccountDisabledProps } from '../template-components/template-account-disabled';
import { TemplateAccountDisabled } from '../template-components/template-account-disabled';
import { TemplateFooter } from '../template-components/template-footer';
import { TemplateHeader } from '../template-components/template-header';

export type AccountDisabledEmailTemplateProps = Partial<TemplateAccountDisabledProps>;

export const AccountDisabledEmailTemplate = ({
  assetBaseUrl = 'http://localhost:3002',
  supportEmail = 'support@example.com',
}: AccountDisabledEmailTemplateProps) => {
  const { _ } = useLingui();

  const previewText = msg`Your CyntrolX Sign account has been disabled`;

  return (
    <Html>
      <Head />
      <Body className="mx-auto my-auto bg-canvas px-3 py-8 font-sans">
        <Preview>{_(previewText)}</Preview>

        <Section>
          <TemplateHeader assetBaseUrl={assetBaseUrl} cyntrolx />

          <Container className="mx-auto mb-2 max-w-xl rounded-lg border border-card-border border-solid bg-card px-8 pt-8 pb-6">
            <Section>
              <TemplateAccountDisabled assetBaseUrl={assetBaseUrl} supportEmail={supportEmail} />
            </Section>
          </Container>

          <Container className="mx-auto max-w-xl">
            <TemplateFooter isDocument={false} />
          </Container>
        </Section>
      </Body>
    </Html>
  );
};

export default AccountDisabledEmailTemplate;
