import backgroundPattern from '@documenso/assets/images/background-pattern.png';
import type { ReactNode } from 'react';

import { BrandingLogo } from '~/components/general/branding-logo';
import { PublicLegalLinks } from '~/components/general/public-legal-links';

/**
 * The centred frame of the unauthenticated pages: background pattern under a radial
 * mask (inverted in dark mode), the wordmark, the content, and the legal links.
 * Used by the route group layout and by the sign-in route's redirect screen.
 */
export const UnauthenticatedFrame = ({ children }: { children: ReactNode }) => {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-between overflow-hidden px-4 py-12 md:p-12 lg:p-24">
      <div className="flex w-full flex-1 flex-col items-center justify-center">
        <div className="absolute -inset-[min(600px,max(400px,60vw))] -z-[1] flex items-center justify-center opacity-70">
          <img
            src={backgroundPattern}
            alt=""
            aria-hidden
            className="dark:brightness-95 dark:contrast-[70%] dark:invert dark:sepia"
            style={{
              mask: 'radial-gradient(rgba(255, 255, 255, 1) 0%, transparent 80%)',
              WebkitMask: 'radial-gradient(rgba(255, 255, 255, 1) 0%, transparent 80%)',
            }}
          />
        </div>

        <div className="relative flex w-full flex-col items-center justify-center">
          <BrandingLogo className="mb-10 h-7 w-auto" />

          {children}
        </div>
      </div>

      <footer className="z-10 mt-8 w-full">
        <PublicLegalLinks />
      </footer>
    </main>
  );
};
