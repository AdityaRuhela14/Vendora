import env from '../../config/env.js';
import { realProvider } from './realProvider.js';
import { mockProvider } from './mockProvider.js';

let testOverride = null;

export function mockDriverEnabled() {
  return !env.isProd && process.env.PAYMENT_TEST_DRIVER === 'mock';
}

export function setPaymentProviderForTests(provider) {
  if (env.isProd) throw new Error('Cannot override payment provider in production');
  testOverride = provider;
}

export function resetPaymentProvider() {
  if (env.isProd) return;
  testOverride = null;
}

export function getPaymentProvider() {
  if (testOverride) return testOverride;
  if (mockDriverEnabled()) {
    mockProvider.setSecret(verificationSecret());
    return mockProvider;
  }
  return realProvider;
}

/** Secret used to verify checkout signatures. In mock mode only, a clearly-labelled test secret is used. */
export function verificationSecret() {
  if (env.RAZORPAY_KEY_SECRET) return env.RAZORPAY_KEY_SECRET;
  if (mockDriverEnabled() || testOverride) return 'test_mock_secret_vendora';
  return '';
}

export function publicProviderInfo(provider) {
  return { name: provider.name, isMock: Boolean(provider.isMock) };
}
