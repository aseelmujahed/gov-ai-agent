// export type ConversationStage = "SERVICE" | "SERVICE_CLARIFICATION" | "IDENTITY" | "DATE" | "TIME" | "CONFIRM";
// export type InquiryMode = "NONE" | "WAITING_FOR_TYPE";
// export type InquiryType = "PRICE" | "DOCUMENTS";
// export type BookingPrompt = "NONE" | "WAITING_CONFIRM";

// export type ConversationContext = {
//   stage: ConversationStage;
//   serviceId?: string;
//   serviceName?: string;
//   serviceAlternatives?: {
//     serviceId: string;
//     canonicalName: string;
//   }[];
//   lastBotMessage?: string;
//   appointments?: Array<{
//     id: string;
//     appointmentDate: string;
//     service: {
//       canonicalName: string;
//     };
//   }>;
//   identityIssuanceStep?: "HAS_PREVIOUS_ID" | "REASON";
//   nationalId?: string;
//   phoneNumber?: string;
//   authToken?: string;
//   date?: string;
//   time?: string;
//   inquiryMode?: InquiryMode;
//   inquiryType?: InquiryType;
//   bookingPrompt?: BookingPrompt;
//   afterIdentity?: "MODIFY_APPOINTMENT" | "BOOK_APPOINTMENT" | "CANCEL_APPOINTMENT";
//   modifyFlow?: {
//     step: "ASK_WHICH_APPOINTMENT" | "WAITING_NEW_DATE" | "WAITING_NEW_TIME";
//     appointmentId?: string;
//     newDateOnly?: Date;
//   };
//   cancelFlow?: {
//     step:
//     | "ASK_WHICH_APPOINTMENT"
//     | "CONFIRM_CANCEL";
//     appointmentId?: string;
//   };
// };

// const store = new Map<string, ConversationContext>();

// export function getContext(senderId: string): ConversationContext {
//   if (!store.has(senderId)) {
//     store.set(senderId, {
//       stage: "SERVICE",
//       inquiryMode: "NONE",
//     });
//   }
//   return store.get(senderId)!;
// }

// export function updateContext(senderId: string, ctx: Partial<ConversationContext>) {
//   const current = getContext(senderId);
//   store.set(senderId, { ...current, ...ctx });
// }

// export function resetContext(senderId: string) {
//   store.delete(senderId);
// }
// src/modules/decision/conversation.state.ts

export type ConversationStage =
  | "SERVICE"
  | "SERVICE_CLARIFICATION"
  | "IDENTITY"
  | "DATE"
  | "TIME"
  | "CONFIRM"
  | "DONE";

export type InquiryMode = "NONE" | "WAITING_FOR_TYPE";
export type InquiryType = "PRICE" | "DOCUMENTS";
export type BookingPrompt = "NONE" | "WAITING_CONFIRM";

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

  // ===== Birth registration flow =====
  birthStep?: "WHERE" | "CITIZENSHIP";
  birthWhere?: "LOCAL" | "ABROAD";

  // ===== Death registration flow =====
  deathStep?: "WHERE" | "TYPE_LOCAL";
  deathWhere?: "LOCAL" | "ABROAD";
  // Marital status flow
maritalStep?: "TYPE" | "MARRIAGE_KIND";

// Certificates flow
certificateStep?: "TYPE";

// Restore citizenship flow
restoreCitizenshipStep?: "TYPE"; // MINOR / ADULT

// Driving license replacement flow
drivingLicenseStep?: "START" | "REASON";


  // ===== Auth =====
  nationalId?: string;
  phoneNumber?: string;
  authToken?: string;

  // ===== Booking =====
  date?: string;
  time?: string;

  inquiryMode?: InquiryMode;
  inquiryType?: InquiryType;
  bookingPrompt?: BookingPrompt;

  afterIdentity?: "MODIFY_APPOINTMENT" | "BOOK_APPOINTMENT" | "CANCEL_APPOINTMENT";

  // ===== Modify flow =====
  modifyFlow?: {
    step: "ASK_WHICH_APPOINTMENT" | "WAITING_NEW_DATE" | "WAITING_NEW_TIME";
    appointmentId?: string;
    newDateOnly?: Date;
  };

  // ===== Cancel flow =====
  cancelFlow?: {
    step: "ASK_WHICH_APPOINTMENT" | "CONFIRM_CANCEL";
    appointmentId?: string;
  };
};

// ============================
// In-memory conversation store
// ============================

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

export function resetContext(senderId: string) {
  store.delete(senderId);
}

