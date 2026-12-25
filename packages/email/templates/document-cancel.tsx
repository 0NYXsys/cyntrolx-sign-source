import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';

import { Body, Container, Head, Html, Preview, Section } from '../components';
import type { TemplateDocumentCancelProps } from '../template-components/template-document-cancel';
import { TemplateDocumentCancel } from '../template-components/template-document-cancel';
import { TemplateFooter } from '../template-components/template-footer';
import { TemplateHeader } from '../template-components/template-header';

export type DocumentCancelEmailTemplateProps = Partial<TemplateDocumentCancelProps>;

export const DocumentCancelTemplate = ({
  inviterName = 'Lucas Smith',
  inviterEmail = 'lucas@example.com',
  documentName = 'Open Source Pledge.pdf',
  assetBaseUrl = 'http://localhost:3002',
  cancellationReason,
}: DocumentCancelEmailTemplateProps) => {
  const { _ } = useLingui();

  const previewText = msg`${inviterName} has cancelled the document ${documentName}, you don't need to sign it anymore.`;

  return (
    <Html>
      <Head />

      <Body className="mx-auto my-auto bg-canvas px-3 py-8 font-sans">
        <Preview>{_(previewText)}</Preview>

        <Section>
          <TemplateHeader assetBaseUrl={assetBaseUrl} />

          <Container className="mx-auto mb-2 max-w-xl rounded-lg border border-card-border border-solid bg-card px-8 pt-8 pb-6">
            <Section>
              <TemplateDocumentCancel
                inviterName={inviterName}
                inviterEmail={inviterEmail}
                documentName={documentName}
                assetBaseUrl={assetBaseUrl}
                cancellationReason={cancellationReason}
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

export default DocumentCancelTemplate;
