// src/voice/textToSpeech.ts

const REGION = process.env.AZURE_SPEECH_REGION!;
const AZURE_KEY = process.env.AZURE_SPEECH_KEY!;

export async function textToSpeech(text: string): Promise<Buffer> {
const ssml = `
<speak version="1.0" xml:lang="ar-SA">
  <voice name="ar-SA-ZariyahNeural">
    <prosody rate="1.15" pitch="+2%">
      ${text}
    </prosody>
  </voice>
</speak>
`;


  const response = await fetch(
    `https://${REGION}.tts.speech.microsoft.com/cognitiveservices/v1`,
    {
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": AZURE_KEY,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": "audio-16khz-32kbitrate-mono-mp3",
      },
      body: ssml,
    }
  );

   if (!response.ok) {
    const errText = await response.text();

    console.error("❌ [TTS] Azure FAILED");
    console.error("❌ [TTS] Status:", response.status);
    console.error("❌ [TTS] StatusText:", response.statusText);
    console.error("❌ [TTS] Response Headers:", Object.fromEntries(response.headers.entries()));
    console.error("❌ [TTS] Response Body:", errText);

    throw new Error("Azure TTS failed");
  }


  return Buffer.from(await response.arrayBuffer());
}
