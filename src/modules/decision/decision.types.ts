export type DecisionAction =
  | "PROCEED"
  | "ASK_SERVICE_CLARIFICATION"
  | "ASK_IDENTITY_ISSUANCE_QUESTIONS"
  | "MODIFY_APPOINTMENT"
  | "CANCEL_APPOINTMENT"
  | "FALLBACK";

export type DecisionResult = {
  action: DecisionAction;
  reason: string;
  intent?: string;
  intentConfidence?: number;
  topService?: {
    serviceId: string;
    canonicalName: string;
    score: number;
  };
  alternatives?: Array<{
    serviceId: string;
    canonicalName: string;
    score: number;
  }>;
};
