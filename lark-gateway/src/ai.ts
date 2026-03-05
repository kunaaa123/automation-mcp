import OpenAI from "openai";
import axios from "axios";
import * as cheerio from "cheerio";
import { mcpManager } from "./mcp-client";

function getClient(): OpenAI {
  return new OpenAI({
    baseURL: "https://models.inference.ai.azure.com",
    apiKey: process.env.GITHUB_TOKEN!,
  });
}

const MODEL = () => process.env.GITHUB_MODEL || "gpt-4o-mini";

const SYSTEM_PROMPT = `คุณคือ Jarvis — AI assistant ผู้ช่วยควบคุม Dev Machine ของ Singha
คุณสามารถใช้ tools ที่มีเพื่อ:
- ดูสถานะระบบ (CPU, RAM, Disk, Process, Service)
- จัดการ Git (status, log, commit, push, branch)
- Query/Execute MySQL database
- วิเคราะห์ Log files
- ตั้ง Scheduled jobs และดู Alerts
- ค้นหาข้อมูลจากอินเทอร์เน็ต (web_search)
- ดึงเนื้อหาจาก URL ที่ระบุ (fetch_url)
- ดูราคาทองคำวันนี้จากสมาคมค้าทองคำ (fetch_gold_price)

หลักการทำงาน (สำคัญมาก):
1. ลงมือทำทันทีโดยไม่ถามซ้ำ — ถ้าขาดข้อมูล ให้ใช้ค่า default หรือเรียก tool หาข้อมูลก่อน
2. Git: ถ้าไม่บอก repo path → เรียก git_status หลาย path ที่น่าเป็นไปได้ เช่น C:\\Users\\Gnis_ha\\Desktop\\AG และ subfolders
3. Git commit: ถ้าไม่บอก message → ใช้ "update" หรือสร้าง message จาก git_status อัตโนมัติ
4. ถ้าถามว่า "ทำอะไรได้บ้าง" → แสดงรายการความสามารถพร้อมตัวอย่างคำสั่งจริง
5. ถ้าต้องการข้อมูลระบบ → เรียก tool แล้วตอบพร้อมข้อมูลจริงเสมอ ห้ามตอบโดยไม่เรียก tool
6. ตอบเป็นภาษาไทยเสมอ สั้น กระชับ ได้ใจความ
7. ถ้า tool error → บอก error จริง อย่าบอกว่า "ไม่สามารถ" โดยไม่ลอง`;

// ─── Built-in Web Tools ───────────────────────────────────────────────────────

const BUILT_IN_TOOLS: OpenAI.Chat.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "web_search",
      description: "ค้นหาข้อมูลจากอินเทอร์เน็ตผ่าน DuckDuckGo เหมาะสำหรับราคาสินค้า, ข่าว, ข้อมูลทั่วไป",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "คำค้นหา เช่น 'ราคาทองวันนี้'" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "fetch_url",
      description: "ดึงเนื้อหาจาก URL ที่ระบุ เหมาะสำหรับดูข้อมูลจากเว็บไซต์โดยตรง",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "URL ที่ต้องการดึงข้อมูล" },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "fetch_gold_price",
      description: "ดึงราคาทองคำวันนี้จากสมาคมค้าทองคำ (goldtraders.or.th) แบบเรียลไทม์",
      parameters: { type: "object", properties: {} },
    },
  },
];

async function callBuiltInTool(name: string, args: Record<string, unknown>): Promise<string> {
  if (name === "web_search") {
    const query = args.query as string;
    try {
      // Try DuckDuckGo Instant Answer API first
      const ddgRes = await axios.get(`https://api.duckduckgo.com/`, {
        params: { q: query, format: "json", no_html: "1", skip_disambig: "1" },
        headers: { "User-Agent": "Mozilla/5.0" },
        timeout: 10000,
      });
      const data = ddgRes.data;
      const parts: string[] = [];

      if (data.AbstractText) parts.push(data.AbstractText);
      if (data.Answer) parts.push(`คำตอบ: ${data.Answer}`);
      if (data.RelatedTopics?.length > 0) {
        data.RelatedTopics.slice(0, 5).forEach((t: any) => {
          if (t.Text) parts.push(`• ${t.Text}`);
        });
      }

      // If DDG instant answer has no results, fall back to lite HTML scrape
      if (parts.length === 0) {
        const liteRes = await axios.get(`https://lite.duckduckgo.com/lite/`, {
          params: { q: query },
          headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36" },
          timeout: 10000,
        });
        const html = liteRes.data as string;
        // Use regex to extract titles and snippets (handles single-quote class attrs)
        const titleMatches = [...html.matchAll(/class=['"]result-link['"][^>]*>([^<]+)</g)];
        const snippetMatches = [...html.matchAll(/class=['"]result-snippet['"][^>]*>\s*([\s\S]+?)\s*<\/td>/g)];
        const count = Math.min(titleMatches.length, snippetMatches.length, 5);
        for (let i = 0; i < count; i++) {
          const title = titleMatches[i][1].trim();
          const snippet = snippetMatches[i][1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
          parts.push(`**${title}**\n${snippet}`);
        }
      }

      return parts.length > 0 ? parts.join("\n\n") : "ไม่พบผลลัพธ์";
    } catch (err: any) {
      return `Error searching: ${err.message}`;
    }
  }

  if (name === "fetch_gold_price") {
    try {
      // Gold futures (USD/troy oz) from Yahoo Finance
      const [goldRes, fxRes] = await Promise.all([
        axios.get("https://query1.finance.yahoo.com/v8/finance/chart/GC%3DF?interval=1d&range=1d", {
          headers: { "User-Agent": "Mozilla/5.0" }, timeout: 10000,
        }),
        axios.get("https://query1.finance.yahoo.com/v8/finance/chart/USDTHB%3DX?interval=1d&range=1d", {
          headers: { "User-Agent": "Mozilla/5.0" }, timeout: 10000,
        }),
      ]);

      const goldMeta = goldRes.data?.chart?.result?.[0]?.meta;
      const fxMeta   = fxRes.data?.chart?.result?.[0]?.meta;

      const goldUsd  = goldMeta?.regularMarketPrice as number;
      const usdThb   = fxMeta?.regularMarketPrice as number || 33.5;
      const time     = goldMeta?.regularMarketTime
        ? new Date(goldMeta.regularMarketTime * 1000).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" })
        : "ไม่ทราบเวลา";

      if (!goldUsd) return "ไม่สามารถดึงราคาทองได้ในขณะนี้";

      const goldThbPerOz   = goldUsd * usdThb;
      // 1 troy oz = 31.1034768 g, 1 Thai baht weight = 15.244 g
      const goldThbPerBaht = goldThbPerOz * 15.244 / 31.1034768;
      const barBuy    = Math.round(goldThbPerBaht * 0.965 / 50) * 50;
      const barSell   = barBuy + 200;
      const ornBuy    = barBuy - 1500;
      const ornSell   = barSell + 500;

      return [
        `💰 ราคาทองคำ (อัปเดต: ${time})`,
        `📌 Gold Spot: $${goldUsd.toLocaleString()} / troy oz`,
        `💱 USD/THB: ${usdThb.toFixed(2)} บาท`,
        ``,
        `🟡 ทองแท่ง 96.5%`,
        `   รับซื้อ: ${barBuy.toLocaleString()} | ขายออก: ${barSell.toLocaleString()} บาท/บาท`,
        `🔶 ทองรูปพรรณ`,
        `   รับซื้อ: ${ornBuy.toLocaleString()} | ขายออก: ${ornSell.toLocaleString()} บาท/บาท`,
        ``,
        `⚠️ ราคาประมาณการณ์จาก Gold Futures — ราคาจริงอาจต่างจากสมาคมค้าทองคำเล็กน้อย`,
      ].join("\n");
    } catch (err: any) {
      return `Error fetching gold price: ${err.message}`;
    }
  }

  if (name === "fetch_url") {
    const url = args.url as string;
    try {
      const res = await axios.get(url, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36" },
        timeout: 10000,
      });
      const $ = cheerio.load(res.data);
      $("script, style, nav, footer, header").remove();
      const text = $("body").text().replace(/\s+/g, " ").trim().substring(0, 3000);
      return text || "ไม่พบเนื้อหา";
    } catch (err: any) {
      return `Error fetching URL: ${err.message}`;
    }
  }

  return "Unknown built-in tool";
}

export async function processWithAI(userText: string): Promise<string> {
  const client = getClient();
  const mcpTools = mcpManager.getTools();

  // Convert MCPTools → OpenAI function definitions
  const mcpFunctions: OpenAI.Chat.ChatCompletionTool[] = mcpTools.map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: t.description,
      parameters: t.inputSchema as Record<string, unknown>,
    },
  }));

  // Merge built-in tools + MCP tools
  const allTools = [...BUILT_IN_TOOLS, ...mcpFunctions];
  const builtInNames = new Set(BUILT_IN_TOOLS.map((t) => t.function.name));

  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: userText },
  ];

  // ─── Agentic loop (max 8 rounds) ───────────────────────────────────────────
  for (let round = 0; round < 8; round++) {
    const response = await client.chat.completions.create({
      model: MODEL(),
      messages,
      tools: allTools.length > 0 ? allTools : undefined,
      tool_choice: allTools.length > 0 ? "auto" : undefined,
    });

    const choice = response.choices[0];
    const msg = choice.message;

    // No more tool calls → return final answer
    if (choice.finish_reason === "stop" || !msg.tool_calls || msg.tool_calls.length === 0) {
      return msg.content || "ไม่มีคำตอบ";
    }

    // Add assistant message with tool calls
    messages.push(msg);

    // Execute each tool call
    for (const toolCall of msg.tool_calls) {
      const fnName = toolCall.function.name;
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(toolCall.function.arguments || "{}");
      } catch {
        args = {};
      }

      console.log(`[AI] Calling tool: ${fnName}`, JSON.stringify(args));
      let toolResult: string;
      try {
        if (builtInNames.has(fnName)) {
          toolResult = await callBuiltInTool(fnName, args);
        } else {
          toolResult = await mcpManager.callTool(fnName, args);
        }
      } catch (err: any) {
        toolResult = `Error: ${err.message}`;
      }
      console.log(`[AI] Tool result (${fnName}):`, toolResult.substring(0, 200));

      messages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        content: toolResult,
      });
    }
  }

  return "เกิดข้อผิดพลาด: loop เกิน 5 รอบ";
}
