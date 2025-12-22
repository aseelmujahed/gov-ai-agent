import type { DecisionResult } from "./decision.types";
import type { SemanticSearchResult } from "../semantic/semanticSearch";

type DecideInput = {
  intent: string;
  intentConfidence: number;
  semantic: SemanticSearchResult[];
};

export function decideNextAction(input: DecideInput): DecisionResult {
  const { intent, intentConfidence, semantic } = input;

  // Rule 1: intent غير واثق
  if (intentConfidence < 0.7) {
    return {
      action: "FALLBACK",
      reason: "Low intent confidence",
      intent,
      intentConfidence,
    };
  }

  // Rule 2: لا يوجد أي نتائج semantic
  if (!semantic || semantic.length === 0) {
    return {
      action: "ASK_SERVICE_CLARIFICATION",
      reason: "No semantic matches",
      intent,
      intentConfidence,
    };
  }

  const [top, second] = semantic;

  // Rule 3: أفضل نتيجة قوية بما يكفي
  if (top.score >= 0.45) {
    return {
      action: "PROCEED",
      reason: "High semantic confidence",
      intent,
      intentConfidence,
      topService: top,
    };
  }

  // Rule 4: النتائج متقاربة → نحتاج توضيح
  if (second && Math.abs(top.score - second.score) < 0.08) {
    return {
      action: "ASK_SERVICE_CLARIFICATION",
      reason: "Ambiguous semantic results",
      intent,
      intentConfidence,
      alternatives: semantic.slice(0, 3),
    };
  }

  // Rule 5: افتراضي
  return {
    action: "ASK_SERVICE_CLARIFICATION",
    reason: "Semantic confidence too low",
    intent,
    intentConfidence,
    alternatives: semantic.slice(0, 3),
  };
}
