"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const index_js_1 = require("@modelcontextprotocol/sdk/server/index.js");
const stdio_js_1 = require("@modelcontextprotocol/sdk/server/stdio.js");
const types_js_1 = require("@modelcontextprotocol/sdk/types.js");
const simple_git_1 = __importDefault(require("simple-git"));
const child_process_1 = require("child_process");
// ─── Helper ───────────────────────────────────────────────────────────────────
function getGit(repoPath) {
    return (0, simple_git_1.default)(repoPath);
}
function run(cmd, cwd) {
    try {
        return (0, child_process_1.execSync)(cmd, { cwd, encoding: "utf8", timeout: 30000 }).trim();
    }
    catch (e) {
        const err = e;
        return err.stdout?.trim() || err.stderr?.trim() || err.message || "Error";
    }
}
// ─── Server Setup ─────────────────────────────────────────────────────────────
const server = new index_js_1.Server({ name: "git-mcp", version: "1.0.0" }, { capabilities: { tools: {} } });
// ─── List Tools ───────────────────────────────────────────────────────────────
server.setRequestHandler(types_js_1.ListToolsRequestSchema, async () => ({
    tools: [
        {
            name: "git_status",
            description: "แสดงสถานะ git repository",
            inputSchema: {
                type: "object",
                properties: {
                    repo: { type: "string", description: "path ของ repo (required)" },
                },
                required: ["repo"],
            },
        },
        {
            name: "git_log",
            description: "แสดง commit log ล่าสุด",
            inputSchema: {
                type: "object",
                properties: {
                    repo: { type: "string", description: "path ของ repo" },
                    count: { type: "number", description: "จำนวน commits (default 10)" },
                },
                required: ["repo"],
            },
        },
        {
            name: "git_pull",
            description: "ดึงโค้ดล่าสุดจาก remote",
            inputSchema: {
                type: "object",
                properties: {
                    repo: { type: "string", description: "path ของ repo" },
                    remote: { type: "string", description: "remote name (default: origin)" },
                    branch: { type: "string", description: "branch name (default: current)" },
                },
                required: ["repo"],
            },
        },
        {
            name: "git_checkout",
            description: "สลับ branch",
            inputSchema: {
                type: "object",
                properties: {
                    repo: { type: "string", description: "path ของ repo" },
                    branch: { type: "string", description: "ชื่อ branch ที่ต้องการ" },
                },
                required: ["repo", "branch"],
            },
        },
        {
            name: "create_branch",
            description: "สร้าง branch ใหม่",
            inputSchema: {
                type: "object",
                properties: {
                    repo: { type: "string", description: "path ของ repo" },
                    branch: { type: "string", description: "ชื่อ branch ใหม่" },
                    from: { type: "string", description: "สร้างจาก branch ไหน (default: current)" },
                },
                required: ["repo", "branch"],
            },
        },
        {
            name: "git_diff",
            description: "แสดง diff ของไฟล์ที่เปลี่ยนแปลง",
            inputSchema: {
                type: "object",
                properties: {
                    repo: { type: "string", description: "path ของ repo" },
                    file: { type: "string", description: "path ไฟล์ (optional, แสดงทั้งหมดถ้าไม่ระบุ)" },
                    staged: { type: "boolean", description: "แสดง staged diff (default: false)" },
                },
                required: ["repo"],
            },
        },
        {
            name: "git_add",
            description: "Stage ไฟล์เข้า index",
            inputSchema: {
                type: "object",
                properties: {
                    repo: { type: "string", description: "path ของ repo" },
                    files: {
                        type: "array",
                        items: { type: "string" },
                        description: "รายชื่อไฟล์ หรือ ['.'] สำหรับทั้งหมด",
                    },
                },
                required: ["repo", "files"],
            },
        },
        {
            name: "git_commit",
            description: "Commit การเปลี่ยนแปลง",
            inputSchema: {
                type: "object",
                properties: {
                    repo: { type: "string", description: "path ของ repo" },
                    message: { type: "string", description: "commit message" },
                },
                required: ["repo", "message"],
            },
        },
        {
            name: "git_push",
            description: "Push ขึ้น remote",
            inputSchema: {
                type: "object",
                properties: {
                    repo: { type: "string", description: "path ของ repo" },
                    remote: { type: "string", description: "remote name (default: origin)" },
                    branch: { type: "string", description: "branch (default: current)" },
                },
                required: ["repo"],
            },
        },
        {
            name: "list_branches",
            description: "แสดง branch ทั้งหมด",
            inputSchema: {
                type: "object",
                properties: {
                    repo: { type: "string", description: "path ของ repo" },
                    all: { type: "boolean", description: "รวม remote branches (default: false)" },
                },
                required: ["repo"],
            },
        },
        {
            name: "run_tests",
            description: "รัน test ใน project",
            inputSchema: {
                type: "object",
                properties: {
                    repo: { type: "string", description: "path ของ repo/project" },
                    command: { type: "string", description: "คำสั่ง (default: npm test)" },
                },
                required: ["repo"],
            },
        },
        {
            name: "build_project",
            description: "Build project",
            inputSchema: {
                type: "object",
                properties: {
                    repo: { type: "string", description: "path ของ repo/project" },
                    command: { type: "string", description: "คำสั่ง (default: npm run build)" },
                },
                required: ["repo"],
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
            // ── git_status ─────────────────────────────────────────────
            case "git_status": {
                const git = getGit(a.repo);
                const status = await git.status();
                const result = {
                    branch: status.current,
                    tracking: status.tracking,
                    ahead: status.ahead,
                    behind: status.behind,
                    staged: status.staged,
                    modified: status.modified,
                    not_added: status.not_added,
                    deleted: status.deleted,
                    conflicted: status.conflicted,
                    isClean: status.isClean(),
                };
                return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
            }
            // ── git_log ────────────────────────────────────────────────
            case "git_log": {
                const git = getGit(a.repo);
                const count = Number(a.count ?? 10);
                const log = await git.log({ maxCount: count });
                const commits = log.all.map((c) => ({
                    hash: c.hash.slice(0, 8),
                    date: c.date,
                    author: c.author_name,
                    message: c.message,
                }));
                return { content: [{ type: "text", text: JSON.stringify(commits, null, 2) }] };
            }
            // ── git_pull ───────────────────────────────────────────────
            case "git_pull": {
                const git = getGit(a.repo);
                const remote = a.remote ?? "origin";
                const branch = a.branch ?? undefined;
                const result = branch
                    ? await git.pull(remote, branch)
                    : await git.pull();
                return {
                    content: [{
                            type: "text",
                            text: `✅ Pull สำเร็จ\nFiles changed: ${result.files.length}\nInsertions: ${result.insertions}\nDeletions: ${result.deletions}`,
                        }],
                };
            }
            // ── git_checkout ───────────────────────────────────────────
            case "git_checkout": {
                const git = getGit(a.repo);
                await git.checkout(a.branch);
                return { content: [{ type: "text", text: `✅ Switched to branch: ${a.branch}` }] };
            }
            // ── create_branch ──────────────────────────────────────────
            case "create_branch": {
                const git = getGit(a.repo);
                if (a.from)
                    await git.checkout(a.from);
                await git.checkoutLocalBranch(a.branch);
                return { content: [{ type: "text", text: `✅ Created and switched to branch: ${a.branch}` }] };
            }
            // ── git_diff ───────────────────────────────────────────────
            case "git_diff": {
                const git = getGit(a.repo);
                const opts = a.staged ? ["--staged"] : [];
                const diff = a.file
                    ? await git.diff([...opts, "--", a.file])
                    : await git.diff(opts);
                const preview = diff.length > 5000 ? diff.slice(0, 5000) + "\n...(truncated)" : diff;
                return { content: [{ type: "text", text: preview || "(No changes)" }] };
            }
            // ── git_add ────────────────────────────────────────────────
            case "git_add": {
                const git = getGit(a.repo);
                const files = a.files;
                await git.add(files);
                return { content: [{ type: "text", text: `✅ Staged: ${files.join(", ")}` }] };
            }
            // ── git_commit ─────────────────────────────────────────────
            case "git_commit": {
                const git = getGit(a.repo);
                const result = await git.commit(a.message);
                return {
                    content: [{
                            type: "text",
                            text: `✅ Committed: ${result.commit}\nBranch: ${result.branch}\nSummary: ${JSON.stringify(result.summary)}`,
                        }],
                };
            }
            // ── git_push ───────────────────────────────────────────────
            case "git_push": {
                const git = getGit(a.repo);
                const remote = a.remote ?? "origin";
                const branch = a.branch ?? undefined;
                await (branch ? git.push(remote, branch) : git.push());
                return { content: [{ type: "text", text: `✅ Pushed to ${remote}` }] };
            }
            // ── list_branches ──────────────────────────────────────────
            case "list_branches": {
                const git = getGit(a.repo);
                const branches = await git.branch(a.all ? ["-a"] : []);
                const list = Object.values(branches.branches).map((b) => ({
                    name: b.name,
                    current: b.current,
                    commit: b.commit.slice(0, 8),
                    label: b.label,
                }));
                return { content: [{ type: "text", text: JSON.stringify(list, null, 2) }] };
            }
            // ── run_tests ──────────────────────────────────────────────
            case "run_tests": {
                const cmd = a.command ?? "npm test";
                const output = run(cmd, a.repo);
                return { content: [{ type: "text", text: output }] };
            }
            // ── build_project ──────────────────────────────────────────
            case "build_project": {
                const cmd = a.command ?? "npm run build";
                const output = run(cmd, a.repo);
                return { content: [{ type: "text", text: output }] };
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
    process.stderr.write("✅ Git MCP Server started\n");
}
main().catch((err) => {
    process.stderr.write(`Fatal: ${err}\n`);
    process.exit(1);
});
