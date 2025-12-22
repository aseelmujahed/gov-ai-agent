import { Router } from "express";
import { parseIntent } from "../rasa/rasa.client";
import { semanticSearchServices } from "../semantic/semanticSearch";
import { AzureEmbeddingProvider } from "../semantic/azureEmbeddingProvider";
import { decideNextAction } from "./decision.logic";

const router = Router();

const embeddingProvider = new AzureEmbeddingProvider();

router.post("/next", async (req, res) => {
  const { text } = req.body;

  if (!text || typeof text !== "string") {
    return res.status(400).json({
      ok: false,
      error: "text is required",
    });
  }

  try {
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

    return res.json({
      ok: true,
      decision,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({
      ok: false,
      error: "Decision engine failed",
    });
  }
});

export default router;
