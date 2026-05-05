import { getContext, updateContext, type ConversationContext } from "../conversation.state";
import { textToSpeech } from "../../../voice/textToSpeech";
import { InquiryTool, type InquiryToolResult } from "../agent/inquiry.agent";
import { AzureEmbeddingProvider } from "../../semantic/azureEmbeddingProvider";
import { semanticSearchServices } from "../../semantic/semanticSearch";
import { FetchServiceInfoTool } from "./fetch.service.info.tool";

function normalizeArabic(text: string): string {
    return (text ?? "")
        .trim()
        .toLowerCase()
        .replace(/[أإآ]/g, "ا")
        .replace(/ة/g, "ه")
        .replace(/ى/g, "ي")
        .replace(/[٠-٩]/g, d => "0123456789"["٠١٢٣٤٥٦٧٨٩".indexOf(d)])
        .replace(/[؟?!.،,]/g, "")
        .replace(/\s+/g, " ");
}

function detectDrivingLicenseService(text: string): { serviceId: string; canonicalName: string } | null {
    const normalized = normalizeArabic(text);
    const hasDrivingMention =
        normalized.includes("رخص") ||
        normalized.includes("سياق") ||
        normalized.includes("قياد") ||
        normalized.includes("license") ||
        normalized.includes("driving");

    const hasOtherService = ["هويه", "جواز", "شهاده", "وفاه", "مولود", "زواج", "جنسيه", "مواطنه"].some(keyword =>
        normalized.includes(keyword)
    );

    if (!hasDrivingMention || hasOtherService) {
        return null;
    }

    const isLost = ["فاقد", "ضايع", "مفقود", "انسرقت"].some(keyword => normalized.includes(keyword));
    if (isLost) {
        return {
            serviceId: "DRIVING_LICENSE_LOST",
            canonicalName: "إصدار رخصة سائق بدل فاقد",
        };
    }

    const isDamaged = ["تالف", "تالفه", "مكسور", "ممزق", "تغيير", "تبديل"].some(keyword => normalized.includes(keyword));
    if (isDamaged) {
        return {
            serviceId: "DRIVING_LICENSE_DAMAGED",
            canonicalName: "إصدار رخصة سائق بدل تالف",
        };
    }

    const isNew = ["اول مره", "اول مرة", "لاول مره", "لاول مرة", "رخصه جديده", "رخصة جديدة", "اصدار", "استخراج"].some(keyword =>
        normalized.includes(keyword)
    );
    if (isNew) {
        return {
            serviceId: "ISSUE_NEW_DRIVING_LICENSE",
            canonicalName: "إصدار رخصة سياقة جديدة",
        };
    }

    return null;
}

function extractServiceQuery(text: string): string {
    const normalized = text.trim();

    // Remove common inquiry prefixes that dilute semantic meaning
    const prefixPatterns = [
        /^بدي\s+(أعرف|اعرف)\s+(المستندات|الأوراق|الوثائق)\s+(المطلوبة|اللازمة)\s+(ل|لـ)\s*/i,
        /^شو\s+(المستندات|الأوراق|الوثائق)\s+(المطلوبة|اللازمة)\s+(ل|لـ)\s*/i,
        /^(المستندات|الأوراق|الوثائق)\s+(المطلوبة|اللازمة)\s+(ل|لـ)\s*/i,
        /^بدي\s+(أعرف|اعرف)\s+(السعر|الرسوم|التكلفة)\s+(ل|لـ)\s*/i,
        /^شو\s+(السعر|الرسوم|التكلفة)\s+(ل|لـ)\s*/i,
        /^(كم|قديش)\s+(سعر|رسوم|تكلفة)\s*/i,
        // "بدي استفسر عن سعر X" / "بدي استفسر عن X" — e.g. "بدي استفسر عن سعر تغيير مكان السكن"
        /^بدي\s+استفسر\s+عن\s+(سعر|السعر|رسوم|الرسوم|تكلفة|التكلفة|مستندات|المستندات|أوراق|الأوراق|وثائق|الوثائق)?\s*/i,
        /^استفسار\s+عن\s+(سعر|السعر|رسوم|الرسوم|تكلفة|مستندات|المستندات|أوراق)?\s*/i,
        /^بدي\s+(أسأل|اسأل)\s+عن\s+(سعر|رسوم|تكلفة|مستندات|أوراق)?\s*/i,
    ];

    let cleaned = normalized;
    for (const pattern of prefixPatterns) {
        cleaned = cleaned.replace(pattern, '');
    }

    // If we removed too much (less than 3 chars), return original
    if (cleaned.trim().length < 3) {
        return normalized;
    }

    return cleaned.trim();
}

function inferInquiryType(text: string): "PRICE" | "DOCUMENTS" | null {
    const normalized = text.replace(/\s+/g, " ").trim();

    if (
        normalized.includes("مستند") ||
        normalized.includes("اوراق") ||
        normalized.includes("أوراق") ||
        normalized.includes("وثائق") ||
        normalized.includes("شو لازم") ||
        normalized.includes("شو بدي اجيب") ||
        normalized.includes("المطلوبة")
    ) {
        return "DOCUMENTS";
    }

    if (
        normalized.includes("سعر") ||
        normalized.includes("السعر") ||
        normalized.includes("رسوم") ||
        normalized.includes("كم") ||
        normalized.includes("قديش")
    ) {
        return "PRICE";
    }

    return null;
}

export class InquiryServiceSelectionTool extends InquiryTool {
    name = "InquiryServiceSelectionTool";

    // canHandle(context: ConversationContext, _text: string): boolean {
    //     return (
    //         context.stage === "SERVICE" &&
    //         !context.serviceId &&
    //         !!context.inquiryType &&
    //         context.inquiryMode !== "WAITING_FOR_TYPE" && !context.deathStep // 🔥 امنعيه إذا فلو وفاة شغّال 
    //     );
    // }
    canHandle(context: ConversationContext, text: string): boolean {
        if (context.birthStep) return false;

        const normalized = text.replace(/\s+/g, " ").trim();

        const isBirthRelated =
            normalized.includes("تسجيل مولود") ||
            (normalized.includes("تسجيل") && normalized.includes("مولود")) ||
            normalized.includes("مولود");

        if (isBirthRelated) return false; // 🚫 ممنوع تختاري خدمة هون

        return (
            context.stage === "SERVICE" &&
            !context.serviceId &&
            (!!context.inquiryType || context.intent === "INQUIRY") &&
            context.inquiryMode !== "WAITING_FOR_TYPE" &&
            !context.deathStep
        );
    }
    async execute(
        context: ConversationContext,
        text: string,
        sessionId: string
    ): Promise<InquiryToolResult> {
        if (text.trim().length < 4) {
            const message = "عن أي خدمة حابة تستفسري؟";

            updateContext(sessionId, { lastBotMessage: message });
            const audio = await textToSpeech(message);

            return {
                success: true,
                response: {
                    message,
                    stage: "SERVICE",
                    audioBase64: audio.toString("base64"),
                },
            };
        }

        const provider = new AzureEmbeddingProvider();

        // Extract core service query from inquiry context
        const serviceQuery = extractServiceQuery(text);

        const dedicatedDrivingService = detectDrivingLicenseService(serviceQuery);
        if (dedicatedDrivingService) {
            const inferredType = inferInquiryType(text);

            updateContext(sessionId, {
                serviceId: dedicatedDrivingService.serviceId,
                serviceName: dedicatedDrivingService.canonicalName,
                inquiryType: inferredType ?? undefined,
                inquiryMode: inferredType ? "NONE" : "WAITING_FOR_TYPE",
            });

            if (inferredType) {
                const fetchTool = new FetchServiceInfoTool();
                return fetchTool.execute(getContext(sessionId), text, sessionId);
            }

            const message = `خدمة "${dedicatedDrivingService.canonicalName}".\nبدك تعرف السعر ولا المستندات المطلوبة؟`;
            updateContext(sessionId, { lastBotMessage: message });

            const audio = await textToSpeech(message);
            return {
                success: true,
                response: {
                    message,
                    stage: "SERVICE",
                    audioBase64: audio.toString("base64"),
                },
            };
        }

        const results = await semanticSearchServices({
            query: serviceQuery,
            provider,
            topK: 5,
        });

        const best = results[0];

        if (!best || best.score < 0.4) {
            const message = "ما قدرت أحدد الخدمة. ممكن تحكيلي اسمها بطريقة أوضح؟";

            updateContext(sessionId, { lastBotMessage: message });
            const audio = await textToSpeech(message);

            return {
                success: true,
                response: {
                    message,
                    stage: "SERVICE",
                    audioBase64: audio.toString("base64"),
                },
            };
        }

        const inferredType = inferInquiryType(text);

        // 🔹 إذا النوع واضح من أول جملة
        if (inferredType) {
            updateContext(sessionId, {
                serviceId: best.serviceId,
                serviceName: best.canonicalName,
                inquiryType: inferredType,
                inquiryMode: "NONE",
            });

            // نفّذ Fetch مباشرة
            const fetchTool = new FetchServiceInfoTool();
            return fetchTool.execute(getContext(sessionId), text, sessionId);
        }

        // 🔹 إذا النوع مش واضح → اسأل
        updateContext(sessionId, {
            serviceId: best.serviceId,
            serviceName: best.canonicalName,
            inquiryMode: "WAITING_FOR_TYPE",
        });

        const message = `خدمة "${best.canonicalName}".\nبدك تعرف السعر ولا المستندات المطلوبة؟`;
        updateContext(sessionId, { lastBotMessage: message });

        const audio = await textToSpeech(message);
        return {
            success: true,
            response: {
                message,
                stage: "SERVICE",
                audioBase64: audio.toString("base64"),
            },
        };
    }
}
