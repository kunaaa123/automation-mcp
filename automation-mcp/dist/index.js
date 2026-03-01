"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const index_js_1 = require("@modelcontextprotocol/sdk/server/index.js");
const stdio_js_1 = require("@modelcontextprotocol/sdk/server/stdio.js");
const types_js_1 = require("@modelcontextprotocol/sdk/types.js");
const node_schedule_1 = __importDefault(require("node-schedule"));
const child_process_1 = require("child_process");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
// ─── State ────────────────────────────────────────────────────────────────────
const jobs = new Map();
const alerts = [];
const BACKUP_DIR = process.env.BACKUP_DIR || "C:\\Backups\\mysql";
function addAlert(type, message, severity) {
    alerts.push({
        id: `alert-${Date.now()}`,
        timestamp: new Date().toISOString(),
        type,
        message,
        severity,
    });
    // Keep last 200 alerts
    if (alerts.length > 200)
        alerts.splice(0, alerts.length - 200);
    process.stderr.write(`[ALERT][${severity}] ${type}: ${message}\n`);
}
// ─── PowerShell Helper ────────────────────────────────────────────────────────
function ps(cmd) {
    try {
        return (0, child_process_1.execSync)(`powershell -NoProfile -NonInteractive -Command "${cmd.replace(/"/g, '\\"')}"`, { encoding: "utf8", timeout: 15000 }).trim();
    }
    catch (e) {
        const err = e;
        return err.stdout?.trim() || err.stderr?.trim() || err.message || "Error";
    }
}
// ─── Health Check Logic ────────────────────────────────────────────────────────
async function runHealthCheck(ramThreshold = 90, cpuThreshold = 95, diskThreshold = 90, services = []) {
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
    const serviceResults = {};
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
const server = new index_js_1.Server({ name: "automation-mcp", version: "1.0.0" }, { capabilities: { tools: {} } });
// ─── List Tools ───────────────────────────────────────────────────────────────
server.setRequestHandler(types_js_1.ListToolsRequestSchema, async () => ({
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
server.setRequestHandler(types_js_1.CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const a = (args ?? {});
    try {
        switch (name) {
            // ── health_check ───────────────────────────────────────────
            case "health_check": {
                const result = await runHealthCheck(Number(a.ram_threshold ?? 90), Number(a.cpu_threshold ?? 95), Number(a.disk_threshold ?? 90), a.services ?? []);
                return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
            }
            // ── add_schedule ───────────────────────────────────────────
            case "add_schedule": {
                const jobId = a.id;
                if (jobs.has(jobId))
                    throw new Error(`Job "${jobId}" already exists. Remove it first.`);
                const params = a.params ?? {};
                const meta = {
                    id: jobId,
                    name: a.name,
                    cron: a.cron,
                    action: a.action,
                    params,
                    created: new Date().toISOString(),
                };
                const job = node_schedule_1.default.scheduleJob(a.cron, async () => {
                    process.stderr.write(`[SCHEDULE] Running job "${meta.name}" (${meta.action})\n`);
                    try {
                        let result = "";
                        switch (meta.action) {
                            case "health_check":
                                result = JSON.stringify(await runHealthCheck(Number(params.ram_threshold ?? 90), Number(params.cpu_threshold ?? 95), Number(params.disk_threshold ?? 90), params.services ?? []));
                                break;
                            case "backup_db":
                                result = runBackup(params);
                                break;
                            case "restart_service":
                                result = ps(`Restart-Service -Name '${params.service_name}' -Force; "Restarted"`);
                                break;
                            case "run_command":
                                result = ps(params.command);
                                break;
                        }
                        meta.lastRun = new Date().toISOString();
                        meta.lastResult = result.slice(0, 200);
                    }
                    catch (e) {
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
                const jobId = a.id;
                const entry = jobs.get(jobId);
                if (!entry)
                    throw new Error(`Job "${jobId}" not found`);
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
                const svc = a.service_name;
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
                const severity = a.severity ?? "ALL";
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
    }
    catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { content: [{ type: "text", text: `❌ Error: ${msg}` }], isError: true };
    }
});
// ─── Backup Helper ────────────────────────────────────────────────────────────
function runBackup(params) {
    const host = params.host ?? process.env.MYSQL_HOST ?? "127.0.0.1";
    const port = params.port ?? parseInt(process.env.MYSQL_PORT ?? "3306");
    const user = params.user ?? process.env.MYSQL_USER ?? "root";
    const password = params.password ?? process.env.MYSQL_PASSWORD ?? "";
    const database = params.database;
    const outputDir = params.output_dir ?? BACKUP_DIR;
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
        (0, child_process_1.execSync)(`mysqldump -h ${host} -P ${port} -u ${user} ${passFlag} ${dbFlag} > "${filePath}"`, { encoding: "utf8", timeout: 120000, shell: "powershell.exe" });
        const size = Math.round(fs.statSync(filePath).size / 1024);
        addAlert("BACKUP", `Backup completed: ${filename} (${size} KB)`, "INFO");
        return `✅ Backup completed!\nFile: ${filePath}\nSize: ${size} KB`;
    }
    catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        addAlert("BACKUP", `Backup failed: ${msg}`, "CRITICAL");
        throw new Error(`Backup failed: ${msg}`);
    }
}
// ─── Start ────────────────────────────────────────────────────────────────────
async function main() {
    const transport = new stdio_js_1.StdioServerTransport();
    await server.connect(transport);
    process.stderr.write("✅ Automation MCP Server started\n");
}
main().catch((err) => {
    process.stderr.write(`Fatal: ${err}\n`);
    process.exit(1);
});
