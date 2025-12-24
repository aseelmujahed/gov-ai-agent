export type ConversationStage = "SERVICE" | "DATE" | "TIME" | "CONFIRM";

export type InquiryMode = "NONE" | "WAITING_FOR_TYPE";
export type InquiryType = "PRICE" | "DOCUMENTS";

type ConversationContext = {
  stage: ConversationStage;
  serviceId?: string;
  serviceName?: string;
  date?: string;
  time?: string;
  inquiryMode?: InquiryMode;     
  inquiryType?: InquiryType; 
};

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

export function updateContext(senderId: string, ctx: Partial<ConversationContext>) {
  const current = getContext(senderId);
  store.set(senderId, { ...current, ...ctx });
}

export function resetContext(senderId: string) {
  store.delete(senderId);
}
