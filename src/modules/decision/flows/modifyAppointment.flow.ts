import { updateContext } from "../conversation.state";
import { parseArabicListNumber } from "../numberWord.parser";

type UpcomingAppointment = {
  id: string;
  appointmentDate: string;
  service: { canonicalName: string };
};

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
      const message = `ما قدرت أحدد أي موعد. احكيلي رقم من القائمة (مثلاً: 2 أو "الثاني").`;
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
    }

    updateContext(senderId, {
      modifyFlow: {
        step: "WAITING_NEW_DATE",
        appointmentId: appointment.id,
      },
      appointments: undefined,
      stage: "DATE",
      // Ensure serviceName is set so the booking CONFIRM step shows the right service
      serviceName: appointment.service.canonicalName,
    });

    const message = "تمام. احكيلي التاريخ الجديد.";
    updateContext(senderId, { lastBotMessage: message });
    return { handled: true, response: { ok: true, stage: "DATE", message } };
  }

  // =========================
  // WAITING NEW DATE
  // =========================
  if (context.modifyFlow?.step === "WAITING_NEW_DATE") {
    const match = text.match(/(\d{1,2})[\/\- ](\d{1,2})/);

    if (!match) {
      const message = "مش واضح التاريخ. احكيلي اليوم والشهر، مثلاً: 28/12";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "DATE", message } };
    }

    const day = parseInt(match[1], 10);
    const month = parseInt(match[2], 10) - 1;

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const candidateThisYear = new Date(now.getFullYear(), month, day);

    // If the candidate date is in the past (relative to today), reject and ask for a new date
    if (candidateThisYear < today) {
      const message = "التاريخ اللي عطيتَه قديم. احكيلي تاريخ جديد: اليوم والشهر، مثلاً: 28/12";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "DATE", message } };
    }

    const dateOnly = candidateThisYear;

    updateContext(senderId, {
      modifyFlow: {
        step: "WAITING_NEW_TIME",
        appointmentId: context.modifyFlow.appointmentId,
        newDateOnly: dateOnly,
      },
      stage: "TIME",
    });

    const message = "تمام. احكيلي الساعة الجديدة.";
    updateContext(senderId, { lastBotMessage: message });
    return { handled: true, response: { ok: true, stage: "TIME", message } };
  }

  // =========================
  // WAITING NEW TIME
  // =========================
  if (context.modifyFlow?.step === "WAITING_NEW_TIME") {
    const match = text.match(/(\d{1,2})(?::(\d{2}))?/);

    if (!match) {
      const message = "مش واضحة الساعة. احكيلي الساعة مثل: 11:30";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "TIME", message } };
    }

    let hour = parseInt(match[1], 10);
    const minute = match[2] ? parseInt(match[2], 10) : 0;

    if (hour >= 1 && hour <= 7) hour += 12;

    if (hour > 23 || minute > 59) {
      const message = "الساعة غير صحيحة. جرب مرة ثانية.";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "TIME", message } };
    }

    const finalDate = new Date(context.modifyFlow.newDateOnly);
    finalDate.setHours(hour, minute, 0, 0);

    const pad = (n: number) => n.toString().padStart(2, "0");
    const localDateTime = `${finalDate.getFullYear()}-${pad(finalDate.getMonth() + 1)}-${pad(
      finalDate.getDate()
    )}T${pad(finalDate.getHours())}:${pad(finalDate.getMinutes())}:00.000Z`;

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

    const periodText = hour >= 8 && hour <= 11 ? "صباحًا" : hour >= 12 ? "مساءً" : "";
    const message = `تم تعديل الموعد بنجاح.
الموعد الجديد بتاريخ ${finalDate.toLocaleDateString("ar-EG")}
الساعة ${finalDate.toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })} ${periodText}`;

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

    updateContext(senderId, {
      modifyFlow: {
        step: "WAITING_NEW_DATE",
        appointmentId: appointment.id,
      },
      stage: "DATE",
      // Ensure serviceName is present for subsequent confirmation
      serviceName: appointment.service.canonicalName,
    });

    const message = `تمام. موعدك لخدمة "${appointment.service.canonicalName}" بتاريخ ${new Date(
      appointment.appointmentDate
    ).toLocaleDateString("ar-EG")}.\nاحكيلي التاريخ الجديد.`;

    updateContext(senderId, { lastBotMessage: message });

    return { ok: true, stage: "DATE", message };
  }

  // أكثر من موعد
  updateContext(senderId, {
    modifyFlow: { step: "ASK_WHICH_APPOINTMENT" },
    appointments: upcoming,
    stage: "SERVICE",
  });

  const message = `أي موعد بدك تعدله؟
احكيلي رقم الموعد من القائمة:

${upcoming
      .map(
        (a, i) =>
          `${i + 1}. ${a.service.canonicalName} بتاريخ ${new Date(
            a.appointmentDate
          ).toLocaleDateString("ar-EG", {
            day: "numeric",
            month: "numeric",
          })}`
      )
      .join("\n")}`;

  updateContext(senderId, { lastBotMessage: message });

  return { ok: true, stage: "SERVICE", message };
}
