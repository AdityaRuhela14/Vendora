import { test, expect } from '@playwright/test';
import {
  addFirstProductToCart,
  loginUI,
  payOnCheckout,
  placeOrderFromCart,
  registerCustomer,
  uniqueEmail,
  uniqueTag,
  SEEDED,
} from './helpers.js';

const PRODUCT_IMAGE = 'https://images.unsplash.com/photo-1616486338812-3dadae4b4ace?auto=format&fit=crop&w=1000&q=80';

async function fillVendorApplication(page, { businessName, tag }) {
  await page.goto('/sell');
  const form = page.locator('[data-testid="vendor-application-form"]');
  await expect(form).toBeVisible({ timeout: 20_000 });
  await page.fill('#businessName', businessName);
  await page.fill(
    '#description',
    'A small-batch E2E studio crafting walnut serveware by hand in Pune. Every piece is finished with food-safe oil.',
  );
  await page.fill('#vendor-email', `studio-${tag}@vendora.test`);
  await page.fill('#vendor-phone', '+91 98765 43210');
  await page.fill('#fullName', 'E2E Maker');
  await page.fill('#line1', '7 Studio Lane');
  await page.fill('#city', 'Pune');
  await page.fill('#state', 'Maharashtra');
  await page.fill('#postalCode', '411001');
  // Pick the first marketplace category offered by the form.
  const firstCategory = form.locator('button[type="button"]').filter({ hasText: /Fashion|Home & Living/ }).first();
  await firstCategory.click();
  await form.locator('[data-testid="submit-application"]').click();
}

test.describe('Vendor onboarding, catalogue and fulfilment', () => {
  test('applies as vendor, gets approved by admin, publishes a product, sells it, and fulfils the order', async ({
    browser,
    page: vendorPage,
  }) => {
    const tag = uniqueTag();
    const vendorEmail = uniqueEmail('e2e-vendor');
    const businessName = `E2E Atelier ${tag}`;
    const productName = `E2E Walnut Tray ${tag}`;

    // 1. Register as a customer, then apply to sell.
    await registerCustomer(vendorPage, { name: 'E2E Maker', email: vendorEmail });
    await fillVendorApplication(vendorPage, { businessName, tag });
    await expect(vendorPage.locator('[data-testid="application-pending"]')).toBeVisible({ timeout: 20_000 });

    // A pending applicant is still a customer account: the seller page shows the application,
    // and the vendor console is not reachable until an admin approves the store.
    await vendorPage.reload();
    await expect(vendorPage.locator('[data-testid="application-pending"]')).toBeVisible({ timeout: 20_000 });
    await vendorPage.goto('/vendor');
    await vendorPage.waitForURL('**/account');

    // 2. Admin approves the application in the admin console.
    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    await loginUI(adminPage, SEEDED.admin);
    await adminPage.goto('/admin/vendor-applications');
    const applicationCard = adminPage.locator('[data-testid="application-card"]').filter({ hasText: businessName }).first();
    await expect(applicationCard).toBeVisible({ timeout: 20_000 });
    await applicationCard.locator('[data-testid="approve-application"]').click();
    const confirmDialog = adminPage.getByRole('dialog');
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole('button', { name: 'Approve vendor' }).click();
    await expect(confirmDialog).toHaveCount(0, { timeout: 20_000 });
    await expect(applicationCard).toHaveCount(0, { timeout: 20_000 });

    // 3. The vendor's next login lands in the vendor studio.
    await vendorPage.goto('/vendor');
    // Session bootstrap refreshes the role after the approval; reload once so /auth/me reflects it.
    await vendorPage.reload();
    await expect(vendorPage.locator('h1').first()).toContainText('Store overview', { timeout: 20_000 });

    // 4. Create and publish a product with one variant.
    await vendorPage.goto('/vendor/products/new');
    await expect(vendorPage.locator('#product-name')).toBeVisible({ timeout: 20_000 });
    await vendorPage.fill('#product-name', productName);
    await vendorPage.selectOption('#product-category', { label: 'Home & Living' });
    await vendorPage.fill('#product-brand', businessName);
    await vendorPage.fill(
      '#product-description',
      'A hand-finished walnut serving tray with softly chamfered edges, sealed with food-safe oil. Made in small batches.',
    );
    await vendorPage.fill('#product-tags', 'walnut, serveware, handmade');

    // Add a cover image by URL through the image manager.
    await vendorPage.getByPlaceholder('https://images.example.com/photo.jpg').fill(PRODUCT_IMAGE);
    await vendorPage.getByPlaceholder('Alt text (optional)').fill('Walnut serving tray');
    await vendorPage.getByRole('button', { name: 'Add', exact: true }).click();

    const skuRow = vendorPage.locator('[data-testid="sku-row"]').first();
    await skuRow.locator('input[id^="sku-title-"]').fill('Natural / 30 cm');
    await skuRow.locator('input[id^="sku-price-"]').fill('1499');
    await skuRow.locator('input[id^="sku-stock-"]').fill('5');

    await vendorPage.locator('[data-testid="save-publish"]').click();
    await vendorPage.waitForURL(/\/vendor\/products\/[a-f0-9]{24}$/, { timeout: 25_000 });
    await expect(vendorPage.locator('h1').first()).toContainText('Edit product');
    await expect(vendorPage.locator('#product-name')).toHaveValue(productName, { timeout: 20_000 });

    // The listing exists in the vendor catalogue while awaiting moderation.
    await vendorPage.goto('/vendor/products');
    const vendorRow = vendorPage.locator('[data-testid="vendor-product-row"]').filter({ hasText: productName }).first();
    await expect(vendorRow).toBeVisible({ timeout: 20_000 });

    // 5. Admin approves the product so it goes live on the storefront.
    await adminPage.goto('/admin/products?moderationStatus=pending');
    const moderationCard = adminPage.locator('[data-testid="moderation-product-card"]').filter({ hasText: productName }).first();
    await expect(moderationCard).toBeVisible({ timeout: 20_000 });
    await moderationCard.locator('[data-testid="approve-product"]').click();
    // Published listings are approved directly; drafts prompt for confirmation first.
    const approveDialog = adminPage.getByRole('dialog');
    await expect
      .poll(async () => (await approveDialog.isVisible().catch(() => false)) || (await moderationCard.count()) === 0, { timeout: 10_000 })
      .toBe(true);
    if (await approveDialog.isVisible().catch(() => false)) {
      await approveDialog.getByRole('button', { name: /Approve/i }).last().click();
    }
    await expect(moderationCard).toHaveCount(0, { timeout: 20_000 });
    await adminContext.close();

    // 6. A shopper finds the new product by search, buys it and pays with the mock provider.
    const customerContext = await browser.newContext();
    const customerPage = await customerContext.newPage();
    await registerCustomer(customerPage, { name: 'E2E Buyer', email: uniqueEmail('e2e-buyer') });
    await customerPage.goto(`/products?search=${encodeURIComponent(productName)}`);
    const productCard = customerPage.locator('[data-testid="product-card"]').filter({ hasText: productName }).first();
    await expect(productCard).toBeVisible({ timeout: 20_000 });
    await productCard.click();
    await expect(customerPage.locator('h1').first()).toContainText(productName, { timeout: 20_000 });
    await customerPage.locator('[data-testid="add-to-cart"]').first().click();
    await expect(customerPage.getByText('Added to your bag').first()).toBeVisible({ timeout: 15_000 });
    await placeOrderFromCart(customerPage);
    await payOnCheckout(customerPage);
    await expect(customerPage.getByText('Paid', { exact: true }).first()).toBeVisible();
    const orderNumber = (await customerPage.locator('h1').first().innerText()).trim().replace(/^#/, '');
    await customerContext.close();

    // 7. The vendor sees the paid order and moves the shipment placed → processing → shipped → delivered.
    await vendorPage.goto('/vendor/orders');
    const orderCard = vendorPage.locator('[data-testid="vendor-order-card"]').filter({ hasText: orderNumber }).first();
    await expect(orderCard).toBeVisible({ timeout: 20_000 });
    await expect(orderCard.getByText('Paid', { exact: true }).first()).toBeVisible();
    const orderGroup = orderCard.locator('[data-testid="vendor-order-group"]').first();

    for (const step of [
      { button: 'fulfil-processing', next: 'processing' },
      { button: 'fulfil-shipped', next: 'shipped' },
      { button: 'fulfil-delivered', next: 'delivered' },
    ]) {
      await orderGroup.locator(`[data-testid="${step.button}"]`).click();
      const dialog = vendorPage.getByRole('dialog');
      await expect(dialog).toBeVisible();
      if (step.next === 'shipped') {
        await vendorPage.fill('#fulfil-carrier', 'Delhivery');
        await vendorPage.fill('#fulfil-tracking', `AWB-${tag}`);
      }
      await dialog.locator('[data-testid="confirm-fulfilment"]').click();
      await expect(dialog).toHaveCount(0, { timeout: 20_000 });
    }

    // The final delivered state is reflected on the card (and no further action button remains).
    await expect(orderGroup.getByText('Delivered').first()).toBeVisible({ timeout: 20_000 });
    await expect(orderGroup.locator('[data-testid^="fulfil-"]')).toHaveCount(0);
  });

  test('seeded approved vendor can open the studio and its catalogue', async ({ page }) => {
    await loginUI(page, SEEDED.vendor);
    await page.goto('/vendor');
    await expect(page.locator('h1').first()).toContainText('Store overview', { timeout: 20_000 });
    await page.goto('/vendor/products');
    await expect(page.locator('h1').first()).toContainText('Products', { timeout: 20_000 });
    await expect(page.locator('[data-testid="vendor-product-row"]').first()).toBeVisible({ timeout: 20_000 });
    await page.goto('/vendor/inventory');
    await expect(page.locator('h1').first()).toContainText('Inventory', { timeout: 20_000 });
  });
});
