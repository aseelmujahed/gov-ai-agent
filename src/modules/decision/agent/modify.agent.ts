import { getContext, updateContext, type ConversationContext } from "../conversation.state";
import { textToSpeech } from "../../../voice/textToSpeech";

export type ModifyAction =
  | "FETCH_APPOINTMENTS"
  | "SELECT_APPOINTMENT"
  | "PARSE_NEW_DATE"
  | "PARSE_NEW_TIME"
  | "MODIFY_APPOINTMENT"
  | "RESPOND_MESSAGE";

export type ModifyAgentResponse = {
  message: string;
  stage?: string;
  audioBase64?: string;
  completed?: boolean;
};

export type ModifyToolResult = {
  success: boolean;
  response?: ModifyAgentResponse;
  error?: string;
};

export abstract class ModifyTool {
  abstract name: string;
  abstract canHandle(context: ConversationContext, text: string): boolean;
  abstract execute(context: ConversationContext, text: string, sessionId: string): Promise<ModifyToolResult>;
}

export class ModifyAppointmentAgent {
  private tools: ModifyTool[] = [];

  registerTool(tool: ModifyTool) {
    this.tools.push(tool);
  }

  async processMessage(sessionId: string, text: string): Promise<ModifyAgentResponse> {
    const context = getContext(sessionId);

    // Evaluate current context and decide next action
    const action = await this.decideNextAction(context, text);

    // Execute exactly one action
    const result = await this.executeAction(action, context, text, sessionId);

    if (!result.success) {
      // Fallback response
      const message = "عذراً، حدث خطأ في تعديل الموعد. يرجى المحاولة مرة أخرى.";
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

  private async decideNextAction(context: ConversationContext, text: string): Promise<ModifyAction> {
    // Check if we need to start the modify flow
    if (!context.modifyFlow) {
      return "FETCH_APPOINTMENTS";
    }

    // Stage-based decision making for modify flow
    switch (context.modifyFlow.step) {
      case "ASK_WHICH_APPOINTMENT":
        return "SELECT_APPOINTMENT";

      case "WAITING_NEW_DATE":
        return "PARSE_NEW_DATE";

      case "WAITING_NEW_TIME":
        return "PARSE_NEW_TIME";

      default:
        return "RESPOND_MESSAGE";
    }
  }

  private async executeAction(
    action: ModifyAction,
    context: ConversationContext,
    text: string,
    sessionId: string
  ): Promise<ModifyToolResult> {
    console.log("🔧 [TOOL EXECUTION] START", {
      sessionId,
      agent: "ModifyAppointmentAgent",
      action,
      contextBefore: {
        stage: context.stage,
        modifyFlowStep: context.modifyFlow?.step,
        selectedAppointmentId: context.modifyFlow?.appointmentId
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
          agent: "ModifyAppointmentAgent",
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
          agent: "ModifyAppointmentAgent",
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
        message: "كيف يمكنني مساعدتك في تعديل موعدك؟",
        stage: context.stage
      }
    };
  }
}