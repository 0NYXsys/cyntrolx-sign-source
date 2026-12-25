import { authClient } from '@documenso/auth/client';
import { useSession } from '@documenso/lib/client-only/providers/session';
import { formatAvatarUrl } from '@documenso/lib/utils/avatars';
import { extractInitials } from '@documenso/lib/utils/recipient-formatter';
import { trpc } from '@documenso/trpc/react';
import { cn } from '@documenso/ui/lib/utils';
import { AvatarWithText } from '@documenso/ui/primitives/avatar';
import { Button } from '@documenso/ui/primitives/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@documenso/ui/primitives/dropdown-menu';
import { Trans } from '@lingui/react/macro';
import { ReadStatus } from '@prisma/client';
import { ChevronsUpDown, FileSignatureIcon } from 'lucide-react';
import { Link } from 'react-router';

import { BrandingLogo } from '~/components/general/branding-logo';

/**
 * Header for users who only receive documents (everyone but CyntrolX
 * administrators): the inbox, their profile and sign-out. No organisation or
 * team switcher, search, templates or settings beyond their own account.
 */
export const RecipientHeader = () => {
  const { user } = useSession();

  const { data: unreadCountData } = trpc.document.inbox.getCount.useQuery({
    readStatus: ReadStatus.NOT_OPENED,
  });

  const unreadCount = unreadCountData?.count ?? 0;

  return (
    <header
      className="sticky top-0 z-[60] flex h-16 w-full items-center border-b border-b-border bg-background/95 backdrop-blur supports-backdrop-blur:bg-background/60"
      data-testid="recipient-header"
    >
      <div className="mx-auto flex w-full max-w-screen-xl items-center justify-between gap-x-4 px-4 md:px-8">
        <div className="flex items-center gap-x-6">
          <Link
            to="/inbox"
            className="rounded-md ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <BrandingLogo className="h-6 w-auto" />
          </Link>

          <Link
            to="/inbox"
            className="flex items-center gap-x-2 rounded-md font-medium text-foreground text-sm hover:text-foreground/80"
          >
            <FileSignatureIcon className="h-4 w-4 text-muted-foreground" />
            <Trans>Documents to sign</Trans>

            {unreadCount > 0 && (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 font-semibold text-[10px] text-primary-foreground">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </Link>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              data-testid="recipient-menu"
              variant="none"
              className="relative flex h-12 flex-row items-center px-0 py-2 ring-0 focus:outline-none focus-visible:border-0 focus-visible:ring-0 focus-visible:ring-transparent md:px-2"
            >
              <AvatarWithText
                avatarSrc={formatAvatarUrl(user.avatarImageId)}
                avatarFallback={extractInitials(user.name || user.email)}
                primaryText={user.name}
                secondaryText={user.email}
                rightSideComponent={<ChevronsUpDown className="ml-auto h-4 w-4 text-muted-foreground" />}
                textSectionClassName="hidden lg:flex"
              />
            </Button>
          </DropdownMenuTrigger>

          <DropdownMenuContent className={cn('z-[60] w-56')} align="end">
            <DropdownMenuItem asChild>
              <Link to="/settings/profile">
                <Trans>Profile</Trans>
              </Link>
            </DropdownMenuItem>

            <DropdownMenuItem asChild>
              <Link to="/settings/security">
                <Trans>Security</Trans>
              </Link>
            </DropdownMenuItem>

            <DropdownMenuItem className="text-destructive" onSelect={async () => authClient.signOut()}>
              <Trans>Sign out</Trans>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
};
