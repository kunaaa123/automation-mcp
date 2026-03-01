import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import schedule from "node-schedule";
import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

// ─── Types ────────────────────────────────────────────────────────────────────
interface ScheduledJob {
  id: string;
  name: string;
  cron: string;
  action: string;
  params: Record<string, unknown>;
  created: string;
  lastRun?: string;
  lastResult?: string;
}

interface Alert {
  id: string;
  timestamp: string;
  type: string;
  message: string;
  severity: "INFO" | "WARN" | "CRITICAL";
}

// ─── State ────────────────────────────────────────────────────────────────────
const jobs = new Map<string, { job: schedule.Job; meta: ScheduledJob }>();
const alerts: Alert[] = [];
const BACKUP_DIR = process.env.BACKUP_DIR || "C:\\Backups\\mysql";

function addAlert(type: string, message: string, severity: Alert["severity"]) {
  alerts.push({
    id: `alert-${Date.now()}`,
    timestamp: new Date().toISOString(),
    type,
    message,
    severity,
  });
  // Keep last 200 alerts
  if (alerts.length > 200) alerts.splice(0, alerts.length - 200);
  process.stderr.write(`[ALERT][${severity}] ${type}: ${message}\n`);
}

// ─── PowerShell Helper ────────────────────────────────────────────────────────
function ps(cmd: string): string {
  try {
    return execSync(
      `powershell -NoProfile -NonInteractive -Command "${cmd.replace(/"/g, '\\"')}"`,
      { encoding: "utf8", timeout: 15000 }
    ).trim();
  } catch (e: unknown) {
    const err = e as { stdout?: string; stderr?: string; message?: string };
    return err.stdout?.trim() || err.stderr?.trim() || err.message || "Error";
  }
}

// ─── Health Check Logic ────────────────────────────────────────────────────────
async function runHealthCheck(
  ramThreshold = 90,
  cpuThreshold = 95,
  diskThreshold = 90,
  services: string[] = []
): Promise<Record<string, unknown>> {
  // CPU
  const cpuLoad = parseInt(ps(`(Get-WmiObject -Class Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average`));
  if (cpuLoad >= cpuThreshold) {
    addAlert("CPU", `CPU usage is ${cpuLoad}% (threshold: ${cpuThreshold}%)`, "CRITICAL");
  }

  // RAM
  const ramRaw = ps(`
    $os = Get-WmiObject -Class Win32_OperatingSystem;
    $total = $os.TotalVisibleMemorySize;
    $free  = $os.FreePhysicalMemory;
    [math]::Round((($total - $free) / $total) * 100, 1)
  `);
  const ramPct = parseFloat(ramRaw);
  if (ramPct >= ramThreshold) {
    addAlert("RAM", `RAM usage is ${ramPct}% (threshold: ${ramThreshold}%)`, ramPct >= 95 ? "CRITICAL" : "WARN");
  }

  // Disk (C:)
  const diskRaw = ps(`
    $d = Get-WmiObject -Class Win32_LogicalDisk -Filter "DeviceID='C:'";
    [math]::Round((($d.Size - $d.FreeSpace) / $d.Size) * 100, 1)
  `);
  const diskPct = parseFloat(diskRaw);
  if (diskPct >= diskThreshold) {
    addAlert("DISK", `Disk C: is ${diskPct}% full (threshold: ${diskThreshold}%)`, diskPct >= 95 ? "CRITICAL" : "WARN");
  }

  // Services
  const serviceResults: Record<string, string> = {};
  for (const svc of services) {
    const status = ps(`(Get-Service -Name '${svc}' -ErrorAction SilentlyContinue).Status`);
    serviceResults[svc] = status || "NotFound";
    if (status !== "Running") {
      addAlert("SERVICE", `Service "${svc}" is ${status || "not found"}`, "CRITICAL");
    }
  }

  return {
    timestamp: new Date().toISOString(),
    cpu_pct: cpuLoad,
    ram_pct: ramPct,
    disk_c_pct: diskPct,
    services: serviceResults,
    status: alerts.filter((a) => a.severity === "CRITICAL" && Date.now() - new Date(a.timestamp).getTime() < 60000).length > 0
      ? "🔴 CRITICAL"
      : alerts.filter((a) => a.severity === "WARN" && Date.now() - new Date(a.timestamp).getTime() < 60000).length > 0
      ? "⚠️ WARNING"
      : "✅ HEALTHY",
  };
}

// ─── Server Setup ─────────────────────────────────────────────────────────────
const server = new Server(
  { name: "automation-mcp", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

// ─── List Tools ───────────────────────────────────────────────────────────────
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "health_check",
      description: "ตรวจสอบสุขภาพระบบ: CPU, RAM, Disk, Services",
      inputSchema: {
        type: "object",
        properties: {
          ram_threshold: { type: "number", description: "RAM % ที่ถือว่าวิกฤต (default: 90)" },
          cpu_threshold: { type: "number", description: "CPU % ที่ถือว่าวิกฤต (default: 95)" },
          disk_threshold: { type: "number", description: "Disk % ที่ถือว่าวิกฤต (default: 90)" },
          services: {
            type: "array",
            items: { type: "string" },
            description: "รายชื่อ Windows services ที่ต้องการตรวจสอบ",
          },
        },
      },
    },
    {
      name: "add_schedule",
      description: "เพิ่ม scheduled task (cron expression)",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "ID ของ job (unique)" },
          name: { type: "string", description: "ชื่อ job" },
          cron: { type: "string", description: "Cron expression เช่น '*/5 * * * *' (ทุก 5 นาที)" },
          action: {
            type: "string",
            enum: ["health_check", "backup_db", "restart_service", "run_command"],
            description: "action ที่ต้องการให้ทำ",
          },
          params: {
            type: "object",
            description: "parameters สำหรับ action เช่น { services: ['MySQL80'], ram_threshold: 85 }",
          },
        },
        required: ["id", "name", "cron", "action"],
      },
    },
    {
      name: "list_schedules",
      description: "แสดง scheduled tasks ทั้งหมด",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "remove_schedule",
      description: "ลบ scheduled task",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "ID ของ job ที่ต้องการลบ" },
        },
        required: ["id"],
      },
    },
    {
      name: "backup_database",
      description: "สั่ง backup MySQL database ทันที",
      inputSchema: {
        type: "object",
        properties: {
          database: { type: "string", description: "ชื่อ database (ถ้าไม่ระบุจะ backup ทั้งหมด)" },
          output_dir: { type: "string", description: "โฟลเดอร์บันทึกไฟล์ backup (default: C:\\Backups\\mysql)" },
          host: { type: "string", description: "MySQL host (default: 127.0.0.1)" },
          port: { type: "number", description: "MySQL port (default: 3306)" },
          user: { type: "string", description: "MySQL user (default: root)" },
          password: { type: "string", description: "MySQL password" },
        },
      },
    },
    {
      name: "auto_restart_service",
      description: "Restart Windows service ถ้ามันหยุดทำงาน",
      inputSchema: {
        type: "object",
        properties: {
          service_name: { type: "string", description: "ชื่อ Windows service" },
        },
        required: ["service_name"],
      },
    },
    {
      name: "get_alerts",
      description: "แสดง alerts ที่เกิดขึ้น",
      inputSchema: {
        type: "object",
        properties: {
          severity: {
            type: "string",
            enum: ["ALL", "CRITICAL", "WARN", "INFO"],
            description: "กรองตาม severity (default: ALL)",
          },
          last_n: { type: "number", description: "แสดง n รายการล่าสุด (default: 20)" },
        },
      },
    },
    {
      name: "clear_alerts",
      description: "ล้าง alerts ทั้งหมด",
      inputSchema: { type: "object", properties: {} },
    },
  ],
}));

// ─── Call Tool ────────────────────────────────────────────────────────────────
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  const a = (args ?? {}) as Record<string, unknown>;

  try {
    switch (name) {

      // ── health_check ───────────────────────────────────────────
      case "health_check": {
        const result = await runHealthCheck(
          Number(a.ram_threshold ?? 90),
          Number(a.cpu_threshold ?? 95),
          Number(a.disk_threshold ?? 90),
          (a.services as string[]) ?? []
        );
        return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
      }

      // ── add_schedule ───────────────────────────────────────────
      case "add_schedule": {
        const jobId = a.id as string;
        if (jobs.has(jobId)) throw new Error(`Job "${jobId}" already exists. Remove it first.`);

        const params = (a.params as Record<string, unknown>) ?? {};
        const meta: ScheduledJob = {
          id: jobId,
          name: a.name as string,
          cron: a.cron as string,
          action: a.action as string,
          params,
          created: new Date().toISOString(),
        };

        const job = schedule.scheduleJob(a.cron as string, async () => {
          process.stderr.write(`[SCHEDULE] Running job "${meta.name}" (${meta.action})\n`);
          try {
            let result = "";
            switch (meta.action) {
              case "health_check":
                result = JSON.stringify(await runHealthCheck(
                  Number(params.ram_threshold ?? 90),
                  Number(params.cpu_threshold ?? 95),
                  Number(params.disk_threshold ?? 90),
                  (params.services as string[]) ?? []
                ));
                break;
              case "backup_db":
                result = runBackup(params);
                break;
              case "restart_service":
                result = ps(`Restart-Service -Name '${params.service_name}' -Force; "Restarted"`);
                break;
              case "run_command":
                result = ps(params.command as string);
                break;
            }
            meta.lastRun = new Date().toISOString();
            meta.lastResult = result.slice(0, 200);
          } catch (e) {
            meta.lastRun = new Date().toISOString();
            meta.lastResult = `Error: ${e}`;
            addAlert("SCHEDULE", `Job "${meta.name}" failed: ${e}`, "WARN");
          }
        });

        jobs.set(jobId, { job, meta });
        return {
          content: [{
            type: "text",
            text: `✅ Scheduled job "${meta.name}" (${meta.cron})\nAction: ${meta.action}\nNext run: ${job.nextInvocation()?.toISOString() ?? "N/A"}`,
          }],
        };
      }

      // ── list_schedules ─────────────────────────────────────────
      case "list_schedules": {
        if (jobs.size === 0) {
          return { content: [{ type: "text", text: "No scheduled jobs" }] };
        }
        const list = Array.from(jobs.values()).map(({ job, meta }) => ({
          id: meta.id,
          name: meta.name,
          cron: meta.cron,
          action: meta.action,
          created: meta.created,
          lastRun: meta.lastRun ?? "never",
          lastResult: meta.lastResult ?? "-",
          nextRun: job.nextInvocation()?.toISOString() ?? "N/A",
        }));
        return { content: [{ type: "text", text: JSON.stringify(list, null, 2) }] };
      }

      // ── remove_schedule ────────────────────────────────────────
      case "remove_schedule": {
        const jobId = a.id as string;
        const entry = jobs.get(jobId);
        if (!entry) throw new Error(`Job "${jobId}" not found`);
        entry.job.cancel();
        jobs.delete(jobId);
        return { content: [{ type: "text", text: `✅ Removed job "${jobId}"` }] };
      }

      // ── backup_database ────────────────────────────────────────
      case "backup_database": {
        const result = runBackup(a);
        return { content: [{ type: "text", text: result }] };
      }

      // ── auto_restart_service ───────────────────────────────────
      case "auto_restart_service": {
        const svc = a.service_name as string;
        const status = ps(`(Get-Service -Name '${svc}' -ErrorAction SilentlyContinue).Status`);
        if (status === "Running") {
          return { content: [{ type: "text", text: `✅ Service "${svc}" is already Running` }] };
        }
        const result = ps(`Start-Service -Name '${svc}'; (Get-Service -Name '${svc}').Status`);
        addAlert("SERVICE_RESTART", `Auto-restarted service "${svc}" (was: ${status})`, "WARN");
        return { content: [{ type: "text", text: `✅ Restarted "${svc}": ${result}` }] };
      }

      // ── get_alerts ─────────────────────────────────────────────
      case "get_alerts": {
        const severity = (a.severity as string) ?? "ALL";
        const lastN = Number(a.last_n ?? 20);
        const filtered = alerts
          .filter((al) => severity === "ALL" || al.severity === severity)
          .slice(-lastN);
        if (filtered.length === 0) {
          return { content: [{ type: "text", text: "✅ No alerts found" }] };
        }
        const output = filtered
          .map((al) => `[${al.timestamp}] [${al.severity}] ${al.type}: ${al.message}`)
          .join("\n");
        return { content: [{ type: "text", text: output }] };
      }

      // ── clear_alerts ───────────────────────────────────────────
      case "clear_alerts": {
        const count = alerts.length;
        alerts.splice(0, alerts.length);
        return { content: [{ type: "text", text: `✅ Cleared ${count} alerts` }] };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { content: [{ type: "text", text: `❌ Error: ${msg}` }], isError: true };
  }
});

// ─── Backup Helper ────────────────────────────────────────────────────────────
function runBackup(params: Record<string, unknown>): string {
  const host = (params.host as string) ?? process.env.MYSQL_HOST ?? "127.0.0.1";
  const port = (params.port as number) ?? parseInt(process.env.MYSQL_PORT ?? "3306");
  const user = (params.user as string) ?? process.env.MYSQL_USER ?? "root";
  const password = (params.password as string) ?? process.env.MYSQL_PASSWORD ?? "";
  const database = params.database as string | undefined;
  const outputDir = (params.output_dir as string) ?? BACKUP_DIR;

  // Create backup dir if needed
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const dbLabel = database ?? "all-databases";
  const filename = `backup-${dbLabel}-${ts}.sql`;
  const filePath = path.join(outputDir, filename);

  const dbFlag = database ? `${database}` : "--all-databases";
  const passFlag = password ? `-p${password}` : "";

  try {
    execSync(
      `mysqldump -h ${host} -P ${port} -u ${user} ${passFlag} ${dbFlag} > "${filePath}"`,
      { encoding: "utf8", timeout: 120000, shell: "powershell.exe" }
    );
    const size = Math.round(fs.statSync(filePath).size / 1024);
    addAlert("BACKUP", `Backup completed: ${filename} (${size} KB)`, "INFO");
    return `✅ Backup completed!\nFile: ${filePath}\nSize: ${size} KB`;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    addAlert("BACKUP", `Backup failed: ${msg}`, "CRITICAL");
    throw new Error(`Backup failed: ${msg}`);
  }
}

// ─── Start ────────────────────────────────────────────────────────────────────
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write("✅ Automation MCP Server started\n");
}

main().catch((err) => {
  process.stderr.write(`Fatal: ${err}\n`);
  process.exit(1);
});
