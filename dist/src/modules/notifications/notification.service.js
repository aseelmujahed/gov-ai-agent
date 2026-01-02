import crypto from 'crypto';
import { prisma } from '../../db/prisma.js';
export class ConsoleSmsProvider {
    async sendSms(to, message) {
        console.log(`[SMS to ${to}] ${message}`);
    }
}
export async function logNotification(data) {
    return prisma.notification.create({
        data: {
            id: crypto.randomUUID(),
            userId: data.userId,
            type: data.type,
            content: data.content,
            sentAt: data.sentAt ?? new Date()
        }
    });
}
