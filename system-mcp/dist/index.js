"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const index_js_1 = require("@modelcontextprotocol/sdk/server/index.js");
const stdio_js_1 = require("@modelcontextprotocol/sdk/server/stdio.js");
const types_js_1 = require("@modelcontextprotocol/sdk/types.js");
const child_process_1 = require("child_process");
// ─── Helper ───────────────────────────────────────────────────────────────────
function ps(command) {
    try {
        return (0, child_process_1.execSync)(`powershell -NoProfile -NonInteractive -Command "${command.replace(/"/g, '\\"')}"`, { encoding: "utf8", timeout: 15000 }).trim();
    }
    catch (e) {
        const err = e;
        return err.stdout?.trim() || err.stderr?.trim() || err.message || "Error";
    }
}
// ─── Server Setup ─────────────────────────────────────────────────────────────
const server = new index_js_1.Server({ name: "system-mcp", version: "1.0.0" }, { capabilities: { tools: {} } });
// ─── List Tools ───────────────────────────────────────────────────────────────
server.setRequestHandler(types_js_1.ListToolsRequestSchema, async () => ({
    tools: [
        {
            name: "system_info",
            description: "แสดงข้อมูลระบบ: OS, hostname, uptime, IP",
            inputSchema: { type: "object", properties: {} },
        },
        {
            name: "cpu_usage",
            description: "แสดง CPU usage ปัจจุบัน (%)",
            inputSchema: { type: "object", properties: {} },
        },
        {
            name: "ram_usage",
            description: "แสดงการใช้ RAM (used / total / free)",
            inputSchema: { type: "object", properties: {} },
        },
        {
            name: "disk_usage",
            description: "แสดงพื้นที่ disk ทุก drive",
            inputSchema: { type: "object", properties: {} },
        },
        {
            name: "list_process",
            description: "แสดง process ที่กำลังรัน (เรียงตาม CPU)",
            inputSchema: {
                type: "object",
                properties: {
                    top: { type: "number", description: "จำนวน process ที่แสดง (default 20)" },
                    filter: { type: "string", description: "กรองชื่อ process (optional)" },
                },
            },
        },
        {
            name: "kill_process",
            description: "หยุด process ด้วย PID หรือชื่อ",
            inputSchema: {
                type: "object",
                properties: {
                    pid: { type: "number", description: "Process ID" },
                    name: { type: "string", description: "ชื่อ process (เช่น notepad)" },
                },
            },
        },
        {
            name: "start_program",
            description: "เปิดโปรแกรมหรือไฟล์",
            inputSchema: {
                type: "object",
                properties: {
                    path: { type: "string", description: "path หรือชื่อโปรแกรม" },
                    args: { type: "string", description: "arguments (optional)" },
                },
                required: ["path"],
            },
        },
        {
            name: "list_services",
            description: "แสดง Windows Services ทั้งหมด หรือกรองตามชื่อ",
            inputSchema: {
                type: "object",
                properties: {
                    filter: { type: "string", description: "กรองชื่อ service (optional)" },
                    status: {
                        type: "string",
                        enum: ["Running", "Stopped", "All"],
                        description: "กรองตามสถานะ (default: All)",
                    },
                },
            },
        },
        {
            name: "stop_service",
            description: "หยุด Windows Service",
            inputSchema: {
                type: "object",
                properties: {
                    name: { type: "string", description: "ชื่อ service" },
                },
                required: ["name"],
            },
        },
        {
            name: "start_service",
            description: "เริ่ม Windows Service",
            inputSchema: {
                type: "object",
                properties: {
                    name: { type: "string", description: "ชื่อ service" },
                },
                required: ["name"],
            },
        },
        {
            name: "check_port",
            description: "ตรวจสอบว่า port เปิดอยู่ไหม และ process ใดครอง",
            inputSchema: {
                type: "object",
                properties: {
                    port: { type: "number", description: "หมายเลข port" },
                },
                required: ["port"],
            },
        },
    ],
}));
// ─── Call Tool ────────────────────────────────────────────────────────────────
server.setRequestHandler(types_js_1.CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const a = (args ?? {});
    try {
        switch (name) {
            // ── system_info ────────────────────────────────────────────
            case "system_info": {
                const info = ps(`
          $cs = Get-WmiObject -Class Win32_ComputerSystem;
          $os = Get-WmiObject -Class Win32_OperatingSystem;
          $uptime = (Get-Date) - $os.ConvertToDateTime($os.LastBootUpTime);
          $ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object {$_.IPAddress -ne '127.0.0.1'} | Select-Object -First 1).IPAddress;
          [PSCustomObject]@{
            Hostname = $env:COMPUTERNAME;
            OS       = $os.Caption;
            Version  = $os.Version;
            Arch     = $os.OSArchitecture;
            CPU      = $cs.Name;
            RAM_GB   = [math]::Round($cs.TotalPhysicalMemory/1GB, 2);
            IP       = $ip;
            Uptime   = "$($uptime.Days)d $($uptime.Hours)h $($uptime.Minutes)m";
          } | ConvertTo-Json
        `);
                return { content: [{ type: "text", text: info }] };
            }
            // ── cpu_usage ──────────────────────────────────────────────
            case "cpu_usage": {
                const cpu = ps(`
          $load = (Get-WmiObject -Class Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average;
          $cores = (Get-WmiObject -Class Win32_Processor | Select-Object -First 1).NumberOfLogicalProcessors;
          $name  = (Get-WmiObject -Class Win32_Processor | Select-Object -First 1).Name;
          [PSCustomObject]@{
            CPU_Name    = $name;
            Cores       = $cores;
            Usage_Pct   = "$load%";
          } | ConvertTo-Json
        `);
                return { content: [{ type: "text", text: cpu }] };
            }
            // ── ram_usage ──────────────────────────────────────────────
            case "ram_usage": {
                const ram = ps(`
          $os = Get-WmiObject -Class Win32_OperatingSystem;
          $total = [math]::Round($os.TotalVisibleMemorySize/1MB, 2);
          $free  = [math]::Round($os.FreePhysicalMemory/1MB, 2);
          $used  = [math]::Round($total - $free, 2);
          $pct   = [math]::Round(($used/$total)*100, 1);
          [PSCustomObject]@{
            Total_GB = $total;
            Used_GB  = $used;
            Free_GB  = $free;
            Used_Pct = "$pct%";
          } | ConvertTo-Json
        `);
                return { content: [{ type: "text", text: ram }] };
            }
            // ── disk_usage ─────────────────────────────────────────────
            case "disk_usage": {
                const disk = ps(`
          Get-WmiObject -Class Win32_LogicalDisk -Filter "DriveType=3" |
          Select-Object DeviceID,
            @{N='Total_GB';E={[math]::Round($_.Size/1GB,2)}},
            @{N='Free_GB'; E={[math]::Round($_.FreeSpace/1GB,2)}},
            @{N='Used_GB'; E={[math]::Round(($_.Size-$_.FreeSpace)/1GB,2)}},
            @{N='Used_Pct';E={"$([math]::Round((($_.Size-$_.FreeSpace)/$_.Size)*100,1))%"}} |
          ConvertTo-Json
        `);
                return { content: [{ type: "text", text: disk }] };
            }
            // ── list_process ───────────────────────────────────────────
            case "list_process": {
                const top = Number(a.top ?? 20);
                const filter = a.filter ? `| Where-Object { $_.ProcessName -like '*${a.filter}*' }` : "";
                const procs = ps(`
          Get-Process ${filter} |
          Sort-Object CPU -Descending |
          Select-Object -First ${top} |
          Select-Object ProcessName, Id,
            @{N='CPU_s';   E={[math]::Round($_.CPU,2)}},
            @{N='RAM_MB';  E={[math]::Round($_.WorkingSet64/1MB,2)}},
            @{N='Threads'; E={$_.Threads.Count}} |
          ConvertTo-Json
        `);
                return { content: [{ type: "text", text: procs }] };
            }
            // ── kill_process ───────────────────────────────────────────
            case "kill_process": {
                if (a.pid) {
                    ps(`Stop-Process -Id ${a.pid} -Force`);
                    return { content: [{ type: "text", text: `✅ Killed PID ${a.pid}` }] };
                }
                else if (a.name) {
                    ps(`Stop-Process -Name '${a.name}' -Force`);
                    return { content: [{ type: "text", text: `✅ Killed process "${a.name}"` }] };
                }
                throw new Error("ต้องระบุ pid หรือ name");
            }
            // ── start_program ──────────────────────────────────────────
            case "start_program": {
                const prog = a.path;
                const progArgs = a.args ? ` -ArgumentList '${a.args}'` : "";
                ps(`Start-Process '${prog}'${progArgs}`);
                return { content: [{ type: "text", text: `✅ Started: ${prog}` }] };
            }
            // ── list_services ──────────────────────────────────────────
            case "list_services": {
                const status = a.status ?? "All";
                const filter = a.filter ? `| Where-Object { $_.Name -like '*${a.filter}*' -or $_.DisplayName -like '*${a.filter}*' }` : "";
                const statusFilter = status !== "All" ? `| Where-Object { $_.Status -eq '${status}' }` : "";
                const svcs = ps(`
          Get-Service ${filter} ${statusFilter} |
          Select-Object Name, DisplayName, Status |
          ConvertTo-Json
        `);
                return { content: [{ type: "text", text: svcs }] };
            }
            // ── stop_service ───────────────────────────────────────────
            case "stop_service": {
                const svcName = a.name;
                const result = ps(`Stop-Service -Name '${svcName}' -Force; "✅ Stopped: ${svcName}"`);
                return { content: [{ type: "text", text: result }] };
            }
            // ── start_service ──────────────────────────────────────────
            case "start_service": {
                const svcName = a.name;
                const result = ps(`Start-Service -Name '${svcName}'; "✅ Started: ${svcName}"`);
                return { content: [{ type: "text", text: result }] };
            }
            // ── check_port ─────────────────────────────────────────────
            case "check_port": {
                const port = Number(a.port);
                const connections = ps(`
          $conns = netstat -ano | Select-String ":${port}\\s";
          if ($conns) {
            $lines = $conns -split '\n' | Where-Object { $_ -match ':${port}' };
            $results = $lines | ForEach-Object {
              $parts = $_ -split '\\s+' | Where-Object { $_ -ne '' };
              if ($parts.Count -ge 5) {
                $pid = $parts[-1];
                $proc = try { (Get-Process -Id $pid -ErrorAction SilentlyContinue).ProcessName } catch { 'unknown' };
                "$($parts[0])  $($parts[1]) -> $($parts[2])  State:$($parts[3])  PID:$pid ($proc)"
              }
            };
            "Port ${port} is IN USE:\`n" + ($results -join "\`n")
          } else {
            "Port ${port} is FREE (not in use)"
          }
        `);
                return { content: [{ type: "text", text: connections }] };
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
// ─── Start ────────────────────────────────────────────────────────────────────
async function main() {
    const transport = new stdio_js_1.StdioServerTransport();
    await server.connect(transport);
    process.stderr.write("✅ System MCP Server started (Windows)\n");
}
main().catch((err) => {
    process.stderr.write(`Fatal: ${err}\n`);
    process.exit(1);
});
