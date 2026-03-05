import crypto from "crypto";
import axios from "axios";

const BASE_URL = "https://open.larksuite.com/open-apis";

// ─── Decryption ───────────────────────────────────────────────────────────────

export function decryptLark(encrypted: string): string {
  const encryptKey = process.env.LARK_ENCRYPT_KEY!;
  const key = crypto.createHash("sha256").update(encryptKey).digest();
  const data = Buffer.from(encrypted, "base64");
  const iv = data.slice(0, 16);
  const content = data.slice(16);
  const decipher = crypto.createDecipheriv("aes-256-cbc", key, iv);
  let decrypted = decipher.update(content);
  decrypted = Buffer.concat([decrypted, decipher.final()]);
  return decrypted.toString("utf8");
}

// ─── Token Cache ──────────────────────────────────────────────────────────────

let _token = "";
let _tokenExpiry = 0;

export async function getTenantAccessToken(): Promise<string> {
  if (_token && Date.now() < _tokenExpiry) return _token;

  const res = await axios.post(`${BASE_URL}/auth/v3/tenant_access_token/internal`, {
    app_id: process.env.LARK_APP_ID,
    app_secret: process.env.LARK_APP_SECRET,
  });

  _token = res.data.tenant_access_token;
  _tokenExpiry = Date.now() + (res.data.expire - 60) * 1000;
  return _token;
}

// ─── Send Message ─────────────────────────────────────────────────────────────

export async function sendMessage(chatId: string, text: string): Promise<void> {
  const token = await getTenantAccessToken();
  await axios.post(
    `${BASE_URL}/im/v1/messages?receive_id_type=chat_id`,
    {
      receive_id: chatId,
      msg_type: "text",
      content: JSON.stringify({ text }),
    },
    { headers: { Authorization: `Bearer ${token}` } }
  );
}

// ─── Reply to message ─────────────────────────────────────────────────────────

function buildCard(text: string): string {
  // Auto-detect header color by content
  let template = "blue";
  if (/❌|error|ผิดพลาด|ล้มเหลว/i.test(text)) template = "red";
  else if (/⚠️|warning|ระวัง/i.test(text)) template = "yellow";
  else if (/✅|สำเร็จ|เรียบร้อย/i.test(text)) template = "green";
  else if (/💰|ทอง|gold/i.test(text)) template = "yellow";
  else if (/🔧|💻|🖥|ข่าว|news/i.test(text)) template = "blue";

  const card = {
    schema: "2.0",
    header: {
      title: { tag: "plain_text", content: "🤖 Jarvis" },
      template,
    },
    body: {
      elements: [
        { tag: "markdown", content: text },
        { tag: "hr" },
        {
          tag: "note",
          elements: [
            {
              tag: "plain_text",
              content: `⏱ ${new Date().toLocaleString("th-TH", { timeZone: "Asia/Bangkok" })}`,
            },
          ],
        },
      ],
    },
  };
  return JSON.stringify(card);
}

export async function replyMessage(messageId: string, text: string): Promise<void> {
  const token = await getTenantAccessToken();
  try {
    await axios.post(
      `${BASE_URL}/im/v1/messages/${messageId}/reply`,
      {
        msg_type: "interactive",
        content: buildCard(text),
      },
      { headers: { Authorization: `Bearer ${token}` } }
    );
  } catch (err: any) {
    // Fallback to plain text if card fails
    try {
      await axios.post(
        `${BASE_URL}/im/v1/messages/${messageId}/reply`,
        { msg_type: "text", content: JSON.stringify({ text }) },
        { headers: { Authorization: `Bearer ${token}` } }
      );
    } catch (e2: any) {
      const data = e2?.response?.data;
      console.error("[Lark] replyMessage error:", JSON.stringify(data || e2.message));
      throw e2;
    }
  }
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface LarkEvent {
  encrypt?: string;
  schema?: string;
  header?: { event_type: string; token?: string };
  event?: {
    message?: {
      chat_id: string;
      message_id: string;
      content: string;     // JSON string: {"text":"..."}
      chat_type: string;   // "p2p" | "group"
      message_type: string;
    };
    sender?: { sender_id?: { user_id?: string } };
  };
  // URL verification
  challenge?: string;
  token?: string;
  type?: string;
}
