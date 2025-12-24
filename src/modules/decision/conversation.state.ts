export type ConversationStage = "SERVICE" | "DATE" | "TIME" | "CONFIRM";

type ConversationContext = {
  stage: ConversationStage;
  serviceId?: string;
  serviceName?: string;
  date?: string;
  time?: string;
};

const store = new Map<string, ConversationContext>();

export function getContext(senderId: string): ConversationContext {
  if (!store.has(senderId)) {
    store.set(senderId, { stage: "SERVICE" });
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
