import { GoogleAuth, OAuth2Client } from "google-auth-library";

// Google Chat delivery. Credentials come from env vars only:
//   GOOGLE_CHAT_SERVICE_ACCOUNT  the service account JSON key (raw JSON or base64)
//   GOOGLE_CHAT_AUDIENCE         what Google puts in the request token: the endpoint
//                                URL or the Cloud project number (comma-separated if both)

const SCOPE = "https://www.googleapis.com/auth/chat.bot";

export const chatEnabled = () => !!process.env.GOOGLE_CHAT_SERVICE_ACCOUNT;

function credentials() {
  const raw = process.env.GOOGLE_CHAT_SERVICE_ACCOUNT!.trim();
  return JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
}

let auth: GoogleAuth | null = null;

/** Posts a text message into a space. Returns an error string, or null on success. */
export async function sendChatMessage(space: string, text: string): Promise<string | null> {
  if (!chatEnabled()) return "Google Chat is not configured.";
  try {
    auth ??= new GoogleAuth({ credentials: credentials(), scopes: [SCOPE] });
    const client = await auth.getClient();
    await client.request({ url: `https://chat.googleapis.com/v1/${space}/messages`, method: "POST", data: { text } });
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

const verifier = new OAuth2Client();
const ISSUERS = [/^chat@system\.gserviceaccount\.com$/, /@gcp-sa-gsuiteaddons\.iam\.gserviceaccount\.com$/];

/** True when the request really comes from Google Chat for this app. */
export async function verifyChatRequest(authorization: string | null): Promise<boolean> {
  const audience = (process.env.GOOGLE_CHAT_AUDIENCE ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const token = authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token || audience.length === 0) return false;
  try {
    const ticket = await verifier.verifyIdToken({ idToken: token, audience });
    const email = ticket.getPayload()?.email ?? "";
    return ISSUERS.some((re) => re.test(email));
  } catch {
    return false;
  }
}
