import { authClient } from '@documenso/auth/client';
import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import {
  ABOUT_SIGNATURES_PATH,
  formatPath,
  NEXT_PUBLIC_IMPRINT_URL,
  NEXT_PUBLIC_PRIVACY_POLICY_URL,
  NEXT_PUBLIC_SOURCE_URL,
  NEXT_PUBLIC_TERMS_OF_SERVICE_URL,
  NEXT_PUBLIC_WEBAPP_URL,
  OPEN_SOURCE_NOTICES_PATH,
} from '@documenso/lib/constants/app';
import {
  IS_GOOGLE_SSO_ENABLED,
  IS_MICROSOFT_SSO_ENABLED,
  IS_OIDC_AUTO_REDIRECT_DISABLED,
  IS_OIDC_SSO_ENABLED,
  isSigninEnabledForProvider,
  isSignupEnabledForProvider,
  OIDC_PROVIDER_LABEL,
} from '@documenso/lib/constants/auth';
import { isValidReturnTo, normalizeReturnTo } from '@documenso/lib/utils/is-valid-return-to';
import { Alert, AlertDescription } from '@documenso/ui/primitives/alert';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { Trans } from '@lingui/react/macro';
import { ArrowLeftIcon, Loader2Icon, LockIcon } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { Link, redirect, useSearchParams } from 'react-router';

import { SignInForm } from '~/components/forms/signin';
import { SIGNUP_ERROR_MESSAGES } from '~/components/forms/signup';
import { BrandingLogo } from '~/components/general/branding-logo';
import { UnauthenticatedFrame } from '~/components/general/unauthenticated-frame';
import { appMetaTags } from '~/utils/meta';

import type { Route } from './+types/signin';

// Draws its own page; see the layout of this route group.
export const handle = { standaloneAuthPage: true };

/**
 * The redirect screen stays up at least this long (owner decision 2026-11-15): the
 * provider URL is fetched at once, the browser goes there when both the URL is ready
 * and this much time has passed since the screen was mounted.
 */
const OIDC_REDIRECT_MIN_MS = 4000;

const FOCUS_RING =
  'rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b2fc4] dark:focus-visible:ring-[#b59cf0]';

export function meta() {
  return appMetaTags(msg`Sign In`);
}

export async function loader({ request }: Route.LoaderArgs) {
  const { session } = await getOptionalSession(request);

  // Embed sessions are rejected by the authenticated tree, so treat them as signed out here.
  const isAuthenticated = session !== null && !session.isEmbed;

  // SSR env variables.
  const isEmailPasswordSigninEnabled = isSigninEnabledForProvider('email');
  const isGoogleSSOEnabled = IS_GOOGLE_SSO_ENABLED && isSigninEnabledForProvider('google');
  const isMicrosoftSSOEnabled = IS_MICROSOFT_SSO_ENABLED && isSigninEnabledForProvider('microsoft');
  const isOIDCSSOEnabled = IS_OIDC_SSO_ENABLED && isSigninEnabledForProvider('oidc');
  const isPasskeySigninEnabled = isSigninEnabledForProvider('passkey');

  // Automatically redirect to OIDC when it is the only enabled signin transport,
  // unless the redirect has been explicitly disabled via env.
  const isOIDCOnlyTransport =
    isOIDCSSOEnabled && !isEmailPasswordSigninEnabled && !isGoogleSSOEnabled && !isMicrosoftSSOEnabled;

  const shouldAutoRedirectToOIDC = isOIDCOnlyTransport && !IS_OIDC_AUTO_REDIRECT_DISABLED;

  const oidcProviderLabel = OIDC_PROVIDER_LABEL;

  // OIDC alone needs no sign-up link: the first OIDC sign-in creates the account.
  const isSignupEnabled =
    isSignupEnabledForProvider('email') ||
    (IS_GOOGLE_SSO_ENABLED && isSignupEnabledForProvider('google')) ||
    (IS_MICROSOFT_SSO_ENABLED && isSignupEnabledForProvider('microsoft'));

  let returnTo = new URL(request.url).searchParams.get('returnTo') ?? undefined;

  returnTo = isValidReturnTo(returnTo) ? normalizeReturnTo(returnTo) : undefined;

  if (isAuthenticated) {
    throw redirect(returnTo || '/');
  }

  // Host shown above the heading: the public URL this instance is configured with.
  let host = '';

  try {
    host = new URL(NEXT_PUBLIC_WEBAPP_URL()).host;
  } catch {
    host = new URL(request.url).host;
  }

  return {
    host,
    isEmailPasswordSigninEnabled,
    isGoogleSSOEnabled,
    isMicrosoftSSOEnabled,
    isOIDCSSOEnabled,
    isPasskeySigninEnabled,
    isSignupEnabled,
    oidcProviderLabel,
    returnTo,
    shouldAutoRedirectToOIDC,
  };
}

/**
 * The console sign-in look: wordmark and "Back to site" on top, one left-aligned
 * column on the page (no card), trust row at the bottom.
 */
const SignInPage = ({ children }: { children: ReactNode }) => {
  const { _ } = useLingui();

  const footerLinks = [
    { label: msg`Status`, href: 'https://status.cyntrolx.com' },
    { label: msg`Trust center`, href: 'https://trust.cyntrolx.com' },
    { label: msg`Privacy`, href: NEXT_PUBLIC_PRIVACY_POLICY_URL() ?? 'https://cyntrolx.com/privacy' },
    { label: msg`Terms`, href: NEXT_PUBLIC_TERMS_OF_SERVICE_URL() ?? 'https://cyntrolx.com/terms' },
    ...(NEXT_PUBLIC_IMPRINT_URL() ? [{ label: msg`Imprint`, href: NEXT_PUBLIC_IMPRINT_URL() ?? '' }] : []),
    { label: msg`About signatures`, href: formatPath(ABOUT_SIGNATURES_PATH) },
    // AGPL-3.0 section 13: every user interacting with the instance must be offered the source.
    { label: msg`Source`, href: NEXT_PUBLIC_SOURCE_URL() ?? formatPath(OPEN_SOURCE_NOTICES_PATH) },
  ];

  return (
    <div className="flex min-h-screen flex-col items-center bg-white px-4 py-6 text-[#191724] sm:items-start sm:px-14 sm:py-7 dark:bg-[#08070d] dark:text-[#f1edf9]">
      <header className="flex w-full max-w-[407px] items-center justify-between gap-4">
        <BrandingLogo className="h-7 w-auto" />

        <a
          href="https://cyntrolx.com"
          className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-[6px] border border-[#191724]/25 px-3.5 font-medium text-[13px] transition-colors hover:bg-[#191724]/5 dark:border-white/[0.18] dark:hover:bg-white/[0.06] ${FOCUS_RING}`}
        >
          <ArrowLeftIcon className="h-4 w-4" aria-hidden />
          <Trans>Back to site</Trans>
        </a>
      </header>

      <main className="my-auto w-full max-w-[407px] py-12">{children}</main>

      <footer className="w-full max-w-[407px] border-[#191724]/15 border-t pt-[18px] dark:border-white/10">
        <ul className="flex flex-wrap items-center gap-x-[18px] gap-y-1.5 text-xs">
          {footerLinks.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                className={`text-[#696575] hover:text-[#191724] hover:underline dark:text-[#9a91ad] dark:hover:text-[#f1edf9] ${FOCUS_RING}`}
              >
                {_(link.label)}
              </a>
            </li>
          ))}
        </ul>
      </footer>
    </div>
  );
};

export default function SignIn({ loaderData }: Route.ComponentProps) {
  const {
    host,
    isEmailPasswordSigninEnabled,
    isGoogleSSOEnabled,
    isMicrosoftSSOEnabled,
    isOIDCSSOEnabled,
    isPasskeySigninEnabled,
    isSignupEnabled,
    oidcProviderLabel,
    returnTo,
    shouldAutoRedirectToOIDC,
  } = loaderData;

  const { _ } = useLingui();

  const [searchParams] = useSearchParams();

  const errorParam = searchParams.get('error');
  const signupError = errorParam ? SIGNUP_ERROR_MESSAGES[errorParam] : undefined;

  const [redirectFailed, setRedirectFailed] = useState(false);

  useEffect(() => {
    if (!shouldAutoRedirectToOIDC) {
      return;
    }

    let cancelled = false;
    const shownAt = Date.now();
    const minimumShown = new Promise<void>((resolve) => {
      setTimeout(resolve, OIDC_REDIRECT_MIN_MS);
    });

    void Promise.all([authClient.oidc.authorize({ redirectPath: returnTo ?? '/' }), minimumShown])
      .then(([redirectUrl]) => {
        if (cancelled || !redirectUrl) {
          return;
        }

        // The CyntrolX console's sign-in waits only for what is left of the minimum when it knows when this screen
        // appeared (cx_hs, epoch milliseconds; it accepts a number only). Other providers get the URL unchanged.
        const target = new URL(redirectUrl, window.location.href);

        if (target.pathname.endsWith('/oidc/authorize')) {
          target.searchParams.set('cx_hs', String(shownAt));
        }

        window.location.href = target.toString();
      })
      .catch(() => {
        if (!cancelled) {
          setRedirectFailed(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [shouldAutoRedirectToOIDC, returnTo]);

  const isOIDCTheOnlyMethod =
    isOIDCSSOEnabled && !isEmailPasswordSigninEnabled && !isGoogleSSOEnabled && !isMicrosoftSSOEnabled;

  // The redirect screen: the centred frame with the background pattern (not the sign-in page's own look).
  if (shouldAutoRedirectToOIDC && !redirectFailed) {
    return (
      <UnauthenticatedFrame>
        <div className="w-screen max-w-lg px-4">
          <div className="flex flex-col items-center justify-center gap-y-4 py-12" role="status" aria-live="polite">
            <Loader2Icon className="h-8 w-8 text-muted-foreground motion-safe:animate-spin" aria-hidden />
            <p className="text-muted-foreground text-sm">
              <Trans>Redirecting to {oidcProviderLabel || 'OIDC'}...</Trans>
            </p>
          </div>
        </div>
      </UnauthenticatedFrame>
    );
  }

  return (
    <SignInPage>
      {host && (
        <p className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#191724]/15 px-3 py-1.5 font-mono text-[#4d495a] text-xs dark:border-white/10 dark:text-[#b2a9c5]">
          <LockIcon className="h-3.5 w-3.5 text-[#5b2fc4] dark:text-[#b59cf0]" aria-hidden />
          {host}
        </p>
      )}

      <h1 className="font-medium text-[32px] leading-[1.08] tracking-[-0.03em] sm:text-[44px]">
        <Trans>
          Sign in to <span className="block text-[#5b2fc4] dark:text-[#b59cf0]">CyntrolX Sign.</span>
        </Trans>
      </h1>

      <p className="mt-[18px] mb-8 text-[#4d495a] text-[15px] leading-[1.6] dark:text-[#b2a9c5]">
        {isOIDCTheOnlyMethod ? (
          <Trans>Continue with your CyntrolX account. Access follows your workspace membership.</Trans>
        ) : (
          <Trans>Welcome back, we are lucky to have you.</Trans>
        )}
      </p>

      {redirectFailed && (
        <Alert variant="destructive" className="mb-4" role="alert">
          <AlertDescription>
            <Trans>The redirect to {oidcProviderLabel || 'OIDC'} did not start. Try again below.</Trans>
          </AlertDescription>
        </Alert>
      )}

      {signupError && (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{_(signupError)}</AlertDescription>
        </Alert>
      )}

      <SignInForm
        isEmailPasswordSigninEnabled={isEmailPasswordSigninEnabled}
        isGoogleSSOEnabled={isGoogleSSOEnabled}
        isMicrosoftSSOEnabled={isMicrosoftSSOEnabled}
        isOIDCSSOEnabled={isOIDCSSOEnabled}
        isPasskeySigninEnabled={isPasskeySigninEnabled}
        oidcProviderLabel={oidcProviderLabel}
        returnTo={returnTo}
      />

      {isSignupEnabled && (
        <p className="mt-6 text-[#4d495a] text-sm dark:text-[#b2a9c5]">
          <Trans>
            Don't have an account?{' '}
            <Link
              to={returnTo ? `/signup?returnTo=${encodeURIComponent(returnTo)}` : '/signup'}
              className={`text-[#5b2fc4] duration-200 hover:opacity-70 dark:text-[#b59cf0] ${FOCUS_RING}`}
            >
              Sign up
            </Link>
          </Trans>
        </p>
      )}
    </SignInPage>
  );
}
