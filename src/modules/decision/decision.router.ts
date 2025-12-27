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

    if (context.identityIssuanceStep === "HAS_PREVIOUS_ID") {
      const normalized = text.trim();

      const yesWords = ["نعم", "آه", "اه", "كان", "كانت", "ايوه"];
      const noWords = ["لا", "أول مرة", "اول مرة", "ما", "ما كان", "ما عندي"];

      const isYes = yesWords.some(w => normalized.includes(w));
      const isNo = noWords.some(w => normalized.includes(w));

      if (!isYes && !isNo) {
        return res.json({
          ok: true,
          stage: "SERVICE",
          message: "بس للتأكيد، هل كان عندك هوية من قبل؟ نعم أو لا.",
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

        return res.json({
          ok: true,
          stage: "SERVICE",
          message: `تمام. خدمة إصدار هوية لأول مرة.
بدك تعرف السعر ولا المستندات المطلوبة؟`,
        });
      }

      if (isYes) {
        updateContext(senderId, {
          identityIssuanceStep: "REASON",
        });

        return res.json({
          ok: true,
          stage: "SERVICE",
          message: `تمام. شو السبب؟
ضاعت الهوية؟ تالفة؟ ولا بدك تعديل بيانات؟`,
        });
      }
    }

    if (context.identityIssuanceStep === "REASON") {
      const normalized = text.trim();

      const lostWords = ["ضاع", "ضاعت", "مفقودة", "انسرقت", "سرقة", "بدل فاقد"];
      const damagedWords = ["تالف", "تالفة", "مكسورة", "ممزقة","بدل تالف"];
      const updateWords = ["تعديل", "تغيير", "بيانات", "اسم", "تصحيح"];

      const isLost = lostWords.some(w => normalized.includes(w));
      const isDamaged = damagedWords.some(w => normalized.includes(w));
      const isUpdate = updateWords.some(w => normalized.includes(w));

      if (!isLost && !isDamaged && !isUpdate) {
        return res.json({
          ok: true,
          stage: "SERVICE",
          message: "بس للتأكيد، شو السبب؟ ضاعت، تالفة، ولا تعديل بيانات؟",
        });
      }

      let serviceId: string;

      if (isLost) {
        serviceId = "ISSUE_ID_LOST";
      } else if (isDamaged) {
        serviceId = "ISSUE_ID_DAMAGED";
      } else {
        serviceId = "ID_APPENDIX";
      }

      const serviceRes = await fetchServiceById(
        SERVICE_API_BASE_URL,
        serviceId
      );

      if (!serviceRes?.service) {
        return res.json({
          ok: true,
          stage: "SERVICE",
          message: "صار في مشكلة وأنا بجيب معلومات الخدمة.",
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

      return res.json({
        ok: true,
        stage: "SERVICE",
        message: `تمام. خدمة ${serviceName}.
بدك تعرف السعر ولا المستندات المطلوبة؟`,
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

    if (!decision || !decision.action) {
      return res.json({
        ok: true,
        stage: context.stage ?? "SERVICE",
        message: "معلش، ما فهمت قصدك. بدك تحجز موعد ولا تستفسر عن خدمة؟",
      });
    }

    if (decision.action === "ASK_IDENTITY_ISSUANCE_QUESTIONS") {
      const normalized = text.trim();

      const lostWords = ["ضاع", "ضاعت", "مفقودة", "انسرقت", "سرقة"];
      const damagedWords = ["تالف", "تالفة", "مكسورة", "ممزقة"];
      const updateWords = ["تعديل", "تغيير", "بيانات", "اسم", "تصحيح"];

      const isLost = lostWords.some(w => normalized.includes(w));
      const isDamaged = damagedWords.some(w => normalized.includes(w));
      const isUpdate = updateWords.some(w => normalized.includes(w));

      if (isLost || isDamaged || isUpdate) {
        let serviceId: string;

        if (isLost) serviceId = "ISSUE_ID_LOST";
        else if (isDamaged) serviceId = "ISSUE_ID_DAMAGED";
        else serviceId = "ID_APPENDIX";

        const serviceRes = await fetchServiceById(SERVICE_API_BASE_URL, serviceId);

        if (!serviceRes?.service) {
          return res.json({
            ok: true,
            stage: "SERVICE",
            message: "صار في مشكلة وأنا بجيب معلومات الخدمة.",
          });
        }

        updateContext(senderId, {
          stage: "SERVICE",
          serviceId,
          serviceName: serviceRes.service.canonicalName,
          inquiryMode: "WAITING_FOR_TYPE",
          identityIssuanceStep: undefined,
        });

        return res.json({
          ok: true,
          stage: "SERVICE",
          message: `تمام. خدمة ${serviceRes.service.canonicalName}.
بدك تعرف السعر ولا المستندات المطلوبة؟`,
        });
      }

      updateContext(senderId, {
        stage: "SERVICE",
        identityIssuanceStep: "HAS_PREVIOUS_ID",
      });

      return res.json({
        ok: true,
        stage: "SERVICE",
        message: "هل سبق وكان عندك هوية من قبل؟",
      });
    }

    if (decision.action === "ASK_SERVICE_CLARIFICATION") {
      updateContext(senderId, {
        stage: "SERVICE_CLARIFICATION",
        serviceAlternatives: decision.alternatives?.map(s => ({
          serviceId: s.serviceId,
          canonicalName: s.canonicalName,
        })),
      });

      return res.json({
        ok: true,
        stage: "SERVICE_CLARIFICATION",
        message: `قصدك أي خدمة بالضبط؟
${decision.alternatives
            ?.map((s, i) => `${i + 1}. ${s.canonicalName}`)
            .join("\n")}`,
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