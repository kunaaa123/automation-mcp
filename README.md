# 🤖 AG — Jarvis Dev Machine Controller

ระบบ AI Agent ที่ควบคุม Dev Machine ได้ทุกอย่าง ผ่าน **Lark Bot** → **GitHub Models (GPT-4o)** → **MCP Tools**

---

## 📐 Architecture

```
Lark App (Mobile/Desktop)
        │
        ▼ webhook
  lark-gateway  ─── GitHub Models API (GPT-4o)
        │
        ├── system-mcp       → CPU, RAM, Disk, Process, Port, Service
        ├── git-mcp          → status, diff, log, commit, push, branch
        ├── mysql-mcp        → query, execute, schema
        ├── log-analyzer-mcp → read, search, error, anomaly
        ├── automation-mcp   → schedule, alert, backup
        └── edge-mcp         → Microsoft Edge browser control
```

---

## 📦 Packages

| Package | Description |
|---|---|
| `lark-gateway` | Express server รับ Lark Webhook, จัดการ AI + MCP |
| `system-mcp` | ควบคุม Windows System (process, port, service, สเปค) |
| `git-mcp` | Git operations ทุก repo บนเครื่อง |
| `mysql-mcp` | MySQL query/execute/schema |
| `log-analyzer-mcp` | วิเคราะห์ log file |
| `automation-mcp` | Cron schedule, alert, MySQL backup |
| `edge-mcp` | ควบคุม Microsoft Edge ผ่าน DevTools Protocol |

---

## 🚀 Installation

### 1. Clone & Install

```bash
git clone <repo-url>
cd AG

# ติดตั้ง dependencies ทุก package
cd lark-gateway   && npm install && npm run build && cd ..
cd system-mcp     && npm install && npm run build && cd ..
cd git-mcp        && npm install && npm run build && cd ..
cd mysql-mcp      && npm install && npm run build && cd ..
cd log-analyzer-mcp && npm install && npm run build && cd ..
cd automation-mcp && npm install && npm run build && cd ..
cd edge-mcp       && npm install && npm run build && cd ..
```

### 2. ตั้งค่า Environment

สร้างไฟล์ `lark-gateway/.env`:

```env
# Lark App
LARK_APP_ID=cli_xxxxxxxxxxxxxxxx
LARK_APP_SECRET=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
LARK_VERIFICATION_TOKEN=xxxxxxxxxxxxxxxxxxxxxxxx
LARK_ENCRYPT_KEY=xxxxxxxxxxxxxxxxxxxxxxxx

# GitHub Models (AI)
GITHUB_TOKEN=ghp_xxxxxxxxxxxxxxxxxxxx
GITHUB_MODEL=gpt-4o

# MySQL (optional)
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=root
MYSQL_PASSWORD=root
MYSQL_DATABASE=mcp_hub

# Server
PORT=3000
```

### 3. สร้าง Lark App

1. ไปที่ [Lark Developer Console](https://open.larksuite.com/app)
2. สร้าง App ใหม่ → เปิดใช้ **Bot** feature
3. เพิ่ม Permission: `im:message`, `im:message:send_as_bot`
4. ตั้ง Event Subscription URL: `https://<ngrok-url>/webhook`
5. Subscribe event: `im.message.receive_v1`

---

## ▶️ Start

```bat
start-lark.bat
```

สคริปต์จะ:
1. เปิด Lark Gateway บน port 3000
2. เปิด Ngrok tunnel
3. แสดง public URL → นำไปอัปเดต Lark Event Subscriptions

---

## 💬 ตัวอย่างการใช้งาน

ดูไฟล์ [EXAMPLES.md](EXAMPLES.md) สำหรับตัวอย่างคำสั่งทั้งหมด

### ตัวอย่างสั้น ๆ

| คำสั่ง | ผลลัพธ์ |
|---|---|
| "RAM เหลือเท่าไหร่" | แสดง RAM usage |
| "git status โปรเจกต์ AG" | แสดง git status |
| "ดู 10 order ล่าสุด" | query MySQL |
| "วิเคราะห์ log nginx วันนี้" | สรุป error patterns |
| "ตั้ง schedule backup ทุกคืน" | สร้าง cron job |
| "เปิด Google Chrome" | สั่งเปิด Edge |

---

## 🔧 MCP Tools

### System MCP
`system_info`, `cpu_usage`, `ram_usage`, `disk_usage`, `list_process`, `kill_process`, `check_port`, `list_services`, `start_service`, `stop_service`, `start_program`, `run_powershell`

### Git MCP
`git_status`, `git_diff`, `git_log`, `git_add`, `git_commit`, `git_push`, `git_pull`, `git_checkout`, `create_branch`, `list_branches`, `build_project`, `run_tests`

### MySQL MCP
`list_databases`, `list_tables`, `describe_table`, `query`, `execute`

### Log Analyzer MCP
`list_log_files`, `read_log`, `search_log`, `get_errors`, `detect_anomaly`, `rank_errors`, `summarize_log`

### Automation MCP
`add_schedule`, `list_schedules`, `remove_schedule`, `health_check`, `get_alerts`, `clear_alerts`, `auto_restart_service`, `backup_database`

### Edge MCP
`launch_edge`, `navigate_to`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_fill_form`, `close_edge`

---

## 🏗 Tech Stack

- **Runtime**: Node.js + TypeScript
- **AI**: GitHub Models API (GPT-4o)
- **Bot Platform**: Lark (Feishu)
- **MCP**: Model Context Protocol (stdio transport)
- **Tunnel**: Ngrok
- **DB**: MySQL

---

## 📁 Project Structure

```
AG/
├── lark-gateway/          # Main gateway server
│   └── src/
│       ├── index.ts       # Express + webhook handler
│       ├── ai.ts          # AI + tool calling logic
│       ├── lark.ts        # Lark API helpers
│       └── mcp-client.ts  # MCP server manager
├── system-mcp/            # System control MCP server
├── git-mcp/               # Git MCP server
├── mysql-mcp/             # MySQL MCP server
├── log-analyzer-mcp/      # Log analysis MCP server
├── automation-mcp/        # Automation & scheduling MCP server
├── edge-mcp/              # Edge browser MCP server
├── start-lark.bat         # Quick start script
└── EXAMPLES.md            # Usage examples
```
