// src/modules/notifications/sms.provider.ts
//
// Defines the SmsProvider abstraction, a console (dev/test) implementation,
// an HTTP-based implementation for any key-authenticated SMS gateway, and a
// factory that selects the right provider based on SMS_PROVIDER env var.

import axios from 'axios';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

// ─────────────────────────────────────────────
// Interface
// ─────────────────────────────────────────────

export interface SmsProvider {
  sendSms(to: string, message: string): Promise<void>;
}

// ─────────────────────────────────────────────
// Console provider  (dev / test)
// ─────────────────────────────────────────────

export class ConsoleSmsProvider implements SmsProvider {
  async sendSms(to: string, message: string): Promise<void> {
    logger.info({ to, message }, '[SMS – console]');
  }
}

// ─────────────────────────────────────────────
// HTTP provider  (production)
// ─────────────────────────────────────────────
//
// Sends a GET request to the configured SMS gateway:
//
//   GET {SMS_API_URL}?to={phone}&msg={encodedMessage}&key={SMS_API_KEY}
//
// The message is URL-encoded here so Arabic text is safely transported
// as a query-string parameter.

export interface HttpSmsProviderOptions {
  apiUrl: string;
  apiKey: string;
}

export class HttpSmsProvider implements SmsProvider {
  private readonly apiUrl: string;
  private readonly apiKey: string;

  constructor(opts: HttpSmsProviderOptions) {
    if (!opts.apiUrl) throw new Error('HttpSmsProvider: SMS_API_URL is required');
    if (!opts.apiKey) throw new Error('HttpSmsProvider: SMS_API_KEY is required');
    this.apiUrl = opts.apiUrl;
    this.apiKey = opts.apiKey;
  }

async sendSms(to: string, message: string): Promise<void> {
const url = `${this.apiUrl}?id=${this.apiKey}&sender=${encodeURIComponent(env.SMS_SENDER)}&to=${to}&msg=${encodeURIComponent(message)}`;
  //console.log("SMS URL:", url);
  
  const response = await axios.get(url);

  console.log("SMS RESPONSE:", response.data);

  if (response.status < 200 || response.status >= 300) {
    throw new Error(`SMS gateway error: status ${response.status}`);
  }

  logger.info({ to }, '[SMS – http] message sent');
}
}

// ─────────────────────────────────────────────
// Factory
// ─────────────────────────────────────────────

export function createSmsProvider(): SmsProvider {
  switch (env.SMS_PROVIDER) {
    case 'http':
      return new HttpSmsProvider({
        apiUrl: env.SMS_API_URL,
        apiKey: env.SMS_API_KEY,
      });

    case 'console':
    default:
      return new ConsoleSmsProvider();
  }
}
