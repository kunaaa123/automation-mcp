import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.join(__dirname, "../.env") });
import express, { Request, Response } from "express";
import axios from "axios";
import { decryptLark, replyMessage, getTenantAccessToken, LarkEvent } from "./lark";
import { mcpManager } from "./mcp-client";
import { processWithAI } from "./ai";

const BASE_URL = "https://open.larksuite.com/open-apis";

const app = express();
app.use(express.json());

const PORT = parseInt(process.env.PORT || "3000");

// กัน message ซ้ำ (Lark ส่ง webhook ซ้ำได้)
const processedIds = new Set<string>();

// ─── Health check ─────────────────────────────────────────────────────────────

app.get("/", (_req, res) => {
  res.json({ status: "ok", tools: mcpManager.getTools().length });
});

// ─── Lark Webhook ─────────────────────────────────────────────────────────────

app.post("/webhook", async (req: Request, res: Response) => {
  console.log("[Webhook] Incoming:", JSON.stringify(req.body).substring(0, 200));
  try {
    let body: LarkEvent = req.body;

    // Decrypt if encrypted
    if (body.encrypt) {
      try {
        const decrypted = decryptLark(body.encrypt);
        body = JSON.parse(decrypted);
        console.log("[Webhook] Decrypted body:", JSON.stringify(body).substring(0, 400));
      } catch (decErr: any) {
        console.error("[Webhook] Decrypt failed:", decErr.message);
        return res.json({ code: 0 });
      }
    }

    // ── 1. URL verification challenge ──────────────────────────────────────
    if (body.type === "url_verification") {
      console.log("[Lark] URL verification challenge");
      return res.json({ challenge: body.challenge });
    }

    // ── 2. Verify token ────────────────────────────────────────────────────
    const token = body.header?.token || body.token;
    if (token && token !== process.env.LARK_VERIFICATION_TOKEN) {
      console.warn("[Lark] Invalid verification token");
      return res.status(403).json({ error: "Invalid token" });
    }

    // ── 3. Acknowledge immediately (Lark requires < 3s response) ──────────
    res.json({ code: 0 });

    // ── 4. Process message event async ────────────────────────────────────
    const event = body.event;
    if (!event?.message) return;

    const { message } = event;
    const messageId = message.message_id;

    // Skip already processed
    if (processedIds.has(messageId)) return;
    processedIds.add(messageId);
    // Keep set small
    if (processedIds.size > 1000) {
      const first = processedIds.values().next().value;
      if (first) processedIds.delete(first);
    }

    // Only handle text messages
    if (message.message_type !== "text") {
      await replyMessage(messageId, "ขอโทษครับ รองรับแค่ข้อความ text เท่านั้น");
      return;
    }

    // Parse content
    let userText = "";
    try {
      const content = JSON.parse(message.content);
      userText = content.text?.trim() || "";
    } catch {
      userText = message.content;
    }

    // Remove @bot mention if in group
    userText = userText.replace(/@[^\s]+/g, "").trim();

    if (!userText) {
      await replyMessage(messageId, "กรุณาพิมพ์คำสั่งครับ เช่น 'RAM เหลือเท่าไหร่' หรือ 'เช็ค CPU'");
      return;
    }

    console.log(`[Chat] User: ${userText}`);

    // ── 5. Process with AI + MCP tools ─────────────────────────────────────
    let answer: string;
    try {
      answer = await processWithAI(userText);
    } catch (aiErr: any) {
      console.error("[AI] Error:", aiErr.message);
      answer = `❌ เกิดข้อผิดพลาด: ${aiErr.message}`;
    }
    console.log(`[Chat] Answer: ${answer.substring(0, 100)}`);

    await replyMessage(messageId, answer).catch((e) => {
      console.error("[Reply] Failed to send answer:", e.message);
    });

  } catch (err: any) {
    console.error("[Webhook] Error:", err?.response?.data || err.message);
  }
});

// ─── Start ────────────────────────────────────────────────────────────────────

async function main() {
  console.log("[Gateway] Starting Lark Gateway...");

  // Init all MCP servers
  await mcpManager.init();

  app.listen(PORT, () => {
    console.log(`\n✅ Lark Gateway running on http://localhost:${PORT}`);
    console.log(`📌 Webhook URL: http://localhost:${PORT}/webhook`);
    console.log(`💡 Use ngrok to expose: ngrok http ${PORT}`);
    console.log(`🔧 Tools loaded: ${mcpManager.getTools().length}\n`);
  });

  // Start polling for messages every 3 seconds
  startPolling();

  process.on("SIGINT", () => {
    console.log("\n[Gateway] Shutting down...");
    mcpManager.shutdown();
    process.exit(0);
  });
}

// ─── Polling fallback ─────────────────────────────────────────────────────────

let lastMessageTime = Date.now();

async function startPolling() {
  console.log("[Poll] Starting message polling every 5s...");
  setInterval(async () => {
    try {
      const token = await getTenantAccessToken();
      const chatsRes = await axios.get(`${BASE_URL}/im/v1/chats?page_size=50`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const chats: any[] = chatsRes.data?.data?.items || [];

      for (const chat of chats) {
        // Get latest messages from each chat (works for both group and p2p after scope added)
        const msgRes = await axios.get(
          `${BASE_URL}/im/v1/messages?container_id_type=chat&container_id=${chat.chat_id}&page_size=10&sort_type=ByCreateTimeDesc`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        const messages: any[] = msgRes.data?.data?.items || [];
        if (msgRes.data?.code !== 0) {
          console.error(`[Poll] Read msg error chat=${chat.chat_id}: ${JSON.stringify(msgRes.data)}`);
          continue;
        }

        for (const msg of messages) {
          const msgTime = parseInt(msg.create_time);
          if (msgTime <= lastMessageTime) continue;
          if (msg.sender?.sender_type === "app") continue; // skip bot's own messages

          let text = "";
          try { text = JSON.parse(msg.body?.content || "{}").text?.trim() || ""; } catch {}
          if (!text) continue;

          if (processedIds.has(msg.message_id)) continue;
          processedIds.add(msg.message_id);
          lastMessageTime = Math.max(lastMessageTime, msgTime);

          console.log(`[Poll] Message from chat ${chat.chat_id}: ${text}`);

          // Process async
          (async () => {
            let answer = "";
            try { answer = await processWithAI(text); }
            catch (e: any) { answer = `❌ Error: ${e.message}`; }
            await replyMessage(msg.message_id, answer).catch((e) => console.error("[Poll] Reply error:", e?.response?.data || e.message));
          })();
        }
      }
    } catch (e: any) {
      const errData = e?.response?.data;
      const errMsg = errData ? JSON.stringify(errData) : e.message;
      console.error("[Poll] Error:", errMsg);
    }
  }, 5000);
}

main().catch(console.error);
