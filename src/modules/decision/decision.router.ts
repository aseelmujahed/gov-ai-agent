import { Router } from "express";
import { AzureEmbeddingProvider } from "../semantic/azureEmbeddingProvider";
import { getContext, updateContext } from "./conversation.state";
import { handleServiceInquiry } from "./serviceInquiry.handler";
import { handleBookingFlow } from "./bookingFlow.handler";
import { decideAndRoute } from "./decideAndRoute";
import { handleIdentityFlow } from "./flows/identity.flow";
import { handleIdentityIssuanceFlow } from "./flows/identityIssuance.flow";
import { handleModifyAppointmentFlow, startModifyAppointment } from "./flows/modifyAppointment.flow";
import {
  handleCancelAppointmentFlow,
  startCancelAppointment,
} from "./flows/cancelAppointment.flow";

const SERVICE_API_BASE_URL = "http://localhost:4000";
const router = Router();
const embeddingProvider = new AzureEmbeddingProvider();

router.post("/next", async (req, res) => {
  try {
    const senderId = req.body.senderId ?? "default-user";
    const { text } = req.body;
    let context = getContext(senderId);

    if (!text || typeof text !== "string") {
      return res.status(400).json({ ok: false, error: "text is required" });
    }

    // 1) Repeat
    const repeatWords = ["عيد", "عيدي", "كرر", "ما سمعت", "اعيدي"];
    if (repeatWords.some((w) => text.includes(w))) {
      if (context.lastBotMessage) return res.json({ ok: true, stage: context.stage, message: context.lastBotMessage });
      const message = "تمام، شو بدك أعيد بالضبط؟";
      updateContext(senderId, { lastBotMessage: message });
      return res.json({ ok: true, stage: context.stage ?? "SERVICE", message });
    }

    // 2) Identity issuance special flow
    const identityIssuance = await handleIdentityIssuanceFlow(senderId, text, context, SERVICE_API_BASE_URL);
    if (identityIssuance.handled) return res.json(identityIssuance.response);

    // 3) Modify appointment ongoing steps
    if (context.modifyFlow?.step) {
      const modifyStep = await handleModifyAppointmentFlow(senderId, text, context, SERVICE_API_BASE_URL);
      if (modifyStep.handled) return res.json(modifyStep.response);
    }

    // Cancel flow ongoing
    if (context.cancelFlow?.step) {
      const cancelStep = await handleCancelAppointmentFlow(
        senderId,
        text,
        context,
        SERVICE_API_BASE_URL
      );
      if (cancelStep.handled) return res.json(cancelStep.response);
    }

    // 4) Identity stage
    const identity = await handleIdentityFlow(senderId, text, context, SERVICE_API_BASE_URL);
    if (identity.handled) return res.json(identity.response);

    // 5) Inquiry / booking (مرة وحدة فقط!)
    const inquiryResult = await handleServiceInquiry(senderId, text);
    if (inquiryResult.handled) return res.json(inquiryResult.response);

    const bookingResult = await handleBookingFlow(senderId, text);
    if (bookingResult.handled) return res.json(bookingResult.response);

    context = getContext(senderId);

    // 6) Guards

    // Guard: waiting booking confirmation
    if (
      context.stage === "SERVICE" &&
      context.serviceId &&
      !context.inquiryMode &&
      !context.inquiryType &&
      context.bookingPrompt === "WAITING_CONFIRM"
    ) {
      const message = "بدك أحجزلك موعد؟ (نعم/لا)";
      updateContext(senderId, { lastBotMessage: message });
      return res.json({ ok: true, stage: "SERVICE", message });
    }

    // Guard: waiting inquiry type
    if (
      context.stage === "SERVICE" &&
      context.serviceId &&
      !context.inquiryMode &&
      !context.inquiryType &&
      !context.bookingPrompt
    ) {
      const message = "إذا بدك نكمل، بدك تعرف السعر ولا المستندات المطلوبة؟";
      updateContext(senderId, { lastBotMessage: message });
      return res.json({ ok: true, stage: "SERVICE", message });
    }

    // 7) Decision
    const { decision } = await decideAndRoute(text, embeddingProvider);

    // 8) Handle decision actions
    if (decision.action === "MODIFY_APPOINTMENT") {
      const response = await startModifyAppointment(senderId, context, SERVICE_API_BASE_URL);
      return res.json(response);
    }
    if (decision.action === "CANCEL_APPOINTMENT") {
      const response = await startCancelAppointment(
        senderId,
        context,
        SERVICE_API_BASE_URL
      );
      return res.json(response);
    }

    if (decision.action === "ASK_SERVICE_CLARIFICATION") {
      const message = `قصدك أي خدمة بالضبط؟
${decision.alternatives?.map((s, i) => `${i + 1}. ${s.canonicalName}`).join("\n")}`;
      updateContext(senderId, {
        stage: "SERVICE_CLARIFICATION",
        serviceAlternatives: decision.alternatives?.map((s) => ({ serviceId: s.serviceId, canonicalName: s.canonicalName })),
        lastBotMessage: message,
      });
      return res.json({ ok: true, stage: "SERVICE_CLARIFICATION", message });
    }

    if (decision.action === "PROCEED") {
      updateContext(senderId, { stage: "DATE", serviceId: decision.topService?.serviceId, serviceName: decision.topService?.canonicalName });
      const message = `تمام بدنا نحجز موعد لخدمة: "${decision.topService?.canonicalName}"
احكيلي تاريخ الموعد: اليوم والشهر.`;
      updateContext(senderId, { lastBotMessage: message });
      return res.json({ ok: true, stage: "DATE", message });
    }
    
    const message = "معلش، ما فهمتك تمام. احكيلي شو حابب أساعدك فيه.";
    updateContext(senderId, { lastBotMessage: message });
    return res.json({ ok: true, stage: context.stage, message });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ ok: false, error: "Decision engine failed" });
  }
});

export default router;