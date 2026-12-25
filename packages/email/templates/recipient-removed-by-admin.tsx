import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';

import { Body, Container, Head, Html, Preview, Section } from '../components';
import { TemplateFooter } from '../template-components/template-footer';
import { TemplateHeader } from '../template-components/template-header';
import {
  TemplateRecipientRemovedByAdmin,
  type TemplateRecipientRemovedByAdminProps,
} from '../template-components/template-recipient-removed-by-admin';

export type RecipientRemovedByAdminEmailTemplateProps = Partial<TemplateRecipientRemovedByAdminProps>;

export const RecipientRemovedByAdminEmailTemplate = ({
  audience = 'recipient',
  documentName = 'Open Source Pledge.pdf',
  recipientName = 'Lucas Smith',
  recipientEmail = 'lucas@example.com',
  assetBaseUrl = 'http://localhost:3002',
}: RecipientRemovedByAdminEmailTemplateProps) => {
  const { _ } = useLingui();

  const previewText =
    audience === 'recipient'
      ? msg`You have been removed from the document "${documentName}" by an administrator.`
      : msg`${recipientName} has been removed from the document "${documentName}" by an administrator.`;

  return (
    <Html>
      <Head />

      <Body className="mx-auto my-auto bg-canvas px-3 py-8 font-sans">
        <Preview>{_(previewText)}</Preview>

        <Section>
          <TemplateHeader assetBaseUrl={assetBaseUrl} />

          <Container className="mx-auto mb-2 max-w-xl rounded-lg border border-card-border border-solid bg-card px-8 pt-8 pb-6">
            <Section>
              <TemplateRecipientRemovedByAdmin
                audience={audience}
                documentName={documentName}
                recipientName={recipientName}
                recipientEmail={recipientEmail}
                assetBaseUrl={assetBaseUrl}
              />
            </Section>
          </Container>

          <Container className="mx-auto max-w-xl">
            <TemplateFooter />
          </Container>
        </Section>
      </Body>
    </Html>
  );
};

export default RecipientRemovedByAdminEmailTemplate;
