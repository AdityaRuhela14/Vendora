import nodemailer from 'nodemailer';
import env from '../config/env.js';
import logger from './logger.js';

let transporter;

export function getMailer() {
  if (transporter) return transporter;
  if (env.SMTP_HOST) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
  } else {
    // Dev/test fallback: renders the message as JSON in logs, never claims delivery.
    transporter = nodemailer.createTransport({ jsonTransport: true });
  }
  return transporter;
}

export async function sendMail({ to, subject, html, text, attachments = [] }) {
  const info = await getMailer().sendMail({ from: env.EMAIL_FROM, to, subject, html, text, attachments });
  if (!env.SMTP_HOST && !env.isTest) {
    logger.info({ to, subject, messageId: info.messageId, mode: 'jsonTransport-no-smtp-configured' }, 'Email rendered (not delivered: SMTP not configured)');
  }
  return { messageId: info.messageId, delivered: Boolean(env.SMTP_HOST), skipped: false };
}
