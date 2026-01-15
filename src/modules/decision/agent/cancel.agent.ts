import { getContext, updateContext, type ConversationContext } from "../conversation.state";
import { textToSpeech } from "../../../voice/textToSpeech";

export type CancelAction =
  | "FETCH_APPOINTMENTS"
  | "SELECT_APPOINTMENT"
  | "CONFIRM_CANCEL"
  | "EXECUTE_CANCEL"
  | "RESPOND_MESSAGE";

export type CancelAgentResponse = {
  message: string;
  stage?: string;
  audioBase64?: string;
  completed?: boolean;
};

export type CancelToolResult = {
  success: boolean;
  response?: CancelAgentResponse;
  error?: string;
};

export abstract class CancelTool {
  abstract name: string;
  abstract canHandle(context: ConversationContext, text: string): boolean;
  abstract execute(context: ConversationContext, text: string, sessionId: string): Promise<CancelToolResult>;
}

export class CancelAppointmentAgent {
  private tools: CancelTool[] = [];

  registerTool(tool: CancelTool) {
    this.tools.push(tool);
  }

  async processMessage(sessionId: string, text: string): Promise<CancelAgentResponse> {
    const context = getContext(sessionId);

    // Evaluate current context and decide next action
    const action = await this.decideNextAction(context, text);

    // Execute exactly one action
    const result = await this.executeAction(action, context, text, sessionId);

    if (!result.success) {
      // Fallback response
      const message = "عذراً، حدث خطأ في إلغاء الموعد. يرجى المحاولة مرة أخرى.";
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

  private async decideNextAction(context: ConversationContext, text: string): Promise<CancelAction> {
    // Check if we need to start the cancel flow
    if (!context.cancelFlow) {
      return "FETCH_APPOINTMENTS";
    }

    // Stage-based decision making for cancel flow
    switch (context.cancelFlow.step) {
      case "ASK_WHICH_APPOINTMENT":
        return "SELECT_APPOINTMENT";

      case "CONFIRM_CANCEL":
        return "CONFIRM_CANCEL";

      default:
        return "RESPOND_MESSAGE";
    }
  }

  private async executeAction(
    action: CancelAction,
    context: ConversationContext,
    text: string,
    sessionId: string
  ): Promise<CancelToolResult> {
    console.log("🔧 [TOOL EXECUTION] START", {
      sessionId,
      agent: "CancelAppointmentAgent",
      action,
      contextBefore: {
        stage: context.stage,
        cancelFlowStep: context.cancelFlow?.step,
        selectedAppointmentId: context.cancelFlow?.appointmentId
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
          agent: "CancelAppointmentAgent",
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
          agent: "CancelAppointmentAgent",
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
        message: "كيف يمكنني مساعدتك في إلغاء موعدك؟",
        stage: context.stage
      }
    };
  }
}