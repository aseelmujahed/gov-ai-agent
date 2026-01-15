import { getContext, updateContext, type ConversationContext } from "../conversation.state";
import { textToSpeech } from "../../../voice/textToSpeech";
import { InquiryTool, type InquiryToolResult } from "../agent/inquiry.agent";
import { AzureEmbeddingProvider } from "../../semantic/azureEmbeddingProvider";
import { semanticSearchServices } from "../../semantic/semanticSearch";
import { FetchServiceInfoTool } from "./fetch.service.info.tool";

function inferInquiryType(text: string): "PRICE" | "DOCUMENTS" | null {
    if (
        text.includes("مستند") ||
        text.includes("اوراق") ||
        text.includes("وثائق")
    ) {
        return "DOCUMENTS";
    }

    if (
        text.includes("سعر") ||
        text.includes("رسوم") ||
        text.includes("كم")
    ) {
        return "PRICE";
    }

    return null;
}

export class InquiryServiceSelectionTool extends InquiryTool {
    name = "InquiryServiceSelectionTool";

    canHandle(context: ConversationContext, _text: string): boolean {
        return (
            context.stage === "SERVICE" &&
            !context.serviceId &&
            context.inquiryMode !== "WAITING_FOR_TYPE"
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

        const results = await semanticSearchServices({
            query: text,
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
