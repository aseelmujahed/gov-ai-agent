import { getContext, updateContext } from "../conversation.state";
import { fetchServiceById } from "../service.api";
import { parseInquiryType } from "../inquiry.parser";
import { handleServiceInquiry } from "../serviceInquiry.handler";
import { hasUpcomingAppointmentForService } from "../appointments.client";

function inquiryKeyword(type: "PRICE" | "DOCUMENTS") {
  return type === "DOCUMENTS" ? "المستندات" : "السعر";
}
const has = (t: string, arr: string[]) => arr.some((w) => t.includes(w));

function isBookingRequested(ctx: any) {
  return !!ctx.authToken || ctx.afterIdentity === "BOOK_APPOINTMENT";
}

async function finalizeCertificateService(
  senderId: string,
  SERVICE_API_BASE_URL: string,
  serviceId: string,
  fallbackName: string
) {
  const before = getContext(senderId);
  const bookingRequested = isBookingRequested(before);

  const serviceRes = await fetchServiceById(SERVICE_API_BASE_URL, serviceId);
  const serviceName = serviceRes?.service?.canonicalName ?? fallbackName;

  // ثبّت الخدمة + نظف الستيب
  updateContext(senderId, {
    certificateStep: undefined,
    serviceId,
    serviceName,
    stage: "SERVICE",
  });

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
    });

    const message = `تمام، بدنا نحجز موعد لخدمة "${serviceName}".\nاحكيلي تاريخ الموعد: اليوم والشهر.`;
    updateContext(senderId, { lastBotMessage: message });
    return { ok: true, stage: "DATE", message };
  }

  // ✅ Inquiry mode (مش حجز)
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

export async function handleCertificatesFlow(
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

  if (!context.certificateStep) return { handled: false };

  const n = text.trim();
  const isBirth = has(n, ["شهادة ميلاد", "ميلاد", "ولادة", "مواليد"]);
  const isDeath = has(n, ["شهادة وفاة", "وفاة", "وفيات"]);

  if (!isBirth && !isDeath) {
    const message = "إصدار شهادة: بدك شهادة ميلاد ولا شهادة وفاة؟";
    updateContext(senderId, { lastBotMessage: message });
    return { handled: true, response: { ok: true, stage: "SERVICE", message } };
  }

  const serviceId = isBirth ? "BIRTH_CERTIFICATE" : "DEATH_CERTIFICATE";
  const fallbackName = isBirth
    ? "إصدار شهادة ميلاد برسوم"
    : "إصدار شهادة وفاة برسوم";

  const response = await finalizeCertificateService(
    senderId,
    SERVICE_API_BASE_URL,
    serviceId,
    fallbackName
  );

  return { handled: true, response };
}


