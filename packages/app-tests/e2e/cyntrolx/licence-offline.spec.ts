import { seedUser } from '@documenso/prisma/seed/users';
import { expect, test } from '@playwright/test';

import { apiSignin } from '../fixtures/authentication';

// The licence client has no network path: the admin card and its resync button work from the
// status derived locally, and report no licence even if NEXT_PRIVATE_DOCUMENSO_LICENSE_KEY is set.
test('[CYNTROLX LICENCE]: admin licence card resyncs without a licence server', async ({ page }) => {
  const { user } = await seedUser({ isAdmin: true });

  await apiSignin({ page, email: user.email, redirectPath: '/admin/stats' });

  const noLicence = page.getByText('No License Configured');

  await expect(noLicence).toBeVisible();
  await expect(page.getByText('Invalid License Key')).toHaveCount(0);

  await page.locator('button:has(svg.lucide-refresh-cw)').click();

  await expect(page.getByText('License synced', { exact: true }).first()).toBeVisible();
  await expect(noLicence).toBeVisible();
});
