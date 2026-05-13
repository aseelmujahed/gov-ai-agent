import { AzureEmbeddingProvider } from "../../semantic/azureEmbeddingProvider";
import { semanticSearchServices } from "../../semantic/semanticSearch";
import { createAppointment, hasUpcomingAppointmentForService } from "../appointments.client";
import { parseConfirmation } from "../confirm.parser";
import { getContext, updateContext } from "../conversation.state";
import { parseDateFromText } from "../date.parser";
import { handleDrivingLicenseReplacementFlow } from "../flows for services/drivingLicenseReplacement.flow";
import { parseInquiryType } from "../inquiry.parser";
import { detectInterrupt } from "../interrupt.detector";
import { parseTimeFromText } from "../time.parser";
import { buildBookingConfirmationPrompt, buildBookingDatePrompt } from "../bookingText";
const embeddingProvider = new AzureEmbeddingProvider();

export async function handleBookingFlow(
  senderId: string,
  text: string
): Promise<{ handled: boolean; response?: any }> {
  let context = getContext(senderId);
  const SERVICE_API_BASE_URL = "http://localhost:4000";

  // =========================
  // SERVICE – semantic service selection
  // =========================
  if (context.stage === "SERVICE" && !context.serviceId) {
    if (text.trim().length < 4) {
      return {
        handled: true,
        response: {
          ok: true,
          stage: "SERVICE",
          message: "تمام، أي خدمة بدك تحجز؟",
        },
      };
    }
    const t = text.trim();
    // ✅ Restore citizenship trigger
    if (t.includes("إعادة المواطنة") || t.includes("اعادة المواطنة") || t.includes("استعادة المواطنة")) {
      updateContext(senderId, {
        stage: "SERVICE",
        restoreCitizenshipStep: "AWAITING_TYPE",
        serviceId: undefined,
        serviceName: undefined,
        inquiryMode: undefined,
        inquiryType: undefined,
        bookingPrompt: undefined,
      });

      const message = "إعادة المواطنة: لمولود أقل من 16 سنة ولا لمواطن يحمل بطاقة هوية؟";
      updateContext(senderId, { lastBotMessage: message });

      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }

    // ✅ Driving license replacement trigger
    if (
      t.includes("رخصة") ||
      t.includes("رخصة سائق") ||
      t.includes("رخصة قيادة") ||
      t.includes("بدل فاقد") ||
      t.includes("بدل تالف")
    ) {
      updateContext(senderId, {
        stage: "SERVICE",
        drivingLicenseStep: "REASON",
        serviceId: undefined,
        serviceName: undefined,
        inquiryMode: undefined,
        inquiryType: undefined,
        bookingPrompt: undefined,
      });

      // If the user already specified lost/damaged in the same message, delegate immediately to the flow
      if (
        t.includes("بدل فاقد") ||
        t.includes("فاقد") ||
        t.includes("ضاع") ||
        t.includes("ضاعت") ||
        t.includes("مفقود") ||
        t.includes("انسرقت") ||
        t.includes("سرقة") ||
        t.includes("بدل تالف") ||
        t.includes("تالف") ||
        t.includes("مكسور") ||
        t.includes("ممزق")
      ) {
        const fresh = getContext(senderId);
        const dlHandled = await handleDrivingLicenseReplacementFlow(senderId, text, fresh, SERVICE_API_BASE_URL);
        if (dlHandled.handled) return { handled: true, response: dlHandled.response };
      }

      const message = "بدك بدل فاقد ولا بدل تالف؟";
      updateContext(senderId, { lastBotMessage: message });

      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }

    // ✅ Shortcut without embeddings (no Azure call)
    if (t.includes("تسجيل مولود") || t.includes("مولود")) {
      updateContext(senderId, {
        stage: "SERVICE",
        birthStep: "WHERE",
        serviceId: undefined,
        serviceName: undefined,
        inquiryMode: undefined,
        inquiryType: undefined,
        bookingPrompt: undefined,
      });

      const message = "تمام. تسجيل مولود: داخل البلاد ولا خارج البلاد؟";
      updateContext(senderId, { lastBotMessage: message });

      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }

    // ✅ Identity issuance shortcut (no embeddings)
    if (
      t.includes("هوية") ||
      t.includes("اصدار هوية") ||
      t.includes("إصدار هوية") ||
      t.includes("اسال عن اصدار") ||
      t.includes("اسأل عن اصدار") ||
      t.includes("سؤال عن اصدار") ||
      t.includes("اسال عن إصدار") ||
      t.includes("بدي اسال عن اصدار") ||
      t.includes("بدي اسال عن إصدار")
    ) {
      updateContext(senderId, {
        stage: "SERVICE",
        identityIssuanceStep: "HAS_PREVIOUS_ID",
        serviceId: undefined,
        serviceName: undefined,
        inquiryMode: undefined,
        inquiryType: undefined,
        bookingPrompt: undefined,
      });

      const message = "تمام، بس قبل ما نكمل: هل كان عندك هوية من قبل؟ نعم أو لا.";
      updateContext(senderId, { lastBotMessage: message });

      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }

    if (t.includes("تسجيل وفاة") || t.includes("وفاة")) {
      updateContext(senderId, {
        stage: "SERVICE",
        deathStep: "WHERE",
        serviceId: undefined,
        serviceName: undefined,
        inquiryMode: undefined,
        inquiryType: undefined,
        bookingPrompt: undefined,
      });

      const message = "تمام. تسجيل وفاة: داخل البلاد ولا خارج البلاد؟";
      updateContext(senderId, { lastBotMessage: message });

      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }
    // ✅ Shortcut: Marital status
    if (t.includes("حالة اجتماعية") || t.includes("حالة إجتماعية") || t.includes("زواج") || t.includes("أرمل") || t.includes("ارمل")) {
      updateContext(senderId, {
        stage: "SERVICE",
        maritalStep: "ASK_TYPE",
        serviceId: undefined,
        serviceName: undefined,
        inquiryMode: undefined,
        inquiryType: undefined,
        bookingPrompt: undefined,
      });

      const message = "تغيير حالة اجتماعية: بدك (زواج) ولا (أرمل)؟";
      updateContext(senderId, { lastBotMessage: message });

      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }

    // ✅ Shortcut: Certificates
    if (t.includes("شهادة") && (t.includes("ميلاد") || t.includes("وفاة"))) {
      const inferred = parseInquiryType(t);
      updateContext(senderId, {
        stage: "SERVICE",
        certificateStep: "TYPE",
        serviceId: undefined,
        serviceName: undefined,
        inquiryMode: inferred ? "NONE" : undefined,
        inquiryType: inferred ?? undefined,
        bookingPrompt: undefined,
      });

      const message = "إصدار شهادة: بدك شهادة ميلاد ولا شهادة وفاة؟";
      updateContext(senderId, { lastBotMessage: message });

      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }

    // (اختياري) لو قال "إصدار شهادة" بدون تحديد
    if (t.includes("إصدار شهادة") || (t.includes("شهادة") && !t.includes("مدرسية"))) {
      const inferred = parseInquiryType(t);
      updateContext(senderId, {
        stage: "SERVICE",
        certificateStep: "TYPE",
        serviceId: undefined,
        serviceName: undefined,
        inquiryMode: inferred ? "NONE" : undefined,
        inquiryType: inferred ?? undefined,
        bookingPrompt: undefined,
      });

      const message = "إصدار شهادة: بدك شهادة ميلاد ولا شهادة وفاة؟";
      updateContext(senderId, { lastBotMessage: message });

      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }

    const results = await semanticSearchServices({
      query: text,
      provider: embeddingProvider,
      topK: 5,
    });

    const best = results[0];

    if (!best) {
      return {
        handled: true,
        response: {
          ok: true,
          stage: "SERVICE",
          message: "ما قدرت أحدد الخدمة. ممكن تحكيلي اسمها بطريقة ثانية؟",
        },
      };
    }

    const threshold = 0.45;
    const gap = results[1] ? best.score - results[1].score : Infinity;
    const hasClearWinner = !results[1] || gap >= 0.08;

    const meetsThreshold = best.score >= threshold;
    const meetsFallback =
      best.score >= 0.4 &&
      hasClearWinner &&
      (!results[1] || best.score > results[1].score);

    const isAcceptable = meetsThreshold || meetsFallback;

    console.log("Semantic search evaluation:", {
      service: best.canonicalName,
      score: best.score,
      threshold,
      meetsThreshold,
      gap,
      hasClearWinner,
      meetsFallback,
      isAcceptable,
    });

    if (!isAcceptable) {
      return {
        handled: true,
        response: {
          ok: true,
          stage: "SERVICE",
          message: "ما قدرت أحدد الخدمة. ممكن تحكيلي اسمها بطريقة ثانية؟",
        },
      };
    }

    const isBookingFlow = !!context.authToken;

    // ✅ Identity Issuance routing: إذا الخدمة فيها "هوية" روح لفلو الهوية
    const canonical = (best.canonicalName || "").trim();
    const serviceLooksLikeIdentity =
      canonical.includes("هوية") ||
      best.serviceId.startsWith("ISSUE_ID") ||
      best.serviceId === "ID_APPENDIX";

    if (serviceLooksLikeIdentity) {
      // فعّل فلو الهوية بدل DATE/INQUIRY العادي
      updateContext(senderId, {
        stage: "SERVICE",
        identityIssuanceStep: "HAS_PREVIOUS_ID",

        // نظافة (اختياري)
        serviceId: undefined,
        serviceName: undefined,
        inquiryMode: undefined,
        inquiryType: undefined,
        bookingPrompt: undefined,
      });

      const message = "تمام، بس قبل ما نكمل: هل كان عندك هوية من قبل؟ نعم أو لا.";
      updateContext(senderId, { lastBotMessage: message });

      return {
        handled: true,
        response: { ok: true, stage: "SERVICE", message },
      };
    }
    const name = (best.canonicalName || "").trim();

    // ✅ Birth trigger
    if (best.serviceId.startsWith("REGISTER_BIRTH") || name.includes("تسجيل مولود")) {
      updateContext(senderId, {
        stage: "SERVICE",
        birthStep: "WHERE",
        // تنظيف
        serviceId: undefined,
        serviceName: undefined,
        inquiryMode: undefined,
        inquiryType: undefined,
        bookingPrompt: undefined,
      });

      const message = "تمام. تسجيل مولود: داخل البلاد ولا خارج البلاد؟";
      updateContext(senderId, { lastBotMessage: message });

      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }

    // ✅ Death trigger
    if (best.serviceId.startsWith("REGISTER_DEATH") || name.includes("تسجيل وفاة")) {
      updateContext(senderId, {
        stage: "SERVICE",
        deathStep: "WHERE",
        // تنظيف
        serviceId: undefined,
        serviceName: undefined,
        inquiryMode: undefined,
        inquiryType: undefined,
        bookingPrompt: undefined,
      });

      const message = "تمام. تسجيل وفاة: داخل البلاد ولا خارج البلاد؟";
      updateContext(senderId, { lastBotMessage: message });

      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }

    // =========================
    // AUTHENTICATED -> BOOKING
    // =========================
    if (isBookingFlow) {
      const token = context.authToken;
      if (!token) {
        return {
          handled: true,
          response: {
            ok: false,
            message: "ما قدرنا نتحقق من هويتك. خلينا نعيد المحاولة.",
          },
        };
      }

      const preCheck = await hasUpcomingAppointmentForService(
        SERVICE_API_BASE_URL,
        best.serviceId,
        token
      );

      if (preCheck.exists) {
        updateContext(senderId, {
          stage: "SERVICE",
          serviceId: undefined,
          serviceName: undefined,
          inquiryMode: undefined,
          inquiryType: undefined,
          afterIdentity: undefined,
          bookingPrompt: undefined,
        });

        return {
          handled: true,
          response: {
            ok: true,
            stage: "SERVICE",
            message: "تمام، إنت حاجز موعد لهاي الخدمة بالفعل وما بزبط تحجز مرة ثانية.",
          },
        };
      }

      // ✅ IMPORTANT: save service + move to DATE
      updateContext(senderId, {
        serviceId: best.serviceId,
        serviceName: best.canonicalName,
        inquiryMode: undefined,
        inquiryType: undefined,
        afterIdentity: undefined,
        bookingPrompt: undefined,
        stage: "DATE",
      });

      const { message, ttsMessage } = buildBookingDatePrompt(best.canonicalName);

      return {
        handled: true,
        response: {
          ok: true,
          stage: "DATE",
          message,
          ttsMessage,
        },
      };
    }

    // =========================
    // NOT AUTH -> INQUIRY MODE
    // =========================
    updateContext(senderId, {
      serviceId: best.serviceId,
      serviceName: best.canonicalName,
      inquiryMode: "WAITING_FOR_TYPE",
      afterIdentity: undefined,
    });

    return {
      handled: true,
      response: {
        ok: true,
        sessionId: senderId,
        stage: "SERVICE",
        message: `خدمة "${best.canonicalName}".\nبدك تعرف السعر ولا المستندات المطلوبة؟`,
      },
    };
  }

  // refresh context after possible updates
  context = getContext(senderId);

  // =========================
  // DATE
  // =========================
  if (context.stage === "DATE") {
    // (اختياري) precheck ثاني حماية إضافية
    if (context.authToken && context.serviceId) {
      const preCheck = await hasUpcomingAppointmentForService(
        SERVICE_API_BASE_URL,
        context.serviceId,
        context.authToken
      );

      if (preCheck.exists) {
        updateContext(senderId, {
          stage: "SERVICE",
          serviceId: undefined,
          serviceName: undefined,
          date: undefined,
          time: undefined,
          inquiryMode: undefined,
          inquiryType: undefined,
          bookingPrompt: undefined,
          afterIdentity: undefined,
          modifyFlow: undefined,
          cancelFlow: undefined,
          appointments: undefined,
        });

        return {
          handled: true,
          response: {
            ok: true,
            stage: "SERVICE",
            message: "تمام، عندك موعد قائم لهاي الخدمة وما بزبط تحجزها مرة ثانية.",
          },
        };
      }
    }

    const interrupt = detectInterrupt("DATE", text);
    if (interrupt.interrupted) {
      updateContext(senderId, {
        stage: "SERVICE",
        inquiryMode: "WAITING_FOR_TYPE",
      });

      return {
        handled: true,
        response: {
          ok: true,
          stage: "SERVICE",
          message: `تمام، احكيلي شو بدك تستفسر عنه بخصوص خدمة "${context.serviceName}".`,
        },
      };
    }

    const parsedDate = parseDateFromText(text);
    if (!parsedDate) {
      const { message, ttsMessage } = buildBookingDatePrompt(context.serviceName ?? "");

      return {
        handled: true,
        response: {
          ok: true,
          stage: "DATE",
          message,
          ttsMessage,
        },
      };
    }

    updateContext(senderId, {
      date: parsedDate.date,
      stage: "TIME",
    });

    return {
      handled: true,
      response: {
        ok: true,
        stage: "TIME",
        date: parsedDate.date,
        message: "تمام بأي ساعة حابب الموعد؟",
      },
    };
  }

  // refresh context
  context = getContext(senderId);

  // =========================
  // TIME
  // =========================
  if (context.stage === "TIME") {
    const interrupt = detectInterrupt("TIME", text);
    if (interrupt.interrupted) {
      updateContext(senderId, {
        stage: "SERVICE",
        inquiryMode: "WAITING_FOR_TYPE",
      });

      return {
        handled: true,
        response: {
          ok: true,
          stage: "SERVICE",
          message: `تمام، احكيلي شو حابب تعرف عن خدمة "${context.serviceName}".`,
        },
      };
    }

    const parsedTime = parseTimeFromText(text);
    // 🔥 DEBUG — أهم سطر
    console.log("🕒 PARSED TIME", {
      input: text,
      parsedTime,
    });

    if (!parsedTime) {
      return {
        handled: true,
        response: {
          ok: true,
          stage: "TIME",
          message: "احكيلي الساعة لو سمحتي. مثال: عشرة ونص.",
        },
      };
    }

    updateContext(senderId, {
      time: parsedTime.dbTime,
      stage: "CONFIRM",
    });

    // ✅ refresh so date is definitely موجود
    const fresh = getContext(senderId);
    const periodText = parsedTime.period === "AM" ? "صباحًا" : "مساءا";

    const timeText = `${parsedTime.displayTime} ${periodText}`;
    const { message, ttsMessage } = buildBookingConfirmationPrompt(
      fresh.serviceName ?? "",
      fresh.date!,
      timeText
    );

    return {
      handled: true,
      response: {
        ok: true,
        stage: "CONFIRM",
        message,
        ttsMessage,
      },
    };
  }

  // refresh context
  context = getContext(senderId);

  // =========================
  // CONFIRM
  // =========================
  if (context.stage === "CONFIRM") {
    const interrupt = detectInterrupt("CONFIRM", text);
    if (interrupt.interrupted) {
      updateContext(senderId, {
        stage: "SERVICE",
        inquiryMode: "WAITING_FOR_TYPE",
      });

      return {
        handled: true,
        response: {
          ok: true,
          stage: "SERVICE",
          message: `تمام، تفضل اسألني عن خدمة "${context.serviceName}".`,
        },
      };
    }

    const confirm = parseConfirmation(text);

    // YES -> create appointment
    if (confirm === "YES") {
      if (!context.serviceId || !context.date || !context.time) {
        return {
          handled: true,
          response: {
            ok: false,
            message: "صار في نقص بالمعلومات، خلينا نعيد المحاولة.",
          },
        };
      }

      if (!context.authToken) {
        return {
          handled: true,
          response: {
            ok: false,
            message: "ما قدرنا نتحقق من هويتك. خلينا نعيد المحاولة.",
          },
        };
      }

      // Build Date from local time components
      const [year, month, day] = context.date.split('-').map(Number);
      const [hour, minute] = context.time.split(':').map(Number);
      const appointmentDate = new Date(year, month - 1, day, hour, minute, 0, 0);
      const appointmentISO = appointmentDate.toISOString();

      try {
        await createAppointment(
          SERVICE_API_BASE_URL,
          { serviceId: context.serviceId, date: appointmentISO },
          context.authToken
        );
      } catch (e: any) {
        const status = e?.status ?? e?.response?.status ?? e?.data?.status;
        const apiMessage =
          e?.data?.message ?? e?.response?.data?.message ?? e?.message;

        if (status === 409) {
          const message =
            apiMessage ||
            "عذرًا، عندك موعد قائم لهاي الخدمة وما بزبط تحجز مرة ثانية.";

          updateContext(senderId, {
            stage: "SERVICE",
            bookingPrompt: undefined,
            serviceId: undefined,
            serviceName: undefined,
            date: undefined,
            time: undefined,
            inquiryMode: undefined,
            inquiryType: undefined,
            afterIdentity: undefined,
            modifyFlow: undefined,
            cancelFlow: undefined,
            appointments: undefined,
          });

          return {
            handled: true,
            response: { ok: true, stage: "SERVICE", message },
          };
        }

        const message =
          apiMessage || "صار في مشكلة أثناء حجز الموعد. جرّب مرة ثانية بعد شوي.";

        updateContext(senderId, { stage: "SERVICE", bookingPrompt: undefined });

        return {
          handled: true,
          response: { ok: false, stage: "SERVICE", message },
        };
      }

      // success -> clear booking state
      updateContext(senderId, {
        stage: "SERVICE",
        serviceId: undefined,
        serviceName: undefined,
        date: undefined,
        time: undefined,
        inquiryMode: undefined,
        inquiryType: undefined,
        bookingPrompt: undefined,
        afterIdentity: undefined,
        modifyFlow: undefined,
        cancelFlow: undefined,
        appointments: undefined,
        identityIssuanceStep: undefined,
      });

      return {
        handled: true,
        response: {
          ok: true,
          stage: "DONE",
          message: "تمام تم حجز الموعد بنجاح.",
        },
      };
    }

    if (confirm === "NO") {
      // If the user says NO to the confirmation, end the flow politely instead of forcing rescheduling
      updateContext(senderId, {
        stage: "SERVICE",
        date: undefined,
        time: undefined,
        bookingPrompt: undefined,
        inquiryMode: undefined,
        inquiryType: undefined,
      });

      const message = "تمام، إذا بدك اشي تاني خبرني";
      updateContext(senderId, { lastBotMessage: message });

      return {
        handled: true,
        response: {
          ok: true,
          stage: "SERVICE",
          message,
        },
      };
    }

    return {
      handled: true,
      response: {
        ok: true,
        stage: "CONFIRM",
        message: "للتأكيد: هل الموعد مناسب؟ احكي نعم أو لا.",
      },
    };
  }

  return { handled: false };
}
