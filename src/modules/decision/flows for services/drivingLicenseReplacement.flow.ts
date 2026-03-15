import { getContext, updateContext } from "../conversation.state";
import { fetchServiceById } from "../service.api";
import { parseInquiryType } from "../inquiry.parser";
import { handleServiceInquiry } from "../flows/serviceInquiry.handler";
import { hasUpcomingAppointmentForService } from "../appointments.client";

function inquiryKeyword(type: "PRICE" | "DOCUMENTS" | "BOTH") {
  return type === "DOCUMENTS" ? "المستندات" : "السعر";
}
const has = (t: string, arr: string[]) => arr.some((w) => t.includes(w));

function isBookingRequested(ctx: any) {
  return !!ctx.authToken || ctx.afterIdentity === "BOOK_APPOINTMENT";
}

export async function finalizeDrivingLicenseService(
  senderId: string,
  SERVICE_API_BASE_URL: string,
  type: "LOST" | "DAMAGED" | "NEW"
) {
  const before = getContext(senderId);
  const bookingRequested = isBookingRequested(before);

  // const serviceId =
  //   type === "LOST"
  //     ? "DRIVING_LICENSE_LOST"
  //     : "DRIVING_LICENSE_DAMAGED";
  const serviceId =
    type === "LOST"
      ? "DRIVING_LICENSE_LOST"
      : type === "DAMAGED"
        ? "DRIVING_LICENSE_DAMAGED"
        : "ISSUE_NEW_DRIVING_LICENSE";


  const serviceRes = await fetchServiceById(
    SERVICE_API_BASE_URL,
    serviceId
  );

  // const serviceName =
  //   serviceRes?.service?.canonicalName ??
  //   (type === "LOST"
  //     ? "إصدار رخصة سائق بدل فاقد"
  //     : "إصدار رخصة سائق بدل تالف");
  const serviceName =
    serviceRes?.service?.canonicalName ??
    (type === "LOST"
      ? "إصدار رخصة سائق بدل فاقد"
      : type === "DAMAGED"
        ? "إصدار رخصة سائق بدل تالف"
        : "إصدار رخصة سياقة جديدة");


  updateContext(senderId, {
    drivingLicenseStep: undefined,
    serviceId,
    serviceName,
    stage: "SERVICE",
  });
  updateContext(senderId, {
    serviceLocked: true,
  });

  // If the user asked about price/documents earlier, answer it first
  if (before.inquiryType) {
    console.log("DrivingLicense: user had inquiryType, delegating to service inquiry", { senderId, serviceId, serviceName, inquiryType: before.inquiryType });
    const inquiry = await handleServiceInquiry(senderId, inquiryKeyword(before.inquiryType));
    console.log("DrivingLicense: inquiry handler returned", { handled: inquiry.handled, response: inquiry.response });
    if (inquiry.handled) return inquiry.response;
  }

  // ✅ Booking requested but not authenticated -> IDENTITY
  if (bookingRequested && !before.authToken) {
    const message = "لحجز موعد بدنا نتحقق من هويتك. إحكيلي رقم هويتك.";
    updateContext(senderId, {
      stage: "IDENTITY",
      afterIdentity: "BOOK_APPOINTMENT",
      bookingPrompt: undefined,
      inquiryMode: "NONE",
      inquiryType: undefined,
      lastBotMessage: message,
    });
    return { ok: true, stage: "IDENTITY", message };
  }

  // ✅ Booking authenticated -> DATE مباشرة
  if (bookingRequested && before.authToken) {
    const preCheck = await hasUpcomingAppointmentForService(
      SERVICE_API_BASE_URL,
      serviceId,
      before.authToken
    );

    if (preCheck.exists) {
      const message =
        "تمام، إنت حاجز موعد لهاي الخدمة بالفعل وما بزبط تحجز مرة ثانية.";
      updateContext(senderId, {
        stage: "SERVICE",
        serviceId: undefined,
        serviceName: undefined,
        afterIdentity: undefined,
        bookingPrompt: undefined,
        inquiryMode: "NONE",
        inquiryType: undefined,
        lastBotMessage: message,
      });
      return { ok: true, stage: "SERVICE", message };
    }

    updateContext(senderId, {
      stage: "DATE",
      bookingPrompt: undefined,
      inquiryMode: "NONE",
      inquiryType: undefined,
      // 🔓 فك القفل بعد ما ثبتنا الخدمة ودخلنا structured input
      serviceLocked: undefined,
    });

    const message = `لحجز خدمة ${serviceName} احكيلي التاريخ (مثال : عشرة واحد) ` ;
    updateContext(senderId, { lastBotMessage: message });
    return { ok: true, stage: "DATE", message };
  }

  // ✅ Inquiry mode 
  const afterSet = getContext(senderId);

  // إذا كان سأل من البداية (سعر/مستندات) جاوب فورًا
  if (afterSet.inquiryType) {
    const inquiry = await handleServiceInquiry(
      senderId,
      inquiryKeyword(afterSet.inquiryType)
    );
    if (inquiry.handled) return inquiry.response;
  }

  // غير هيك اسأله نوع الاستفسار
  updateContext(senderId, {
    inquiryMode: afterSet.inquiryType ? "NONE" : "WAITING_FOR_TYPE",
  });

  const message = `تمام. خدمة ${serviceName}.\nبدك تعرف السعر ولا المستندات المطلوبة؟`;
  updateContext(senderId, {
    lastBotMessage: message,
    inquiryMode: "WAITING_FOR_TYPE",
  });
  return { ok: true, stage: "SERVICE", message };
}

export async function handleDrivingLicenseReplacementFlow(
  senderId: string,
  text: string,
  context: any,
  SERVICE_API_BASE_URL: string
): Promise<{ handled: boolean; response?: any }> {
  // خزّن inquiryType مرة واحدة (لو السؤال من البداية)
  if (!context.inquiryType) {
    const inferred = parseInquiryType(text);
    if (inferred) {
      updateContext(senderId, { inquiryType: inferred, inquiryMode: "NONE" });
      context = { ...context, inquiryType: inferred, inquiryMode: "NONE" };
    }
  }

  if (!context.drivingLicenseStep) return { handled: false };

  const n = text.trim();
  const isLost = has(n, ["فاقد", "ضاع", "ضاعت", "مفقود", "انسرقت", "سرقة"]);
  const isDamaged = has(n, ["تالف", "تالفة", "مكسور", "مكسورة", "ممزق", "ممزقة"]);
  const isNew = has(n, [
    "اول مره",
    "أول مرة",
    "جديدة",
    "اصدار",
    "استخراج"
  ]);
  const isRenew = has(n, [
  "تجديد",
  "أجدد",
  "اجدد",
  "انتهت",
  "منتهية",
  "انتهاء",
  "تجديد الرخصة"
]);
// ✅ RENEW LICENSE (renewal request)
if (isRenew) {
  const message = "تمام، تجديد الرخصة بدل تالف ولا بدل فاقد؟";
  updateContext(senderId, {
    drivingLicenseStep: "ASK_REPLACEMENT_TYPE",
    lastBotMessage: message,
  });

  return {
    handled: true,
    response: { ok: true, sessionId: senderId, stage: "SERVICE", message },
  };
}
  // ✅ NEW LICENSE — from first message (Inquiry or Booking)
  if (!context.drivingLicenseStep && isNew) {
    const response = await finalizeDrivingLicenseService(
      senderId,
      SERVICE_API_BASE_URL,
      "NEW"
    );
    return { handled: true, response };
  }

  if (isNew) {
    const response = await finalizeDrivingLicenseService(
      senderId,
      SERVICE_API_BASE_URL,
      "NEW"
    );
    return { handled: true, response };
  }

  if (!isLost && !isDamaged) {
    const message = "إصدار رخصة سائق بدل فاقد/تالف: بدك بدل فاقد ولا بدل تالف؟";
    updateContext(senderId, { lastBotMessage: message });
    return { handled: true, response: { ok: true, sessionId: senderId, stage: "SERVICE", message } };
  }

  const response = await finalizeDrivingLicenseService(
    senderId,
    SERVICE_API_BASE_URL,
    isLost ? "LOST" : "DAMAGED"
  );

  return { handled: true, response };
}
