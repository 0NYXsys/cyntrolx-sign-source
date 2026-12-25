import { useSession } from '@documenso/lib/client-only/providers/session';
import { isRecipientOnlyUser } from '@documenso/lib/constants/cyntrolx-access';
import { msg } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { InboxIcon } from 'lucide-react';

import { DocumentSearch } from '~/components/general/document/document-search';
import { OrganisationInvitations } from '~/components/general/organisations/organisation-invitations';
import { DocumentsTableStatusFilter } from '~/components/tables/documents-table-status-filter';
import { InboxTable } from '~/components/tables/inbox-table';
import { INBOX_SELECTABLE_STATUSES } from '~/utils/inbox-search-params';
import { appMetaTags } from '~/utils/meta';

export function meta() {
  return appMetaTags(msg`Personal Inbox`);
}

export default function InboxPage() {
  const { user } = useSession();

  const isRecipientOnly = isRecipientOnlyUser(user);

  return (
    <div className="mx-auto w-full max-w-screen-xl px-4 md:px-8">
      <div className="mb-8">
        <h1 className="flex flex-row items-center gap-2 font-bold text-3xl">
          <InboxIcon className="h-8 w-8 text-muted-foreground" />

          {isRecipientOnly ? <Trans>Documents to sign</Trans> : <Trans>Personal Inbox</Trans>}
        </h1>
        <p className="mt-1 text-muted-foreground">
          {isRecipientOnly ? (
            <Trans>
              Documents sent to you by CyntrolX. Open one to sign, approve or view it; completed documents can be
              downloaded here.
            </Trans>
          ) : (
            <Trans>Any documents that you have been invited to will appear here</Trans>
          )}
        </p>

        {!isRecipientOnly && <OrganisationInvitations className="mt-4" />}
      </div>

      <div className="mb-8 flex flex-wrap items-center gap-x-2 gap-y-4">
        <div className="w-56">
          <DocumentSearch />
        </div>

        <DocumentsTableStatusFilter statuses={INBOX_SELECTABLE_STATUSES} />
      </div>

      <InboxTable isRecipientOnly={isRecipientOnly} />
    </div>
  );
}
