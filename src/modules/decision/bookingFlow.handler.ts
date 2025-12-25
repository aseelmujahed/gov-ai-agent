import { getContext, updateContext, resetContext } from "./conversation.state";
import { parseDateFromText } from "./date.parser";
import { parseTimeFromText } from "./time.parser";
import { parseConfirmation } from "./confirm.parser";
import { detectInterrupt } from "./interrupt.detector";
import { createAppointment } from "./appointments.client";

export async function handleBookingFlow(
  senderId: string,
  text: string
): Promise<{ handled: boolean; response?: any }> {
  const context = getContext(senderId);
  const SERVICE_API_BASE_URL = "http://localhost:4000";

  if (!context.serviceId && context.stage !== "SERVICE") {
    updateContext(senderId, { stage: "SERVICE" });

    return {
      handled: true,
      response: {
        ok: true,
        stage: "SERVICE",
        message: "قبل ما نكمل الحجز، احكيلي أي خدمة بدك تحجز؟",
      },
    };
  }
  // ===============================
  // DATE
  // ===============================
  if (context.stage === "DATE") {
    const interrupt = detectInterrupt("DATE", text);

    if (interrupt.interrupted) {
      updateContext(senderId, { stage: "SERVICE" });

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
      return {
        handled: true,
        response: {
          ok: true,
          stage: "DATE",
          message: `تمام بدنا نحجز موعد لخدمة "${context.serviceName}". 
احكيلي تاريخ الموعد: اليوم والشهر.`,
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

  // ===============================
  // TIME
  // ===============================
  if (context.stage === "TIME") {
    const interrupt = detectInterrupt("TIME", text);

    if (interrupt.interrupted) {
      updateContext(senderId, { stage: "SERVICE" });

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

    if (!parsedTime) {
      return {
        handled: true,
        response: {
          ok: true,
          stage: "TIME",
          message: "احكيلي الساعة لو سمحتي. مثال: عشرة ونص أو 10:30.",
        },
      };
    }

    updateContext(senderId, {
      time: parsedTime.time,
      stage: "CONFIRM",
    });

    return {
      handled: true,
      response: {
        ok: true,
        stage: "CONFIRM",
        message: `تمام. موعدك لخدمة "${context.serviceName}"
بتاريخ ${context.date}
الساعة ${parsedTime.time}.
هل هيك مناسب؟`,
      },
    };
  }

  // ===============================
  // CONFIRM
  // ===============================
  if (context.stage === "CONFIRM") {
    const interrupt = detectInterrupt("CONFIRM", text);

    if (interrupt.interrupted) {
      updateContext(senderId, { stage: "SERVICE" });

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

    // ===============================
    // YES → Create Appointment
    // ===============================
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

      const appointmentISO = new Date(
        `${context.date}T${context.time}:00.000Z`
      ).toISOString();

      await createAppointment(
        SERVICE_API_BASE_URL,
        {
          serviceId: context.serviceId,
          date: appointmentISO,
        },
        context.authToken
      );

      resetContext(senderId);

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
      updateContext(senderId, {
        stage: "DATE",
        date: undefined,
        time: undefined,
      });

      return {
        handled: true,
        response: {
          ok: true,
          stage: "DATE",
          message: `تمام، خلينا نغيّر الموعد.
احكيلي تاريخ جديد: اليوم والشهر.`,
        },
      };
    }

    return {
      handled: true,
      response: {
        ok: true,
        stage: "CONFIRM",
        message: "معلش، بس للتأكيد: هل الموعد مناسب؟ احكي نعم أو لا.",
      },
    };
  }

  return { handled: false };
}
