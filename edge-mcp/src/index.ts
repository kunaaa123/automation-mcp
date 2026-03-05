import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { execSync, spawn } from "child_process";
import * as fs from "fs";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const puppeteer = require("puppeteer-extra");
// eslint-disable-next-line @typescript-eslint/no-var-requires
const StealthPlugin = require("puppeteer-extra-plugin-stealth");
puppeteer.use(StealthPlugin());

// ─── Config ───────────────────────────────────────────────────────────────────
const EDGE_EXE =
  process.env.EDGE_EXE ||
  (fs.existsSync("C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe")
    ? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
    : "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe");

const USER_DATA_DIR =
  process.env.EDGE_USER_DATA_DIR ||
  "C:\\Users\\Gnis_ha\\AppData\\Local\\Microsoft\\Edge\\User Data";

const DEBUG_PORT = parseInt(process.env.EDGE_DEBUG_PORT || "9222");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ─── ตรวจสอบว่า Edge เปิดอยู่หรือไม่ ─────────────────────────────────────────
async function isEdgeRunning(): Promise<boolean> {
  try {
    const res = await fetch(`http://localhost:${DEBUG_PORT}/json/version`);
    return res.ok;
  } catch {
    return false;
  }
}

// ─── เปิด Edge ด้วยโปรไฟล์จริง + Remote Debugging ──────────────────────────
async function launchEdge(): Promise<void> {
  process.stderr.write("🚀 กำลังเปิด Edge...\n");

  // ปิด Edge ที่รันอยู่ก่อน (ถ้ามี)
  try { execSync("taskkill /IM msedge.exe /F", { stdio: "ignore" }); } catch { /* ไม่เป็นไร */ }
  await sleep(2000);

  // ลบ Singleton locks เพื่อไม่ให้ Edge คิดว่ามี instance อื่นรันอยู่
  for (const lockFile of ["SingletonLock", "SingletonCookie", "SingletonSocket"]) {
    try {
      fs.unlinkSync(`${USER_DATA_DIR}\\${lockFile}`);
      process.stderr.write(`🗑️  ลบ ${lockFile}\n`);
    } catch { /* ไม่มีไฟล์ = ข้ามได้ */ }
  }

  // เปิด Edge พร้อม flags สำคัญ
  spawn(
    EDGE_EXE,
    [
      `--remote-debugging-port=${DEBUG_PORT}`,  // เปิด port ให้ Puppeteer เชื่อมต่อ
      `--user-data-dir=${USER_DATA_DIR}`,        // ใช้โปรไฟล์จริง (cookies, login, session)
      "--profile-directory=Default",             // ใช้ profile Default
      "--no-first-run",                          // ไม่แสดง welcome screen
      "--no-default-browser-check",             // ไม่ถามให้ตั้ง default browser
      "--no-restore-last-session",              // ไม่ restore session เก่า
      "--disable-session-crashed-bubble",       // ไม่แสดง popup "restore session"
      "--hide-crash-restore-bubble",            // ซ่อน crash restore bubble
    ],
    { detached: true, stdio: "ignore" }
  ).unref();

  // รอให้ Edge เปิดและพร้อมรับ connection
  process.stderr.write(`⏳ รอ Edge เปิด (debug port: ${DEBUG_PORT})...\n`);
  await sleep(4000);
}

// ─── เชื่อมต่อ Edge (เปิดใหม่ถ้ายังไม่มี) ───────────────────────────────────
//
// Flow:
//   ตรวจสอบ port DEBUG_PORT
//       │
//       ├─ มีแล้ว  → connect() เลย
//       │
//       └─ ยังไม่มี → ลบ SingletonLock
//                   → spawn Edge (--user-data-dir=โปรไฟล์จริง)
//                   → รอ 4 วินาที
//                   → connect()
//
async function connectEdge(): Promise<any> {
  const running = await isEdgeRunning();

  if (running) {
    process.stderr.write("✅ เชื่อมต่อ Edge ที่เปิดอยู่แล้ว\n");
  } else {
    await launchEdge();
  }

  // ใช้ connect() ไม่ใช่ launch()  →  ได้ session / cookies / login เดิมครบ
  return puppeteer.connect({
    browserURL: `http://localhost:${DEBUG_PORT}`,
    defaultViewport: null,
  });
}

// ─── Server Setup ─────────────────────────────────────────────────────────────
const server = new Server(
  { name: "edge-mcp", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

// ─── List Tools ───────────────────────────────────────────────────────────────
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "launch_edge",
      description:
        "เปิด Microsoft Edge ด้วยโปรไฟล์จริงของผู้ใช้ (มี cookies / login / session ครบ) " +
        "ถ้า Edge เปิดอยู่แล้วจะเชื่อมต่อทันที ไม่เปิดซ้ำ",
      inputSchema: {
        type: "object",
        properties: {
          url: {
            type: "string",
            description: "URL ที่ต้องการเปิดหลังจาก Edge พร้อม (optional)",
          },
        },
      },
    },
    {
      name: "edge_status",
      description: "ตรวจสอบว่า Edge กำลังรันพร้อม Remote Debugging หรือไม่",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "close_edge",
      description: "ปิด Microsoft Edge ทั้งหมด (taskkill)",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "restart_edge",
      description:
        "ปิดแล้วเปิด Edge ใหม่ด้วยโปรไฟล์จริง (ใช้เมื่อ Edge ค้างหรือมีปัญหา)",
      inputSchema: {
        type: "object",
        properties: {
          url: { type: "string", description: "URL ที่ต้องการเปิดหลัง restart (optional)" },
        },
      },
    },
    {
      name: "navigate_to",
      description:
        "เปิด URL ใดก็ได้ใน Microsoft Edge tab ใหม่ เช่น YouTube, Spotify, เว็บไซต์ต่างๆ " +
        "ถ้า Edge ยังไม่ได้เปิดจะเปิดให้อัตโนมัติ",
      inputSchema: {
        type: "object",
        properties: {
          url: { type: "string", description: "URL ที่ต้องการเปิด เช่น https://youtube.com" },
        },
        required: ["url"],
      },
    },
    {
      name: "search_youtube",
      description:
        "ค้นหาและเปิดเพลง/คลิปใน YouTube โดยตรง ใช้สำหรับคำสั่ง 'เปิดเพลง', 'เปิดคลิป', 'เปิดเพลง <ชื่อ>' " +
        "จะเปิด YouTube search แล้วกดเล่นวิดีโอแรกให้อัตโนมัติ",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "ชื่อเพลง/ศิลปิน/คลิปที่ต้องการค้นหา เช่น 'รักแรก' หรือ 'BTS Dynamite'" },
        },
        required: ["query"],
      },
    },
  ],
}));

// ─── Call Tool ────────────────────────────────────────────────────────────────
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      // ── launch_edge ─────────────────────────────────────────────────────────
      case "launch_edge": {
        const { url } = (args ?? {}) as { url?: string };
        const browser = await connectEdge();

        let result = `✅ Edge พร้อมใช้งาน (debug port: ${DEBUG_PORT})\n`;
        result += `📂 User Profile: ${USER_DATA_DIR}\\Default\n`;
        result += `🔗 Remote Debugging: http://localhost:${DEBUG_PORT}`;

        if (url) {
          const page = await browser.newPage();
          await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
          const title = await page.title();
          result += `\n\n🌐 เปิด URL: ${url}\n📄 Title: ${title}`;
        }

        await browser.disconnect();
        return { content: [{ type: "text", text: result }] };
      }

      // ── edge_status ─────────────────────────────────────────────────────────
      case "edge_status": {
        const running = await isEdgeRunning();

        if (running) {
          const res = await fetch(`http://localhost:${DEBUG_PORT}/json/version`);
          const info = await res.json() as Record<string, string>;
          const result =
            `✅ Edge กำลังรันอยู่\n` +
            `🌐 Browser: ${info["Browser"] ?? "unknown"}\n` +
            `🔌 Debug Port: ${DEBUG_PORT}\n` +
            `🔗 WebSocket: ${info["webSocketDebuggerUrl"] ?? "-"}`;
          return { content: [{ type: "text", text: result }] };
        } else {
          return {
            content: [{
              type: "text",
              text: `❌ Edge ไม่ได้รันพร้อม Remote Debugging\n` +
                    `💡 ใช้ tool "launch_edge" เพื่อเปิด Edge`,
            }],
          };
        }
      }

      // ── close_edge ──────────────────────────────────────────────────────────
      case "close_edge": {
        try {
          execSync("taskkill /IM msedge.exe /F", { stdio: "pipe" });
          return { content: [{ type: "text", text: "✅ ปิด Edge เรียบร้อยแล้ว" }] };
        } catch {
          return { content: [{ type: "text", text: "⚠️ ไม่พบ Edge ที่รันอยู่" }] };
        }
      }

      // ── restart_edge ────────────────────────────────────────────────────────
      case "restart_edge": {
        const { url } = (args ?? {}) as { url?: string };

        // ปิดก่อน
        try { execSync("taskkill /IM msedge.exe /F", { stdio: "ignore" }); } catch { /* ไม่เป็นไร */ }
        await sleep(2000);

        // เปิดใหม่
        await launchEdge();
        const browser = await connectEdge();

        let result = `🔄 Restart Edge สำเร็จ\n✅ Edge พร้อมใช้งาน (debug port: ${DEBUG_PORT})`;

        if (url) {
          const page = await browser.newPage();
          await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
          const title = await page.title();
          result += `\n\n🌐 เปิด URL: ${url}\n📄 Title: ${title}`;
        }

        await browser.disconnect();
        return { content: [{ type: "text", text: result }] };
      }

      // ── navigate_to ─────────────────────────────────────────────────────────
      case "navigate_to": {
        const { url } = (args ?? {}) as { url: string };
        if (!url) throw new Error("url is required");

        const browser = await connectEdge();
        const page = await browser.newPage();
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
        const title = await page.title();
        await browser.disconnect();

        return {
          content: [{
            type: "text",
            text: `✅ เปิด URL สำเร็จ\n🌐 URL: ${url}\n📄 Title: ${title}`,
          }],
        };
      }

      // ── search_youtube ───────────────────────────────────────────────────────
      case "search_youtube": {
        const { query } = (args ?? {}) as { query: string };
        if (!query) throw new Error("query is required");

        const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
        const browser = await connectEdge();
        const page = await browser.newPage();

        // เปิด YouTube search
        await page.goto(searchUrl, { waitUntil: "networkidle2", timeout: 30000 });
        await sleep(2000);

        // กดวิดีโอแรกที่ขึ้น
        const clicked: string | null = await page.evaluate(() => {
          const links = Array.from(document.querySelectorAll("a#video-title"));
          const first = links.find((l) => (l as HTMLAnchorElement).href?.includes("/watch")) as HTMLAnchorElement | undefined;
          if (first) { first.click(); return first.textContent?.trim() || "?"; }
          return null;
        });

        let result = `🎵 ค้นหา YouTube: "${query}"\n`;
        if (clicked) {
          result += `▶️ เปิดวิดีโอ: ${clicked}`;
        } else {
          result += `⚠️ กดวิดีโออัตโนมัติไม่ได้ แต่เปิด search ให้แล้ว: ${searchUrl}`;
        }

        await browser.disconnect();
        return { content: [{ type: "text", text: result }] };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      content: [{ type: "text", text: `❌ Error: ${message}` }],
      isError: true,
    };
  }
});

// ─── Start ────────────────────────────────────────────────────────────────────
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write("✅ Edge MCP Server started\n");
}

main().catch((err) => {
  process.stderr.write(`Fatal: ${err}\n`);
  process.exit(1);
});
