// src/modules/notifications/sms.service.ts
//
// High-level SMS helpers consumed by business logic.
// Each function:
//   1. Validates its inputs.
//   2. Normalises the phone number to the Israeli +972 format.
//   3. Renders the appropriate Arabic template.
//   4. Dispatches to the configured SMS provider.

import crypto from 'crypto';
import { createSmsProvider } from './sms.provider.js';
import { SERVICE_NAME, SMS_TEMPLATES, renderTemplate } from './sms.templates.js';
import { logger } from '../../utils/logger.js';

// ─────────────────────────────────────────────
// Provider singleton (lazy, module-level)
// ─────────────────────────────────────────────

const provider = createSmsProvider();

function formatDateTime(date: string): string {
  let datePart = date;
  let timePart = '';

  if (date.includes('،')) {
    [datePart, timePart] = date.split('،');
  } else if (date.includes(',')) {
    [datePart, timePart] = date.split(',');
  } else if (date.includes(' ')) {
    const parts = date.split(' ');
    datePart = parts[0];
    timePart = parts[1] ?? '';
  }

  datePart = datePart.trim();
  timePart = timePart.trim();

  // إضافة AM / PM إذا مش موجودة
  if (timePart && !timePart.toUpperCase().includes('AM') && !timePart.toUpperCase().includes('PM')) {
    const hour = parseInt(timePart.split(':')[0], 10);

    if (!isNaN(hour)) {
      timePart += hour >= 12 ? ' PM' : ' AM';
    }
  }

  return timePart
    ? `${datePart} الساعة ${timePart}`
    : datePart;
}
// ─────────────────────────────────────────────
// Phone normalisation
// ─────────────────────────────────────────────

/**
 * Convert any local Israeli phone number to the international 972 format.
 *
 *   "0591234567"   → "972591234567"
 *   "972591234567" → "972591234567"  (unchanged)
 *   "+972591234567" → "972591234567" (strip leading +)
 *
 */
export function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');

  if (digits.startsWith('972')) return digits;
  if (digits.startsWith('0')) return '972' + digits.slice(1);

  // If the number doesn't match either pattern, return it as-is so the
  // provider can surface a meaningful gateway error rather than silently
  // mangling the number.
  return digits;
}

// ─────────────────────────────────────────────
// Internal send helper
// ─────────────────────────────────────────────

async function send(rawPhone: string, message: string): Promise<void> {
  if (!rawPhone) throw new Error('SMS: phone number is required');
  if (!message) throw new Error('SMS: message body is required');
    console.log("RAW PHONE:", rawPhone); // 👈 هون


  const to = normalizePhone(rawPhone);
    console.log("NORMALIZED:", to); // 👈 وهون

  logger.debug({ to }, 'Dispatching SMS');
  await provider.sendSms(to, message);
}

// ─────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────

/**
 * Send a one-time password to the given phone number.
 */
export async function sendOTP(phone: string, code: string): Promise<void> {
  if (!code) throw new Error('SMS sendOTP: code is required');

  const message = renderTemplate(SMS_TEMPLATES.OTP, {
    service: SERVICE_NAME,
    code,
  });

  await send(phone, message);
}

/**
 * Send a booking confirmation with the service name and appointment date/time.
 * @param date Human-readable date string in the desired locale.
 * @param serviceName The name of the booked service.
 */
export async function sendBookingConfirmation(
  phone: string,
  date: string,
  serviceName: string
): Promise<void> {
  if (!date) throw new Error('SMS sendBookingConfirmation: date is required');
  if (!serviceName) throw new Error('SMS sendBookingConfirmation: serviceName is required');

  const formattedDate = formatDateTime(date);

  const message = renderTemplate(SMS_TEMPLATES.BOOKING, {
    service: SERVICE_NAME,
    date: formattedDate,
    serviceName,
  });

  await send(phone, message);
}

/**
 * Send a reminder before the appointment.
 * @param date Human-readable date string in the desired locale.
 */
export async function sendReminder(phone: string, date: string): Promise<void> {
  if (!date) throw new Error('SMS sendReminder: date is required');

  const formattedDate = formatDateTime(date);

  const message = renderTemplate(SMS_TEMPLATES.REMINDER, {
    service: SERVICE_NAME,
    date: formattedDate,
  });

  await send(phone, message);
}

/**
 * Notify the user that their appointment has been cancelled.
 */
export async function sendCancellation(
  phone: string,
  serviceName: string
): Promise<void> {
  if (!serviceName) throw new Error('SMS sendCancellation: serviceName is required');

  const message = renderTemplate(SMS_TEMPLATES.CANCELLED, {
    service: SERVICE_NAME,
    serviceName,
  });

  await send(phone, message);
}

/**
 * Notify the user that their appointment has been rescheduled.
 * @param date New human-readable appointment date/time.
 */
export async function sendUpdate(
  phone: string,
  date: string,
  serviceName: string
): Promise<void> {
  if (!date) throw new Error('SMS sendUpdate: date is required');
  if (!serviceName) throw new Error('SMS sendUpdate: serviceName is required');

  const formattedDate = formatDateTime(date);

  const message = renderTemplate(SMS_TEMPLATES.UPDATED, {
    service: SERVICE_NAME,
    date: formattedDate,
    serviceName,
  });

  await send(phone, message);
}
// ─────────────────────────────────────────────
// OTP generation
// ─────────────────────────────────────────────

/**
 * Generate a cryptographically random 6-digit OTP string.
 */
export function generateOtp(): string {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
}

// ─────────────────────────────────────────────
// sendOtpSms  – generate OTP and send via provider
// ─────────────────────────────────────────────

/**
 * Generate a fresh OTP, render the Arabic OTP template, and dispatch it
 * through the configured SMS provider.
 *
 * @returns The generated OTP code so the caller can persist it for verification.
 */
export async function sendOtpSms(phone: string): Promise<string> {
  if (!phone) throw new Error('sendOtpSms: phone number is required');

  const otp = generateOtp();

  const message = renderTemplate(SMS_TEMPLATES.OTP, {
    service: SERVICE_NAME,
    code: otp,
  });

  await send(phone, message);

  return otp;
}
