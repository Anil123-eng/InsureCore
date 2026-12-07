import { expect, test } from '@playwright/test';

const PASSWORD = process.env.E2E_PASSWORD ?? 'InsureCore!2026';

async function signIn(page: import('@playwright/test').Page, email: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
}

test.describe('authentication and role-aware navigation', () => {
  test('protects private routes and signs a policyholder in', async ({ page }) => {
    await page.goto('/policies');
    await expect(page).toHaveURL(/\/login/);

    await signIn(page, 'customer@insurecore.test');
    await expect(page.getByText('Signed in as customer@insurecore.test')).toBeVisible();

    await page.getByRole('link', { name: 'Policies', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Policies' })).toBeVisible();

    // Policyholders do not get staff-only navigation.
    await expect(page.getByRole('link', { name: 'Users', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Settlements', exact: true })).toHaveCount(0);
  });

  test('shows an administrator the governance and analytics navigation', async ({ page }) => {
    await signIn(page, 'admin@insurecore.test');
    await expect(page.getByRole('link', { name: 'Users', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Audit', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Analytics', exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'Audit', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Audit trail' })).toBeVisible();
  });

  test('rejects invalid credentials with a safe error message', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill('customer@insurecore.test');
    await page.getByLabel('Password').fill('wrong-password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.locator('.alert.error')).toContainText('Invalid email or password');
    await expect(page).toHaveURL(/\/login/);
  });
});
