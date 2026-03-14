//voice.router.ts
import express from "express";
import { handleSpeechToText, updateVoiceMode, completeVoiceSession, createVoiceSession } from "../voice/voice.controller";

const router = express.Router();

// 🔓 STT مفتوح (عام + خاص)
router.post("/stt", handleSpeechToText);

// 🔓 إنشاء جلسة صوتية جديدة فور فتح الشاشة
router.post("/session", createVoiceSession);

// 🔓 تغيير الصوت مربوط بالـ session مش user
router.patch("/mode", updateVoiceMode);

// 🔓 إنهاء الجلسة وتعيين حالتها COMPLETED
router.patch("/complete", completeVoiceSession);

export default router;
