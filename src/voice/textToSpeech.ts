import { GoogleAuth } from "google-auth-library";

const GOOGLE_TTS_URL =
  "https://texttospeech.googleapis.com/v1beta1/text:synthesize";

const auth = new GoogleAuth({
  scopes: "https://www.googleapis.com/auth/cloud-platform"
});

export async function textToSpeech(text: string): Promise<Buffer> {

  const client = await auth.getClient();
  const accessToken = await client.getAccessToken();

  const requestBody = {
    audioConfig: {
      audioEncoding: "MP3",
      pitch: 0,
      speakingRate: 1
    },
    input: {
      prompt: "Read aloud in a warm, welcoming tone.",
      text
    },
    voice: {
      languageCode: "ar-001",
      modelName: "gemini-2.5-flash-tts",
      name: "Enceladus"
    }
  };

  const response = await fetch(GOOGLE_TTS_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken.token}`,
      "x-goog-user-project": "project-5ff98d90-7eb2-4e1d-bdf"
    },
    body: JSON.stringify(requestBody)
  });

  if (!response.ok) {
    const errText = await response.text();

    console.error("[TTS] Gemini TTS FAILED");
    console.error("[TTS] Status:", response.status);
    console.error("[TTS] Response Body:", errText);

    throw new Error("Gemini TTS failed");
  }

  const data = await response.json();

  return Buffer.from(data.audioContent, "base64");
}