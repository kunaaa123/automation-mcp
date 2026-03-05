import { spawn, ChildProcess } from "child_process";
import path from "path";

const AG = "C:\\Users\\Gnis_ha\\Desktop\\AG";

// ─── MCP Server config ────────────────────────────────────────────────────────

const MCP_SERVERS: Record<string, { cmd: string; args: string[]; env?: Record<string, string> }> = {
  system: {
    cmd: "node",
    args: [path.join(AG, "system-mcp\\dist\\index.js")],
  },
  git: {
    cmd: "node",
    args: [path.join(AG, "git-mcp\\dist\\index.js")],
  },
  "log-analyzer": {
    cmd: "node",
    args: [path.join(AG, "log-analyzer-mcp\\dist\\index.js")],
  },
  mysql: {
    cmd: "node",
    args: [path.join(AG, "mysql-mcp\\dist\\index.js")],
    env: {
      MYSQL_HOST: process.env.MYSQL_HOST || "127.0.0.1",
      MYSQL_PORT: process.env.MYSQL_PORT || "3306",
      MYSQL_USER: process.env.MYSQL_USER || "root",
      MYSQL_PASSWORD: process.env.MYSQL_PASSWORD || "root",
      MYSQL_DATABASE: process.env.MYSQL_DATABASE || "mcp_hub",
    },
  },
  automation: {
    cmd: "node",
    args: [path.join(AG, "automation-mcp\\dist\\index.js")],
    env: {
      MYSQL_HOST: process.env.MYSQL_HOST || "127.0.0.1",
      MYSQL_PORT: process.env.MYSQL_PORT || "3306",
      MYSQL_USER: process.env.MYSQL_USER || "root",
      MYSQL_PASSWORD: process.env.MYSQL_PASSWORD || "root",
      BACKUP_DIR: process.env.BACKUP_DIR || "C:\\Backups\\mysql",
    },
  },
  edge: {
    cmd: "node",
    args: [path.join(AG, "edge-mcp\\dist\\index.js")],
  },
};

// ─── Types ────────────────────────────────────────────────────────────────────

export interface MCPTool {
  name: string;
  description: string;
  inputSchema: object;
  serverName: string; // which server owns this tool
}

// ─── MCP JSON-RPC client (stdio) ──────────────────────────────────────────────

class MCPClient {
  private proc: ChildProcess | null = null;
  private buffer = "";
  private pending = new Map<number, (res: any) => void>();
  private idCounter = 1;
  private ready = false;
  private tools: MCPTool[] = [];

  constructor(private name: string, private config: (typeof MCP_SERVERS)[string]) {}

  async connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.proc = spawn(this.config.cmd, this.config.args, {
        env: { ...process.env, ...(this.config.env || {}) },
        stdio: ["pipe", "pipe", "pipe"],
      });

      this.proc.stderr?.on("data", (d) => {
        // silently ignore stderr from MCP servers
      });

      this.proc.stdout?.on("data", (chunk: Buffer) => {
        this.buffer += chunk.toString();
        const lines = this.buffer.split("\n");
        this.buffer = lines.pop() || "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const msg = JSON.parse(trimmed);
            if (msg.id !== undefined && this.pending.has(msg.id)) {
              const cb = this.pending.get(msg.id)!;
              this.pending.delete(msg.id);
              cb(msg);
            }
          } catch {
            // ignore non-JSON lines
          }
        }
      });

      this.proc.on("error", reject);

      // Initialize handshake
      this.sendRpc("initialize", {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "lark-gateway", version: "1.0.0" },
      })
        .then(async () => {
          this.ready = true;
          await this.sendRpc("notifications/initialized", {}).catch(() => {});
          resolve();
        })
        .catch(reject);
    });
  }

  private sendRpc(method: string, params: unknown): Promise<any> {
    return new Promise((resolve, reject) => {
      const id = this.idCounter++;
      const msg = JSON.stringify({ jsonrpc: "2.0", id, method, params });

      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timeout: ${method} on ${this.name}`));
      }, 10000);

      this.pending.set(id, (res) => {
        clearTimeout(timer);
        if (res.error) reject(new Error(res.error.message));
        else resolve(res.result);
      });

      this.proc?.stdin?.write(msg + "\n");
    });
  }

  async listTools(): Promise<MCPTool[]> {
    if (!this.ready) return [];
    try {
      const result = await this.sendRpc("tools/list", {});
      this.tools = (result.tools || []).map((t: any) => ({
        name: t.name,
        description: t.description || "",
        inputSchema: t.inputSchema || {},
        serverName: this.name,
      }));
      return this.tools;
    } catch {
      return [];
    }
  }

  async callTool(toolName: string, args: Record<string, unknown>): Promise<string> {
    if (!this.ready) throw new Error(`Server ${this.name} not ready`);
    const result = await this.sendRpc("tools/call", { name: toolName, arguments: args });
    // Extract text content from MCP response
    if (result?.content) {
      const texts = result.content
        .filter((c: any) => c.type === "text")
        .map((c: any) => c.text);
      return texts.join("\n");
    }
    return JSON.stringify(result);
  }

  disconnect() {
    this.proc?.kill();
  }
}

// ─── Manager ──────────────────────────────────────────────────────────────────

class MCPManager {
  private clients = new Map<string, MCPClient>();
  private allTools: MCPTool[] = [];

  async init(): Promise<void> {
    console.log("[MCP] Connecting to all MCP servers...");
    const entries = Object.entries(MCP_SERVERS);

    await Promise.all(
      entries.map(async ([name, config]) => {
        const client = new MCPClient(name, config);
        try {
          await client.connect();
          const tools = await client.listTools();
          this.clients.set(name, client);
          this.allTools.push(...tools);
          console.log(`[MCP] ✅ ${name}: ${tools.length} tools`);
        } catch (err: any) {
          console.warn(`[MCP] ⚠️  ${name}: ${err.message}`);
        }
      })
    );

    console.log(`[MCP] Total tools available: ${this.allTools.length}`);
  }

  getTools(): MCPTool[] {
    return this.allTools;
  }

  async callTool(toolName: string, args: Record<string, unknown>): Promise<string> {
    const tool = this.allTools.find((t) => t.name === toolName);
    if (!tool) throw new Error(`Tool not found: ${toolName}`);

    const client = this.clients.get(tool.serverName);
    if (!client) throw new Error(`Server not ready: ${tool.serverName}`);

    return client.callTool(toolName, args);
  }

  shutdown() {
    this.clients.forEach((c) => c.disconnect());
  }
}

export const mcpManager = new MCPManager();
