import { Router } from "express";
import { parseIntent } from "../rasa/rasa.client";
import { semanticSearchServices } from "../semantic/semanticSearch";
import { AzureEmbeddingProvider } from "../semantic/azureEmbeddingProvider";
import { decideNextAction } from "./decision.logic";
import { parseDateFromText } from "./date.parser";
import { getContext, updateContext } from "./conversation.state";
import { parseTimeFromText } from "./time.parser";
import { parseConfirmation } from "./confirm.parser";
import { resetContext } from "./conversation.state";
const router = Router();

const embeddingProvider = new AzureEmbeddingProvider();

router.post("/next", async (req, res) => {
  const senderId = req.body.senderId ?? "default-user";
  const context = getContext(senderId);
  const { text } = req.body;

  if (!text || typeof text !== "string") {
    return res.status(400).json({
      ok: false,
      error: "text is required",
    });
  }

  try {
    if (context.stage === "DATE") {
      const parsedDate = parseDateFromText(text);

      if (parsedDate) {
        updateContext(senderId, {
          date: parsedDate.date,
          stage: "TIME",
        });

        return res.json({
          ok: true,
          stage: "TIME",
          message: "تمام بأي ساعة حابب الموعد؟",
          date: parsedDate.date,
        });
      }

      return res.json({
        ok: true,
        stage: "DATE",
        message: `تمام بدنا نحجز موعد لخدمة "${context.serviceName}". 
احكيلي تاريخ الموعد: اليوم والشهر.`,
      });
    }

    if (context.stage === "TIME") {
      const parsedTime = parseTimeFromText(text);

      if (parsedTime) {
        updateContext(senderId, {
          stage: "CONFIRM",
          time: parsedTime.time,
        });

        return res.json({
          ok: true,
          stage: "CONFIRM",
          message: `تمام. موعدك لخدمة "${context.serviceName}" 
بتاريخ ${context.date} 
الساعة ${parsedTime.time}. 
هل هيك مناسب؟`,
        });
      }

      return res.json({
        ok: true,
        stage: "TIME",
        message: "احكيلي الساعة لو سمحتي. مثال: عشرة ونص، أو 10:30.",
      });
    }

    if (context.stage === "CONFIRM") {
      const confirm = parseConfirmation(text);

      if (confirm === "YES") {
        resetContext(senderId);

        return res.json({
          ok: true,
          stage: "DONE",
          message: "تمام تم حجز الموعد بنجاح. بنشوفك بالموعد!",
        });
      }

      if (confirm === "NO") {
        updateContext(senderId, {
          stage: "DATE",
          date: undefined,
          time: undefined,
        });

        return res.json({
          ok: true,
          stage: "DATE",
          message: `تمام، خلينا نغيّر الموعد.
احكيلي تاريخ جديد: اليوم والشهر.`,
        });
      }

      return res.json({
        ok: true,
        stage: "CONFIRM",
        message: "معلش، بس للتأكيد: هل الموعد مناسب؟ احكي نعم أو لا.",
      });
    }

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

    if (decision.action === "PROCEED") {
      updateContext(senderId, {
        stage: "DATE",
        serviceId: decision.topService?.serviceId,
        serviceName: decision.topService?.canonicalName,
      });

      return res.json({
        ok: true,
        stage: "DATE",
        message: `تمام بدنا نحجز موعد لخدمة: "${decision.topService?.canonicalName}"
        احكيلي تاريخ الموعد: اليوم والشهر.`,
      });
    }

  } catch (err) {
    console.error(err);
    return res.status(500).json({
      ok: false,
      error: "Decision engine failed",
    });
  }
});

export default router;
