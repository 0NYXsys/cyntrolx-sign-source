import { getOptionalNonEmbedSession } from '@documenso/auth/server/lib/session/embed-session-restrictions';
import { ADMIN_ONLY_MESSAGE, isRecipientOnlyUser } from '@documenso/lib/constants/cyntrolx-access';
import { createMiddleware } from 'hono/factory';

import type { HonoEnv } from './router';

/**
 * Refuses a signed-in non-admin on authoring-only Hono routes (403). Anonymous
 * requests continue to the route's own authentication (API or presign token).
 * Embed sessions are ignored like `/api/files` does, so embedded authoring with
 * a presign token still works in a browser that also holds an embed session.
 */
export const rejectRecipientOnlyUserMiddleware = createMiddleware<HonoEnv>(async (c, next) => {
  const { user } = await getOptionalNonEmbedSession(c);

  if (user && isRecipientOnlyUser(user)) {
    return c.json({ error: ADMIN_ONLY_MESSAGE }, 403);
  }

  await next();
});
