import { NEXT_PUBLIC_SOURCE_URL, SUPPORT_EMAIL } from '@documenso/lib/constants/app';
import { Button } from '@documenso/ui/primitives/button';
import { Trans } from '@lingui/react/macro';
import { Link } from 'react-router';

import { appMetaTags } from '~/utils/meta';

export function meta() {
  return appMetaTags({ id: 'Open-source notices', message: 'Open-source notices' });
}

/**
 * The one in-app place that names the upstream project. It is a licence notice
 * (AGPL-3.0 sections 5 and 13), not branding, so it is deliberately left in
 * English and outside the translation catalogues.
 */
export default function OpenSourceNotices() {
  const sourceUrl = NEXT_PUBLIC_SOURCE_URL();

  return (
    <div>
      <article className="prose dark:prose-invert">
        <h1>
          <Trans>Open-source notices</Trans>
        </h1>

        <p>
          CyntrolX Sign is a modified version of CyntrolX Sign, an open-source document signing platform. Original work
          copyright © 2023 CyntrolX Sign, Inc. Modifications copyright © 2026 CyntrolX. CyntrolX Sign is not affiliated
          with, endorsed by or supported by CyntrolX Sign, Inc.
        </p>

        <p>
          This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero
          General Public License, version 3, as published by the Free Software Foundation. It is distributed in the hope
          that it will be useful, but without any warranty; without even the implied warranty of merchantability or
          fitness for a particular purpose.
        </p>

        <h2>
          <Trans>Source code</Trans>
        </h2>

        {sourceUrl ? (
          <p>
            The complete corresponding source code of the version running on this service is available at{' '}
            <a href={sourceUrl} target="_blank" rel="noopener noreferrer">
              {sourceUrl}
            </a>
            .
          </p>
        ) : (
          <p>
            You are entitled to the complete corresponding source code of the version running on this service. Request
            it from the operator at <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
          </p>
        )}

        <p>
          The licence text, the list of changes made to the original work and third-party notices are included in the
          source code in the files LICENSE, NOTICE and CHANGES.md.
        </p>

        <h2 id="enterprise-features">
          <Trans>Enterprise features</Trans>
        </h2>

        <p>
          The directory packages/ee of the source tree is not open source. It is licensed by CyntrolX Sign, Inc. under a
          separate commercial licence and is carried unmodified only because other code imports it. This service runs
          without a licence key, and the features it covers (organisation single sign-on portal, custom e-mail domains,
          embedded authoring, qualified signing through a remote signing service, 21 CFR Part 11 mode and Stripe
          billing) are switched off.
        </p>
      </article>

      <div className="mt-8">
        <Button asChild>
          <Link to="/">
            <Trans>Back home</Trans>
          </Link>
        </Button>
      </div>
    </div>
  );
}
