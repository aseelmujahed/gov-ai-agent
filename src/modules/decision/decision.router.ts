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
import { detectInterrupt } from "./interrupt.detector";
import { fetchServiceById } from "./service.api";
import { parseInquiryType } from "./inquiry.parser";

const SERVICE_API_BASE_URL = "http://localhost:4000";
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

  // ===============================
  // SERVICE – Inquiry (PRICE / DOCUMENTS)
  // ===============================

  // 1️⃣ ننتظر المستخدم يحدد نوع الاستفسار
  if (
    context.stage === "SERVICE" &&
    context.inquiryMode === "WAITING_FOR_TYPE"
  ) {
    const inquiry = parseInquiryType(text);

    if (!inquiry) {
      return res.json({
        ok: true,
        stage: "SERVICE",
        message: "احكيلي لو سمحتي: بدك تعرف السعر ولا المستندات المطلوبة؟",
      });
    }

    updateContext(senderId, {
      inquiryType: inquiry, // PRICE | DOCUMENTS
      inquiryMode: "NONE",
    });
  }

  const updatedContext = getContext(senderId);

  if (
    updatedContext.stage === "SERVICE" &&
    updatedContext.inquiryType &&
    updatedContext.serviceId
  ) {
    const serviceRes = await fetchServiceById(
      SERVICE_API_BASE_URL,
      updatedContext.serviceId
    );

    if (!serviceRes || !serviceRes.service) {
      return res.json({
        ok: true,
        stage: "SERVICE",
        message: "صار في مشكلة وأنا بجيب معلومات الخدمة، خلينا نحاول مرة ثانية.",
      });
    }

    const service = serviceRes.service;

    // 🔹 PRICE
    if (updatedContext.inquiryType === "PRICE") {
      const price =
        service.price != null
          ? `${service.price} ${service.currency ?? ""}`
          : "الخدمة مجانية";

      updateContext(senderId, {
        inquiryType: undefined,
      });

      return res.json({
        ok: true,
        stage: "SERVICE",
        message: `رسوم الخدمة ${price}.
بدك أحجزلك موعد؟`,
      });
    }

    // 🔹 DOCUMENTS
    if (updatedContext.inquiryType === "DOCUMENTS") {
      const docs = service.documents ?? [];

      const docsText =
        docs.length > 0
          ? docs.map((d: any) => d.voiceText).join(" ")
          : "ما في مستندات مطلوبة.";

      updateContext(senderId, {
        inquiryType: undefined,
      });

      return res.json({
        ok: true,
        stage: "SERVICE",
        message: `${docsText}
بدك أحجزلك موعد؟`,
      });
    }
  }

  try {
    if (updatedContext.stage === "DATE") {

      const interrupt = detectInterrupt("DATE", text);

      if (interrupt.interrupted) {
        updateContext(senderId, {
          stage: "SERVICE",
        });

        return res.json({
          ok: true,
          stage: "SERVICE",
          message: `تمام، احكيلي شو بدك تستفسر عنه بخصوص خدمة "${context.serviceName}".`,
        });
      }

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

    if (updatedContext.stage === "TIME") {
      const interrupt = detectInterrupt("TIME", text);

      if (interrupt.interrupted) {
        updateContext(senderId, {
          stage: "SERVICE",
        });

        return res.json({
          ok: true,
          stage: "SERVICE",
          message: `تمام، احكيلي شو حابب تعرف عن خدمة "${context.serviceName}".`,
        });
      }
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

    if (updatedContext.stage === "CONFIRM") {
      const interrupt = detectInterrupt("CONFIRM", text);

      if (interrupt.interrupted) {
        updateContext(senderId, {
          stage: "SERVICE",
        });

        return res.json({
          ok: true,
          stage: "SERVICE",
          message: `تمام، تفضل اسألني عن خدمة "${context.serviceName}".`,
        });
      }

      const confirm = parseConfirmation(text);

      if (confirm === "YES") {
        resetContext(senderId);

        return res.json({
          ok: true,
          stage: "DONE",
          message: "تمام تم حجز الموعد بنجاح.",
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

    const resolvedServiceId =
      context.serviceId ??
      decision.topService?.serviceId ??
      semanticResults[0]?.serviceId;
    console.log("RESOLVED SERVICE ID:", resolvedServiceId);

    if (resolvedServiceId) {
      const service = await fetchServiceById(
        SERVICE_API_BASE_URL,
        resolvedServiceId
      );
      console.log("SERVICE API RESULT:", service?.service?.canonicalName);
    }

    const inferredServiceName =
      decision.topService?.canonicalName ??
      semanticResults[0]?.canonicalName;

    if (context.stage === "SERVICE" && decision.action === "ASK_SERVICE_CLARIFICATION") {

      updateContext(senderId, {
  inquiryMode: "WAITING_FOR_TYPE",
  serviceId:
    context.serviceId ??
    decision.topService?.serviceId ??
    semanticResults[0]?.serviceId,
  serviceName:
    context.serviceName ??
    decision.topService?.canonicalName ??
    semanticResults[0]?.canonicalName,
});

      const resolvedServiceName =
        context.serviceName ??
        decision.topService?.canonicalName ??
        semanticResults[0]?.canonicalName ??
        "الخدمة";

      return res.json({
        ok: true,
        stage: "SERVICE",
        message: `خدمة ${resolvedServiceName}.
بدك تعرف السعر ولا المستندات المطلوبة؟`,
      });
    }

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

    return res.json({
      ok: true,
      stage: context.stage,
      message: "معلش، ما فهمتك تمام. احكيلي شو حابب أساعدك فيه.",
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