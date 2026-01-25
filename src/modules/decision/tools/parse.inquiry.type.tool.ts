import { updateContext, getContext, type ConversationContext } from "../conversation.state";
import { parseInquiryType } from "../inquiry.parser";
import { InquiryTool, type InquiryToolResult } from "../agent/inquiry.agent";
import { FetchServiceInfoTool } from "./fetch.service.info.tool";

export class ParseInquiryTypeTool extends InquiryTool {
  name = "ParseInquiryTypeTool";

  canHandle(context: ConversationContext, text: string): boolean {
    return context.stage === "SERVICE" && context.inquiryMode === "WAITING_FOR_TYPE" &&
    !context.inquiryType;
  }

  async execute(
    context: ConversationContext,
    text: string,
    sessionId: string
  ): Promise<InquiryToolResult> {
    const inquiry = parseInquiryType(text);

    if (!inquiry) {
      const message = "احكيلي لو سمحتي: بدك تعرف السعر ولا المستندات المطلوبة؟";
      updateContext(sessionId, { lastBotMessage: message });

      return {
        success: true,
        response: {
          message,
          stage: "SERVICE",
        },
      };
    }

    // 1️⃣ حدّد نوع الاستفسار
    updateContext(sessionId, {
      inquiryType: inquiry,
      inquiryMode: "NONE",
    });

    // 2️⃣ جيب السياق المحدث
    const updatedContext = getContext(sessionId);

    // 3️⃣ نفّذ FetchServiceInfo مباشرة
    const fetchTool = new FetchServiceInfoTool();
    return fetchTool.execute(updatedContext, text, sessionId);
  }
}
