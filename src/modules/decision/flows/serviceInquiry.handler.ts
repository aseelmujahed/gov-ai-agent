import { parseInquiryType } from "../inquiry.parser";
import { parseConfirmation } from "../confirm.parser";
import { getContext, updateContext } from "../conversation.state";
import { fetchServiceById } from "../service.api";
import { formatCurrencyILS } from "../../../utils/currencyFormatter.util";
import { getIdentityDocsPriceAudio, getIdentityDocumentsAudio, isIdentityService } from "../identityPreGeneratedAudio";
import { getPassportDocumentsAudio, getPassportDocsPriceAudio, isPassportService } from "../passportPreGeneratedAudio";
import { buildBookingDatePrompt } from "../bookingText";
const SERVICE_API_BASE_URL = "http://localhost:4000";

export async function handleServiceInquiry(
  senderId: string,
  text: string
): Promise<{ handled: boolean; response?: any }> {
  let context = getContext(senderId);

  // 🧠 MULTI-INTENT DECISION GATE
  if (context.stage === "SERVICE") {
    const inquiry = parseInquiryType(text);

    if (inquiry && context.serviceId) {
      updateContext(senderId, {
        inquiryType: inquiry,
        inquiryMode: "NONE",
      });

      context = getContext(senderId);
    }
  }

  // 1️⃣ Waiting for inquiry type (price / documents)
  if (
    context.stage === "SERVICE" &&
    context.inquiryMode === "WAITING_FOR_TYPE"
  ) {
    const inquiry = parseInquiryType(text);

    if (!inquiry) {
      const message = "احكيلي لو سمحتي: بدك تعرف السعر ولا المستندات المطلوبة؟";

      updateContext(senderId, {
        lastBotMessage: message,
      });

      return {
        handled: true,
        response: {
          ok: true,
          senderId: senderId,
          stage: "SERVICE",
          message,
        },
      };
    }

    updateContext(senderId, {
      inquiryType: inquiry,
      inquiryMode: "NONE",
    });

    context = getContext(senderId);
  }

  // 2️⃣ Return inquiry answer
  if (
    context.stage === "SERVICE" &&
    context.inquiryType &&
    context.serviceId
  ) {
    const serviceRes = await fetchServiceById(
      SERVICE_API_BASE_URL,
      context.serviceId
    );

    if (!serviceRes?.service) {
      return {
        handled: true,
        response: {
          ok: true,
          stage: "SERVICE",
          message: "صار في مشكلة وأنا بجيب معلومات الخدمة.",
        },
      };
    }

    const service = serviceRes.service;

    // Both
    if (context.inquiryType === "BOTH") {
const price =
  service.price != null
    ? formatCurrencyILS(service.price, service.currency ?? undefined)
    : "مجانية";      const docs = service.documents ?? [];
      const docsText = docs.length > 0 ? docs.map((d: any) => d.voiceText).join(" ") : "ما في مستندات مطلوبة.";

const message = `تمام، سعر الخدمة هو ${price}، والمستندات المطلوبة هي: ${docsText}. بدك أحجزلك موعد؟`;

      updateContext(senderId, {
        inquiryType: undefined,
        inquiryMode: "NONE",
        bookingPrompt: "WAITING_CONFIRM",
        lastBotMessage: message,
      });

      // 🎯 PASSPORT PRE-GENERATED AUDIO RULE (BOTH)
      // For passport services, ALWAYS use the dedicated _DOCS_PRICE.mp3 file.
      // NEVER mix pre-generated documents audio with TTS for price.
      // NEVER call TTS if the combined audio file exists.
      if (isPassportService(context.serviceId)) {
        const preGenBuffer = getPassportDocsPriceAudio(context.serviceId!);
        if (preGenBuffer) {
          console.log(`[PASSPORT AUDIO] ✅ Returning DOCS_PRICE pre-generated audio — skipping TTS: ${context.serviceId}`);
          return {
            handled: true,
            response: {
              ok: true,
              stage: "SERVICE",
              message,
              audioBase64: preGenBuffer.toString("base64"),
              preGeneratedAudio: true,
            },
          };
        }
        console.warn(`[PASSPORT AUDIO] ⚠️ DOCS_PRICE file missing for ${context.serviceId} — caller must handle TTS fallback`);
      }

      if (isIdentityService(context.serviceId)) {
        const preGenBuffer = getIdentityDocsPriceAudio(context.serviceId!);
        if (preGenBuffer) {
          console.log(`[IDENTITY AUDIO] ✅ Returning DOCS_PRICE pre-generated audio — skipping TTS: ${context.serviceId}`);
          return {
            handled: true,
            response: {
              ok: true,
              stage: "SERVICE",
              message,
              audioBase64: preGenBuffer.toString("base64"),
              preGeneratedAudio: true,
            },
          };
        }
        console.warn(`[IDENTITY AUDIO] ⚠️ DOCS_PRICE file missing for ${context.serviceId} — caller must handle TTS fallback`);
      }

      return {
        handled: true,
        response: {
          ok: true,
          stage: "SERVICE",
          message,
        },
      };
    }

    // PRICE
    if (context.inquiryType === "PRICE") {
   const price =
  service.price != null
    ? formatCurrencyILS(service.price, service.currency ?? undefined)
    : "مجانية";

      updateContext(senderId, {
        inquiryType: undefined,
        inquiryMode: "NONE",
        bookingPrompt: "WAITING_CONFIRM",
      });

      const message = `رسوم الخدمة ${price}.\nبدك أحجزلك موعد؟`;

      updateContext(senderId, {
        lastBotMessage: message,
      });

      return {
        handled: true,
        response: {
          ok: true,
          stage: "SERVICE",
          message,
        },
      };
    }

    // DOCUMENTS
    if (context.inquiryType === "DOCUMENTS") {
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

      const message = `${docsText}\nبدك أحجزلك موعد لهاي الخدمة؟`;

      updateContext(senderId, {
        lastBotMessage: message,
      });

      // 🎯 PASSPORT PRE-GENERATED AUDIO RULE
      // For passport services, ALWAYS use pre-generated audio for document responses.
      // NEVER call Google TTS when a pre-generated audio file exists.
      if (isPassportService(context.serviceId)) {
        const preGenBuffer = getPassportDocumentsAudio(context.serviceId!);
        if (preGenBuffer) {
          console.log(`[PASSPORT AUDIO] ✅ Returning pre-generated audio for documents — skipping TTS: ${context.serviceId}`);
          return {
            handled: true,
            response: {
              ok: true,
              stage: "SERVICE",
              message,
              audioBase64: preGenBuffer.toString("base64"),
              preGeneratedAudio: true,
            },
          };
        }
        // File missing — log clearly and fall through to caller's TTS
        console.warn(`[PASSPORT AUDIO] ⚠️ Pre-generated file missing for ${context.serviceId} — caller must handle TTS fallback`);
      }

      if (isIdentityService(context.serviceId)) {
        const preGenBuffer = getIdentityDocumentsAudio(context.serviceId!);
        if (preGenBuffer) {
          console.log(`[IDENTITY AUDIO] ✅ Returning pre-generated audio for documents — skipping TTS: ${context.serviceId}`);
          return {
            handled: true,
            response: {
              ok: true,
              stage: "SERVICE",
              message,
              audioBase64: preGenBuffer.toString("base64"),
              preGeneratedAudio: true,
            },
          };
        }
        console.warn(`[IDENTITY AUDIO] ⚠️ Pre-generated file missing for ${context.serviceId} — caller must handle TTS fallback`);
      }

      return {
        handled: true,
        response: {
          ok: true,
          stage: "SERVICE",
          message,
        },
      };
    }
  }

  // 3️⃣ Confirm booking after inquiry
  if (
    context.stage === "SERVICE" &&
    context.serviceId &&
    (context.inquiryMode === "NONE" || !context.inquiryMode) &&
    !context.inquiryType &&
    context.bookingPrompt === "WAITING_CONFIRM"
  ) {
    const confirm = parseConfirmation(text);

    if (confirm === "YES") {
      if (!context.authToken) {
        updateContext(senderId, {
          stage: "IDENTITY",
          afterIdentity: "BOOK_APPOINTMENT",
          bookingPrompt: undefined,
        });

        const message = "لحجز موعد بدنا نتحقق من هويتك.إحكيلي رقم هويتك.";
        updateContext(senderId, { lastBotMessage: message });

        return {
          handled: true,
          response: {
            ok: true,
            stage: "IDENTITY",
            message,
          },
        };
      }

      updateContext(senderId, {
        stage: "DATE",
        bookingPrompt: undefined
      });

      const { message, ttsMessage } = buildBookingDatePrompt(context.serviceName ?? "");
      updateContext(senderId, { lastBotMessage: message });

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

    if (confirm === "NO") {
      updateContext(senderId, {
        bookingPrompt: undefined,
        inquiryMode: undefined
      });

      const message = "تمام، إذا عندك أي استفسار ثاني خبرني.";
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
  }

  return { handled: false };
}
