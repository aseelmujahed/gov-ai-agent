import * as sdk from "microsoft-cognitiveservices-speech-sdk";

export async function speechToText(
  audioBuffer: Buffer
): Promise<string> {
  const speechConfig = sdk.SpeechConfig.fromSubscription(
    process.env.AZURE_SPEECH_KEY!,
    process.env.AZURE_SPEECH_REGION!
  );

  speechConfig.speechRecognitionLanguage = "ar-JO";

  const audioConfig = sdk.AudioConfig.fromWavFileInput(audioBuffer);
  const recognizer = new sdk.SpeechRecognizer(speechConfig, audioConfig);

  return new Promise((resolve, reject) => {
    recognizer.recognizeOnceAsync((result) => {
      recognizer.close();

      if (result.reason === sdk.ResultReason.RecognizedSpeech) {
        resolve(result.text);
      } else {
        reject("No speech recognized");
      }
    });
  });
}
