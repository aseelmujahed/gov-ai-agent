//voice.router.ts
import express from "express";
import { handleSpeechToText } from "../voice/voice.controller";

const router = express.Router();

router.post("/stt", handleSpeechToText);

export default router;
