import { escapeHtml, formatInrFromPaise } from '../utils/escapeHtml.js';

function layout(title, intro, bodyRows, footer = '') {
  return `<!doctype html><html><body style="margin:0;background:#f7f4ec;font-family:Arial,Helvetica,sans-serif;color:#17211d">
  <div style="max-width:600px;margin:0 auto;padding:32px 16px">
    <div style="font-size:24px;font-weight:800;letter-spacing:3px;color:#123c2e;margin-bottom:18px">VENDORA</div>
    <div style="background:#ffffff;border:1px solid #e6e0d3;border-radius:14px;padding:28px">
      <h1 style="font-size:20px;margin:0 0 10px">${escapeHtml(title)}</h1>
      <p style="line-height:1.6;color:#45514c;margin:0 0 18px">${escapeHtml(intro)}</p>
      ${bodyRows}
      ${footer ? `<p style="font-size:12px;color:#7a827e;margin-top:22px">${escapeHtml(footer)}</p>` : ''}
    </div>
    <p style="font-size:11px;color:#8a918d;text-align:center;margin-top:16px">This transactional email was sent by Vendora.</p>
  </div></body></html>`;
}

function itemsTable(groups) {
  let html = '';
  for (const group of groups || []) {
    html += `<div style="margin:18px 0 8px;font-weight:700">${escapeHtml(group.vendorName)}</div><table style="width:100%;border-collapse:collapse;font-size:13px">`;
    for (const item of group.items || []) {
      html += `<tr><td style="padding:7px 0;border-bottom:1px solid #eee9df">${escapeHtml(item.productName)} — ${escapeHtml(item.skuTitle)} × ${item.quantity}</td><td style="padding:7px 0;border-bottom:1px solid #eee9df;text-align:right">${formatInrFromPaise(item.lineTotal)}</td></tr>`;
    }
    html += `<tr><td style="padding:8px 0;color:#5d6863">Shipping</td><td style="padding:8px 0;text-align:right">${group.shippingTotal === 0 ? 'FREE' : formatInrFromPaise(group.shippingTotal)}</td></tr></table>`;
  }
  return html;
}

export function orderConfirmationEmail(payload) {
  const rows = `<p style="margin:0 0 4px;color:#5d6863">Order <strong>${escapeHtml(payload.orderNumber)}</strong> is confirmed.</p>
    ${itemsTable(payload.groups)}
    <table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:14px">
      <tr><td style="padding:4px 0">Subtotal</td><td style="text-align:right">${formatInrFromPaise(payload.subtotal)}</td></tr>
      <tr><td style="padding:4px 0">Discount</td><td style="text-align:right">− ${formatInrFromPaise(payload.discountTotal)}</td></tr>
      <tr><td style="padding:4px 0">Tax</td><td style="text-align:right">${formatInrFromPaise(payload.taxTotal)}</td></tr>
      <tr><td style="padding:4px 0">Shipping</td><td style="text-align:right">${formatInrFromPaise(payload.shippingTotal)}</td></tr>
      <tr><td style="padding:10px 0;font-weight:800;border-top:1px solid #ddd6c8">Total paid</td><td style="padding:10px 0;font-weight:800;text-align:right;border-top:1px solid #ddd6c8">${formatInrFromPaise(payload.grandTotal)}</td></tr>
    </table>
    <p style="font-size:13px;color:#5d6863;margin-top:16px">Your payment receipt is available in your Vendora account under order ${escapeHtml(payload.orderNumber)}.</p>`;
  return {
    subject: `Order ${payload.orderNumber} confirmed — payment receipt`,
    html: layout('Payment received. Your order is confirmed.', `Hi ${payload.customerName || 'there'}, thank you for shopping with Vendora.`, rows),
    text: `Order ${payload.orderNumber} confirmed. Total paid: ${formatInrFromPaise(payload.grandTotal)}.`,
  };
}

export function vendorNewOrderEmail(payload, group) {
  const rows = itemsTable([group]) + `<p style="margin-top:14px;font-size:13px;color:#5d6863">Fulfil this group from your vendor order queue. Your payout for this group is <strong>${formatInrFromPaise(group.vendorPayout)}</strong>.</p>`;
  return {
    subject: `New order ${payload.orderNumber} — action required`,
    html: layout('You have a new order', `${group.vendorName}, a customer has placed an order containing your products.`, rows),
    text: `New order ${payload.orderNumber} with ${group.items?.length || 0} line item(s).`,
  };
}

export function orderStatusEmail({ orderNumber, customerName, group, status, trackingNumber, carrier, message }) {
  const rows = `<p style="margin:0 0 8px;color:#5d6863">Order <strong>${escapeHtml(orderNumber)}</strong> · ${escapeHtml(group?.vendorName || '')}</p>
    <div style="display:inline-block;background:#e7f2ec;color:#123c2e;border-radius:999px;padding:7px 14px;font-weight:700;text-transform:capitalize">${escapeHtml(status)}</div>
    ${trackingNumber ? `<p style="margin-top:16px">Tracking: <strong>${escapeHtml(carrier || 'Carrier')}</strong> — ${escapeHtml(trackingNumber)}</p>` : ''}
    ${message ? `<p style="color:#5d6863">${escapeHtml(message)}</p>` : ''}`;
  return {
    subject: `Order ${orderNumber} update: ${String(status).replaceAll('_', ' ')}`,
    html: layout('Your order status changed', `Hi ${customerName || 'there'},`, rows),
    text: `Order ${orderNumber} is now ${status}.${trackingNumber ? ` Tracking: ${trackingNumber}` : ''}`,
  };
}

export function orderReleasedEmail({ orderNumber, customerName, reason }) {
  const title = reason === 'expired' ? 'Your reservation has expired' : 'Your order has been cancelled';
  const intro = reason === 'expired'
    ? `Hi ${customerName || 'there'}, stock reserved for order ${orderNumber} was released because payment was not completed in time.`
    : `Hi ${customerName || 'there'}, order ${orderNumber} was cancelled and any held stock was released.`;
  return { subject: `${title} — ${orderNumber}`, html: layout(title, intro, '<p style="color:#5d6863">No money was captured for this order. You can place a new order at any time.</p>'), text: intro };
}

export function refundProcessedEmail({ orderNumber, customerName, amount, currency = 'INR' }) {
  const rows = `<p style="margin:0;color:#5d6863">A refund of <strong>${formatInrFromPaise(amount)}</strong> for order <strong>${escapeHtml(orderNumber)}</strong> has been processed to your original payment method. Banks typically take 5–7 business days to reflect it.</p>`;
  return { subject: `Refund processed for order ${orderNumber}`, html: layout('Your refund has been processed', `Hi ${customerName || 'there'},`, rows), text: `Refund of ${formatInrFromPaise(amount)} processed for order ${orderNumber}.` };
}

export function refundRequestEmail({ orderNumber, customerName, amount, status, note = '' }) {
  const title = status === 'rejected' ? 'Refund request declined' : 'Refund request received';
  const intro = status === 'rejected'
    ? `Hi ${customerName || 'there'}, your refund request for ${formatInrFromPaise(amount)} on order ${orderNumber} was declined.`
    : `Hi ${customerName || 'there'}, we received your refund request for ${formatInrFromPaise(amount)} on order ${orderNumber}.`;
  const rows = note ? `<p style="color:#5d6863">${escapeHtml(note)}</p>` : '';
  return { subject: `${title} — ${orderNumber}`, html: layout(title, intro, rows), text: intro };
}
