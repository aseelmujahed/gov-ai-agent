import { type ConversationContext } from "../conversation.state";
import { BookingTool, type ToolResult } from "../agent/booking.agent";
import { BirthRegistrationTool } from "./birth.registration.tool";
import { CertificatesTool } from "./certificates.tool";
import { DeathRegistrationTool } from "./death.registration.tool";
import { DrivingLicenseReplacementTool } from "./driving.license.replacement.tool";
import { IdentityIssuanceTool } from "./identity.issuance.tool";
import { MaritalStatusTool } from "./marital.status.tool";
import { RestoreCitizenshipTool } from "./restore.citizenship.tool";

/**
 * This tool selects WHICH service-specific tool
 * should handle booking after identity verification.
 *
 * It does not contain any business logic.
 */
export class BookingServiceSelectionTool extends BookingTool {
  name = "BookingServiceSelectionTool";
  isSpecialFlow = false;

  // Explicit list of service tools (order matters)
  private readonly serviceTools: BookingTool[] = [
    new DeathRegistrationTool(),
    new BirthRegistrationTool(),
    new IdentityIssuanceTool(),
    new MaritalStatusTool(),
    new CertificatesTool(),
    new DrivingLicenseReplacementTool(),
    new RestoreCitizenshipTool(),
  ];

  canHandle(context: ConversationContext): boolean {
    return (
      context.stage === "SERVICE" &&
      context.afterIdentity === "BOOK_APPOINTMENT" &&
      !context.serviceId
    );
  }

  async execute(
    context: ConversationContext,
    text: string,
    sessionId: string
  ): Promise<ToolResult> {

    for (const tool of this.serviceTools) {
      if (tool.canHandle(context, text)) {
        return tool.execute(context, text, sessionId);
      }
    }

    // No service matched → ask again
    return {
      success: true,
      response: {
        stage: "SERVICE",
        message: "تمام. احكيلي اسم الخدمة اللي بدك تحجزها.",
      },
    };
  }
}
