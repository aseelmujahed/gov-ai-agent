import { getContext, updateContext } from "../conversation.state";
import { startCancelAppointment } from "./cancelAppointment.flow";
import { startModifyAppointment } from "./modifyAppointment.flow";
import { hasUpcomingAppointmentForService } from "../appointments.client";
import { handleIdentityIssuanceFlow } from "../flows for services/identityIssuance.flow";
import { handlePassportIssuanceFlow } from "../flows for services/passportIssuance.flow";
import { handleMaritalStatusFlow } from "../flows for services/maritalStatus.flow";
import { handleBirthRegistrationFlow } from "../flows for services/birthRegistration.flow";
import { handleDeathRegistrationFlow } from "../flows for services/deathRegistration.flow";
import { handleCertificatesFlow } from "../flows for services/certificates.flow";
import { handleDrivingLicenseReplacementFlow } from "../flows for services/drivingLicenseReplacement.flow";
import { handleRestoreCitizenshipFlow } from "../flows for services/restoreCitizenship.flow";
import { buildBookingDatePrompt } from "../bookingText";

async function readApiError(res: Response): Promise<{ message?: string; code?: string; field?: string }> {
  try {
    const data: any = await res.clone().json();
    return {
      message: typeof data?.message === "string" ? data.message : undefined,
      code: typeof data?.code === "string" ? data.code : undefined,
      field: typeof data?.field === "string" ? data.field : undefined,
    };
  } catch { }

  try {
    const t = await res.clone().text();
    return { message: t?.slice(0, 200) };
  } catch { }

  return {};
}

function mapAuthErrorToArabic(
  status: number,
  apiMsg?: string,
  apiCode?: string
): string {
  // ✅ إذا صار عندك codes لاحقًا من الـ backend استخدمها فورًا
  if (apiCode) {
    const map: Record<string, string> = {
      FULLNAME_EMPTY: "الاسم الكامل مطلوب.",
      FULLNAME_WORDS_TOO_FEW: "الاسم الكامل لازم يكون 4 كلمات على الأقل.",
      FULLNAME_WORDS_TOO_MANY: "الاسم الكامل لازم لا يتجاوز 5 كلمات.",
      FULLNAME_HAS_NUMBERS: "الاسم لا يجب أن يحتوي على أرقام.",
      FULLNAME_HAS_SYMBOLS: "الاسم لا يجب أن يحتوي على رموز.",
      FULLNAME_BAD_SEPARATOR: "لا يجوز تكرار الفاصل أو وضعه في بداية/نهاية الكلمة.",
      USER_EXISTS: "رقم الهوية أو رقم الهاتف مسجل مسبقًا لحساب آخر.",
      USER_NOT_FOUND: "الحساب غير موجود. استخدم التسجيل أولاً.",
      OTP_EXPIRED: "رمز التحقق منتهي أو غير موجود. اطلب رمز جديد.",
      OTP_INVALID: "رمز التحقق غير صحيح.",
      VALIDATION_FAILED: "في بيانات غير صحيحة. تأكد من المدخلات.",
    };
    if (map[apiCode]) return map[apiCode];
  }

  // ✅ Mapping حسب رسائل backend الحالية (بالإنجليزي) قبل ما تعمل codes
  const m = (apiMsg || "").toLowerCase();

  if (status === 409) return "رقم الهوية أو رقم الهاتف مسجل مسبقًا لحساب آخر.";
  if (m.includes("full name must be exactly 4 words")) return "الاسم الكامل لازم يكون 4 كلمات.";
  if (m.includes("name must contain only")) return "الاسم لازم يكون حروف عربي/إنجليزي فقط بدون أرقام أو رموز.";
  if (m.includes("validation failed")) return "في حقول ناقصة أو بيانات غير صحيحة. تأكد من المدخلات.";
  if (m.includes("user not found")) return "الحساب غير موجود. استخدم التسجيل أولاً.";
  if (m.includes("otp expired")) return "رمز التحقق منتهي أو غير موجود. اطلب رمز جديد.";
  if (m.includes("otp invalid")) return "رمز التحقق غير صحيح.";

  // fallback عام
  if (status >= 500) return "صار خطأ بالسيرفر. جرّب مرة ثانية.";
  return "في مشكلة بالطلب. تأكد من المعلومات وجرب مرة ثانية.";
}
export async function handleIdentityFlow(senderId: string, text: string, context: any, SERVICE_API_BASE_URL: string) {
  // Check if we're in IDENTITY stage OR if input looks like ID and we're expecting it
  const isIdentityStage = context.stage === "IDENTITY";
  const numericText = text.replace(/\D/g, "");
  const looksLikeId = numericText.length >= 8;
  const lastMessageAskedForId = context.lastBotMessage?.includes("رقم هويتك") || context.lastBotMessage?.includes("رقم هوية");
  const isInBookingFlow = context.afterIdentity === "BOOK_APPOINTMENT" && !context.authToken;

  // If not in IDENTITY stage, only proceed if:
  // 1. Input looks like ID (8+ digits) AND
  // 2. (We were asking for ID OR we're in booking flow) AND
  // 3. We don't have nationalId yet
  if (!isIdentityStage) {
    if (!looksLikeId || context.nationalId) {
      return { handled: false as const };
    }
    // Only handle if we were asking for ID or we're in booking flow
    if (!lastMessageAskedForId && !isInBookingFlow) {
      return { handled: false as const };
    }
    // Ensure we're in IDENTITY stage if handling ID input
    updateContext(senderId, { stage: "IDENTITY" });
  }

  // nationalId
  if (!context.nationalId) {
    const nationalId = text.replace(/\D/g, "");
    if (nationalId.length < 8) {
      const message = "رقم الهوية غير صحيح حاول مره أخرى";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "IDENTITY", message } };
    }
    updateContext(senderId, { nationalId });
    const message = "تمام. و رقم تلفونك.";
    updateContext(senderId, { lastBotMessage: message });
    return { handled: true, response: { ok: true, stage: "IDENTITY", message } };
  }

  // phoneNumber
  if (context.nationalId && !context.phoneNumber) {
    const phoneNumber = text.replace(/\D/g, "");
    if (phoneNumber.length < 9) {
      const message = "رقم التلفون غير صحيح.";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "IDENTITY", message } };
    }

    const loginResponse = await fetch(`${SERVICE_API_BASE_URL}/auth/login/request-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nationalId: context.nationalId, phoneNumber }),
    });

    updateContext(senderId, { phoneNumber });
    if (loginResponse.status === 404) {
      // User not found, go to signup
      updateContext(senderId, { isSignup: true });
      const message = "إحكيلي اسمك الكامل.";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "IDENTITY", message } };
    } else if (!loginResponse.ok) {
      const { message: apiMsg, code: apiCode } = await readApiError(loginResponse);
      const message = mapAuthErrorToArabic(loginResponse.status, apiMsg, apiCode);

      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "IDENTITY", message } };
    } else {
      // Login successful, proceed to OTP
      updateContext(senderId, { isSignup: false });
      const message = "بعتلك رمز تحقق برساله،إحكيلي الرمز";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "IDENTITY", message } };
    }
  }

  // fullName for signup
  if (context.nationalId && context.phoneNumber && context.isSignup && !context.fullName) {
    function normalizeFullName(input: string): string {
      return input
        .replace(/[.,،؛!؟:]/g, " ")     // شيل كل علامات الترقيم وحولها لمسافة
        .replace(/\s+/g, " ")           // دمج المسافات المتكررة
        .trim();
    }
    const fullName = normalizeFullName(text);
    if (!fullName) {
      const message = "إحكيلي اسمك الكامل.";
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "IDENTITY", message } };
    }

    // Call signup/request-otp
    const signupResponse = await fetch(`${SERVICE_API_BASE_URL}/auth/signup/request-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nationalId: context.nationalId, phoneNumber: context.phoneNumber, fullName }),
    });

    if (!signupResponse.ok) {
      const { message: apiMsg, code: apiCode } = await readApiError(signupResponse);
      const message = mapAuthErrorToArabic(signupResponse.status, apiMsg, apiCode);

      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "IDENTITY", message } };
    }


    updateContext(senderId, { fullName });
    const message = "بعتلك رمز تحقق برساله،إحكيلي الرمز";
    updateContext(senderId, { lastBotMessage: message });
    return { handled: true, response: { ok: true, stage: "IDENTITY", message } };
  }

  // verify otp
  if (context.nationalId && context.phoneNumber && !context.authToken) {
    const otp = text.trim();

    const resOtp = await fetch(`${SERVICE_API_BASE_URL}/auth/verify-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phoneNumber: context.phoneNumber, otp }),
    });

    if (!resOtp.ok) {
      const { message: apiMsg, code: apiCode } = await readApiError(resOtp);
      const message = mapAuthErrorToArabic(resOtp.status, apiMsg, apiCode);
      updateContext(senderId, { lastBotMessage: message });
      return { handled: true, response: { ok: true, stage: "IDENTITY", message } };
    }

    const data = await resOtp.json();

    updateContext(senderId, { authToken: data.token });

    const fresh = getContext(senderId);

    if (fresh.afterIdentity === "BOOK_APPOINTMENT") {
      // If service is already selected (from inquiry), do preCheck BEFORE asking for date
      if (fresh.serviceId && fresh.serviceName) {

        const preCheck = await hasUpcomingAppointmentForService(
          SERVICE_API_BASE_URL,
          fresh.serviceId,
          data.token // أو fresh.authToken بعد التحديث
        );

        if (preCheck.exists) {
          const message = "تمام، إنت حاجز موعد لهاي الخدمة بالفعل وما بزبط تحجز مرة ثانية.";

          updateContext(senderId, {
            stage: "SERVICE",
            afterIdentity: undefined,
            bookingPrompt: undefined,
            lastBotMessage: message,
            // اختياري: إذا بدك يرجع من الصفر
            // serviceId: undefined,
            // serviceName: undefined,
          });

          return {
            handled: true,
            response: { ok: true, stage: "SERVICE", message },
          };
        }

        // ✅ No duplicate -> proceed to DATE
        updateContext(senderId, {
          stage: "DATE",
          afterIdentity: undefined,
        });

        const { message, ttsMessage } = buildBookingDatePrompt(fresh.serviceName ?? "");
        updateContext(senderId, { lastBotMessage: message });

        return {
          handled: true,
          response: { ok: true, stage: "DATE", message, ttsMessage },
        };
      }

      // ✅ Service not selected yet — check if we have a pending category from before identity verification
      const pendingCategory = fresh.pendingServiceCategory;
      const pendingText = fresh.pendingInitialText || "";

      if (pendingCategory) {
        // Clear the pending category so it isn't re-triggered on next message
        updateContext(senderId, {
          stage: "SERVICE",
          pendingServiceCategory: undefined,
          pendingInitialText: undefined,
        });

        const resumedContext = getContext(senderId);

        console.log("🔄 [IDENTITY FLOW] Resuming dedicated service flow after OTP", {
          senderId,
          pendingCategory,
          pendingText,
        });

        // Route to the correct dedicated flow handler using the original user text
        let flowResult: { handled: boolean; response?: any } = { handled: false };

        if (pendingCategory === "IDENTITY_ISSUANCE") {
          flowResult = await handleIdentityIssuanceFlow(senderId, pendingText, resumedContext, SERVICE_API_BASE_URL);
        } else if (pendingCategory === "PASSPORT_ISSUANCE") {
          flowResult = await handlePassportIssuanceFlow(senderId, pendingText, resumedContext, SERVICE_API_BASE_URL);
        } else if (pendingCategory === "MARITAL_STATUS") {
          flowResult = await handleMaritalStatusFlow(senderId, pendingText, resumedContext, SERVICE_API_BASE_URL);
        } else if (pendingCategory === "BIRTH_REGISTRATION") {
          flowResult = await handleBirthRegistrationFlow(senderId, pendingText, resumedContext, SERVICE_API_BASE_URL);
        } else if (pendingCategory === "DEATH_REGISTRATION") {
          flowResult = await handleDeathRegistrationFlow(senderId, pendingText, resumedContext, SERVICE_API_BASE_URL);
        } else if (pendingCategory === "CERTIFICATES") {
          flowResult = await handleCertificatesFlow(senderId, pendingText, resumedContext, SERVICE_API_BASE_URL);
        } else if (pendingCategory === "DRIVING_LICENSE") {
          flowResult = await handleDrivingLicenseReplacementFlow(senderId, pendingText, resumedContext, SERVICE_API_BASE_URL);
        } else if (pendingCategory === "CITIZENSHIP") {
          flowResult = await handleRestoreCitizenshipFlow(senderId, pendingText, resumedContext, SERVICE_API_BASE_URL);
        }

        // If the dedicated flow handled it, return its response
        if (flowResult.handled && flowResult.response) {
          return { handled: true, response: flowResult.response };
        }
      }

      // Generic fallback: no category hint and no serviceId
      updateContext(senderId, { stage: "SERVICE" });

      const message = "تمام. احكيلي أي خدمة بدك تحجز؟";
      updateContext(senderId, { lastBotMessage: message });

      return {
        handled: true,
        response: { ok: true, stage: "SERVICE", message },
      };
    }

    if (fresh.afterIdentity === "MODIFY_APPOINTMENT") {
      updateContext(senderId, { afterIdentity: undefined });
      const response = await startModifyAppointment(
        senderId,
        getContext(senderId),
        SERVICE_API_BASE_URL
      );
      return { handled: true, response };
    }
    if (fresh.afterIdentity === "CANCEL_APPOINTMENT") {
      updateContext(senderId, { afterIdentity: undefined });
      const response = await startCancelAppointment(
        senderId,
        getContext(senderId),
        SERVICE_API_BASE_URL
      );
      return { handled: true, response };
    }

    updateContext(senderId, { stage: "SERVICE" });

    const message = "تمام. كيف بقدر أساعدك؟";
    updateContext(senderId, { lastBotMessage: message });

    return {
      handled: true,
      response: { ok: true, stage: "SERVICE", message },
    };
  }

  return { handled: false as const };
}