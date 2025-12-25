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
import { createAppointment } from "./appointments.client";

const SERVICE_API_BASE_URL = "http://localhost:4000";
const router = Router();

const embeddingProvider = new AzureEmbeddingProvider();

router.post("/next", async (req, res) => {
  const senderId = req.body.senderId ?? "default-user";
  let context = getContext(senderId);
  const { text } = req.body;

  if (!text || typeof text !== "string") {
    return res.status(400).json({
      ok: false,
      error: "text is required",
    });
  }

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

    context = getContext(senderId);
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

    if (updatedContext.inquiryType === "PRICE") {
      const price =
        service.price != null
          ? `${service.price} ${service.currency ?? ""}`
          : "الخدمة مجانية";

      updateContext(senderId, {
        inquiryType: undefined,
        inquiryMode: "NONE",
        bookingPrompt: "WAITING_CONFIRM",
      });
      context = getContext(senderId);

      return res.json({
        ok: true,
        stage: "SERVICE",
        message: `رسوم الخدمة ${price}.
بدك أحجزلك موعد؟`,
      });
    }

    if (updatedContext.inquiryType === "DOCUMENTS") {
      const docs = service.documents ?? [];

      const docsText =
        docs.length > 0
          ? docs.map((d: any) => d.voiceText).join(" ")
          : "ما في مستندات مطلوبة.";

      updateContext(senderId, {
        inquiryType: undefined,
        inquiryMode: "NONE",
        bookingPrompt: "WAITING_CONFIRM",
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
        message: "احكيلي الساعة لو سمحتي",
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
      function buildAppointmentISO(date: string, time: string): string {
        return new Date(`${date}T${time}:00.000Z`).toISOString();
      }

      const confirm = parseConfirmation(text);

      if (confirm === "YES") {
        if (!context.serviceId || !context.date || !context.time) {
          return res.json({
            ok: false,
            message: "صار في نقص بالمعلومات، خلينا نعيد المحاولة.",
          });
        }

        const appointmentISO = buildAppointmentISO(
          context.date,
          context.time
        );

        if (!context.authToken) {
          return res.json({
            ok: false,
            message: "ما قدرنا نتحقق من هويتك. خلينا نعيد المحاولة.",
          });
        }
        await createAppointment(SERVICE_API_BASE_URL, {
          serviceId: context.serviceId!,
          date: appointmentISO,
        }, context.authToken);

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

    if (
      updatedContext.stage === "SERVICE" &&
      updatedContext.serviceId &&
      updatedContext.bookingPrompt === "WAITING_CONFIRM"
    ) {
      const confirm = parseConfirmation(text);

      if (confirm === "YES") {
        updateContext(senderId, {
          stage: "IDENTITY",
          bookingPrompt: "NONE",
        });

        return res.json({
          ok: true,
          stage: "IDENTITY",
          message: "تمام. قبل ما نحجز، احكيلي رقم هويتك.",
        });
      }

      if (confirm === "NO") {
        return res.json({
          ok: true,
          stage: "SERVICE",
          message: "تمام، إذا بدك أي استفسار ثاني احكيلي.",
        });
      }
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

      return res.json({
        ok: true,
        stage: "IDENTITY",
        message: "بعثنالك رمز تحقق. احكيلي الرمز.",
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