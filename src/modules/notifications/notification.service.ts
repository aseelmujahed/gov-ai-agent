import { prisma } from '../../db/prisma.js';

export interface SmsProvider {
  sendSms(to: string, message: string): Promise<void>;
}

export class ConsoleSmsProvider implements SmsProvider {
  async sendSms(to: string, message: string): Promise<void> {
    // eslint-disable-next-line no-console
    console.log(`[SMS to ${to}] ${message}`);
  }
}

export async function logNotification(data: {
  channel: string;
  to: string;
  message: string;
  subject?: string;
  status?: string;
}) {
  return prisma.notification.create({
    data: {
      channel: data.channel,
      to: data.to,
      message: data.message,
      subject: data.subject,
      status: data.status ?? 'SENT'
    }
  });
}
