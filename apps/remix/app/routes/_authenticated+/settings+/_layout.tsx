import { extractCookieFromHeaders } from '@documenso/auth/server/lib/utils/cookies';
import { extractCookieFromDocument } from '@documenso/lib/client-only/cookies';
import type { RouteHandle } from '@documenso/lib/client-only/hooks/use-child-route-flags';
import { useSession } from '@documenso/lib/client-only/providers/session';
import { PREFERRED_TEAM_URL_COOKIE } from '@documenso/lib/constants/cookies';
import { isRecipientOnlyUser } from '@documenso/lib/constants/cyntrolx-access';
import { cn } from '@documenso/ui/lib/utils';
import { msg } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link, Outlet, useLocation } from 'react-router';

import { UnifiedSettingsLayout } from '~/components/general/unified-settings-layout';
import { appMetaTags } from '~/utils/meta';

import type { Route } from './+types/_layout';

export function meta() {
  return appMetaTags(msg`Settings`);
}

export const handle: RouteHandle = {
  layoutMode: 'settings',
};

/**
 * Only runs on the initial document request (SSR) so the first paint has the
 * correct preferred team without a hydration mismatch.
 */
export function loader({ request }: Route.LoaderArgs) {
  return {
    preferredTeamUrl: extractCookieFromHeaders(PREFERRED_TEAM_URL_COOKIE, request.headers),
  };
}

/**
 * Runs instead of the server loader on client-side navigations, otherwise every
 * settings page switch would trigger a `.data` round-trip to the server just to
 * read this cookie.
 *
 * The cookie is not `HttpOnly` so it can be read straight from the document.
 */
export function clientLoader() {
  return {
    preferredTeamUrl: extractCookieFromDocument(PREFERRED_TEAM_URL_COOKIE),
  };
}

export default function SettingsLayout({ loaderData }: Route.ComponentProps) {
  const { user } = useSession();

  if (isRecipientOnlyUser(user)) {
    return <RecipientSettingsLayout />;
  }

  return <UnifiedSettingsLayout activeScope="account" preferredTeamUrl={loaderData.preferredTeamUrl} />;
}

/**
 * CyntrolX Sign: users who only receive documents manage their profile and
 * account security, nothing else.
 */
const RecipientSettingsLayout = () => {
  const { pathname } = useLocation();

  const items = [
    { path: '/settings/profile', label: <Trans>Profile</Trans> },
    { path: '/settings/security', label: <Trans>Security</Trans> },
  ];

  return (
    <div className="mx-auto mt-8 w-full max-w-screen-xl px-4 pb-12 md:px-8">
      <h1 className="font-semibold text-2xl">
        <Trans>Account</Trans>
      </h1>

      <nav className="mt-4 mb-8 flex gap-x-2 border-b">
        {items.map((item) => (
          <Link
            key={item.path}
            to={item.path}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 font-medium text-sm',
              pathname.endsWith(item.path) || pathname.includes(`${item.path}/`)
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {item.label}
          </Link>
        ))}
      </nav>

      <Outlet />
    </div>
  );
};
