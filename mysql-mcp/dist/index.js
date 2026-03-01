"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const index_js_1 = require("@modelcontextprotocol/sdk/server/index.js");
const stdio_js_1 = require("@modelcontextprotocol/sdk/server/stdio.js");
const types_js_1 = require("@modelcontextprotocol/sdk/types.js");
const promise_1 = __importDefault(require("mysql2/promise"));
// ─── Config ───────────────────────────────────────────────────────────────────
const DB_CONFIG = {
    host: process.env.MYSQL_HOST || "127.0.0.1",
    port: parseInt(process.env.MYSQL_PORT || "3306"),
    user: process.env.MYSQL_USER || "root",
    password: process.env.MYSQL_PASSWORD || "root",
    database: process.env.MYSQL_DATABASE || undefined,
    waitForConnections: true,
    connectionLimit: 5,
};
let pool;
function getPool() {
    if (!pool) {
        pool = promise_1.default.createPool(DB_CONFIG);
    }
    return pool;
}
// ─── Server Setup ─────────────────────────────────────────────────────────────
const server = new index_js_1.Server({ name: "mysql-mcp", version: "1.0.0" }, { capabilities: { tools: {} } });
// ─── List Tools ───────────────────────────────────────────────────────────────
server.setRequestHandler(types_js_1.ListToolsRequestSchema, async () => ({
    tools: [
        {
            name: "query",
            description: "รัน SELECT / SHOW / DESCRIBE query (Read-only)",
            inputSchema: {
                type: "object",
                properties: {
                    sql: { type: "string", description: "SQL SELECT statement" },
                    database: { type: "string", description: "ชื่อ database (optional)" },
                },
                required: ["sql"],
            },
        },
        {
            name: "execute",
            description: "รัน INSERT / UPDATE / DELETE / CREATE / DROP / ALTER (Write)",
            inputSchema: {
                type: "object",
                properties: {
                    sql: { type: "string", description: "SQL statement" },
                    database: { type: "string", description: "ชื่อ database (optional)" },
                },
                required: ["sql"],
            },
        },
        {
            name: "list_databases",
            description: "แสดง databases ทั้งหมดใน MySQL server",
            inputSchema: { type: "object", properties: {} },
        },
        {
            name: "list_tables",
            description: "แสดงตารางทั้งหมดใน database",
            inputSchema: {
                type: "object",
                properties: {
                    database: { type: "string", description: "ชื่อ database" },
                },
            },
        },
        {
            name: "describe_table",
            description: "แสดง schema ของตาราง (columns, types, keys)",
            inputSchema: {
                type: "object",
                properties: {
                    table: { type: "string", description: "ชื่อตาราง" },
                    database: { type: "string", description: "ชื่อ database (optional)" },
                },
                required: ["table"],
            },
        },
    ],
}));
// ─── Call Tool ────────────────────────────────────────────────────────────────
server.setRequestHandler(types_js_1.CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const db = getPool();
    try {
        switch (name) {
            // ── query ──────────────────────────────────────────────────
            case "query": {
                const { sql, database } = args;
                const conn = await db.getConnection();
                try {
                    if (database)
                        await conn.query(`USE \`${database}\``);
                    const [rows] = await conn.query(sql);
                    return {
                        content: [{ type: "text", text: JSON.stringify(rows, null, 2) }],
                    };
                }
                finally {
                    conn.release();
                }
            }
            // ── execute ────────────────────────────────────────────────
            case "execute": {
                const { sql, database } = args;
                const conn = await db.getConnection();
                try {
                    if (database)
                        await conn.query(`USE \`${database}\``);
                    const [result] = await conn.query(sql);
                    return {
                        content: [
                            {
                                type: "text",
                                text: JSON.stringify({
                                    affectedRows: result.affectedRows,
                                    insertId: result.insertId,
                                    changedRows: result.changedRows,
                                    message: "✅ Execute สำเร็จ",
                                }, null, 2),
                            },
                        ],
                    };
                }
                finally {
                    conn.release();
                }
            }
            // ── list_databases ─────────────────────────────────────────
            case "list_databases": {
                const [rows] = await db.query("SHOW DATABASES");
                const dbs = rows.map((r) => Object.values(r)[0]);
                return {
                    content: [{ type: "text", text: dbs.join("\n") }],
                };
            }
            // ── list_tables ────────────────────────────────────────────
            case "list_tables": {
                const { database } = args;
                const target = database || DB_CONFIG.database;
                if (!target)
                    throw new Error("ต้องระบุ database");
                const [rows] = await db.query(`SHOW TABLES IN \`${target}\``);
                const tables = rows.map((r) => Object.values(r)[0]);
                return {
                    content: [{ type: "text", text: tables.join("\n") }],
                };
            }
            // ── describe_table ─────────────────────────────────────────
            case "describe_table": {
                const { table, database } = args;
                const conn = await db.getConnection();
                try {
                    if (database)
                        await conn.query(`USE \`${database}\``);
                    const [rows] = await conn.query(`DESCRIBE \`${table}\``);
                    return {
                        content: [{ type: "text", text: JSON.stringify(rows, null, 2) }],
                    };
                }
                finally {
                    conn.release();
                }
            }
            default:
                throw new Error(`Unknown tool: ${name}`);
        }
    }
    catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
            content: [{ type: "text", text: `❌ Error: ${message}` }],
            isError: true,
        };
    }
});
// ─── Start ────────────────────────────────────────────────────────────────────
async function main() {
    const transport = new stdio_js_1.StdioServerTransport();
    await server.connect(transport);
    process.stderr.write("✅ MySQL MCP Server started\n");
}
main().catch((err) => {
    process.stderr.write(`Fatal: ${err}\n`);
    process.exit(1);
});
