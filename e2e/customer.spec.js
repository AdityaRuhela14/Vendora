import { test, expect } from '@playwright/test';
import {
  addFirstProductToCart,
  loginUI,
  payOnCheckout,
  placeOrderFromCart,
  registerCustomer,
  uniqueEmail,
  SEEDED,
} from './helpers.js';

test.describe('Customer purchase journey', () => {
  test('registers, applies a coupon, checks out with mock payment, and sees the paid order', async ({ page }) => {
    const email = uniqueEmail('e2e-customer');
    await registerCustomer(page, { name: 'E2E Shopper', email });

    await addFirstProductToCart(page);

    // Bag: one line item, coupon WELCOME10 (10% off, min order ₹999) lowers the total.
    await page.goto('/cart');
    await expect(page.locator('[data-testid="cart-item"]')).toHaveCount(1);
    const totalBefore = await page.locator('[data-testid="cart-grand-total"]').innerText();
    await page.fill('#coupon', 'WELCOME10');
    await page.locator('[data-testid="apply-coupon"]').click();
    await expect(page.getByText(/WELCOME10/).first()).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(async () => (await page.locator('[data-testid="cart-grand-total"]').innerText()) !== totalBefore, { timeout: 15_000 })
      .toBe(true);

    await placeOrderFromCart(page);
    await payOnCheckout(page);

    // Order detail page: confirmed + paid, grouped by vendor, with an order number.
    await expect(page.getByText('Paid', { exact: true }).first()).toBeVisible();
    await expect(page.locator('[data-testid="order-group"]').first()).toBeVisible();
    const heading = (await page.locator('h1').first().innerText()).trim();
    const orderNumber = heading.replace(/^#/, '');
    expect(orderNumber).toMatch(/^VND-\d{6}-[A-Z0-9]+$/);
    const orderUrl = page.url();

    // Orders list shows the order as paid.
    await page.goto('/orders');
    await expect(page.locator('[data-testid="order-card"]').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(orderNumber).first()).toBeVisible();

    // Reloading the paid order does not create a duplicate or drop the paid state.
    await page.goto(orderUrl);
    await expect(page.locator('[data-testid="order-group"]').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Paid', { exact: true }).first()).toBeVisible();
    await expect(page.locator('[data-testid="pending-payment-panel"]')).toHaveCount(0);

    // The bag was cleared by checkout.
    await page.goto('/cart');
    await expect(page.locator('[data-testid="cart-item"]')).toHaveCount(0);

    // Notifications and account area render for the customer.
    await page.goto('/notifications');
    await expect(page.locator('h1').first()).toBeVisible();
    await page.goto('/account');
    await expect(page.locator('h1').first()).toContainText('Hello, E2E');
  });

  test('a failed payment never marks the order paid; the customer can retry from the order page', async ({ page }) => {
    const email = uniqueEmail('e2e-retry');
    await registerCustomer(page, { name: 'E2E Retry', email });
    await addFirstProductToCart(page);
    await placeOrderFromCart(page);

    // Simulate a failed attempt through the real verification endpoint: the API must refuse it.
    await page.locator('[data-testid="simulate-failed"]').click();
    await expect(page.getByText(/Payment failed\. No money was captured/)).toBeVisible({ timeout: 20_000 });

    // Close the payment modal and inspect the order from the orders list — it is still awaiting payment.
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.goto('/orders');
    const card = page.locator('[data-testid="order-card"]').first();
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card.getByText(/awaiting payment/i).first()).toBeVisible();
    const orderUrl = await card.locator('a[href^="/orders/"]').first().getAttribute('href');
    expect(orderUrl).toMatch(/^\/orders\/[a-f0-9]{24}$/);

    await page.goto(orderUrl);
    await expect(page.locator('[data-testid="pending-payment-panel"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="order-group"]').first()).toBeVisible();
    // Not paid: the "Paid" badge only appears on the payment summary, never for a pending order.
    await expect(page.locator('[data-testid="order-group"]').first().getByText('Paid', { exact: true })).toHaveCount(0);

    // Retry: open the payment sheet from the pending order and capture successfully.
    await page.locator('[data-testid="resume-payment"]').click();
    await expect(page.locator('[data-testid="simulate-captured"]')).toBeVisible({ timeout: 20_000 });
    await page.locator('[data-testid="simulate-captured"]').click();
    await expect(page.locator('[data-testid="pending-payment-panel"]')).toHaveCount(0, { timeout: 25_000 });
    await expect(page.getByText('Paid', { exact: true }).first()).toBeVisible();
  });

  test('seeded customer can sign in and view order history', async ({ page }) => {
    await loginUI(page, SEEDED.customer);
    await page.goto('/orders');
    await expect(page.locator('h1').first()).toContainText('My orders');
    await expect(page.getByText('Something went wrong')).toHaveCount(0);
  });
});
