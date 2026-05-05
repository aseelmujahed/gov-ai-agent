// conversation.state.ts
export type ConversationStage =
  | "SERVICE"
  | "SERVICE_CLARIFICATION"
  | "IDENTITY"
  | "DATE"
  | "TIME"
  | "CONFIRM"
  | "CONFIRM_MODIFY_WHAT"
  | "DONE";

export type InquiryMode = "NONE" | "WAITING_FOR_TYPE";
export type InquiryType = "PRICE" | "DOCUMENTS" | "BOTH";
export type BookingPrompt = "NONE" | "WAITING_CONFIRM";

export type UserIntent =
  | "INQUIRY"
  | "BOOK_APPOINTMENT"
  | "MODIFY_APPOINTMENT"
  | "CANCEL_APPOINTMENT"
  | "GREET"
  | "THANKS"
  | "UNKNOWN";

export type ConversationContext = {
  // ===== Core stage =====
  stage: ConversationStage;

  // ===== Service selection =====
  serviceId?: string;
  serviceName?: string;
  serviceAlternatives?: {
    serviceId: string;
    canonicalName: string;
  }[];

  lastBotMessage?: string;

  // 🆕 Question-Answer Binding
  // Tracks which flow owns the next user input to prevent routing conflicts
  pendingQuestion?: {
    flowOwner: "passport" | "identity" | "marital" | "birth" | "death" | "booking";
    questionType: string;  // e.g., "IS_VALID", "AGE", "REASON"
    expectedAnswerType: "yes_no" | "reason" | "age" | "date" | "free_text";
    askedAt: Date;
  };

  // ===== Appointments list (modify / cancel) =====
  appointments?: Array<{
    id: string;
    appointmentDate: string;
    service: {
      canonicalName: string;
    };
  }>;

  // ===== Identity issuance flow =====
  identityIssuanceStep?: "HAS_PREVIOUS_ID" | "REASON";

  // ===== Passport issuance flow =====
  passportIssuanceStep?:
  | "HAS_PREVIOUS_PASSPORT"
  | "FIRST_TIME_AGE"
  | "REASON"
  | "IS_VALID"
  | "RENEWAL_AGE"
  | "RENEWAL_VALIDITY_PERIOD";

  // ===== Birth registration flow =====
  birthStep?: "WHERE" | "CITIZENSHIP";
  birthWhere?: "LOCAL" | "ABROAD";

  // ===== Death registration flow =====
  deathStep?: "WHERE" | "TYPE_LOCAL";
  deathWhere?: "LOCAL" | "ABROAD";

  // ===== Marital status flow =====
  maritalStep?:
  | "ASK_TYPE"        // زواج / طلاق / أرمل / توثيق
  | "ASK_KIND"        // مواطنين / مختلط
  | "DONE";
  maritalType?: "MARRIAGE" | "DIVORCE" | "WIDOW" | "ATTESTATION";
  maritalKind?: "CITIZENS" | "MIXED";

  // Certificates flow
  certificateStep?: "TYPE";

  // Restore citizenship flow
  restoreCitizenshipStep?: "AWAITING_TYPE";
  restoreCitizenshipPending?: boolean;
  restoreCitizenshipResolved?: boolean;
  // Driving license replacement flow
drivingLicenseStep?: "START" | "REASON" | "ASK_REPLACEMENT_TYPE";
  // ===== Auth =====
  nationalId?: string;
  phoneNumber?: string;
  authToken?: string;
  fullName?: string;
  isSignup?: boolean;

  // ===== Booking =====
  date?: string;
  time?: string;
  // ✅ set ONLY after appointment is successfully created
  confirmedAppointmentId?: string;

  inquiryMode?: InquiryMode;
  inquiryType?: InquiryType;
  bookingPrompt?: BookingPrompt;
  inquiryInterrupt?: boolean; // ✅ Flag for inquiry during DATE/TIME stage

  afterIdentity?: "MODIFY_APPOINTMENT" | "BOOK_APPOINTMENT" | "CANCEL_APPOINTMENT";
  serviceLocked?: boolean;

  // ===== Pre-identity dedicated flow routing =====
  // Set before entering IDENTITY when user mentions a dedicated-flow service.
  // After OTP, identity.flow.ts uses this to route to the correct flow handler
  // instead of asking "أي خدمة بدك تحجز؟" again.
  pendingServiceCategory?: "IDENTITY_ISSUANCE" | "PASSPORT_ISSUANCE" | "MARITAL_STATUS" | "BIRTH_REGISTRATION" | "DEATH_REGISTRATION" | "CERTIFICATES" | "DRIVING_LICENSE" | "CITIZENSHIP";
  // The original user text that triggered the category detection, passed to the flow handler
  pendingInitialText?: string;


  // ===== CONFIRM stage modification tracking =====
  confirmModifyingDateOnly?: boolean; // User at CONFIRM said "بدي أغير التاريخ"
  confirmModifyingTimeOnly?: boolean; // User at CONFIRM said "بدي أغير الوقت"


  // ===== Modify flow =====
  modifyFlow?: {
    step: "ASK_WHICH_APPOINTMENT" | "ASKING_WHAT_TO_CHANGE" | "WAITING_NEW_DATE" | "WAITING_NEW_TIME";
    appointmentId?: string;
    newDateOnly?: Date;
    currentDate?: string; // Store the original appointment date
    modifyBoth?: boolean; // User wants to change both date and time
    modifyDateOnly?: boolean; // User wants to change date only
    modifyTimeOnly?: boolean; // User wants to change time only
  };

  // ===== Cancel flow =====
  cancelFlow?: {
    step: "ASK_WHICH_APPOINTMENT" | "CONFIRM_CANCEL";
    appointmentId?: string;
  };

  intent?: UserIntent;
  intentConfidence?: number;

};

// In-memory conversation store
const store = new Map<string, ConversationContext>();

export function getContext(senderId: string): ConversationContext {
  if (!store.has(senderId)) {
    store.set(senderId, {
      stage: "SERVICE",
      inquiryMode: "NONE",
    });
  }
  return store.get(senderId)!;
}

export function updateContext(
  senderId: string,
  ctx: Partial<ConversationContext>
) {
  const current = getContext(senderId);
  store.set(senderId, { ...current, ...ctx });
}

export function hasExplicitBookingRequest(ctx: ConversationContext): boolean {
  return (
    ctx.intent === "BOOK_APPOINTMENT" ||
    ctx.afterIdentity === "BOOK_APPOINTMENT" ||
    ctx.bookingPrompt === "WAITING_CONFIRM"
  );
}

export function resetContext(senderId: string) {
  store.delete(senderId);
}

/**
 * Shared reset called by every service flow when a duplicate booking is detected.
 *
 * Sets serviceLocked=true so the router's guard on the NEXT message will clear
 * `intent` (see: `if (context.serviceLocked && !context.serviceId) { intent: undefined }`).
 * Without that, the stale BOOK_APPOINTMENT intent would keep routing back to the
 * booking agent instead of the inquiry agent.
 *
 * All active flow steps are also cleared so no flow-lock (`selectAgent` returning null)
 * can trap the session after the duplicate is blocked.
 */
export function resetAfterDuplicateBooking(senderId: string): void {
  updateContext(senderId, {
    stage: "SERVICE",
    serviceId: undefined,
    serviceName: undefined,
    afterIdentity: undefined,
    bookingPrompt: undefined,
    inquiryMode: "NONE",
    inquiryType: undefined,
    // ← KEY: triggers `intent: undefined` on the very next message in decision.router
    serviceLocked: true,
    // Clear every service-flow step so no flow-lock survives
    identityIssuanceStep: undefined,
    passportIssuanceStep: undefined,
    maritalStep: undefined,
    maritalType: undefined,
    maritalKind: undefined,
    birthStep: undefined,
    birthWhere: undefined,
    deathStep: undefined,
    deathWhere: undefined,
    certificateStep: undefined,
    drivingLicenseStep: undefined,
    restoreCitizenshipStep: undefined,
    restoreCitizenshipPending: undefined,
    pendingQuestion: undefined,
    pendingServiceCategory: undefined,
    pendingInitialText: undefined,
  });
}
