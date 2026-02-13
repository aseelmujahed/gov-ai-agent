//voice.router.ts
import express from "express";
import { handleSpeechToText, updateVoiceMode } from "../voice/voice.controller";

const router = express.Router();

// 🔓 STT مفتوح (عام + خاص)
router.post("/stt", handleSpeechToText);

// 🔓 تغيير الصوت مربوط بالـ session مش user
router.patch("/mode", updateVoiceMode);

export default router;
