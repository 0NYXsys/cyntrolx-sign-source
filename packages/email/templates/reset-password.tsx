import { SUPPORT_EMAIL } from '@documenso/lib/constants/app';
import type { TPasswordChangeSource } from '@documenso/lib/jobs/definitions/emails/send-password-reset-success-email';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { Trans } from '@lingui/react/macro';

import { Body, Container, Head, Html, Link, Preview, Section, Text } from '../components';
import { TemplateFooter } from '../template-components/template-footer';
import { TemplateHeader } from '../template-components/template-header';
import type { TemplateResetPasswordProps } from '../template-components/template-reset-password';
import { TemplateResetPassword } from '../template-components/template-reset-password';

export type ResetPasswordTemplateProps = Partial<TemplateResetPasswordProps> & {
  source?: TPasswordChangeSource;
};

export const ResetPasswordTemplate = ({
  userName = 'Lucas Smith',
  userEmail = 'lucas@example.com',
  assetBaseUrl = 'http://localhost:3002',
  source = 'RESET',
}: ResetPasswordTemplateProps) => {
  const { _ } = useLingui();

  const previewText = source === 'RESET' ? msg`Password Reset Successful` : msg`Your password was changed`;

  return (
    <Html>
      <Head />

      <Body className="mx-auto my-auto bg-canvas px-3 py-8 font-sans">
        <Preview>{_(previewText)}</Preview>

        <Section>
          <TemplateHeader assetBaseUrl={assetBaseUrl} />

          <Container className="mx-auto mb-2 max-w-xl rounded-lg border border-card-border border-solid bg-card px-8 pt-8 pb-6">
            <Section>
              <TemplateResetPassword userName={userName} userEmail={userEmail} assetBaseUrl={assetBaseUrl} />
            </Section>

            <Section className="mt-6 border-0 border-card-border border-t border-solid">
              <Text className="my-4 font-semibold text-base">
                <Trans>
                  Hi, {userName}{' '}
                  <Link className="font-normal text-muted-foreground" href={`mailto:${userEmail}`}>
                    ({userEmail})
                  </Link>
                </Trans>
              </Text>

              {source === 'RESET' ? (
                <>
                  <Text className="mt-2 text-base text-muted-foreground">
                    <Trans>We've changed your password as you asked. You can now sign in with your new password.</Trans>
                  </Text>
                  <Text className="mt-2 text-base text-muted-foreground">
                    <Trans>
                      Didn't request a password change? We are here to help you secure your account, just{' '}
                      <Link className="font-normal text-primary" href={`mailto:${SUPPORT_EMAIL}`}>
                        contact us
                      </Link>
                      .
                    </Trans>
                  </Text>
                </>
              ) : (
                <>
                  <Text className="mt-2 text-base text-muted-foreground">
                    <Trans>Your password was just changed from your account security settings.</Trans>
                  </Text>
                  <Text className="mt-2 text-base text-muted-foreground">
                    <Trans>
                      If this was you, no action is needed. If it wasn't, reset your password immediately and{' '}
                      <Link className="font-normal text-primary" href={`mailto:${SUPPORT_EMAIL}`}>
                        contact us
                      </Link>
                      .
                    </Trans>
                  </Text>
                </>
              )}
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

export default ResetPasswordTemplate;
