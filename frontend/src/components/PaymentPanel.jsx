import { useState } from 'react';
import { BadgeCheck, FlaskConical, ShieldCheck, TriangleAlert, Wallet } from 'lucide-react';
import { api, unwrap, apiErrorMessage, apiErrorCode } from '../lib/api';
import { inr, formatDateTime } from '../lib/format';
import { Button, Modal, Notice } from './ui';

let razorpayLoader = null;

function loadRazorpayCheckout() {
  if (typeof window !== 'undefined' && window.Razorpay) return Promise.resolve();
  if (!razorpayLoader) {
    razorpayLoader = new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-vendora-razorpay]');
      if (existing) {
        existing.addEventListener('load', () => resolve());
        existing.addEventListener('error', () => reject(new Error('Failed to load Razorpay Checkout.')));
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.dataset.vendoraRazorpay = 'true';
      script.onload = () => resolve();
      script.onerror = () => {
        razorpayLoader = null;
        reject(new Error('Failed to load Razorpay Checkout. Check your connection and try again.'));
      };
      document.body.appendChild(script);
    });
  }
  return razorpayLoader;
}

/**
 * Payment sheet for a checkout session.
 *
 * - Real provider (`isMock: false`): opens Razorpay Checkout.js in the browser and then
 *   asks the backend to verify the signature/payment server-side.
 * - Test driver (`isMock: true`): shows an explicitly labelled simulator. It only calls
 *   `/payments/test-simulate`, an endpoint that returns 404 unless the backend runs the
 *   non-production mock provider. No real money is involved.
 */
export default function PaymentPanel({ session, open, onClose, onPaid, onSessionExpired }) {
  if (!session) return null;
  // Remount the sheet whenever it is reopened or the payment session changes, so
  // busy flags and messages from an earlier attempt never leak into a new attempt.
  return (
    <PaymentSheet
      key={`${open ? 'open' : 'closed'}:${session.providerOrderId}`}
      session={session}
      open={open}
      onClose={onClose}
      onPaid={onPaid}
      onSessionExpired={onSessionExpired}
    />
  );
}

function PaymentSheet({ session, open, onClose, onPaid, onSessionExpired }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const isMock = Boolean(session.isMock);

  const verifyPayment = async (payload) => {
    const data = unwrap(await api.post('/payments/verify', payload));
    onPaid?.(data);
    return data;
  };

  const handleSimulate = async (outcome) => {
    setBusy(outcome);
    setError('');
    setInfo('');
    try {
      const simulated = unwrap(await api.post('/payments/test-simulate', { providerOrderId: session.providerOrderId, outcome }));
      if (outcome === 'captured') {
        await verifyPayment({
          razorpay_order_id: simulated.razorpay_order_id,
          razorpay_payment_id: simulated.razorpay_payment_id,
          razorpay_signature: simulated.razorpay_signature,
        });
        return;
      }
      // Failed / underpaid attempts are sent through the same verification endpoint a
      // real client would call. The backend must refuse to confirm them.
      try {
        await verifyPayment({
          razorpay_order_id: simulated.razorpay_order_id,
          razorpay_payment_id: simulated.razorpay_payment_id,
          razorpay_signature: simulated.razorpay_signature,
        });
        setError('Unexpected response: the server accepted a non-captured payment. Please contact support.');
      } catch (verifyError) {
        if (outcome === 'failed') {
          setInfo('Payment failed. No money was captured and your order is NOT marked as paid. You can retry before the reservation expires.');
        } else if (apiErrorCode(verifyError) === 'PAYMENT_VERIFICATION_FAILED' || apiErrorCode(verifyError) === 'PAYMENT_AMOUNT_MISMATCH') {
          setInfo('The reported payment was short of the order total, so it was rejected and the order was not marked as paid.');
        } else {
          setInfo(apiErrorMessage(verifyError, 'The payment was not captured. Your order is still awaiting payment.'));
        }
      }
    } catch (err) {
      const code = apiErrorCode(err);
      if (code === 'RESERVATION_EXPIRED' || code === 'ORDER_NOT_PAYABLE') {
        setError('The reservation window expired. Please start a new checkout.');
        onSessionExpired?.();
      } else {
        setError(apiErrorMessage(err));
      }
    } finally {
      setBusy('');
    }
  };

  const handleRazorpay = async () => {
    setBusy('razorpay');
    setError('');
    try {
      await loadRazorpayCheckout();
      const razorpay = new window.Razorpay({
        key: session.keyId,
        amount: session.amount,
        currency: session.currency,
        name: session.name,
        description: session.description,
        order_id: session.providerOrderId,
        prefill: session.prefill || {},
        notes: { orderNumber: session.orderNumber },
        theme: { color: '#16342B' },
        handler: async (response) => {
          setBusy('verify');
          try {
            await verifyPayment({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            });
          } catch (err) {
            setError(apiErrorMessage(err, 'We could not verify the payment. If money was deducted it will be reconciled via webhook.'));
          } finally {
            setBusy('');
          }
        },
        modal: {
          ondismiss: () => setBusy(''),
        },
      });
      razorpay.on?.('payment.failed', (response) => {
        setError(response?.error?.description || 'The payment attempt failed. You can try again.');
        setBusy('');
      });
      razorpay.open();
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not open Razorpay Checkout.'));
      setBusy('');
    }
  };

  const working = Boolean(busy);

  return (
    <Modal
      open={open}
      onClose={working ? undefined : onClose}
      hideClose={working}
      title={isMock ? 'Test payment simulator' : 'Complete your payment'}
      description={`Order ${session.orderNumber}`}
      size="md"
    >
      <div className="space-y-5">
        <div className="flex items-center justify-between rounded-2xl border border-line bg-ivory/70 px-5 py-4">
          <div>
            <p className="label-caps text-muted">Amount payable</p>
            <p className="mt-1 font-display text-3xl text-forest-950">{inr(session.amount)}</p>
          </div>
          <div className="text-right text-xs text-muted">
            <p>Reserved until</p>
            <p className="mt-0.5 font-semibold text-forest-900">{formatDateTime(session.expiresAt)}</p>
          </div>
        </div>

        {isMock ? (
          <>
            <Notice tone="warn" title="Sandbox test mode — no real money moves">
              The server is running a non-production test payment driver. Use the buttons below to simulate the hosted
              checkout outcome. They call a test-only endpoint that is disabled when real Razorpay keys are configured.
            </Notice>

            <div className="space-y-2.5">
              <Button size="lg" className="w-full" loading={busy === 'captured'} disabled={working} onClick={() => handleSimulate('captured')} data-testid="simulate-captured">
                <BadgeCheck className="h-4.5 w-4.5" /> Simulate successful payment · {inr(session.amount)}
              </Button>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <Button variant="outline" loading={busy === 'failed'} disabled={working} onClick={() => handleSimulate('failed')} data-testid="simulate-failed">
                  Simulate failed payment
                </Button>
                <Button variant="outline" loading={busy === 'underpaid'} disabled={working} onClick={() => handleSimulate('underpaid')} data-testid="simulate-underpaid">
                  Simulate underpaid
                </Button>
              </div>
            </div>

            {info && (
              <Notice tone="info" title="Order not confirmed">
                {info}
              </Notice>
            )}
            {error && (
              <Notice tone="error" title="Payment not completed">
                {error}
              </Notice>
            )}

            <p className="flex items-start gap-2 text-xs leading-relaxed text-muted">
              <FlaskConical className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Test driver <code className="rounded bg-sand px-1.5 py-0.5 text-[11px]">{session.provider}</code>. Real Razorpay
              Checkout is used automatically when valid keys are configured outside test mode.
            </p>
          </>
        ) : (
          <>
            <div className="flex items-start gap-3 text-sm text-muted">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-forest-700" />
              <p>
                You’ll pay with UPI, cards, netbanking or wallets in Razorpay’s secure window. We verify the payment on our
                server before confirming your order — never share payment details over chat or email.
              </p>
            </div>
            {session.testMode && (
              <Notice tone="warn" title="Razorpay test keys in use">
                This deployment is using Razorpay test-mode keys. Use Razorpay’s test instruments; no real money moves.
              </Notice>
            )}
            {error && (
              <Notice tone="error" title="Payment not completed">
                {error}
              </Notice>
            )}
            <Button size="lg" className="w-full" loading={working} onClick={handleRazorpay} data-testid="pay-with-razorpay">
              <Wallet className="h-4.5 w-4.5" /> Pay {inr(session.amount)} securely with Razorpay
            </Button>
            <Button variant="ghost" size="sm" className="w-full" disabled={working} onClick={onClose}>
              Pay later
            </Button>
            <p className="flex items-start gap-2 text-xs leading-relaxed text-muted">
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Stock stays reserved for you only until the timer above runs out. If payment is captured after expiry it is
              automatically queued for a full refund.
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
