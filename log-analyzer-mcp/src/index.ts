import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import * as fs from "fs";
import * as path from "path";

// ─── Types ────────────────────────────────────────────────────────────────────
interface LogEntry {
  line: number;
  timestamp?: string;
  level: string;
  message: string;
  raw: string;
}

// ─── Patterns ─────────────────────────────────────────────────────────────────
const ERROR_PATTERNS = [
  /\b(ERROR|FATAL|CRITICAL|SEVERE|EXCEPTION|TRACEBACK|Traceback)\b/i,
  /\bunhandled\b.*\bexception\b/i,
  /\bstacktrace\b/i,
];

const WARN_PATTERNS = [/\b(WARN|WARNING|DEPRECATED)\b/i];

const TIMESTAMP_PATTERNS = [
  /(\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}(\.\d+)?)/,
  /(\d{2}\/\d{2}\/\d{4}\s\d{2}:\d{2}:\d{2})/,
  /(\w{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})/,
];

function parseLogeLine(raw: string, lineNum: number): LogEntry {
  let timestamp: string | undefined;
  for (const pat of TIMESTAMP_PATTERNS) {
    const m = raw.match(pat);
    if (m) { timestamp = m[1]; break; }
  }

  let level = "INFO";
  if (ERROR_PATTERNS.some((p) => p.test(raw))) level = "ERROR";
  else if (WARN_PATTERNS.some((p) => p.test(raw)))  level = "WARN";

  return { line: lineNum, timestamp, level, message: raw.trim(), raw };
}

function readLogFile(filePath: string, maxLines?: number): string[] {
  const content = fs.readFileSync(filePath, "utf8");
  const lines = content.split("\n").filter((l) => l.trim().length > 0);
  return maxLines ? lines.slice(-maxLines) : lines;
}

function todayPrefix(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ─── Server Setup ─────────────────────────────────────────────────────────────
const server = new Server(
  { name: "log-analyzer-mcp", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

// ─── List Tools ───────────────────────────────────────────────────────────────
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "list_log_files",
      description: "แสดงรายชื่อไฟล์ log ในโฟลเดอร์",
      inputSchema: {
        type: "object",
        properties: {
          dir: { type: "string", description: "path โฟลเดอร์ที่มี log files" },
          pattern: { type: "string", description: "pattern ชื่อไฟล์ เช่น *.log (optional)" },
        },
        required: ["dir"],
      },
    },
    {
      name: "read_log",
      description: "อ่านไฟล์ log (รองรับการอ่าน n บรรทัดสุดท้าย)",
      inputSchema: {
        type: "object",
        properties: {
          file: { type: "string", description: "path ไฟล์ log" },
          tail: { type: "number", description: "อ่าน n บรรทัดสุดท้าย (default: 100)" },
        },
        required: ["file"],
      },
    },
    {
      name: "get_errors",
      description: "ดึงเฉพาะ error lines จากไฟล์ log",
      inputSchema: {
        type: "object",
        properties: {
          file: { type: "string", description: "path ไฟล์ log" },
          level: {
            type: "string",
            enum: ["ERROR", "WARN", "ALL"],
            description: "ระดับที่ต้องการ (default: ERROR)",
          },
          limit: { type: "number", description: "จำนวนสูงสุดที่ return (default: 50)" },
        },
        required: ["file"],
      },
    },
    {
      name: "rank_errors",
      description: "จัดอันดับ error messages ที่พบบ่อยสุด",
      inputSchema: {
        type: "object",
        properties: {
          file: { type: "string", description: "path ไฟล์ log" },
          top: { type: "number", description: "แสดงอันดับที่ 1-n (default: 10)" },
        },
        required: ["file"],
      },
    },
    {
      name: "summarize_log",
      description: "สรุป log ทั้งไฟล์: จำนวน error, warn, info และช่วงเวลา",
      inputSchema: {
        type: "object",
        properties: {
          file: { type: "string", description: "path ไฟล์ log" },
          today_only: { type: "boolean", description: "กรองเฉพาะวันนี้ (default: false)" },
        },
        required: ["file"],
      },
    },
    {
      name: "detect_anomaly",
      description: "ตรวจจับ anomaly: error spike, repeated patterns, unusual keywords",
      inputSchema: {
        type: "object",
        properties: {
          file: { type: "string", description: "path ไฟล์ log" },
          window_minutes: { type: "number", description: "ช่วงเวลาที่วิเคราะห์ (นาที, default: 60)" },
          threshold: { type: "number", description: "จำนวน error ที่ถือว่าผิดปกติต่อ window (default: 10)" },
        },
        required: ["file"],
      },
    },
    {
      name: "search_log",
      description: "ค้นหา keyword ใน log file",
      inputSchema: {
        type: "object",
        properties: {
          file: { type: "string", description: "path ไฟล์ log" },
          keyword: { type: "string", description: "คำที่ต้องการค้นหา" },
          case_sensitive: { type: "boolean", description: "case sensitive (default: false)" },
          limit: { type: "number", description: "จำนวนผลลัพธ์สูงสุด (default: 50)" },
        },
        required: ["file", "keyword"],
      },
    },
  ],
}));

// ─── Call Tool ────────────────────────────────────────────────────────────────
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  const a = (args ?? {}) as Record<string, unknown>;

  try {
    switch (name) {

      // ── list_log_files ─────────────────────────────────────────
      case "list_log_files": {
        const dir = a.dir as string;
        const pattern = (a.pattern as string) ?? ".log";
        const files = fs.readdirSync(dir)
          .filter((f) => f.includes(pattern.replace("*", "")))
          .map((f) => {
            const fullPath = path.join(dir, f);
            const stat = fs.statSync(fullPath);
            return {
              name: f,
              path: fullPath,
              size_kb: Math.round(stat.size / 1024),
              modified: stat.mtime.toISOString(),
            };
          })
          .sort((a, b) => new Date(b.modified).getTime() - new Date(a.modified).getTime());
        return { content: [{ type: "text", text: JSON.stringify(files, null, 2) }] };
      }

      // ── read_log ───────────────────────────────────────────────
      case "read_log": {
        const tail = Number(a.tail ?? 100);
        const lines = readLogFile(a.file as string, tail);
        return { content: [{ type: "text", text: lines.join("\n") }] };
      }

      // ── get_errors ─────────────────────────────────────────────
      case "get_errors": {
        const level = (a.level as string) ?? "ERROR";
        const limit = Number(a.limit ?? 50);
        const lines = readLogFile(a.file as string);
        const entries = lines.map((l, i) => parseLogeLine(l, i + 1));
        const filtered = entries.filter((e) => {
          if (level === "ALL") return e.level !== "INFO";
          return e.level === level;
        }).slice(-limit);
        const result = filtered.map((e) =>
          `[Line ${e.line}] ${e.timestamp ? `(${e.timestamp}) ` : ""}${e.message}`
        );
        return {
          content: [{
            type: "text",
            text: result.length > 0
              ? `Found ${result.length} ${level} entries:\n\n${result.join("\n")}`
              : `✅ No ${level} entries found`,
          }],
        };
      }

      // ── rank_errors ────────────────────────────────────────────
      case "rank_errors": {
        const top = Number(a.top ?? 10);
        const lines = readLogFile(a.file as string);
        const errorLines = lines.filter((l) => ERROR_PATTERNS.some((p) => p.test(l)));

        // Normalize messages (strip timestamps, PIDs, line numbers)
        const normalized = errorLines.map((l) =>
          l
            .replace(/\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}(\.\d+)?/g, "")
            .replace(/\b\d{3,}\b/g, "<N>")
            .trim()
        );

        const counts: Record<string, number> = {};
        for (const msg of normalized) {
          const key = msg.slice(0, 120);
          counts[key] = (counts[key] ?? 0) + 1;
        }

        const ranked = Object.entries(counts)
          .sort((a, b) => b[1] - a[1])
          .slice(0, top)
          .map(([msg, count], i) => `#${i + 1} (×${count}): ${msg}`);

        return {
          content: [{
            type: "text",
            text: ranked.length > 0
              ? `Top ${ranked.length} errors:\n\n${ranked.join("\n\n")}`
              : "✅ No errors found",
          }],
        };
      }

      // ── summarize_log ──────────────────────────────────────────
      case "summarize_log": {
        const todayOnly = Boolean(a.today_only);
        let lines = readLogFile(a.file as string);
        if (todayOnly) {
          const prefix = todayPrefix();
          lines = lines.filter((l) => l.includes(prefix));
        }

        const entries = lines.map((l, i) => parseLogeLine(l, i + 1));
        const counts = { ERROR: 0, WARN: 0, INFO: 0 };
        for (const e of entries) {
          if (e.level in counts) counts[e.level as keyof typeof counts]++;
          else counts.INFO++;
        }

        // Find first and last timestamp
        const timestamps = entries
          .map((e) => e.timestamp)
          .filter((t): t is string => !!t);
        const first = timestamps[0] ?? "N/A";
        const last = timestamps[timestamps.length - 1] ?? "N/A";

        const summary = {
          file: path.basename(a.file as string),
          period: todayOnly ? "Today only" : "All time",
          total_lines: lines.length,
          errors: counts.ERROR,
          warnings: counts.WARN,
          info: counts.INFO,
          first_entry: first,
          last_entry: last,
          health: counts.ERROR === 0 ? "✅ HEALTHY" : counts.ERROR < 10 ? "⚠️ MINOR ISSUES" : "🔴 CRITICAL",
        };

        return { content: [{ type: "text", text: JSON.stringify(summary, null, 2) }] };
      }

      // ── detect_anomaly ─────────────────────────────────────────
      case "detect_anomaly": {
        const windowMin = Number(a.window_minutes ?? 60);
        const threshold = Number(a.threshold ?? 10);
        const lines = readLogFile(a.file as string);
        const entries = lines.map((l, i) => parseLogeLine(l, i + 1));
        const errors = entries.filter((e) => e.level === "ERROR");

        const anomalies: string[] = [];

        // Check total error count
        if (errors.length > threshold) {
          anomalies.push(`🔴 High error count: ${errors.length} errors found (threshold: ${threshold})`);
        }

        // Check repeated messages (same message > 5 times)
        const msgCounts: Record<string, number> = {};
        for (const e of errors) {
          const key = e.message.slice(0, 80);
          msgCounts[key] = (msgCounts[key] ?? 0) + 1;
        }
        for (const [msg, cnt] of Object.entries(msgCounts)) {
          if (cnt >= 5) {
            anomalies.push(`⚠️ Repeated error (×${cnt}): ${msg}`);
          }
        }

        // Check for specific critical keywords
        const criticalKeywords = ["out of memory", "disk full", "connection refused", "timeout", "deadlock", "crash"];
        for (const kw of criticalKeywords) {
          const found = lines.filter((l) => l.toLowerCase().includes(kw));
          if (found.length > 0) {
            anomalies.push(`🚨 Critical keyword "${kw}" found ${found.length} time(s)`);
          }
        }

        if (anomalies.length === 0) {
          return { content: [{ type: "text", text: "✅ No anomalies detected" }] };
        }

        return {
          content: [{
            type: "text",
            text: `⚠️ Anomaly Report (${anomalies.length} issues):\n\n${anomalies.join("\n")}`,
          }],
        };
      }

      // ── search_log ─────────────────────────────────────────────
      case "search_log": {
        const keyword = a.keyword as string;
        const caseSensitive = Boolean(a.case_sensitive);
        const limit = Number(a.limit ?? 50);
        const lines = readLogFile(a.file as string);

        const matches = lines
          .map((l, i) => ({ line: i + 1, content: l }))
          .filter(({ content }) =>
            caseSensitive
              ? content.includes(keyword)
              : content.toLowerCase().includes(keyword.toLowerCase())
          )
          .slice(-limit);

        const result = matches.map(({ line, content }) => `[Line ${line}] ${content}`);
        return {
          content: [{
            type: "text",
            text: result.length > 0
              ? `Found ${result.length} matches for "${keyword}":\n\n${result.join("\n")}`
              : `No matches found for "${keyword}"`,
          }],
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { content: [{ type: "text", text: `❌ Error: ${msg}` }], isError: true };
  }
});

// ─── Start ────────────────────────────────────────────────────────────────────
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write("✅ Log Analyzer MCP Server started\n");
}

main().catch((err) => {
  process.stderr.write(`Fatal: ${err}\n`);
  process.exit(1);
});
