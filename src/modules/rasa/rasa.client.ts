import { env } from '../../config/env.js';

export type RasaResponse = {
  intent?: { name: string; confidence?: number };
  responseText?: string;
  entities?: Record<string, unknown>[];
  // Add more fields as your Rasa actions return them
};

export async function sendToRasa(opts: {
  senderId: string;
  message: string;
}): Promise<RasaResponse> {
  const url = `${env.RASA_BASE_URL.replace(/\/$/, '')}/webhooks/rest/webhook`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sender: opts.senderId, message: opts.message })
  });
  if (!res.ok) {
    throw new Error(`Rasa request failed: ${res.status} ${await res.text()}`);
  }
  // Rasa REST webhook returns an array of messages
  const arr = (await res.json()) as Array<{ text?: string; [k: string]: unknown }>;
  const combinedText = arr.map((m) => m.text).filter(Boolean).join('\n');
  return { responseText: combinedText };
}
