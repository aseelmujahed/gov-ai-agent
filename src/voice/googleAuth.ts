import { GoogleAuth } from "google-auth-library";

const auth = new GoogleAuth({
  scopes: "https://www.googleapis.com/auth/cloud-platform",
});

// ─── Shared Google OAuth2 token cache ─────────────────────────────────────────
// Tokens expire after 60 min; we cache for 50 min as a safety margin.
// A single cache covers both STT and TTS since they share the same scope.
let cachedToken: string | null = null;
let tokenExpiresAt: number = 0;
const TOKEN_TTL_MS = 50 * 60 * 1000; // 50 minutes

export async function getGoogleAccessToken(): Promise<string> {
  const now = Date.now();
  if (cachedToken && now < tokenExpiresAt) {
    return cachedToken;
  }

  const client = await auth.getClient();
  const tokenResponse = await client.getAccessToken();

  if (!tokenResponse.token) {
    throw new Error("Failed to obtain Google access token");
  }

  cachedToken = tokenResponse.token;
  tokenExpiresAt = now + TOKEN_TTL_MS;
  console.log("[Google Auth] Access token refreshed, valid for 50 minutes");

  return cachedToken;
}

export function invalidateGoogleAccessToken(): void {
  cachedToken = null;
  tokenExpiresAt = 0;
}
