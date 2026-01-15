import { updateContext, type ConversationContext } from "../conversation.state";
import { parseConfirmation } from "../confirm.parser";
import { createAppointment } from "../appointments.client";
import { textToSpeech } from "../../../voice/textToSpeech";
import { BookingTool, type ToolResult } from "../agent/booking.agent";

export class ConfirmationTool extends BookingTool {
    name = "ConfirmationTool";

    canHandle(context: ConversationContext, text: string): boolean {
        return context.stage === "CONFIRM";
    }

    async execute(context: ConversationContext, text: string, sessionId: string): Promise<ToolResult> {
        const confirmation = parseConfirmation(text);

        if (!confirmation) {
            const message = "عذراً، ما فهمت. بدك أؤكد الحجز ولا لا؟ (نعم/لا)";
            updateContext(sessionId, { lastBotMessage: message });
            const audio = await textToSpeech(message);
            return {
                success: true,
                response: {
                    message,
                    stage: "CONFIRM",
                    audioBase64: audio.toString("base64")
                }
            };
        }

        if (!confirmation || confirmation === "NO") {
            // User cancelled, reset to service selection
            updateContext(sessionId, {
                stage: "SERVICE",
                serviceId: undefined,
                serviceName: undefined,
                date: undefined,
                time: undefined,
                lastBotMessage: "تمام، إلغينا الحجز. أي خدمة بدك تحجزها؟"
            });

            const message = "تمام، إلغينا الحجز. أي خدمة بدك تحجزها؟";
            const audio = await textToSpeech(message);
            return {
                success: true,
                response: {
                    message,
                    stage: "SERVICE",
                    audioBase64: audio.toString("base64")
                }
            };
        }

        // User confirmed, create appointment
        try {
            if (!context.serviceId || !context.date || !context.time || !context.authToken) {
                throw new Error("Missing required context for appointment creation");
            }

            const appointmentDate = new Date(context.date);
            const [hours, minutes] = context.time.split(':').map(Number);
            appointmentDate.setHours(hours, minutes, 0, 0);

            const result = await createAppointment(
                "http://localhost:4000",
                {
                    serviceId: context.serviceId,
                    date: appointmentDate.toISOString()
                },
                context.authToken
            );

            // 👈 هيك نطلع الـ id الصح
            const appointmentId = result?.appointment?.id;

            updateContext(sessionId, {
                stage: "DONE",
                lastBotMessage: appointmentId
                    ? `تمام، تم الحجز بنجاح! رقم الموعد: ${appointmentId}`
                    : "تمام، تم الحجز بنجاح!"
            });

            const message = appointmentId
                ? `تمام، تم الحجز بنجاح! رقم الموعد: ${appointmentId}`
                : "تمام، تم الحجز بنجاح!";

            const audio = await textToSpeech(message);

            return {
                success: true,
                response: {
                    message,
                    stage: "DONE",
                    audioBase64: audio.toString("base64"),
                    completed: true
                }
            };
        } catch (error) {
            console.error("Appointment creation failed:", error);
            const message = "عذراً، حدث خطأ في إنشاء الموعد. يرجى المحاولة مرة أخرى.";
            updateContext(sessionId, { lastBotMessage: message });
            const audio = await textToSpeech(message);
            return {
                success: true,
                response: {
                    message,
                    stage: "CONFIRM",
                    audioBase64: audio.toString("base64")
                }
            };
        }
    }
}