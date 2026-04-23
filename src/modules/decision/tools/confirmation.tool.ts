import { updateContext, type ConversationContext } from "../conversation.state";
import { parseConfirmation, parseModificationTarget } from "../confirm.parser";
import { createAppointment } from "../appointments.client";
import { textToSpeech } from "../../../voice/textToSpeech";
import { BookingTool, type ToolResult } from "../agent/booking.agent";

export class ConfirmationTool extends BookingTool {
    name = "ConfirmationTool";
    isSpecialFlow = false;

    canHandle(context: ConversationContext, text: string): boolean {
        return context.stage === "CONFIRM" || context.stage === "CONFIRM_MODIFY_WHAT";
    }

    async execute(context: ConversationContext, text: string, sessionId: string): Promise<ToolResult> {
        // ===== Handle CONFIRM_MODIFY_WHAT stage =====
        if (context.stage === "CONFIRM_MODIFY_WHAT") {
            const target = parseModificationTarget(text);

            if (!target) {
                // User's response is unclear, repeat the question
                const message = "عذراً، ما فهمت. بدك تغير التاريخ، الوقت، ولا الاتنين؟";
                updateContext(sessionId, { lastBotMessage: message });
                const audio = await textToSpeech(message);
                return {
                    success: true,
                    response: {
                        message,
                        stage: "CONFIRM_MODIFY_WHAT",
                        audioBase64: audio.toString("base64")
                    }
                };
            }

            // Handle based on what user wants to modify
            if (target === "DATE") {
                // Reset only date, keep time
                updateContext(sessionId, {
                    stage: "DATE",
                    date: undefined,
                    confirmModifyingDateOnly: true, // ✅ Track that we're only modifying date
                    confirmModifyingTimeOnly: false,
                    lastBotMessage: "تمام، شو التاريخ الجديد؟"
                });
                const message = "تمام، شو التاريخ الجديد؟";
                const audio = await textToSpeech(message);
                return {
                    success: true,
                    response: {
                        message,
                        stage: "DATE",
                        audioBase64: audio.toString("base64")
                    }
                };
            } else if (target === "TIME") {
                // Reset only time, keep date
                updateContext(sessionId, {
                    stage: "TIME",
                    time: undefined,
                    confirmModifyingTimeOnly: true, // ✅ Track that we're only modifying time
                    confirmModifyingDateOnly: false,
                    lastBotMessage: "تمام، شو الوقت الجديد؟"
                });
                const message = "تمام، شو الوقت الجديد؟";
                const audio = await textToSpeech(message);
                return {
                    success: true,
                    response: {
                        message,
                        stage: "TIME",
                        audioBase64: audio.toString("base64")
                    }
                };
            } else {
                // target === "BOTH" - Reset both date and time
                updateContext(sessionId, {
                    stage: "DATE",
                    date: undefined,
                    time: undefined,
                    confirmModifyingDateOnly: false,
                    confirmModifyingTimeOnly: false,
                    lastBotMessage: "تمام، شو التاريخ الجديد؟"
                });
                const message = "تمام، شو التاريخ الجديد؟";
                const audio = await textToSpeech(message);
                return {
                    success: true,
                    response: {
                        message,
                        stage: "DATE",
                        audioBase64: audio.toString("base64")
                    }
                };
            }
        }

        // ===== Handle CONFIRM stage =====
        const confirmation = parseConfirmation(text);

        if (!confirmation) {
            const message = "عذراً، ما فهمت. بدك أؤكد الحجز ولا لا؟";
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

        // ===== Handle MODIFY intent =====

        // If user ALREADY specified what they want to modify, skip clarification
        if (confirmation === "MODIFY_DATE") {
            // Directly reset date and go to DATE stage
            updateContext(sessionId, {
                stage: "DATE",
                date: undefined,
                confirmModifyingDateOnly: true, // ✅ Track that we're only modifying date
                confirmModifyingTimeOnly: false,
                lastBotMessage: "تمام، شو التاريخ الجديد؟"
            });
            const message = "تمام، شو التاريخ الجديد؟";
            const audio = await textToSpeech(message);
            return {
                success: true,
                response: {
                    message,
                    stage: "DATE",
                    audioBase64: audio.toString("base64")
                }
            };
        }

        if (confirmation === "MODIFY_TIME") {
            // Directly reset time and go to TIME stage
            updateContext(sessionId, {
                stage: "TIME",
                time: undefined,
                confirmModifyingTimeOnly: true, // ✅ Track that we're only modifying time
                confirmModifyingDateOnly: false,
                lastBotMessage: "تمام، شو الوقت الجديد؟"
            });
            const message = "تمام، شو الوقت الجديد؟";
            const audio = await textToSpeech(message);
            return {
                success: true,
                response: {
                    message,
                    stage: "TIME",
                    audioBase64: audio.toString("base64")
                }
            };
        }

        if (confirmation === "MODIFY_BOTH") {
            // Directly reset both and go to DATE stage
            updateContext(sessionId, {
                stage: "DATE",
                date: undefined,
                time: undefined,
                confirmModifyingDateOnly: false,
                confirmModifyingTimeOnly: false,
                lastBotMessage: "تمام، شو التاريخ الجديد؟"
            });
            const message = "تمام، شو التاريخ الجديد؟";
            const audio = await textToSpeech(message);
            return {
                success: true,
                response: {
                    message,
                    stage: "DATE",
                    audioBase64: audio.toString("base64")
                }
            };
        }

        // Generic modification - ask clarification
        if (confirmation === "MODIFY") {
            // Ask clarification: what do they want to modify?
            const message = "بدك تغير التاريخ، الوقت، ولا الاتنين؟";
            updateContext(sessionId, {
                stage: "CONFIRM_MODIFY_WHAT",
                lastBotMessage: message
            });
            const audio = await textToSpeech(message);
            return {
                success: true,
                response: {
                    message,
                    stage: "CONFIRM_MODIFY_WHAT",
                    audioBase64: audio.toString("base64")
                }
            };
        }

        // ===== Handle NO (cancellation) =====
        if (confirmation === "NO") {
            // User cancelled, reset to service selection
            updateContext(sessionId, {
                stage: "SERVICE",
                serviceId: undefined,
                serviceName: undefined,
                date: undefined,
                time: undefined,
                confirmedAppointmentId: undefined,
                lastBotMessage: "تمام، ألغينا الحجز."
            });

            const message = "تمام، ألغينا الحجز.";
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

        // ===== Handle YES (confirmation) - User confirmed, create appointment =====
        try {
            if (!context.serviceId || !context.date || !context.time || !context.authToken) {
                throw new Error("Missing required context for appointment creation");
            }

            const appointmentDate = new Date(context.date);
            const [hours, minutes] = context.time.split(':').map(Number);
            appointmentDate.setHours(hours, minutes, 0, 0);

            const appointment = await createAppointment(
                "http://localhost:4000",
                {
                    serviceId: context.serviceId,
                    date: appointmentDate.toISOString()
                },
                context.authToken
            );

            const tempAppointmentId = `${context.serviceId}_${context.date}_${context.time}`;

            updateContext(sessionId, {
                stage: "DONE",
                confirmedAppointmentId: tempAppointmentId, // ⬅️ هاي المفتاح!
                lastBotMessage: "تم الحجز بنجاح!"
            });

            const message = "تم الحجز بنجاح!";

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

            // فحص إذا كان خطأ Duplicate (409)
            const is409 = (error as any)?.status === 409;
            const isDuplicate = is409 ||
                (error instanceof Error &&
                    (error.message.includes("DUPLICATE") ||
                        error.message.includes("موعد قادم")));

            const message = isDuplicate
                ? `عذراً، لديك موعد قادم لخدمة ${context.serviceName || "هذه الخدمة"} بالفعل. لا يمكنك حجز موعد آخر.`
                : "عذراً، حدث خطأ في إنشاء الموعد. يرجى المحاولة مرة أخرى.";

            updateContext(sessionId, {
                lastBotMessage: message,
                stage: "SERVICE", // نرجع للـ SERVICE بدل CONFIRM
                serviceId: undefined,
                serviceName: undefined,
                date: undefined,
                time: undefined,
                confirmedAppointmentId: undefined
            });

            const audio = await textToSpeech(message);
            return {
                success: true,
                response: {
                    message,
                    stage: "SERVICE", // مش CONFIRM
                    audioBase64: audio.toString("base64")
                }
            };
        }
    }
}
