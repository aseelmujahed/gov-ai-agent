import { Router } from "express";
import { parseIntent } from "../rasa/rasa.client";
import { semanticSearchServices } from "../semantic/semanticSearch";
import { AzureEmbeddingProvider } from "../semantic/azureEmbeddingProvider";
import { decideNextAction } from "./decision.logic";
import { getContext, updateContext } from "./conversation.state";
import { fetchServiceById } from "./service.api";
import { handleServiceInquiry } from "./serviceInquiry.handler";
import { handleBookingFlow } from "./bookingFlow.handler";

const SERVICE_API_BASE_URL = "http://localhost:4000";
const router = Router();

const embeddingProvider = new AzureEmbeddingProvider();

router.post("/next", async (req, res) => {
  try {
    const senderId = req.body.senderId ?? "default-user";
    let context = getContext(senderId);
    const { text } = req.body;

    if (!text || typeof text !== "string") {
      return res.status(400).json({
        ok: false,
        error: "text is required",
      });
    }

    // Inquiry
    const inquiryResult = await handleServiceInquiry(senderId, text);
    if (inquiryResult.handled) {
      return res.json(inquiryResult.response);
    }

    context = getContext(senderId);

    // Booking
    const bookingResult = await handleBookingFlow(senderId, text);
    if (bookingResult.handled) {
      return res.json(bookingResult.response);
    }

    context = getContext(senderId);

    // Rasa + Semantic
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

    // Unknown intent fallback
    if (!decision || !decision.action) {
      return res.json({
        ok: true,
        stage: context.stage ?? "SERVICE",
        message: "معلش، ما فهمت قصدك. بدك تحجز موعد ولا تستفسر عن خدمة؟",
      });
    }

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
      context = getContext(senderId);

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

    if (context.stage === "IDENTITY" && !context.nationalId) {
      const nationalId = text.replace(/\D/g, "");

      if (nationalId.length < 8) {
        return res.json({
          ok: true,
          stage: "IDENTITY",
          message: "رقم الهوية غير صحيح. احكيلي رقم هوية صحيح.",
        });
      }

      updateContext(senderId, {
        nationalId,
      });
      context = getContext(senderId);

      return res.json({
        ok: true,
        stage: "IDENTITY",
        message: "تمام. احكيلي رقم تلفونك.",
      });
    }
    if (context.stage === "IDENTITY" && context.nationalId && !context.phoneNumber) {
      const phoneNumber = text.replace(/\D/g, "");

      if (phoneNumber.length < 9) {
        return res.json({
          ok: true,
          stage: "IDENTITY",
          message: "رقم التلفون غير صحيح. احكيلي رقم تلفون صحيح.",
        });
      }

      await fetch(`${SERVICE_API_BASE_URL}/auth/request-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nationalId: context.nationalId,
          phoneNumber,
        }),
      });

      updateContext(senderId, {
        phoneNumber,
      });
      context = getContext(senderId);

      return res.json({
        ok: true,
        stage: "IDENTITY",
        message: "بعتلك رمز تحقق برساله،احكيلي الرمز",
      });
    }
    if (
      context.stage === "IDENTITY" &&
      context.nationalId &&
      context.phoneNumber &&
      !context.authToken
    ) {
      const otp = text.trim();

      const resOtp = await fetch(`${SERVICE_API_BASE_URL}/auth/verify-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phoneNumber: context.phoneNumber,
          otp,
        }),
      });

      if (!resOtp.ok) {
        return res.json({
          ok: true,
          stage: "IDENTITY",
          message: "رمز غير صحيح. جرب مرة ثانية.",
        });
      }

      const data = await resOtp.json();

      updateContext(senderId, {
        authToken: data.token,
        stage: "DATE",
      });
      context = getContext(senderId);

      return res.json({
        ok: true,
        stage: "DATE",
        message: "تمام. احكيلي تاريخ الموعد: اليوم والشهر.",
      });
    }

    if (decision.action === "PROCEED") {
      updateContext(senderId, {
        stage: "DATE",
        serviceId: decision.topService?.serviceId,
        serviceName: decision.topService?.canonicalName,
      });
      context = getContext(senderId);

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