import { Outlet, useMatches } from 'react-router';

import { UnauthenticatedFrame } from '~/components/general/unauthenticated-frame';

/**
 * A route that exports `handle = { standaloneAuthPage: true }` draws its own page
 * (header, column and footer) instead of the centred logo and card frame below.
 */
const isStandaloneAuthPage = (handle: unknown) =>
  typeof handle === 'object' && handle !== null && 'standaloneAuthPage' in handle && handle.standaloneAuthPage === true;

export default function Layout() {
  const matches = useMatches();

  if (matches.some((match) => isStandaloneAuthPage(match.handle))) {
    return <Outlet />;
  }

  return (
    <UnauthenticatedFrame>
      <Outlet />
    </UnauthenticatedFrame>
  );
}
