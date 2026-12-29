import { expect } from '@playwright/test';

export const PASSWORD = 'E2ePassw0rd!23';

export const SEEDED = {
  admin: { email: 'admin@vendora.test', password: 'Admin@12345' },
  customer: { email: 'customer@vendora.test', password: 'Customer@12345' },
  vendor: { email: 'aranya@vendora.test', password: 'Vendor@12345' },
};

/** Unique, RFC-valid test email so every run starts with fresh accounts. */
export function uniqueEmail(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@vendora.test`;
}

/** Simple unique suffix for product/business names within a run. */
export function uniqueTag() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

export async function registerCustomer(page, { name, email, password = PASSWORD }) {
  await page.goto('/register');
  await page.fill('#name', name);
  await page.fill('#email', email);
  await page.fill('#password', password);
  await page.fill('#confirmPassword', password);
  await page.click('[data-testid="register-submit"]');
  await page.waitForFunction(() => !location.pathname.startsWith('/register'), null, { timeout: 20_000 });
  // The site header swaps "Sign in" for the account menu once the session is active.
  await expect(page.locator('a[href="/account"]').first()).toBeVisible({ timeout: 20_000 });
}

export async function loginUI(page, { email, password }) {
  await page.goto('/login');
  await page.fill('#email', email);
  await page.fill('#password', password);
  await page.click('button[type=submit]');
  await page.waitForFunction(() => !location.pathname.startsWith('/login'), null, { timeout: 20_000 });
}

/** Opens the first catalogue product and adds its default variant to the bag. */
export async function addFirstProductToCart(page) {
  await page.goto('/products');
  const card = page.locator('[data-testid="product-card"]').first();
  await expect(card).toBeVisible({ timeout: 20_000 });
  await card.click();
  const addButton = page.locator('[data-testid="add-to-cart"]').first();
  await expect(addButton).toBeVisible({ timeout: 20_000 });
  await addButton.click();
  await expect(page.getByText('Added to your bag').first()).toBeVisible({ timeout: 15_000 });
}

/**
 * Proceeds from the bag to checkout, saves a fresh Indian address and places the order.
 * Leaves the browser on the checkout payment step (mock payment modal opens automatically).
 */
export async function placeOrderFromCart(page) {
  await page.goto('/cart');
  await expect(page.locator('[data-testid="cart-item"]').first()).toBeVisible({ timeout: 20_000 });
  await page.locator('[data-testid="proceed-to-checkout"]').click();
  await page.waitForURL('**/checkout');

  const newAddressForm = page.locator('[data-testid="new-address-form"]');
  const addToggle = page.locator('[data-testid="add-address-toggle"]');
  await expect(page.locator('[data-testid="place-order"]').or(addToggle).or(newAddressForm).first()).toBeVisible({ timeout: 20_000 });
  // A brand-new customer has no saved address: either the form is already open or a toggle opens it.
  if (!(await newAddressForm.isVisible().catch(() => false)) && (await addToggle.isVisible().catch(() => false))) {
    await addToggle.click();
  }
  if (await newAddressForm.isVisible().catch(() => false)) {
    await page.fill('#checkout-address-fullName', 'E2E Shopper');
    await page.fill('#checkout-address-phone', '+91 98765 43210');
    await page.fill('#checkout-address-line1', '42 Marigold Lane');
    await page.fill('#checkout-address-city', 'Pune');
    await page.fill('#checkout-address-state', 'Maharashtra');
    await page.fill('#checkout-address-postalCode', '411001');
    await page.locator('[data-testid="save-address"]').click();
    await expect(newAddressForm).toBeHidden({ timeout: 20_000 });
  }
  await expect(page.locator('[data-testid="address-option"]').first()).toBeVisible({ timeout: 15_000 });

  await page.locator('[data-testid="place-order"]').click();
  await expect(page.locator('[data-testid="checkout-payment-step"]')).toBeVisible({ timeout: 25_000 });
  await expect(page.locator('[data-testid="simulate-captured"]')).toBeVisible({ timeout: 15_000 });
}

/** Completes the mock payment from the checkout payment step and waits for the order page. */
export async function payOnCheckout(page) {
  await page.locator('[data-testid="simulate-captured"]').click();
  await page.waitForURL(/\/orders\/[a-f0-9]{24}$/, { timeout: 30_000 });
  await expect(page.locator('[data-testid="order-group"]').first()).toBeVisible({ timeout: 20_000 });
}
