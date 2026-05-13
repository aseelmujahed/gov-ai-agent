// booking.agent.ts
import { getContext, updateContext, type ConversationContext } from "../conversation.state";
import { AzureEmbeddingProvider } from "../../semantic/azureEmbeddingProvider";
import { textToSpeech } from "../../../voice/textToSpeech";
import { buildBookingDatePrompt } from "../bookingText";

export type AgentAction =
  | "SELECT_SERVICE"
  | "ASK_SERVICE_CLARIFICATION"
  | "PARSE_DATE"
  | "PARSE_TIME"
  | "CONFIRM_BOOKING"
  | "CREATE_APPOINTMENT"
  | "HANDLE_SPECIAL_SERVICE"
  | "RESPOND_MESSAGE";

export type AgentResponse = {
  message: string;
  stage?: string;
  audioBase64?: string;
  completed?: boolean;
};

export type ToolResult = {
  success: boolean;
  response?: AgentResponse;
  error?: string;
};

export abstract class BookingTool {
  abstract name: string;
  abstract isSpecialFlow?: boolean;
  abstract canHandle(context: ConversationContext, text: string): boolean;
  abstract execute(context: ConversationContext, text: string, sessionId: string): Promise<ToolResult>;
}

export class BookingAgent {
  private tools: BookingTool[] = [];
  private embeddingProvider = new AzureEmbeddingProvider();

  registerTool(tool: BookingTool) {
    this.tools.push(tool);
  }

  async processMessage(sessionId: string, text: string): Promise<AgentResponse> {
    // const context = getContext(sessionId);

    // // Evaluate current context and decide next action
    // const action = await this.decideNextAction(context, text);

    // // Execute exactly one action
    // const result = await this.executeAction(action, context, text, sessionId);
    let context = getContext(sessionId);

    const action = await this.decideNextAction(context, text);
    const result = await this.executeAction(action, context, text, sessionId);

    // 🔁 IMPORTANT: re-read context after tool execution
    context = getContext(sessionId);
    if (!result.success) {
      // Fallback response
      const message = "عذراً، حدث خطأ. يرجى المحاولة مرة أخرى.";
      console.error("[BookingAgent] Fallback triggered:", result.response?.message || result.error);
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

  private async decideNextAction(context: ConversationContext, text: string): Promise<AgentAction> {
    if (context.restoreCitizenshipPending) {
      return "HANDLE_SPECIAL_SERVICE";
    }
    // 🔴 CONTINUE SPECIAL FLOW IF STEP EXISTS
    if (
      context.deathStep ||
      context.birthStep ||
      context.identityIssuanceStep ||
      context.maritalStep ||
      context.drivingLicenseStep
    ) {
      return "HANDLE_SPECIAL_SERVICE";
    }

    if (context.stage === "SERVICE" && !context.serviceId) {
      return "HANDLE_SPECIAL_SERVICE";
    }
    switch (context.stage) {
      case "SERVICE":
        if (!context.serviceId) {
          return "SELECT_SERVICE";
        }
        return "RESPOND_MESSAGE";

      case "DATE":
        return "PARSE_DATE";

      case "TIME":
        return "PARSE_TIME";

      // case "CONFIRM":
      //   return "CONFIRM_BOOKING";
      case "CONFIRM":
        if (context.modifyFlow) {
          return "HANDLE_SPECIAL_SERVICE";
        }
        return "CONFIRM_BOOKING";

      case "CONFIRM_MODIFY_WHAT":
        return "CONFIRM_BOOKING";

      default:
        return "RESPOND_MESSAGE";
    }
  }

  private async executeAction(
    action: AgentAction,
    context: ConversationContext,
    text: string,
    sessionId: string
  ): Promise<ToolResult> {

    const actionToToolMap: Record<AgentAction, string | null> = {
      SELECT_SERVICE: "ServiceSelectionTool",
      ASK_SERVICE_CLARIFICATION: null,
      PARSE_DATE: "DateParsingTool",
      PARSE_TIME: "TimeParsingTool",
      CONFIRM_BOOKING: "ConfirmationTool",
      CREATE_APPOINTMENT: null,
      HANDLE_SPECIAL_SERVICE: null,
      RESPOND_MESSAGE: null,
    };
    if (action === "RESPOND_MESSAGE" && context.stage === "SERVICE" && context.serviceId) {
      updateContext(sessionId, { stage: "DATE" });

      const { message, ttsMessage } = buildBookingDatePrompt(context.serviceName ?? "");

      const audio = await textToSpeech(ttsMessage);

      return {
        success: true,
        response: {
          message,
          stage: "DATE",
          audioBase64: audio.toString("base64")
        }
      };
    }

    // if (action === "HANDLE_SPECIAL_SERVICE") {
    //   for (const tool of this.tools) {
    //     if (tool.isSpecialFlow && tool.canHandle(context, text)) {
    //       console.log("[SPECIAL FLOW MATCHED]", tool.name);
    //       return await tool.execute(context, text, sessionId);
    //     }
    //   }
    //   // fallback → SELECT_SERVICE
    //   return this.executeAction("SELECT_SERVICE", context, text, sessionId);
    // }
    //     if (action === "HANDLE_SPECIAL_SERVICE") {
    //   // 🔒 HARD LOCK: Restore Citizenship pending
    //   if (context.restoreCitizenshipPending) {
    //     const restoreTool = this.tools.find(
    //       t => t.name === "RestoreCitizenshipTool"
    //     );
    //     if (restoreTool && restoreTool.canHandle(context, text)) {
    //       console.log("🔒 [LOCKED FLOW] RestoreCitizenshipTool ONLY");
    //       return await restoreTool.execute(context, text, sessionId);
    //     }
    //     return {
    //       success: true,
    //       response: {
    //         message: context.lastBotMessage ?? "اختاري أحد الخيارين من فضلك.",
    //         stage: context.stage
    //       }
    //     };
    //   }
    //   // 🟡 normal special-flow resolution
    //   for (const tool of this.tools) {
    //     if (tool.isSpecialFlow && tool.canHandle(context, text)) {
    //       console.log("[SPECIAL FLOW MATCHED]", tool.name);
    //       return await tool.execute(context, text, sessionId);
    //     }
    //   }

    //   return this.executeAction("SELECT_SERVICE", context, text, sessionId);
    // }
    if (action === "HANDLE_SPECIAL_SERVICE") {

      // 🔒 HARD LOCK: Restore Citizenship flow
      if (context.restoreCitizenshipPending) {
        const restoreTool = this.tools.find(
          t => t.name === "RestoreCitizenshipTool"
        );

        if (restoreTool) {
          console.log("🔒 [LOCKED FLOW] RestoreCitizenshipTool ONLY");
          return await restoreTool.execute(context, text, sessionId);
        }

        // fallback safety (نادر جدًا)
        return {
          success: true,
          response: {
            message: context.lastBotMessage ?? "اختاري أحد الخيارين من فضلك.",
            stage: context.stage
          }
        };
      }

      // 🟡 باقي special flows (الوضع الطبيعي)
      for (const tool of this.tools) {
        if (tool.isSpecialFlow && tool.canHandle(context, text)) {
          console.log("[SPECIAL FLOW MATCHED]", tool.name);
          return await tool.execute(context, text, sessionId);
        }
      }

      return this.executeAction("SELECT_SERVICE", context, text, sessionId);
    }

    const toolName = actionToToolMap[action];
    const tool = this.tools.find(t => t.name === toolName);

    console.log("🔧 [TOOL EXECUTION] START", {
      sessionId,
      agent: "BookingAgent",
      action,
      toolName,
      contextBefore: {
        stage: context.stage,
        serviceId: context.serviceId,
        serviceName: context.serviceName,
        serviceAlternatives: context.serviceAlternatives?.length
      },
      inputText: text
    });

    if (!tool) {
      console.log("🔧 [TOOL EXECUTION] NO TOOL FOUND", {
        sessionId,
        action,
        toolName,
        availableTools: this.tools.map(t => t.name)
      });

      return {
        success: true,
        response: {
          message: "كيف يمكنني مساعدتك في حجز الموعد؟",
          stage: context.stage
        }
      };
    }
    // ✅ HARD GUARD: never execute a tool that cannot handle the current state
    if (!tool.canHandle(context, text)) {
      console.log("🛑 [TOOL EXECUTION] BLOCKED BY canHandle", {
        sessionId,
        agent: "BookingAgent",
        action,
        toolName,
        stage: context.stage,
        inputText: text,
      });

      // Fallback: route by stage (safe + deterministic)
      if (context.stage === "DATE") {
        return await this.executeAction("PARSE_DATE", context, text, sessionId);
      }
      if (context.stage === "TIME") {
        return await this.executeAction("PARSE_TIME", context, text, sessionId);
      }
      if (context.stage === "CONFIRM") {
        return await this.executeAction("CONFIRM_BOOKING", context, text, sessionId);
      }

      // If we are in SERVICE but tool rejected, try special flows first
      if (context.stage === "SERVICE") {
        return await this.executeAction("HANDLE_SPECIAL_SERVICE", context, text, sessionId);
      }

      return {
        success: true,
        response: {
          message: context.lastBotMessage ?? "ممكن توضحي أكثر؟",
          stage: context.stage,
        },
      };
    }

    try {
      const result = await tool.execute(context, text, sessionId);

      console.log("🔧 [TOOL EXECUTION] SUCCESS", {
        sessionId,
        agent: "BookingAgent",
        action,
        toolName,
        success: result.success,
        responseStage: result.response?.stage,
        responseCompleted: result.response?.completed,
        error: result.error
      });

      return result;
    } catch (error) {
      console.error("🔧 [TOOL EXECUTION] ERROR", {
        sessionId,
        agent: "BookingAgent",
        action,
        toolName,
        error: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined
      });

      throw error;
    }
  }

}