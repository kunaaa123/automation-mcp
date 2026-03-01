# 🤖 Dev Machine Controller — ตัวอย่างการใช้งาน

---

## 🖥 System Control

### ดูข้อมูลเครื่อง
> "Jarvis บอกสเปคเครื่องหน่อย"
```
→ system_info
ผลลัพธ์:
{
  "Hostname": "GNIS-PC",
  "OS": "Windows 11 Pro",
  "CPU": "Intel Core i7-12700",
  "RAM_GB": 32,
  "IP": "192.168.1.100",
  "Uptime": "2d 4h 30m"
}
```

### เช็ค CPU/RAM
> "RAM เหลือเท่าไหร่แล้ว"
```
→ ram_usage
{
  "Total_GB": 32,
  "Used_GB": 18.4,
  "Free_GB": 13.6,
  "Used_Pct": "57.5%"
}
```

> "CPU ตอนนี้โหลดเท่าไหร่"
```
→ cpu_usage
{
  "CPU_Name": "Intel Core i7-12700",
  "Cores": 20,
  "Usage_Pct": "34%"
}
```

### ดู Disk
> "เช็ค disk ว่าเต็มไหม"
```
→ disk_usage
[
  { "DeviceID": "C:", "Total_GB": 500, "Free_GB": 120, "Used_Pct": "76%" },
  { "DeviceID": "D:", "Total_GB": 2000, "Free_GB": 850, "Used_Pct": "57.5%" }
]
```

### จัดการ Process
> "มี process อะไรกิน CPU เยอะสุด"
```
→ list_process { top: 5 }
[
  { "ProcessName": "chrome",   "Id": 4512, "CPU_s": 45.2, "RAM_MB": 1240 },
  { "ProcessName": "node",     "Id": 8831, "CPU_s": 12.1, "RAM_MB": 320  },
  { "ProcessName": "devenv",   "Id": 2201, "CPU_s": 8.4,  "RAM_MB": 980  }
]
```

> "ปิด process chrome ทั้งหมด"
```
→ kill_process { name: "chrome" }
✅ Killed process "chrome"
```

### เช็ค Port
> "พอร์ต 3306 เปิดอยู่ไหม ใครครองอยู่"
```
→ check_port { port: 3306 }
Port 3306 is IN USE:
TCP  0.0.0.0:3306 -> 0.0.0.0:0  State:LISTENING  PID:7820 (mysqld)
```

> "พอร์ต 8080 ว่างไหม"
```
→ check_port { port: 8080 }
Port 8080 is FREE (not in use)
```

### Windows Services
> "MySQL service รันอยู่ไหม"
```
→ list_services { filter: "mysql", status: "All" }
[
  { "Name": "MySQL80", "DisplayName": "MySQL80", "Status": "Running" }
]
```

> "หยุด IIS ให้หน่อย"
```
→ stop_service { name: "W3SVC" }
✅ Stopped: W3SVC
```

---

## 🗄 MySQL Control

### ดู Database
> "มี database อะไรบ้างใน MySQL"
```
→ list_databases
information_schema
mysql
performance_schema
my_project
shop_db
```

> "ตาราง shop_db มีอะไรบ้าง"
```
→ list_tables { database: "shop_db" }
customers
orders
products
payments
```

### Query ข้อมูล
> "ดู 10 order ล่าสุดใน shop_db"
```
→ query { sql: "SELECT * FROM orders ORDER BY created_at DESC LIMIT 10", database: "shop_db" }
[
  { "id": 1045, "customer_id": 234, "total": 1500, "status": "paid", "created_at": "2026-03-01" },
  ...
]
```

> "นับ user ทั้งหมดที่ active"
```
→ query { sql: "SELECT COUNT(*) as total FROM customers WHERE is_active = 1" }
[{ "total": 3847 }]
```

### แก้ไขข้อมูล
> "อัปเดต order id 1045 เป็น shipped"
```
→ execute { sql: "UPDATE orders SET status='shipped' WHERE id=1045", database: "shop_db" }
{
  "affectedRows": 1,
  "message": "✅ Execute สำเร็จ"
}
```

---

## 🌐 Git Control

### ดูสถานะ Repo
> "เช็ค git status โปรเจกต์ shop"
```
→ git_status { repo: "C:\\Projects\\shop" }
{
  "branch": "feature/cart",
  "tracking": "origin/feature/cart",
  "ahead": 2,
  "behind": 0,
  "staged": ["src/cart.ts"],
  "modified": ["src/product.ts", "README.md"],
  "isClean": false
}
```

### ดู Log
> "commit ล่าสุด 5 อันของโปรเจกต์ shop"
```
→ git_log { repo: "C:\\Projects\\shop", count: 5 }
[
  { "hash": "a1b2c3d4", "date": "2026-03-01", "author": "Gnis", "message": "feat: add cart checkout" },
  { "hash": "e5f6g7h8", "date": "2026-02-28", "author": "Gnis", "message": "fix: product image null" }
]
```

### Commit & Push
> "add ทุกไฟล์แล้ว commit ว่า 'fix: cart bug' แล้ว push เลย"
```
→ git_add    { repo: "C:\\Projects\\shop", files: ["."] }
✅ Staged: .

→ git_commit { repo: "C:\\Projects\\shop", message: "fix: cart bug" }
✅ Committed: a9f2e1b  Branch: feature/cart

→ git_push   { repo: "C:\\Projects\\shop" }
✅ Pushed to origin
```

### Branch
> "สร้าง branch ใหม่ชื่อ feature/payment จาก main"
```
→ create_branch { repo: "C:\\Projects\\shop", branch: "feature/payment", from: "main" }
✅ Created and switched to branch: feature/payment
```

### Build & Test
> "build โปรเจกต์ shop ให้หน่อย"
```
→ build_project { repo: "C:\\Projects\\shop" }
> shop@1.0.0 build
> tsc && vite build
✓ Built in 12.4s
```

---

## 📁 Filesystem

> "ดูไฟล์ทั้งหมดใน C:\Projects\shop\src"

> "อ่านไฟล์ config.json"

> "สร้างโฟลเดอร์ C:\Logs\backup"

> "ค้นหาไฟล์ที่ชื่อมี 'config' ใน C:\Projects"

*(ใช้ Official MCP `@modelcontextprotocol/server-filesystem` — รองรับ read/write/search/tree ครบ)*

---

## 📊 Log Analyzer

### ดู Log Files
> "มีไฟล์ log อะไรบ้างใน C:\Logs"
```
→ list_log_files { dir: "C:\\Logs" }
[
  { "name": "app-2026-03-01.log", "size_kb": 4820, "modified": "2026-03-01T14:22:00Z" },
  { "name": "error-2026-03-01.log", "size_kb": 234, "modified": "2026-03-01T13:55:00Z" }
]
```

### สรุป Log
> "สรุป log วันนี้ว่าเป็นยังไงบ้าง"
```
→ summarize_log { file: "C:\\Logs\\app-2026-03-01.log", today_only: true }
{
  "total_lines": 12450,
  "errors": 23,
  "warnings": 87,
  "info": 12340,
  "first_entry": "2026-03-01 00:00:03",
  "last_entry": "2026-03-01 14:22:01",
  "health": "⚠️ MINOR ISSUES"
}
```

### ดึง Error
> "ดึง error ทั้งหมดใน log วันนี้"
```
→ get_errors { file: "C:\\Logs\\app-2026-03-01.log", level: "ERROR", limit: 10 }
Found 23 ERROR entries:

[Line 234]  (2026-03-01 02:14:55) ERROR: Database connection timeout after 30s
[Line 891]  (2026-03-01 08:32:11) ERROR: NullReferenceException in OrderService.cs:142
[Line 1205] (2026-03-01 09:45:30) ERROR: Payment gateway returned 503
...
```

### Rank Error
> "error แบบไหนเกิดบ่อยที่สุด"
```
→ rank_errors { file: "C:\\Logs\\app-2026-03-01.log", top: 5 }
#1 (×12): ERROR: Database connection timeout after <N>s
#2 (×7):  ERROR: Payment gateway returned <N>
#3 (×3):  ERROR: NullReferenceException in OrderService.cs:<N>
```

### ตรวจ Anomaly
> "มีอะไรผิดปกติใน log ไหม"
```
→ detect_anomaly { file: "C:\\Logs\\app-2026-03-01.log", threshold: 5 }
⚠️ Anomaly Report (2 issues):

🔴 High error count: 23 errors found (threshold: 5)
⚠️ Repeated error (×12): ERROR: Database connection timeout after <N>s
```

### ค้นหาใน Log
> "หาทุกบรรทัดที่มีคำว่า 'payment' ใน log"
```
→ search_log { file: "C:\\Logs\\app-2026-03-01.log", keyword: "payment", limit: 20 }
Found 15 matches for "payment":
[Line 445] INFO: Payment initiated for order #1044
[Line 1205] ERROR: Payment gateway returned 503
...
```

---

## ⚙ Automation / Scheduler

### Health Check ทันที
> "เช็คสุขภาพเครื่องทั้งหมดเลย รวม MySQL service ด้วย"
```
→ health_check { services: ["MySQL80", "W3SVC"], ram_threshold: 85 }
{
  "timestamp": "2026-03-01T14:30:00.000Z",
  "cpu_pct": 34,
  "ram_pct": 57.5,
  "disk_c_pct": 76,
  "services": {
    "MySQL80": "Running",
    "W3SVC": "Stopped"
  },
  "status": "🔴 CRITICAL"
}
```

### ตั้ง Scheduled Job
> "ตั้งให้ health check ทุก 5 นาที แจ้งเตือนถ้า RAM เกิน 85%"
```
→ add_schedule {
    id: "health-5min",
    name: "Health Check ทุก 5 นาที",
    cron: "*/5 * * * *",
    action: "health_check",
    params: { ram_threshold: 85, cpu_threshold: 95, services: ["MySQL80"] }
  }
✅ Scheduled job "Health Check ทุก 5 นาที" (*/5 * * * *)
Next run: 2026-03-01T14:35:00.000Z
```

> "ตั้ง backup MySQL ทุกคืนเที่ยงคืน"
```
→ add_schedule {
    id: "backup-nightly",
    name: "Nightly MySQL Backup",
    cron: "0 0 * * *",
    action: "backup_db",
    params: { database: "shop_db", output_dir: "C:\\Backups\\mysql" }
  }
✅ Scheduled job "Nightly MySQL Backup" (0 0 * * *)
Next run: 2026-03-02T00:00:00.000Z
```

### ดู Scheduled Jobs
> "ดูว่าตอนนี้มี scheduled jobs อะไรบ้าง"
```
→ list_schedules
[
  { "id": "health-5min",    "name": "Health Check ทุก 5 นาที", "cron": "*/5 * * * *", "lastRun": "2026-03-01T14:25:00Z", "nextRun": "2026-03-01T14:30:00Z" },
  { "id": "backup-nightly", "name": "Nightly MySQL Backup",     "cron": "0 0 * * *",   "lastRun": "2026-03-01T00:00:00Z", "nextRun": "2026-03-02T00:00:00Z" }
]
```

### Backup ทันที
> "backup database shop_db ให้หน่อยเลย"
```
→ backup_database { database: "shop_db", output_dir: "C:\\Backups\\mysql" }
✅ Backup completed!
File: C:\Backups\mysql\backup-shop_db-2026-03-01T14-30-00.sql
Size: 18420 KB
```

### Auto Restart Service
> "MySQL หยุดอยู่ช่วยรัน restart ให้หน่อย"
```
→ auto_restart_service { service_name: "MySQL80" }
✅ Restarted "MySQL80": Running
```

### ดู Alerts
> "มี alert อะไรเกิดขึ้นบ้างช่วงนี้"
```
→ get_alerts { severity: "CRITICAL", last_n: 5 }
[2026-03-01T14:25:00Z] [CRITICAL] SERVICE: Service "W3SVC" is Stopped
[2026-03-01T14:20:00Z] [CRITICAL] RAM: RAM usage is 91% (threshold: 85%)
```

---

## 🔗 Workflow รวม — ตัวอย่างการทำงานจริง

### 📌 Scenario 1: "เช้ามาเปิดเครื่องแล้วเช็คสถานะทุกอย่าง"
```
1. health_check         → CPU/RAM/Disk/Services ปกติไหม
2. get_alerts           → มี alert ค้างอยู่ไหมจากคืนก่อน
3. summarize_log        → log เมื่อคืนเป็นยังไง
4. list_databases       → MySQL ตื่นอยู่ไหม
```

### 📌 Scenario 2: "Deploy โปรเจกต์"
```
1. git_status    → เช็คว่ามีอะไร uncommitted ไหม
2. git_pull      → ดึง code ล่าสุด
3. build_project → build
4. run_tests     → ผ่านทั้งหมดไหม
5. git_add + git_commit + git_push → push ขึ้น
6. check_port    → service ขึ้นมาที่ port ถูกต้องไหม
```

### 📌 Scenario 3: "เซิร์ฟเวอร์มีปัญหา"
```
1. health_check         → หา bottleneck (CPU? RAM? Disk?)
2. list_process         → หา process ที่กิน resource
3. detect_anomaly       → log บอกอะไรผิดปกติไหม
4. rank_errors          → error อะไรเกิดบ่อยสุด
5. auto_restart_service → restart service ที่หยุด
6. kill_process         → kill process ที่กิน RAM/CPU มากเกิน
```

### 📌 Scenario 4: "Backup & Monitor ตอนกลางคืน"
```
1. add_schedule (backup-nightly)  → backup DB ทุกเที่ยงคืน
2. add_schedule (health-5min)     → health check ทุก 5 นาที
3. add_schedule (restart-mysql)   → auto restart MySQL ถ้าหลุด
   → cron: "*/10 * * * *"
   → action: auto_restart_service
   → params: { service_name: "MySQL80" }
```

---

## 🗂 Cron Expression Reference

| Expression | ความหมาย |
|-----------|----------|
| `*/5 * * * *` | ทุก 5 นาที |
| `0 * * * *` | ทุกชั่วโมง (นาทีที่ 0) |
| `0 0 * * *` | ทุกวัน เที่ยงคืน |
| `0 9 * * 1-5` | ทุกวันจันทร์-ศุกร์ 09:00 |
| `0 0 * * 0` | ทุกวันอาทิตย์ เที่ยงคืน |
| `0 */6 * * *` | ทุก 6 ชั่วโมง |
