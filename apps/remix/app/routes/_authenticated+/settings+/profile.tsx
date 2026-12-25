import { useSession } from '@documenso/lib/client-only/providers/session';
import { isRecipientOnlyUser } from '@documenso/lib/constants/cyntrolx-access';
import { isPersonalLayout } from '@documenso/lib/utils/organisations';
import { trpc } from '@documenso/trpc/react';
import { AnimateGenericFadeInOut } from '@documenso/ui/components/animate/animate-generic-fade-in-out';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { AnimatePresence } from 'framer-motion';

import { AccountDeleteDialog } from '~/components/dialogs/account-delete-dialog';
import { AvatarImageForm } from '~/components/forms/avatar-image';
import { ProfileForm } from '~/components/forms/profile';
import { SettingsHeader } from '~/components/general/settings-header';
import { TeamEmailUsage } from '~/components/general/teams/team-email-usage';
import { appMetaTags } from '~/utils/meta';

export function meta() {
  return appMetaTags(msg`Profile`);
}

export default function SettingsProfile() {
  const { _ } = useLingui();
  const { organisations, user } = useSession();

  // CyntrolX Sign: team e-mail and account deletion are administrator matters.
  const isRecipientOnly = isRecipientOnlyUser(user);

  const { data: teamEmail } = trpc.team.email.get.useQuery(undefined, { enabled: !isRecipientOnly });

  const isPersonalLayoutMode = isPersonalLayout(organisations);

  return (
    <div>
      <SettingsHeader title={_(msg`Profile`)} subtitle={_(msg`Here you can edit your personal details.`)} />

      <AvatarImageForm className="mb-8 max-w-xl" />
      <ProfileForm className="mb-8 max-w-xl" />

      <div className="max-w-xl space-y-8">
        <AnimatePresence>
          {(!isPersonalLayoutMode || user.email !== teamEmail?.email) && teamEmail && (
            <AnimateGenericFadeInOut>
              <TeamEmailUsage teamEmail={teamEmail} />
            </AnimateGenericFadeInOut>
          )}
        </AnimatePresence>

        {!isRecipientOnly && <AccountDeleteDialog />}
      </div>
    </div>
  );
}
