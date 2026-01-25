import { getContext, updateContext, type ConversationContext } from "../conversation.state";
import { textToSpeech } from "../../../voice/textToSpeech";

export type InquiryAction =
  | "PARSE_INQUIRY_TYPE"
  | "FETCH_SERVICE_INFO"
  | "CONFIRM_BOOKING_AFTER_INQUIRY"
  | "RESPOND_MESSAGE";

export type InquiryAgentResponse = {
  message: string;
  stage?: string;
  audioBase64?: string;
  completed?: boolean;
};

export type InquiryToolResult = {
  success: boolean;
  response?: InquiryAgentResponse;
  error?: string;
};

export abstract class InquiryTool {
  abstract name: string;
  abstract canHandle(context: ConversationContext, text: string): boolean;
  abstract execute(context: ConversationContext, text: string, sessionId: string): Promise<InquiryToolResult>;
}

export class InquiryAgent {
  private tools: InquiryTool[] = [];

  registerTool(tool: InquiryTool) {
    this.tools.push(tool);
  }

   async processMessage(sessionId: string, text: string): Promise<InquiryAgentResponse> {
    const context = getContext(sessionId);

    // Evaluate current context and decide next action
    const action = await this.decideNextAction(context, text);

    // Execute exactly one action
    const result = await this.executeAction(action, context, text, sessionId);

    if (!result.success) {
      // Fallback response
      const message = "عذراً، حدث خطأ في معالجة الاستفسار. يرجى المحاولة مرة أخرى.";
      updateContext(sessionId, { lastBotMessage: message });
      const audio = await textToSpeech(message);
      return {
        message,
        stage: context.stage,
        audioBase64: audio.toString("base64")
      };
    }

    return result.response!;
  }

  private async decideNextAction(context: ConversationContext, text: string): Promise<InquiryAction> {
    // Check inquiry states
    if (context.stage === "SERVICE" && context.inquiryMode === "WAITING_FOR_TYPE") {
      return "PARSE_INQUIRY_TYPE";
    }

    if (context.stage === "SERVICE" && context.inquiryType && context.serviceId) {
      return "FETCH_SERVICE_INFO";
    }

    if (
      context.stage === "SERVICE" &&
      context.serviceId &&
      context.bookingPrompt === "WAITING_CONFIRM"
    ) {
      return "CONFIRM_BOOKING_AFTER_INQUIRY";
    }

    return "RESPOND_MESSAGE";
  }

  private async executeAction(
    action: InquiryAction,
    context: ConversationContext,
    text: string,
    sessionId: string
  ): Promise<InquiryToolResult> {
    console.log("🔧 [TOOL EXECUTION] START", {
      sessionId,
      agent: "InquiryAgent",
      action,
      contextBefore: {
        stage: context.stage,
        inquiryMode: context.inquiryMode,
        inquiryType: context.inquiryType,
        serviceId: context.serviceId,
        bookingPrompt: context.bookingPrompt
      },
      inputText: text
    });

    // Find the appropriate tool for this action
    const tool = this.tools.find(t => t.canHandle(context, text));

    if (tool) {
      console.log("🔧 [TOOL EXECUTION] FOUND TOOL", {
        sessionId,
        toolName: tool.name,
        action
      });

      try {
        const result = await tool.execute(context, text, sessionId);

        console.log("🔧 [TOOL EXECUTION] SUCCESS", {
          sessionId,
          agent: "InquiryAgent",
          action,
          toolName: tool.name,
          success: result.success,
          responseStage: result.response?.stage,
          responseCompleted: result.response?.completed,
          error: result.error
        });

        return result;
      } catch (error) {
        console.error("🔧 [TOOL EXECUTION] ERROR", {
          sessionId,
          agent: "InquiryAgent",
          action,
          toolName: tool.name,
          error: error instanceof Error ? error.message : String(error),
          stack: error instanceof Error ? error.stack : undefined
        });

        throw error;
      }
    }

    console.log("🔧 [TOOL EXECUTION] NO TOOL FOUND", {
      sessionId,
      action,
      availableTools: this.tools.map(t => t.name)
    });

    // Default message response
    return {
      success: true,
      response: {
        message: "كيف يمكنني مساعدتك في الاستفسار عن الخدمات؟",
        stage: context.stage
      }
    };
  }
}