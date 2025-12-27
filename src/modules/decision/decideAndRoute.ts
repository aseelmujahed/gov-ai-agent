import { parseIntent } from "../rasa/rasa.client";
import { semanticSearchServices } from "../semantic/semanticSearch";
import { decideNextAction } from "./decision.logic";


export async function decideAndRoute(text: string, embeddingProvider: any) {
  const rasaResult = await parseIntent(text);
  const semanticResults = await semanticSearchServices({
    query: text,
    provider: embeddingProvider,
    topK: 5,
  });

  const decision = decideNextAction({
    intent: rasaResult.intent,
    intentConfidence: rasaResult.confidence,
    semantic: semanticResults,
  });

  return { decision, rasaResult, semanticResults };
}
