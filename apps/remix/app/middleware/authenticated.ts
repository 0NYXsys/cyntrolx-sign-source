import { getOptionalSession } from '@documenso/auth/server/lib/utils/get-session';
import { getBasePath } from '@documenso/lib/constants/app';
import { isPagePathAllowedForNonAdmin, isRecipientOnlyUser } from '@documenso/lib/constants/cyntrolx-access';
import { type MiddlewareFunction, redirect } from 'react-router';

/**
 * Gate for the `_authenticated+` route tree. Lives in middleware rather than the
 * layout loader so it also runs when single fetch requests a subset of loaders
 * via `?_routes=`.
 *
 * Embed sessions only exist to sign inside an iframe and are treated as signed
 * out here.
 *
 * CyntrolX Sign: a non-admin only has the inbox and their own profile and
 * security pages; every other page of the signed-in area redirects to the inbox
 * before any of its loaders run.
 */
export const authenticatedMiddleware: MiddlewareFunction = async ({ request }, next) => {
  const { session, user } = await getOptionalSession(request);

  if (!session || session.isEmbed) {
    throw redirect('/signin');
  }

  if (isRecipientOnlyUser(user) && !isPagePathAllowedForNonAdmin(new URL(request.url).pathname, getBasePath())) {
    throw redirect('/inbox');
  }

  return next();
};
