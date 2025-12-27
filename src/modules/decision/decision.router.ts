import { Router } from "express";
import { parseIntent } from "../rasa/rasa.client";
import { semanticSearchServices } from "../semantic/semanticSearch";
import { AzureEmbeddingProvider } from "../semantic/azureEmbeddingProvider";
import { decideNextAction } from "./decision.logic";
import { getContext, updateContext } from "./conversation.state";
import { fetchServiceById } from "./service.api";
import { handleServiceInquiry } from "./serviceInquiry.handler";
import { handleBookingFlow } from "./bookingFlow.handler";
import { detectIdentityIssuanceReason } from "./identityIssuance.matcher";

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

    const repeatWords = ["عيد", "عيدي", "كرر", "ما سمعت", "اعيدي"];
    if (repeatWords.some((w) => text.includes(w))) {
      if (context.lastBotMessage) {
        return res.json({
          ok: true,
          stage: context.stage,
          message: context.lastBotMessage,
        });
      }
      const message = "تمام، شو بدك أعيد بالضبط؟";
      updateContext(senderId, { lastBotMessage: message });
      return res.json({ ok: true, stage: context.stage ?? "SERVICE", message });
    }

    if (context.identityIssuanceStep === "HAS_PREVIOUS_ID") {
      const normalized = text.trim();

      const yesWords = ["نعم", "آه", "اه", "كان", "كانت", "ايوه"];
      const noWords = ["لا", "أول مرة", "اول مرة", "ما", "ما كان", "ما عندي"];

      const isYes = yesWords.some((w) => normalized.includes(w));
      const isNo = noWords.some((w) => normalized.includes(w));

      if (!isYes && !isNo) {
        const message = "بس للتأكيد، هل كان عندك هوية من قبل؟ نعم أو لا.";
        updateContext(senderId, { lastBotMessage: message });
        return res.json({
          ok: true,
          stage: "SERVICE",
          message,
        });
      }

      if (isNo) {
        updateContext(senderId, {
          identityIssuanceStep: undefined,
          serviceName: "إصدار هوية لأول مرة",
          serviceId: "ISSUE_ID_FIRST_TIME",
          stage: "SERVICE",
          inquiryMode: "WAITING_FOR_TYPE",
        });

        const message = `تمام. خدمة إصدار هوية لأول مرة.
بدك تعرف السعر ولا المستندات المطلوبة؟`;
        updateContext(senderId, { lastBotMessage: message });

        return res.json({
          ok: true,
          stage: "SERVICE",
          message,
        });
      }

      if (isYes) {
        updateContext(senderId, {
          identityIssuanceStep: "REASON",
        });

        const message = `تمام. شو السبب؟
ضاعت الهوية؟ تالفة؟ ولا بدك تعديل بيانات؟`;
        updateContext(senderId, { lastBotMessage: message });

        return res.json({
          ok: true,
          stage: "SERVICE",
          message,
        });
      }
    }

    if (context.identityIssuanceStep === "REASON") {
      const reason = detectIdentityIssuanceReason(text);

      if (!reason) {
        const message = "بس للتأكيد، شو السبب؟ ضاعت، تالفة، ولا تعديل بيانات؟";
        updateContext(senderId, { lastBotMessage: message });
        return res.json({ ok: true, stage: "SERVICE", message });
      }

      let serviceId: string;

      if (reason === "LOST") serviceId = "ISSUE_ID_LOST";
      else if (reason === "DAMAGED") serviceId = "ISSUE_ID_DAMAGED";
      else serviceId = "ID_APPENDIX";

      const serviceRes = await fetchServiceById(SERVICE_API_BASE_URL, serviceId);

      if (!serviceRes?.service) {
        const message = "صار في مشكلة وأنا بجيب معلومات الخدمة.";
        updateContext(senderId, { lastBotMessage: message });
        return res.json({
          ok: true,
          stage: "SERVICE",
          message,
        });
      }

      const serviceName = serviceRes.service.canonicalName;

      updateContext(senderId, {
        identityIssuanceStep: undefined,
        serviceId,
        serviceName,
        inquiryMode: "WAITING_FOR_TYPE",
        stage: "SERVICE",
      });

      const message = `تمام. خدمة ${serviceName}.
بدك تعرف السعر ولا المستندات المطلوبة؟`;
      updateContext(senderId, { lastBotMessage: message });

      return res.json({
        ok: true,
        stage: "SERVICE",
        message,
      });
    }

    const inquiryResult = await handleServiceInquiry(senderId, text);
    if (inquiryResult.handled) {
      const message = inquiryResult.response?.message;
      if (typeof message === "string") {
        updateContext(senderId, { lastBotMessage: message });
      }
      return res.json(inquiryResult.response);
    }

    context = getContext(senderId);

    const bookingResult = await handleBookingFlow(senderId, text);
    if (bookingResult.handled) {
      const message = bookingResult.response?.message;
      if (typeof message === "string") {
        updateContext(senderId, { lastBotMessage: message });
      }
      return res.json(bookingResult.response);
    }

    context = getContext(senderId);

    // Guard: Stay inside current service (prevents random semantic jump)
    if (
      context.stage === "SERVICE" &&
      context.serviceId &&
      !context.inquiryMode &&
      !context.inquiryType &&
      context.bookingPrompt === "WAITING_CONFIRM"
    ) {
      const message = "بدك أحجزلك موعد؟ (نعم/لا)";
      updateContext(senderId, { lastBotMessage: message });
      return res.json({ ok: true, stage: "SERVICE", message });
    }

    if (
      context.stage === "SERVICE" &&
      context.serviceId &&
      !context.inquiryMode &&
      !context.inquiryType &&
      !context.bookingPrompt
    ) {
      const message = "إذا بدك نكمل، بدك تعرف السعر ولا المستندات المطلوبة؟";
      updateContext(senderId, { lastBotMessage: message });
      return res.json({ ok: true, stage: "SERVICE", message });
    }

    // 🧠 Rasa + Semantic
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

    if (!decision || !decision.action) {
      const message = "معلش، ما فهمت قصدك. بدك تحجز موعد ولا تستفسر عن خدمة؟";
      updateContext(senderId, { lastBotMessage: message });
      return res.json({
        ok: true,
        stage: context.stage ?? "SERVICE",
        message,
      });
    }

    if (decision.action === "ASK_IDENTITY_ISSUANCE_QUESTIONS") {
      const reason = detectIdentityIssuanceReason(text);

      if (reason) {
        let serviceId: string;

        if (reason === "LOST") serviceId = "ISSUE_ID_LOST";
        else if (reason === "DAMAGED") serviceId = "ISSUE_ID_DAMAGED";
        else serviceId = "ID_APPENDIX";

        const serviceRes = await fetchServiceById(SERVICE_API_BASE_URL, serviceId);

        if (!serviceRes?.service) {
          const message = "صار في مشكلة وأنا بجيب معلومات الخدمة.";
          updateContext(senderId, { lastBotMessage: message });
          return res.json({
            ok: true,
            stage: "SERVICE",
            message,
          });
        }

        updateContext(senderId, {
          stage: "SERVICE",
          serviceId,
          serviceName: serviceRes.service.canonicalName,
          inquiryMode: "WAITING_FOR_TYPE",
          identityIssuanceStep: undefined,
        });

        const message = `تمام. خدمة ${serviceRes.service.canonicalName}.
بدك تعرف السعر ولا المستندات المطلوبة؟`;
        updateContext(senderId, { lastBotMessage: message });

        return res.json({
          ok: true,
          stage: "SERVICE",
          message,
        });
      }

      updateContext(senderId, {
        stage: "SERVICE",
        identityIssuanceStep: "HAS_PREVIOUS_ID",
      });

      const message = "هل سبق وكان عندك هوية من قبل؟";
      updateContext(senderId, { lastBotMessage: message });

      return res.json({
        ok: true,
        stage: "SERVICE",
        message,
      });
    }

    //  Service clarification (Top-3)
    if (decision.action === "ASK_SERVICE_CLARIFICATION") {
      const message = `قصدك أي خدمة بالضبط؟
${decision.alternatives?.map((s, i) => `${i + 1}. ${s.canonicalName}`).join("\n")}`;

      updateContext(senderId, {
        stage: "SERVICE_CLARIFICATION",
        serviceAlternatives: decision.alternatives?.map((s) => ({
          serviceId: s.serviceId,
          canonicalName: s.canonicalName,
        })),
        lastBotMessage: message,
      });

      return res.json({
        ok: true,
        stage: "SERVICE_CLARIFICATION",
        message,
      });
    }

    //  🪪 IDENTITY / OTP 
    if (context.stage === "IDENTITY" && !context.nationalId) {
      const nationalId = text.replace(/\D/g, "");

      if (nationalId.length < 8) {
        const message = "رقم الهوية غير صحيح. احكيلي رقم هوية صحيح.";
        updateContext(senderId, { lastBotMessage: message });
        return res.json({
          ok: true,
          stage: "IDENTITY",
          message,
        });
      }

      updateContext(senderId, {
        nationalId,
      });
      context = getContext(senderId);

      const message = "تمام. احكيلي رقم تلفونك.";
      updateContext(senderId, { lastBotMessage: message });

      return res.json({
        ok: true,
        stage: "IDENTITY",
        message,
      });
    }

    if (context.stage === "IDENTITY" && context.nationalId && !context.phoneNumber) {
      const phoneNumber = text.replace(/\D/g, "");

      if (phoneNumber.length < 9) {
        const message = "رقم التلفون غير صحيح. احكيلي رقم تلفون صحيح.";
        updateContext(senderId, { lastBotMessage: message });
        return res.json({
          ok: true,
          stage: "IDENTITY",
          message,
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

      const message = "بعتلك رمز تحقق برساله،احكيلي الرمز";
      updateContext(senderId, { lastBotMessage: message });

      return res.json({
        ok: true,
        stage: "IDENTITY",
        message,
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
        const message = "رمز غير صحيح. جرب مرة ثانية.";
        updateContext(senderId, { lastBotMessage: message });
        return res.json({
          ok: true,
          stage: "IDENTITY",
          message,
        });
      }

      const data = await resOtp.json();

      updateContext(senderId, {
        authToken: data.token,
        stage: "DATE",
      });
      context = getContext(senderId);
      const message = "تمام. احكيلي تاريخ الموعد: اليوم والشهر.";
      updateContext(senderId, { lastBotMessage: message });

      return res.json({
        ok: true,
        stage: "DATE",
        message,
      });
    }

    // PROCEED
    if (decision.action === "PROCEED") {
      updateContext(senderId, {
        stage: "DATE",
        serviceId: decision.topService?.serviceId,
        serviceName: decision.topService?.canonicalName,
      });
      context = getContext(senderId);

      const message = `تمام بدنا نحجز موعد لخدمة: "${decision.topService?.canonicalName}"
احكيلي تاريخ الموعد: اليوم والشهر.`;

      updateContext(senderId, { lastBotMessage: message });

      return res.json({
        ok: true,
        stage: "DATE",
        message,
      });
    }
    const message = "معلش، ما فهمتك تمام. احكيلي شو حابب أساعدك فيه.";
    updateContext(senderId, { lastBotMessage: message });

    return res.json({
      ok: true,
      stage: context.stage,
      message,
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