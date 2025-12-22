export type DecisionAction =
  | "PROCEED"
  | "ASK_SERVICE_CLARIFICATION"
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
