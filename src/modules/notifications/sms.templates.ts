// src/modules/notifications/sms.templates.ts

export const SERVICE_NAME = 'SpeakGov';

export const SMS_TEMPLATES = {
  OTP: 'عزيزي المستخدم، رمز التحقق الخاص بك هو {{code}} وهو صالح لمدة 5 دقائق. يرجى عدم مشاركته مع أي شخص آخر.',

  BOOKING: 'عزيزي المستخدم، تم حجز خدمة {{serviceName}} بنجاح بتاريخ {{date}}.',

  REMINDER: 'عزيزي المستخدم، تذكير بموعد خدمة {{serviceName}} بتاريخ {{date}}. نرجو الالتزام بالموعد المحدد.',

  CANCELLED: 'عزيزي المستخدم، تم إلغاء خدمة {{serviceName}} بناءً على طلبك. يمكنك حجز موعد جديد في أي وقت.',

  UPDATED: 'عزيزي المستخدم، تم تعديل موعد خدمة {{serviceName}}.\nالموعد الجديد: {{date}}.'
} as const;
/**
 * Replace all {{key}} placeholders in a template string with the
 * corresponding values from `vars`.
 */
export function renderTemplate(
  template: string,
  vars: Record<string, string>
): string {
  return Object.entries(vars).reduce(
    (msg, [key, value]) => msg.replaceAll(`{{${key}}}`, value),
    template
  );
}
