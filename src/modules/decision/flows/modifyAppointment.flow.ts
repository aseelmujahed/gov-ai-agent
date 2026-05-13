import { updateContext } from "../conversation.state";
import { parseArabicListNumber } from "../numberWord.parser";
import { parseTimeFromText } from "../time.parser";
import { parseDateFromText } from "../date.parser";
import { formatDateForSpeech, formatDateForDisplay } from "../../../utils/dateSpeechFormatter";

type UpcomingAppointment = {
  id: string;
  appointmentDate: string;
  service: { canonicalName: string };
};
export function formatTime12h(date: Date) {
  let hour = date.getHours();
  const minute = date.getMinutes().toString().padStart(2, "0");

  const period =
    hour >= 8 && hour < 12
      ? "صباحًا"
      : hour === 12
        ? "ظهرًا"
        : hour > 12 && hour < 18
          ? "مساءا"
          : "ليلًا";

  let displayHour = hour % 12;
  if (displayHour === 0) displayHour = 12;

  return `${displayHour}:${minute} ${period}`;
}

export async function handleModifyAppointmentFlow(
  senderId: string,
  text: string,
  context: any,
  SERVICE_API_BASE_URL: string
) {
  // =========================
  // ASK WHICH APPOINTMENT
  // =========================
  if (context.modifyFlow?.step === "ASK_WHICH_APPOINTMENT") {
    const normalizedText = text.trim();
    const list: UpcomingAppointment[] = Array.isArray(context.appointments)
      ? context.appointments
      : [];

    let appointment: UpcomingAppointment | undefined;

    const num = parseArabicListNumber(normalizedText);
    if (num !== null) {
      const index = num - 1;

      if (index < 0 || index >= list.length) {
        const message = `ما عندك موعد بهالرقم. اختار رقم بين 1 و ${list.length}.`;
        updateContext(senderId, { lastBotMessage: message });
        return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
      }

      appointment = list[index];
    }

    if (!appointment) {
      appointment = list.find(
        (a) =>
          a.service.canonicalName.includes(normalizedText) ||
          normalizedText.includes(a.service.canonicalName)
      );
    }

    if (!appointment) {
      const message = `ما قدرت أحدد أي موعد. احكيلي رقم من القائمة (مثلاً: "الأول").`;
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }

    // After selecting appointment, ask what they want to change
    const d = new Date(appointment.appointmentDate);
    const dateDisplay = formatDateForDisplay(appointment.appointmentDate, { includeYear: true });
    const dateSpeech = formatDateForSpeech(appointment.appointmentDate, { includeYear: true });
    const timeText = formatTime12h(d);

    updateContext(senderId, {
      modifyFlow: {
        step: "ASKING_WHAT_TO_CHANGE",
        appointmentId: appointment.id,
        currentDate: appointment.appointmentDate,
      },
      appointments: undefined,
      stage: "SERVICE",
      serviceName: appointment.service.canonicalName,
    });
    const message = `تمام، موعدك الحالي لخدمة ${appointment.service.canonicalName} بتاريخ ${dateDisplay} على الساعة ${timeText}. بدك تغيّر التاريخ، ولا الوقت، ولا الاتنين؟`;
    const ttsMessage = `تمام، موعدك الحالي لخدمة ${appointment.service.canonicalName} بتاريخ ${dateSpeech} على الساعة ${timeText}. بدك تغيّر التاريخ، ولا الوقت، ولا الاتنين؟`;
    updateContext(senderId, { lastBotMessage: message });
    return { handled: true, response: { ok: true, stage: "SERVICE", message, ttsMessage } };
  }

  // =========================
  // ASKING WHAT TO CHANGE
  // =========================
  if (context.modifyFlow?.step === "ASKING_WHAT_TO_CHANGE") {
    const normalizedText = text.trim().toLowerCase();

    // Check for "both" intent
    if (normalizedText.includes("الاثنين") || normalizedText.includes("الاتنين") ||
      normalizedText.includes("كلهم") || normalizedText.includes("التاريخ والوقت") || normalizedText.includes("الجهتين") ||
      normalizedText.includes("الوقت والتاريخ")||normalizedText.includes("جهتين")) {
      updateContext(senderId, {
        modifyFlow: {
          step: "WAITING_NEW_DATE",
          appointmentId: context.modifyFlow.appointmentId,
          currentDate: context.modifyFlow.currentDate,
          modifyBoth: true,
        },
        stage: "DATE",
      });
      const message = "تمام. خبرني التاريخ الجديد.";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "DATE", message } };
    }

    // Check for "date only" intent
    if (normalizedText.includes("التاريخ") || normalizedText.includes("تاريخ")) {
      updateContext(senderId, {
        modifyFlow: {
          step: "WAITING_NEW_DATE",
          appointmentId: context.modifyFlow.appointmentId,
          currentDate: context.modifyFlow.currentDate,
          modifyDateOnly: true,
        },
        stage: "DATE",
      });
      const message = "تمام. خبرني التاريخ الجديد.";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "DATE", message } };
    }

    // Check for "time only" intent
    if (normalizedText.includes("الوقت") || normalizedText.includes("وقت") ||
      normalizedText.includes("الساعة") || normalizedText.includes("ساعة")) {
      updateContext(senderId, {
        modifyFlow: {
          step: "WAITING_NEW_TIME",
          appointmentId: context.modifyFlow.appointmentId,
          currentDate: context.modifyFlow.currentDate,
          modifyTimeOnly: true,
          newDateOnly: new Date(context.modifyFlow.currentDate),
        },
        stage: "TIME",
      });
      const message = "تمام.متى الساعة الجديدة؟.";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "TIME", message } };
    }

    // If unclear, re-ask
    const message = "مش واضح. بدك تغيّر التاريخ، ولا الوقت، ولا الاتنين؟";
    updateContext(senderId, { lastBotMessage: message });
    return { handled: true, response: { ok: true, stage: "SERVICE", message } };
  }

  // =========================
  // WAITING NEW DATE
  // =========================
  if (context.modifyFlow?.step === "WAITING_NEW_DATE") {
    const parsedDate = parseDateFromText(text);

    if (!parsedDate) {
      const message = "مش واضح التاريخ. احكيلي اليوم والشهر، مثلاً: 31 واحد";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "DATE", message } };
    }

    // parsedDate.date is in ISO format "yyyy-mm-dd"
    // Convert to Date object
    const [year, month, day] = parsedDate.date.split("-").map(Number);
    const dateOnly = new Date(year, month - 1, day);

    // Validate that the date is not in the past
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    if (dateOnly < today) {
      const message = "التاريخ اللي عطيتَه قديم. احكيلي تاريخ جديد: اليوم والشهر، مثلاً: 31 واحد";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "DATE", message } };
    }

    // If user only wanted to modify date, skip time and confirm immediately
    if (context.modifyFlow.modifyDateOnly) {
      // Keep the original time from the current appointment
      const originalDate = new Date(context.modifyFlow.currentDate || dateOnly);
      const finalDate = new Date(dateOnly);
      finalDate.setHours(originalDate.getHours(), originalDate.getMinutes(), 0, 0);

      const localDateTime = finalDate.toISOString();

      const patchRes = await fetch(
        `${SERVICE_API_BASE_URL}/appointments/${context.modifyFlow.appointmentId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${context.authToken}`,
          },
          body: JSON.stringify({ date: localDateTime }),
        }
      );

      if (!patchRes.ok) {
        const message = "صار في مشكلة بتعديل الموعد. جرب لاحقًا.";
        updateContext(senderId, { lastBotMessage: message });
        return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
      }

      updateContext(senderId, { modifyFlow: undefined, stage: "SERVICE" });

      const dateText = formatDateForSpeech(finalDate);

      const message = `تم تعديل الموعد بنجاح. الموعد الجديد بتاريخ ${dateText} على الساعة ${formatTime12h(finalDate)}.`;

      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }

    // Otherwise, ask for time
    updateContext(senderId, {
      modifyFlow: {
        step: "WAITING_NEW_TIME",
        appointmentId: context.modifyFlow.appointmentId,
        newDateOnly: dateOnly,
        modifyBoth: context.modifyFlow.modifyBoth,
        currentDate: context.modifyFlow.currentDate,
      },
      stage: "TIME",
    });

    const message = "تمام.متى الساعة الجديدة؟.";
    updateContext(senderId, { lastBotMessage: message });
    return { handled: true, response: { ok: true, stage: "TIME", message } };
  }

  // =========================
  // WAITING NEW TIME
  // =========================
  if (context.modifyFlow?.step === "WAITING_NEW_TIME") {
    const parsedTime = parseTimeFromText(text);

    if (!parsedTime) {
      const message = "مش واضحة الساعة. احكيلي الساعة مثل: 11:30";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "TIME", message } };
    }

    // Extract hour and minute from dbTime (HH:mm format in local time)
    const [hourStr, minuteStr] = parsedTime.dbTime.split(":");
    const hour = parseInt(hourStr, 10);
    const minute = parseInt(minuteStr, 10);

    const finalDate = new Date(context.modifyFlow.newDateOnly);
    finalDate.setHours(hour, minute, 0, 0);

    const localDateTime = finalDate.toISOString();

    const patchRes = await fetch(
      `${SERVICE_API_BASE_URL}/appointments/${context.modifyFlow.appointmentId}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${context.authToken}`,
        },
        body: JSON.stringify({ date: localDateTime }),
      }
    );

    if (!patchRes.ok) {
      const message = "صار في مشكلة بتعديل الموعد. جرب لاحقًا.";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }

    updateContext(senderId, { modifyFlow: undefined, stage: "SERVICE" });

    const periodText =
      hour >= 8 && hour < 12
        ? "صباحًا"
        : hour === 12
          ? "ظهرًا"
          : hour > 12 && hour < 18
            ? "مساءا"
            : "ليلًا";

    let displayHour = hour % 12;
    if (displayHour === 0) displayHour = 12;

    const time = `${displayHour}:${minute}`;

    const date = formatDateForSpeech(finalDate);

    const message = `تمام، عدّلنا موعدك بتاريخ ${date} على الساعة ${time} ${periodText}.`;

    updateContext(senderId, { lastBotMessage: message });
    return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
  }

  return { handled: false as const };
}
//  Entry point for MODIFY_APPOINTMENT
export async function startModifyAppointment(
  senderId: string,
  context: any,
  SERVICE_API_BASE_URL: string
) {
  if (!context.authToken) {
    updateContext(senderId, {
      stage: "IDENTITY",
      afterIdentity: "MODIFY_APPOINTMENT",
    });

    const message = "لتعديل موعدك، بدنا نتحقق من هويتك. احكيلي رقم هويتك.";
    updateContext(senderId, { lastBotMessage: message });

    return { ok: true, stage: "IDENTITY", message };
  }

  const resAppointments = await fetch(
    `${SERVICE_API_BASE_URL}/appointments/upcoming`,
    {
      headers: { Authorization: `Bearer ${context.authToken}` },
    }
  );

  const data = await resAppointments.json();

  if (!data.upcoming?.length) {
    updateContext(senderId, {
      stage: "SERVICE",
      afterIdentity: undefined,
      modifyFlow: undefined,
      appointments: undefined,
      serviceId: undefined,
      serviceName: undefined,
      inquiryMode: undefined,
      inquiryType: undefined,
      bookingPrompt: "WAITING_CONFIRM", // ✅ Set flag to help detect booking intent
    });

    const message = "ما عندك أي مواعيد قادمة للتعديل. إذا بدك احجز موعد جديد احكيلي";
    updateContext(senderId, { lastBotMessage: message });

    return { ok: true, stage: "SERVICE", message };
  }

  const upcoming = data.upcoming as UpcomingAppointment[];

  if (upcoming.length === 1) {
    const appointment = upcoming[0];
    const d = new Date(appointment.appointmentDate);
    const dateDisplay = formatDateForDisplay(appointment.appointmentDate, { includeYear: true });
    const dateSpeech = formatDateForSpeech(appointment.appointmentDate, { includeYear: true });
    const timeText = formatTime12h(d);

    updateContext(senderId, {
      modifyFlow: {
        step: "ASKING_WHAT_TO_CHANGE",
        appointmentId: appointment.id,
        currentDate: appointment.appointmentDate,
      },
      stage: "SERVICE",
      serviceName: appointment.service.canonicalName,
    });

    const message = `تمام، موعدك الحالي لخدمة ${appointment.service.canonicalName} بتاريخ ${dateDisplay} على الساعة ${timeText}. بدك تغيّر التاريخ، ولا الوقت، ولا الاتنين؟`;
    const ttsMessage = `تمام، موعدك الحالي لخدمة ${appointment.service.canonicalName} بتاريخ ${dateSpeech} على الساعة ${timeText}. بدك تغيّر التاريخ، ولا الوقت، ولا الاتنين؟`;
    updateContext(senderId, { lastBotMessage: message });

    return { ok: true, stage: "SERVICE", message, ttsMessage };
  }

  // أكثر من موعد
  const ORDINALS = [
  "الأول",
  "الثاني",
  "الثالث",
  "الرابع",
  "الخامس",
  "السادس",
  "السابع",
  "الثامن",
  "التاسع",
  "العاشر",
];

updateContext(senderId, {
  modifyFlow: { step: "ASK_WHICH_APPOINTMENT" },
  appointments: upcoming,
  stage: "SERVICE",
});

const ordinalListDisplay = upcoming
  .map((a, i) => {
    const label = ORDINALS[i] || `رقم ${i + 1}`;
    return `${label}: ${a.service.canonicalName} بتاريخ ${formatDateForDisplay(a.appointmentDate)}`;
  })
  .join("\n");

const ordinalListSpeech = upcoming
  .map((a, i) => {
    const label = ORDINALS[i] || `رقم ${i + 1}`;
    return `${label}: ${a.service.canonicalName} بتاريخ ${formatDateForSpeech(a.appointmentDate)}`;
  })
  .join("\n");

const message = `أي موعد بدك تعدله؟
${ordinalListDisplay}

احكيلي رقم الموعد (مثال: الأول ):`;

const ttsMessage = `أي موعد بدك تعدله؟
${ordinalListSpeech}

احكيلي رقم الموعد (مثال: الأول ):`;

updateContext(senderId, { lastBotMessage: message });

  return { ok: true, stage: "SERVICE", message, ttsMessage };
}