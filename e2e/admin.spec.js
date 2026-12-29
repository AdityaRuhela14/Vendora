import { test, expect } from '@playwright/test';
import { loginUI, registerCustomer, uniqueEmail, SEEDED } from './helpers.js';

const CONSOLE_ROUTES = [
  ['/admin', 'Marketplace overview'],
  ['/admin/vendor-applications', 'Vendor applications'],
  ['/admin/vendors', 'Vendors'],
  ['/admin/products', 'Product moderation'],
  ['/admin/categories', 'Categories'],
  ['/admin/reviews', 'Review moderation'],
  ['/admin/orders', 'Orders'],
  ['/admin/refunds', 'Refund requests'],
  ['/admin/disputes', 'Disputes'],
  ['/admin/coupons', 'Coupons'],
  ['/admin/users', 'Users'],
  ['/admin/audit', 'Audit logs'],
  ['/admin/settings', 'Settings & queues'],
];

test.describe('Admin console and role-based routing', () => {
  test('admin signs in and every console section renders', async ({ page }) => {
    await loginUI(page, SEEDED.admin);
    await expect(page).toHaveURL(/\/admin$/);

    for (const [path, heading] of CONSOLE_ROUTES) {
      await page.goto(path);
      await expect(page.locator('h1').first()).toContainText(heading, { timeout: 20_000 });
    }

    // Dashboard aggregates are populated from the seeded marketplace.
    await page.goto('/admin');
    await expect(page.getByText('Gross merchandise value').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Top vendors').first()).toBeVisible();
    await expect(page.getByText('Needs attention').first()).toBeVisible();

    // Seeded pending application is visible in the review queue.
    await page.goto('/admin/vendor-applications');
    await expect(page.locator('[data-testid="application-card"]').first()).toBeVisible({ timeout: 20_000 });

    // User directory search returns the seeded customer.
    await page.goto('/admin/users?search=customer%40vendora.test');
    await expect(page.getByText('customer@vendora.test').first()).toBeVisible({ timeout: 20_000 });
  });

  test('customers and vendors are redirected away from consoles they do not own', async ({ browser }) => {
    // Fresh customer: blocked from admin and vendor consoles, allowed in the customer area.
    const customerContext = await browser.newContext();
    const customerPage = await customerContext.newPage();
    await registerCustomer(customerPage, { name: 'E2E Route Guard', email: uniqueEmail('e2e-guard') });

    await customerPage.goto('/admin');
    await customerPage.waitForURL('**/account');
    await customerPage.goto('/admin/users');
    await customerPage.waitForURL('**/account');
    await customerPage.goto('/vendor');
    await customerPage.waitForURL('**/account');
    await customerPage.goto('/vendor/products');
    await customerPage.waitForURL('**/account');

    await customerPage.goto('/orders');
    await expect(customerPage.locator('h1').first()).toContainText('My orders', { timeout: 20_000 });
    await customerPage.goto('/account');
    await expect(customerPage.locator('h1').first()).toContainText('Hello, E2E', { timeout: 20_000 });
    await customerContext.close();

    // Approved vendor: redirected away from the admin console, lands in the vendor studio.
    const vendorContext = await browser.newContext();
    const vendorPage = await vendorContext.newPage();
    await loginUI(vendorPage, SEEDED.vendor);
    await vendorPage.goto('/admin');
    await vendorPage.waitForURL('**/vendor');
    await vendorPage.goto('/admin/settings');
    await vendorPage.waitForURL('**/vendor');
    await vendorPage.goto('/orders');
    await vendorPage.waitForURL('**/vendor');
    await vendorContext.close();

    // Admin: redirected away from the customer-only order history.
    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    await loginUI(adminPage, SEEDED.admin);
    await adminPage.goto('/orders');
    await adminPage.waitForURL('**/admin');
    await adminPage.goto('/vendor');
    await adminPage.waitForURL('**/admin');
    await adminContext.close();
  });

  test('anonymous visitors are sent to sign in and returned to the requested page', async ({ page }) => {
    await page.goto('/admin/vendors');
    await page.waitForURL(/\/login\?next=/);
    await page.fill('#email', SEEDED.admin.email);
    await page.fill('#password', SEEDED.admin.password);
    await page.click('button[type=submit]');
    await page.waitForURL('**/admin/vendors', { timeout: 20_000 });
    await expect(page.locator('h1').first()).toContainText('Vendors');
  });
});
