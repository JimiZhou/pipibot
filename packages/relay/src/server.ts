/**
 * PiPiBot — Clean-room MIT implementation.
 * Copyright (c) 2026 JimiZhou & PipiBot Contributors. Licensed under the MIT License.
 *
 * @pipibot/relay - server.ts
 * Zero-Knowledge E2EE Relay Server + Encrypted WebRTC Signaling + Optional UDP STUN Reflector
 * + Universal Mobile 5-Tab PWA Static Host (`https://pipibot.jimizhou.com`).
 *
 * Security & Multi-Tenant Protections:
 * - Honors `CF-Connecting-IP` / `X-Forwarded-For` behind Cloudflare Tunnel (`127.0.0.1:9191`).
 * - Per-IP concurrent connection cap, per-host client cap, sliding-window message rate limit,
 *   frame size cap (512KB), heartbeat idle reaper, and optional invite keys (`PIPIBOT_RELAY_INVITE_KEYS`).
 */

import { createHash, randomUUID } from 'node:crypto';
import dgram, { type Socket as UdpSocket } from 'node:dgram';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PipiAuthService, type AuthServiceOptions, type DevicePlatformKind, type ManagedHandoffHarness, type ManagedHandoffRecord, type ManagedNodePolicy, type OAuthProviderKind, type PipiDeviceRecord } from './auth.ts';
import { handleStatelessHubMcpRequest, type HubMcpToolCallResult } from './mcp-hub.ts';
import { PIPIBOT_EDGE_CLI_VERSION, renderAdaptiveInstallScript, renderPosixEdgeAgent, renderPythonLiteAgent } from './edge-bundle.ts';
import { renderBrandDownloadHTML, renderBrandFeaturesHTML, renderBrandLandingHTML } from './landing-page.ts';
import { renderLoginAndDevicesHTML } from './login-page.ts';
import { renderOAuthConsentHTML } from './oauth-consent-page.ts';
import { renderUniversalIconSVG, renderUniversalManifest, renderUniversalPWAHTML } from './pwa-bundle.ts';
import { acceptWebSocketUpgrade, extractClientIp, type MinimalWebSocket } from './ws-minimal.ts';

const PUBLIC_ASSET_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const STATIC_ASSET_MIME: Record<string, string> = {
  png: 'image/png',
  svg: 'image/svg+xml; charset=utf-8',
  webp: 'image/webp',
  jpg: 'image/jpeg',
};
const MANAGED_MODEL_HARNESSES = ['codex', 'agy', 'claude-code', 'pi', 'omp', 'opencode'];

function parseManagedNodeSettings(body: Record<string, unknown> | null): Omit<ManagedNodePolicy, 'revision'> | null {
  if (!body || typeof body.autoUpgrade !== 'boolean' ||
      !body.models || typeof body.models !== 'object' || Array.isArray(body.models)) return null;
  const models: Record<string, string> = {};
  for (const [harness, value] of Object.entries(body.models)) {
    if (!MANAGED_MODEL_HARNESSES.includes(harness) || typeof value !== 'string') return null;
    const model = value.trim();
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:/@+-]{0,159}$/.test(model)) return null;
    models[harness] = model;
  }
  return { models, autoUpgrade: body.autoUpgrade };
}

function parseHandoffHarnesses(input: unknown): ManagedHandoffHarness[] | undefined {
  if (!Array.isArray(input)) return undefined;
  return input.slice(0, 16).flatMap((harness) => {
    if (!harness || typeof harness.id !== 'string' || !/^[a-z0-9_-]{1,48}$/.test(harness.id) || harness.id === 'ollama' ||
        typeof harness.name !== 'string' || !Array.isArray(harness.supportedModes)) return [];
    return [{
      id: harness.id,
      name: harness.name.slice(0, 80),
      supportedModes: harness.supportedModes.filter((mode: unknown) => mode === 'cli' || mode === 'acp' || mode === 'tui'),
    }];
  });
}

function parseQueuedHandoff(userId: string, body: Record<string, unknown> | null) {
  if (!body) return null;
  const { id, taskId, sourceHostId, sourceSessionId, targetHostId, agent, envelope } = body;
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) ||
      typeof taskId !== 'string' || !/^[a-f0-9-]{36}$/.test(taskId) ||
      typeof sourceHostId !== 'string' || typeof sourceSessionId !== 'string' || !/^agt_[a-f0-9-]{8,36}$/.test(sourceSessionId) ||
      typeof targetHostId !== 'string' || sourceHostId === targetHostId || typeof agent !== 'string' ||
      !envelope || typeof envelope !== 'object') return null;
  const frame = envelope as Record<string, unknown>;
  if (frame.hostId !== targetHostId || frame.clientId !== 'handoff_' + id || frame.sid !== id || frame.seq !== 1 || frame.dir !== 'c2h' ||
      typeof frame.nonce !== 'string' || typeof frame.ct !== 'string' || typeof frame.clientPubKey !== 'string') return null;
  return { id, taskId, sourceHostId, sourceSessionId, targetHostId, agent, envelope: frame, userId };
}

export interface RelayServerOptions {
  host?: string;
  port?: number;
  stunUdpPort?: number; // 0 or undefined = disabled; e.g. 3478 to enable built-in RFC 5389 UDP STUN binding reflector
  maxConnectionsPerIp?: number;
  maxClientsPerHost?: number;
  maxMessagesPerMinutePerConn?: number;
  maxFrameBytes?: number;
  inviteKeys?: string[];
  idleTimeoutMs?: number;
  auth?: AuthServiceOptions;
}

interface HostRoom {
  hostId: string;
  hostSocket: MinimalWebSocket | null;
  clients: Map<string, MinimalWebSocket>;
  lastActiveAt: number;
}

const mcpVersions = ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const OBSERVE_MCP_TOOLS: Record<string, true> = {
  node_info: true,
  system_info: true,
  file_info: true,
  list_sessions: true,
  get_session: true,
  read_file: true,
  read_lines: true,
  search_text: true,
  search_files: true,
  list_directory: true,
  git_status: true,
  git_diff: true,
  get_clipboard: true,
  search_tools: true,
};

interface DirectMcpToolDef {
  name: string;
  description: string;
  observe?: boolean;
  properties: Record<string, unknown>;
  required?: string[];
}

const DIRECT_MCP_TOOLS: DirectMcpToolDef[] = [
  {
    name: 'node_info',
    observe: true,
    description: 'Inspect target device identity, OS, workspace path, capabilities, and available tools.',
    properties: { device: { type: 'string', description: 'Optional hostId, device name, or "auto"' } },
  },
  {
    name: 'system_info',
    observe: true,
    description: 'Inspect CPU cores, memory, uptime, OS version, and workspace Git branch on the target device.',
    properties: { device: { type: 'string', description: 'Optional hostId, device name, or "auto"' } },
  },
  {
    name: 'list_directory',
    observe: true,
    description: 'List directory entries on the target device (defaults to workspace; supports ~/ paths).',
    properties: {
      path: { type: 'string', description: 'Directory path (optional)' },
      device: { type: 'string', description: 'Optional hostId, device name, or "auto"' },
    },
  },
  {
    name: 'read_file',
    observe: true,
    description: 'Read a UTF-8 text file on the target device (up to 64 KiB).',
    properties: {
      path: { type: 'string', description: 'File path (absolute, ~/..., or relative to workspace)' },
      device: { type: 'string', description: 'Optional hostId, device name, or "auto"' },
    },
    required: ['path'],
  },
  {
    name: 'search_files',
    observe: true,
    description: 'Search filenames or file contents under a directory on the target device.',
    properties: {
      query: { type: 'string', description: 'Filename substring or literal text' },
      path: { type: 'string', description: 'Root directory (optional)' },
      mode: { type: 'string', enum: ['name', 'content'], description: 'Search mode (default name)' },
      device: { type: 'string', description: 'Optional hostId, device name, or "auto"' },
    },
    required: ['query'],
  },
  {
    name: 'git_status',
    observe: true,
    description: 'Inspect Git branch and modified files on the target device.',
    properties: {
      cwd: { type: 'string', description: 'Optional repository directory' },
      device: { type: 'string', description: 'Optional hostId, device name, or "auto"' },
    },
  },
  {
    name: 'git_diff',
    observe: true,
    description: 'Inspect unstaged Git diff on the target device.',
    properties: {
      cwd: { type: 'string', description: 'Optional repository directory' },
      device: { type: 'string', description: 'Optional hostId, device name, or "auto"' },
    },
  },
  {
    name: 'get_clipboard',
    observe: true,
    description: 'Read plain-text clipboard contents from the target Mac.',
    properties: { device: { type: 'string', description: 'Optional hostId, device name, or "auto"' } },
  },
  {
    name: 'run_shell',
    description: 'Execute a shell command on the target device and return stdout, stderr, and exitCode.',
    properties: {
      command: { type: 'string', description: 'Shell command to execute' },
      cwd: { type: 'string', description: 'Optional working directory' },
      device: { type: 'string', description: 'Optional hostId, device name, or "auto"' },
    },
    required: ['command'],
  },
  {
    name: 'write_file',
    description: 'Create or overwrite a UTF-8 file on the target device.',
    properties: {
      path: { type: 'string', description: 'Destination file path' },
      content: { type: 'string', description: 'UTF-8 content to write' },
      device: { type: 'string', description: 'Optional hostId, device name, or "auto"' },
    },
    required: ['path', 'content'],
  },
  {
    name: 'replace_text',
    description: 'Replace one exact unique text match in a UTF-8 file on the target device.',
    properties: {
      path: { type: 'string', description: 'File path' },
      before: { type: 'string', description: 'Exact existing text' },
      after: { type: 'string', description: 'Replacement text' },
      device: { type: 'string', description: 'Optional hostId, device name, or "auto"' },
    },
    required: ['path', 'before', 'after'],
  },
  {
    name: 'create_directory',
    description: 'Create a directory and missing parent folders on the target device.',
    properties: {
      path: { type: 'string', description: 'Directory path' },
      device: { type: 'string', description: 'Optional hostId, device name, or "auto"' },
    },
    required: ['path'],
  },
  {
    name: 'set_clipboard',
    description: 'Copy plain text into the target Mac clipboard.',
    properties: {
      text: { type: 'string', description: 'Text to copy' },
      device: { type: 'string', description: 'Optional hostId, device name, or "auto"' },
    },
    required: ['text'],
  },
  {
    name: 'open_app',
    description: 'Open an application, URL, or file path on the target Mac.',
    properties: {
      target: { type: 'string', description: 'App name (e.g. Safari, Finder), URL, or file path' },
      device: { type: 'string', description: 'Optional hostId, device name, or "auto"' },
    },
    required: ['target'],
  },
  {
    name: 'send_notification',
    description: 'Display a native desktop notification on the target Mac.',
    properties: {
      title: { type: 'string', description: 'Notification title' },
      message: { type: 'string', description: 'Notification body' },
      device: { type: 'string', description: 'Optional hostId, device name, or "auto"' },
    },
    required: ['message'],
  },
];

const DIRECT_MCP_TOOL_MAP: Record<string, DirectMcpToolDef> = Object.fromEntries(
  DIRECT_MCP_TOOLS.map((t) => [t.name, t]),
);

const MCP_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id, MCP-Protocol-Version',
};

interface ConnMeta {
  ws: MinimalWebSocket;
  ip: string;
  role?: 'host' | 'client';
  hostId?: string;
  clientId?: string;
  direct?: string[];
  managedNode?: { userId: string; version: string; mcpAdmin: boolean; appliedRevision?: number; autoUpgradeEnabled?: boolean };
  mcpDigests?: Set<string>;
  mcpPending?: Map<string, (status: number, body: unknown) => void>;
  windowStartMs: number;
  windowMsgCount: number;
  lastSeenAt: number;
}

interface EdgeTask {
  id: string;
  command: string;
  timeoutMs: number;
  cwd?: string;
  resolve: (res: { ok: boolean; exitCode: number; stdout: string; stderr: string }) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface EdgeNodeState {
  version?: string;
  hostId: string;
  userId: string;
  hostName: string;
  arch: string;
  memMB: number;
  uptimeSeconds: number;
  workspacePath: string;
  mode: 'lite' | 'edge';
  lastSeenAt: number;
  queue: EdgeTask[];
  inflight: Map<string, EdgeTask>;
  waiter?: (task: EdgeTask | null) => void;
}

export class PipiE2EERelayServer {
  private readonly options: Required<Omit<RelayServerOptions, 'auth'>>;
  private readonly auth: PipiAuthService;
  private readonly rooms = new Map<string, HostRoom>();
  private readonly edgeNodes = new Map<string, EdgeNodeState>();
  private readonly conns = new Map<string, ConnMeta>();
  private readonly ipConnCount = new Map<string, number>();
  private readonly inviteKeySet: Set<string>;
  private httpServer: Server | null = null;
  private stunSocket: UdpSocket | null = null;
  private reaperTimer: ReturnType<typeof setInterval> | null = null;
  private totalEnvelopesRelayed = 0;
  private totalRateLimited = 0;

  constructor(options?: RelayServerOptions) {
    this.options = {
      host: options?.host ?? '127.0.0.1',
      port: options?.port ?? 9191,
      stunUdpPort: options?.stunUdpPort ?? 0,
      maxConnectionsPerIp: options?.maxConnectionsPerIp ?? 24,
      maxClientsPerHost: options?.maxClientsPerHost ?? 12,
      maxMessagesPerMinutePerConn: options?.maxMessagesPerMinutePerConn ?? 3000,
      maxFrameBytes: options?.maxFrameBytes ?? 512 * 1024,
      inviteKeys: options?.inviteKeys ?? [],
      idleTimeoutMs: options?.idleTimeoutMs ?? 120_000,
    };
    this.auth = new PipiAuthService(options?.auth);
    this.inviteKeySet = new Set(this.options.inviteKeys.map((k) => k.trim()).filter(Boolean));
  }

  getAuthService(): PipiAuthService {
    return this.auth;
  }

  private deviceDirectory(userId: string) {
    return this.auth.listDevices(userId, this.getOnlineHostIds()).map((device) => {
      const edge = this.edgeNodes.get(device.hostId);
      if (device.hostPubKey === 'edge-https' && edge?.userId === userId) {
        return { ...device, runtime: { role: edge.mode, version: edge.version, arch: edge.arch,
          memoryMB: edge.memMB, tags: [], tools: ['system.info', 'disk.usage', 'uptime'] } };
      }
      const socket = this.rooms.get(device.hostId)?.hostSocket;
      const connection = socket && this.conns.get(socket.id);
      return connection?.managedNode?.userId === userId ? { ...device, direct: connection.direct } : device;
    });
  }

  private getOnlineHostIds(): Set<string> {
    const online = new Set<string>();
    const now = Date.now();
    for (const room of this.rooms.values()) {
      if (room.hostSocket && room.hostSocket.readyState === 'open') {
        online.add(room.hostId);
      }
    }
    for (const edge of this.edgeNodes.values()) {
      if (now - edge.lastSeenAt < 45_000) {
        online.add(edge.hostId);
      }
    }
    return online;
  }

  getStats(): {
    onlineHosts: number;
    onlineClients: number;
    activeConnections: number;
    totalEnvelopesRelayed: number;
    totalRateLimited: number;
    inviteOnly: boolean;
  } {
    let onlineHosts = 0;
    let onlineClients = 0;
    for (const room of this.rooms.values()) {
      if (room.hostSocket && room.hostSocket.readyState === 'open') onlineHosts += 1;
      onlineClients += room.clients.size;
    }
    return {
      onlineHosts,
      onlineClients,
      activeConnections: this.conns.size,
      totalEnvelopesRelayed: this.totalEnvelopesRelayed,
      totalRateLimited: this.totalRateLimited,
      inviteOnly: this.inviteKeySet.size > 0,
    };
  }

  async start(): Promise<{ host: string; port: number; stunPort: number }> {
    const server = createServer((req, res) => {
      void this.handleHttp(req, res);
    });

    server.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.pathname !== '/ws') {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }

      const ip = extractClientIp(req);
      const currentForIp = this.ipConnCount.get(ip) ?? 0;
      if (currentForIp >= this.options.maxConnectionsPerIp) {
        this.totalRateLimited += 1;
        socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
        socket.destroy();
        return;
      }

      const ws = acceptWebSocketUpgrade(req, socket, head, this.options.maxFrameBytes);
      if (!ws) return;

      this.ipConnCount.set(ip, currentForIp + 1);
      const meta: ConnMeta = {
        ws,
        ip,
        windowStartMs: Date.now(),
        windowMsgCount: 0,
        lastSeenAt: Date.now(),
      };
      this.conns.set(ws.id, meta);

      ws.onMessage((text) => this.handleWsMessage(meta, text));
      ws.onClose(() => this.handleWsClose(meta));
    });

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.options.port, this.options.host, () => {
        server.off('error', reject);
        resolve();
      });
    });

    this.httpServer = server;
    const addr = server.address() as AddressInfo;

    let boundStunPort = 0;
    if (this.options.stunUdpPort > 0) {
      boundStunPort = await this.startStunReflector(this.options.stunUdpPort);
    }

    this.reaperTimer = setInterval(() => {
      this.reapIdleConnections();
    }, 30_000);
    this.reaperTimer.unref?.();

    return { host: this.options.host, port: addr.port, stunPort: boundStunPort };
  }

  async stop(): Promise<void> {
    if (this.reaperTimer) {
      clearInterval(this.reaperTimer);
      this.reaperTimer = null;
    }
    for (const meta of this.conns.values()) {
      meta.ws.close(1001, 'Relay shutting down');
    }
    for (const edge of this.edgeNodes.values()) {
      if (edge.waiter) edge.waiter(null);
      for (const t of edge.queue) clearTimeout(t.timer);
      for (const t of edge.inflight.values()) clearTimeout(t.timer);
    }
    this.edgeNodes.clear();
    this.conns.clear();
    this.rooms.clear();
    this.ipConnCount.clear();

    if (this.stunSocket) {
      await new Promise<void>((resolve) => this.stunSocket!.close(() => resolve()));
      this.stunSocket = null;
    }
    if (this.httpServer) {
      await new Promise<void>((resolve) => this.httpServer!.close(() => resolve()));
      this.httpServer = null;
    }
  }

  private extractSessionToken(req: IncomingMessage): string | null {
    const authHeader = String(req.headers.authorization ?? '').trim();
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      return authHeader.slice(7).trim() || null;
    }
    const cookieHeader = String(req.headers.cookie ?? '');
    for (const part of cookieHeader.split(';')) {
      const [k, ...rest] = part.trim().split('=');
      if (k === 'pipibot_session') {
        return decodeURIComponent(rest.join('='));
      }
    }
    return null;
  }

  private async readBodyText(req: IncomingMessage, maxBytes = 64 * 1024): Promise<string> {
    return await new Promise((resolve, reject) => {
      let total = 0;
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > maxBytes) {
          reject(new Error('body_too_large'));
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  private async readJsonBody(req: IncomingMessage, maxBytes?: number): Promise<Record<string, unknown>> {
    try {
      const text = await this.readBodyText(req, maxBytes);
      if (!text.trim()) return {};
      return JSON.parse(text) as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  private sendJson(res: ServerResponse, status: number, body: unknown, extraHeaders?: Record<string, string>): void {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...(extraHeaders ?? {}) });
    res.end(JSON.stringify(body));
  }

  private resolveRequestOrigin(req: IncomingMessage): string {
    const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0]?.trim() || 'http';
    const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '127.0.0.1').split(',')[0]?.trim();
    return `${proto}://${host}`;
  }

  private applyMcpCors(res: ServerResponse): void {
    for (const [k, v] of Object.entries(MCP_CORS_HEADERS)) res.setHeader(k, v);
  }

  private resolveOnlineMcpHost(
    devices: Array<PipiDeviceRecord & { isOnline: boolean }>,
    requested: string,
  ): {
    target?: PipiDeviceRecord & { isOnline: boolean };
    meta?: ConnMeta;
    onlineHosts: Array<PipiDeviceRecord & { isOnline: boolean }>;
  } {
    const onlineHosts = devices.filter((d) => {
      const sock = this.rooms.get(d.hostId)?.hostSocket;
      const meta = sock && this.conns.get(sock.id);
      return Boolean(meta?.managedNode && meta.role === 'host' && meta.ws.readyState === 'open');
    });
    const q = requested.trim().toLowerCase();
    const target = !q || q === 'auto'
      ? onlineHosts[0]
      : onlineHosts.find((d) => d.hostId.toLowerCase() === q || d.name.toLowerCase() === q);
    if (!target) return { onlineHosts };
    const sock = this.rooms.get(target.hostId)?.hostSocket;
    const meta = sock ? this.conns.get(sock.id) : undefined;
    return { target, meta, onlineHosts };
  }

  /**
   * Account-level aggregated MCP gateway (`POST /mcp`) with standard OAuth 2.1 discovery
   * (RFC 9728 `WWW-Authenticate` challenge for Gemini, ChatGPT, Claude Connectors) and
   * direct 1-hop node tools plus `list_devices` / `list_device_tools` / `call_device_tool`.
   */
  private async handleAccountMcp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    this.applyMcpCors(res);
    const origin = this.resolveRequestOrigin(req);
    const wwwAuth = `Bearer realm="PiPiBot MCP", resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="mcp:control"`;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, MCP_CORS_HEADERS).end();
      return;
    }
    if (req.method === 'DELETE') {
      res.writeHead(204, MCP_CORS_HEADERS).end();
      return;
    }

    const rawBearer = this.extractSessionToken(req);
    const hubAuth = this.auth.authenticateMcpKey(rawBearer);
    const user = hubAuth?.user ?? this.auth.authenticateToken(rawBearer);
    if (!user) {
      console.log(`[pipibot-mcp-hub] ${req.method} /mcp -> 401 unauthorized`);
      return this.sendJson(res, 401, { error: 'invalid_token' }, { ...MCP_CORS_HEADERS, 'WWW-Authenticate': wwwAuth });
    }

    if (req.method !== 'POST') {
      return this.sendJson(
        res,
        405,
        { error: 'Method Not Allowed (stateless Streamable HTTP MCP)' },
        { ...MCP_CORS_HEADERS, Allow: 'POST, OPTIONS, DELETE' },
      );
    }

    const pinnedHostId = hubAuth?.key.targetHostId;
    const readOnlyKey = hubAuth?.key.scope === 'observe';
    let rpc: { method?: string; params?: { name?: string } };
    try {
      rpc = JSON.parse(await this.readBodyText(req));
    } catch (error) {
      if (error instanceof Error && error.message === 'body_too_large') return this.sendJson(res, 413, { error: error.message }, MCP_CORS_HEADERS);
      return this.sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, MCP_CORS_HEADERS);
    }
    console.log(`[pipibot-mcp-hub] POST /mcp method=${rpc?.method ?? 'unknown'}${rpc?.method === 'tools/call' ? ` tool=${rpc?.params?.name ?? ''}` : ''} user=${user.email}`);

    // Official @modelcontextprotocol/sdk StreamableHTTPServerTransport requires Accept to include both types.
    const accept = String(req.headers.accept ?? '');
    if (!accept.includes('application/json') || !accept.includes('text/event-stream')) {
      req.headers.accept = 'application/json, text/event-stream';
    }

    const directList = DIRECT_MCP_TOOLS
      .filter((t) => !readOnlyKey || t.observe)
      .map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: {
          type: 'object' as const,
          properties: t.properties,
          ...(t.required?.length ? { required: t.required } : {}),
        },
      }));

    const tools = [
      {
        name: 'list_devices',
        description: 'List all devices under your PiPiBot account with online status, platform, workspace, and capabilities.',
        inputSchema: { type: 'object' as const, properties: {} },
      },
      {
        name: 'list_device_tools',
        description: 'Query the live MCP tools exposed by a specific online device (or "auto").',
        inputSchema: {
          type: 'object' as const,
          properties: {
            device: { type: 'string', description: 'Optional hostId, device name, or "auto"' },
          },
        },
      },
      {
        name: 'project_overview',
        description: 'Inspect a project directory on an online device in ONE call (directory entries, git status/branch/recent commits if git repo, and README/package.json summary). Prefer this over calling list_directory + git_status + git_diff + run_shell separately.',
        inputSchema: {
          type: 'object' as const,
          properties: {
            device: { type: 'string', description: 'Target device hostId, name, or "auto"' },
            cwd: { type: 'string', description: 'Absolute path to the project directory' },
          },
          required: ['cwd'],
        },
      },
      {
        name: 'call_device_tool',
        description: 'Invoke any MCP tool on an online device by hostId, device name, or "auto".',
        inputSchema: {
          type: 'object' as const,
          properties: {
            device: { type: 'string', description: 'Target device hostId, name, or "auto"' },
            tool: { type: 'string', description: 'MCP tool name on the target device' },
            argumentsJson: { type: 'string', description: 'Optional JSON object string of tool arguments, e.g. {"path":"~/Desktop"}' },
            token: { type: 'string', description: 'Optional device MCP grant token (pipi_mcp_...)' },
          },
          required: ['tool'],
        },
      },
      ...directList,
    ];

    const forwardMcpAsync = (meta: ConnectionMeta, payload: Record<string, unknown>): Promise<{ status: number; body: unknown }> =>
      new Promise((resolve) => {
        this.forwardMcp(meta, res, payload, (status, body) => resolve({ status, body }));
      });

    const callTool = async (callName: string, rawArgs: Record<string, unknown>): Promise<HubMcpToolCallResult> => {
      const allDevices = this.deviceDirectory(user.id);
      const devices = pinnedHostId ? allDevices.filter((d) => d.hostId === pinnedHostId) : allDevices;

      if (callName === 'list_devices') {
        const summary = devices.map((d) => {
          const sock = this.rooms.get(d.hostId)?.hostSocket;
          const meta = sock && this.conns.get(sock.id);
          return {
            hostId: d.hostId,
            name: d.name,
            platform: d.platform,
            isOnline: d.isOnline,
            mcpReady: Boolean(meta?.managedNode && meta.ws.readyState === 'open'),
            workspacePath: d.workspacePath ?? null,
            capabilities: d.capabilities,
            tools: d.runtime?.tools ?? [],
          };
        });
        return { content: [{ type: 'text', text: JSON.stringify({ devices: summary, pinnedHostId: pinnedHostId ?? null }) }] };
      }

      if (callName === 'list_device_tools') {
        const query = String(rawArgs.device ?? pinnedHostId ?? 'auto');
        const { meta, onlineHosts } = this.resolveOnlineMcpHost(devices, query);
        if (!meta) {
          return {
            content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'device_offline_or_not_found', requested: query, onlineDevices: onlineHosts.map((d) => ({ hostId: d.hostId, name: d.name, platform: d.platform })) }) }],
          };
        }
        const { status, body } = await forwardMcpAsync(meta, {
          type: 'mcp_request',
          token: '',
          hubAuthorized: true,
          hubScope: readOnlyKey ? 'observe' : 'control',
          method: 'tools/list',
          params: {},
          modern: false,
        });
        if (status !== 200) {
          return { content: [{ type: 'text', text: JSON.stringify({ ok: false, status, body }) }] };
        }
        const { result, error } = body as { result?: object; error?: object };
        if (error) return { content: [{ type: 'text', text: JSON.stringify({ ok: false, error }) }] };
        return { content: [{ type: 'text', text: JSON.stringify(result ?? {}) }] };
      }

      let toolName = '';
      let toolArgs: Record<string, unknown> = {};
      let deviceQuery = '';
      let grantToken = '';

      if (callName === 'project_overview') {
        deviceQuery = String(rawArgs.device ?? pinnedHostId ?? 'auto').trim();
        const cwd = String(rawArgs.cwd ?? '').trim();
        if (!cwd) {
          return { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'cwd is required' }) }] };
        }
        toolName = 'run_shell';
        toolArgs = {
          cwd,
          command: [
            'echo "=== PATH ===" && pwd',
            'echo "=== FILES ===" && ls -la | head -n 60',
            'if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then',
            '  echo "=== GIT_STATUS ===" && git status -sb',
            '  echo "=== GIT_LOG ===" && git log -n 10 --oneline --decorate',
            'else',
            '  echo "=== GIT_STATUS ===" && echo "not_a_git_repo"',
            'fi',
            'for f in package.json README.md readme.md Cargo.toml pyproject.toml Package.swift; do',
            '  if [ -f "$f" ]; then echo "=== FILE:$f ===" && head -n 45 "$f"; fi',
            'done',
          ].join('\n'),
        };
      } else if (callName === 'call_device_tool') {
        deviceQuery = String(rawArgs.device ?? pinnedHostId ?? 'auto').trim();
        toolName = String(rawArgs.tool ?? '').trim();
        if (rawArgs.arguments && typeof rawArgs.arguments === 'object') {
          toolArgs = rawArgs.arguments as Record<string, unknown>;
        } else if (typeof rawArgs.argumentsJson === 'string' && rawArgs.argumentsJson.trim()) {
          try {
            const parsed = JSON.parse(rawArgs.argumentsJson) as unknown;
            toolArgs = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
          } catch {
            toolArgs = {};
          }
        }
        grantToken = typeof rawArgs.token === 'string' ? rawArgs.token : '';
      } else if (DIRECT_MCP_TOOL_MAP[callName]) {
        toolName = callName;
        deviceQuery = String(rawArgs.device ?? pinnedHostId ?? 'auto').trim();
        const { device: _omit, ...rest } = rawArgs;
        toolArgs = rest;
      } else {
        return { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: `Unknown tool: ${callName}` }) }] };
      }

      if (!toolName) {
        return { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'tool is required' }) }] };
      }
      if (readOnlyKey && !OBSERVE_MCP_TOOLS[toolName]) {
        return { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'tool_forbidden_by_readonly_key', tool: toolName }) }] };
      }
      const { meta, onlineHosts } = this.resolveOnlineMcpHost(devices, deviceQuery);
      if (!meta) {
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              ok: false,
              error: 'device_offline_or_not_found',
              requested: deviceQuery,
              onlineDevices: onlineHosts.map((d) => ({ hostId: d.hostId, name: d.name, platform: d.platform })),
            }),
          }],
        };
      }

      const { status, body } = await forwardMcpAsync(meta, {
        type: 'mcp_request',
        token: grantToken,
        hubAuthorized: !grantToken,
        hubScope: readOnlyKey ? 'observe' : 'control',
        method: 'tools/call',
        params: { name: toolName, arguments: toolArgs },
        modern: false,
      });
      if (status !== 200) {
        return { content: [{ type: 'text', text: JSON.stringify({ ok: false, status, body }) }] };
      }
      const { result, error } = body as { result?: { content?: Array<{ type?: string; text?: string }>; isError?: boolean }; error?: object };
      if (error) {
        return { content: [{ type: 'text', text: JSON.stringify({ ok: false, error }) }] };
      }
      const items = Array.isArray(result?.content) ? result.content : [{ type: 'text', text: JSON.stringify(result ?? {}) }];
      return {
        content: items.map((item) => {
          const text = typeof item?.text === 'string' ? item.text : JSON.stringify(item ?? '');
          return {
            type: 'text' as const,
            text: text.length > 24_000 ? `${text.slice(0, 24_000)}\n...[truncated ${text.length - 24_000} chars]` : text,
          };
        }),
      };
    };

    try {
      await handleStatelessHubMcpRequest(req, res, rpc, { tools, callTool });
    } catch (err) {
      console.error('[pipibot-mcp-hub] transport error:', err);
      if (!res.headersSent) {
        this.sendJson(res, 500, { error: 'Internal MCP transport error' }, MCP_CORS_HEADERS);
      }
    }
  }

  private async handleOAuthRoutes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const path = url.pathname;
    const method = (req.method ?? 'GET').toUpperCase();
    const origin = this.resolveRequestOrigin(req);

    if (
      path.startsWith('/.well-known/oauth-') ||
      path === '/.well-known/openid-configuration' ||
      path.startsWith('/oauth/')
    ) {
      this.applyMcpCors(res);
      if (method === 'OPTIONS') {
        res.writeHead(204, MCP_CORS_HEADERS).end();
        return true;
      }
    }

    // RFC 9728 Protected Resource Metadata
    if (
      method === 'GET' &&
      (path === '/.well-known/oauth-protected-resource' ||
        path === '/.well-known/oauth-protected-resource/mcp' ||
        /^\/\.well-known\/oauth-protected-resource\/mcp\/[a-zA-Z0-9_-]{8,64}$/.test(path))
    ) {
      const suffix = path === '/.well-known/oauth-protected-resource'
        ? '/mcp'
        : path.slice('/.well-known/oauth-protected-resource'.length);
      this.sendJson(res, 200, {
        resource: `${origin}${suffix}`,
        authorization_servers: [origin],
        bearer_methods_supported: ['header'],
        scopes_supported: ['mcp:control', 'mcp:read'],
      }, MCP_CORS_HEADERS);
      return true;
    }

    // RFC 8414 Authorization Server Metadata (+ OpenID fallback)
    if (method === 'GET' && (path === '/.well-known/oauth-authorization-server' || path === '/.well-known/openid-configuration')) {
      this.sendJson(res, 200, {
        issuer: origin,
        authorization_endpoint: `${origin}/oauth/authorize`,
        token_endpoint: `${origin}/oauth/token`,
        registration_endpoint: `${origin}/oauth/register`,
        revocation_endpoint: `${origin}/oauth/revoke`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
        code_challenge_methods_supported: ['S256'],
        scopes_supported: ['mcp:control', 'mcp:read'],
      }, MCP_CORS_HEADERS);
      return true;
    }

    // RFC 7591 Dynamic Client Registration
    if (path === '/oauth/register' && method === 'POST') {
      const body = await this.readJsonBody(req);
      const reg = this.auth.registerOAuthClient({
        clientName: typeof body.client_name === 'string' ? body.client_name : undefined,
        redirectUris: body.redirect_uris,
        tokenEndpointAuthMethod: typeof body.token_endpoint_auth_method === 'string' ? body.token_endpoint_auth_method : undefined,
        scope: typeof body.scope === 'string' ? body.scope : undefined,
      });
      if (!reg.ok) {
        this.sendJson(res, 400, { error: reg.error, error_description: reg.description }, MCP_CORS_HEADERS);
        return true;
      }
      this.sendJson(res, 201, {
        client_id: reg.client.clientId,
        ...(reg.clientSecret ? { client_secret: reg.clientSecret, client_secret_expires_at: 0 } : {}),
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_name: reg.client.clientName,
        redirect_uris: reg.client.redirectUris,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: reg.client.tokenEndpointAuthMethod,
        scope: reg.client.scope,
      }, MCP_CORS_HEADERS);
      return true;
    }

    // OAuth 2.1 Consent Page
    if (path === '/oauth/authorize' && method === 'GET') {
      const clientId = url.searchParams.get('client_id') ?? '';
      const redirectUri = url.searchParams.get('redirect_uri') ?? '';
      const responseType = url.searchParams.get('response_type') ?? 'code';
      if (responseType !== 'code') {
        this.sendJson(res, 400, { error: 'unsupported_response_type', error_description: 'Only response_type=code is supported' });
        return true;
      }
      const client = this.auth.getOAuthClient(clientId);
      if (!client || !client.redirectUris.includes(redirectUri)) {
        this.sendJson(res, 400, { error: 'invalid_client', error_description: 'Unknown client_id or unregistered redirect_uri' });
        return true;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(renderOAuthConsentHTML({
        clientId: client.clientId,
        clientName: client.clientName,
        redirectUri,
        state: url.searchParams.get('state') ?? '',
        scope: url.searchParams.get('scope') ?? 'mcp:control',
        codeChallenge: url.searchParams.get('code_challenge') ?? '',
        codeChallengeMethod: url.searchParams.get('code_challenge_method') ?? 'S256',
        resource: url.searchParams.get('resource') ?? '',
      }));
      return true;
    }

    if (path === '/oauth/authorize' && method === 'POST') {
      const user = this.auth.authenticateToken(this.extractSessionToken(req));
      if (!user) {
        this.sendJson(res, 401, { error: 'unauthenticated', error_description: '请先登录 PiPiBot 账号' });
        return true;
      }
      const body = await this.readJsonBody(req);
      const redirectUri = String(body.redirect_uri ?? '');
      const state = String(body.state ?? '');
      const issued = this.auth.createOAuthAuthorizationCode({
        userId: user.id,
        clientId: String(body.client_id ?? ''),
        redirectUri,
        codeChallenge: typeof body.code_challenge === 'string' ? body.code_challenge : undefined,
        codeChallengeMethod: typeof body.code_challenge_method === 'string' ? body.code_challenge_method : undefined,
        scope: typeof body.scope === 'string' ? body.scope : undefined,
        targetHostId: typeof body.target_host_id === 'string' ? body.target_host_id : undefined,
        resource: typeof body.resource === 'string' ? body.resource : undefined,
      });
      if (!issued.ok) {
        this.sendJson(res, 400, { error: issued.error, error_description: issued.description });
        return true;
      }
      const dest = new URL(redirectUri);
      dest.searchParams.set('code', issued.code);
      if (state) dest.searchParams.set('state', state);
      this.sendJson(res, 200, { ok: true, redirectUrl: dest.toString() });
      return true;
    }

    // OAuth 2.1 Token Exchange (form-urlencoded or JSON + Basic auth)
    if (path === '/oauth/token' && method === 'POST') {
      const raw = await this.readBodyText(req);
      const ct = String(req.headers['content-type'] ?? '').toLowerCase();
      let fields: Record<string, string> = {};
      if (ct.includes('application/json')) {
        try {
          const obj = JSON.parse(raw) as Record<string, unknown>;
          for (const [k, v] of Object.entries(obj)) fields[k] = String(v ?? '');
        } catch {
          this.sendJson(res, 400, { error: 'invalid_request', error_description: 'Malformed JSON body' }, MCP_CORS_HEADERS);
          return true;
        }
      } else {
        const sp = new URLSearchParams(raw);
        sp.forEach((v, k) => { fields[k] = v; });
      }
      let clientId = fields.client_id ?? '';
      let clientSecret = fields.client_secret;
      const basicMatch = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(req.headers.authorization ?? '');
      if (basicMatch) {
        const decoded = Buffer.from(basicMatch[1]!, 'base64').toString('utf8');
        const idx = decoded.indexOf(':');
        if (idx >= 0) {
          clientId = clientId || decodeURIComponent(decoded.slice(0, idx));
          clientSecret = clientSecret || decodeURIComponent(decoded.slice(idx + 1));
        }
      }
      const grantType = fields.grant_type ?? '';
      if (grantType === 'authorization_code') {
        const resExchange = this.auth.exchangeOAuthCode({
          code: fields.code ?? '',
          clientId,
          clientSecret,
          redirectUri: fields.redirect_uri,
          codeVerifier: fields.code_verifier,
        });
        if (!resExchange.ok) {
          this.sendJson(res, 400, { error: resExchange.error, error_description: resExchange.description }, MCP_CORS_HEADERS);
          return true;
        }
        this.sendJson(res, 200, {
          access_token: resExchange.accessToken,
          token_type: 'Bearer',
          expires_in: resExchange.expiresIn,
          refresh_token: resExchange.refreshToken,
          scope: resExchange.scope,
        }, { ...MCP_CORS_HEADERS, 'Cache-Control': 'no-store', Pragma: 'no-cache' });
        return true;
      }
      if (grantType === 'refresh_token') {
        const resRefresh = this.auth.refreshOAuthToken({
          refreshToken: fields.refresh_token ?? '',
          clientId: clientId || undefined,
          clientSecret,
        });
        if (!resRefresh.ok) {
          this.sendJson(res, 400, { error: resRefresh.error, error_description: resRefresh.description }, MCP_CORS_HEADERS);
          return true;
        }
        this.sendJson(res, 200, {
          access_token: resRefresh.accessToken,
          token_type: 'Bearer',
          expires_in: resRefresh.expiresIn,
          refresh_token: resRefresh.refreshToken,
          scope: resRefresh.scope,
        }, { ...MCP_CORS_HEADERS, 'Cache-Control': 'no-store', Pragma: 'no-cache' });
        return true;
      }
      this.sendJson(res, 400, { error: 'unsupported_grant_type', error_description: `Unsupported grant_type: ${grantType}` }, MCP_CORS_HEADERS);
      return true;
    }

    // RFC 7009 Token Revocation
    if (path === '/oauth/revoke' && method === 'POST') {
      const raw = await this.readBodyText(req);
      const ct = String(req.headers['content-type'] ?? '').toLowerCase();
      let tok = '';
      if (ct.includes('application/json')) {
        try {
          const parsed: unknown = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && 'token' in parsed && typeof parsed.token === 'string') {
            tok = parsed.token;
          }
        } catch {}
      } else {
        tok = new URLSearchParams(raw).get('token') ?? '';
      }
      if (tok) this.auth.revokeOAuthToken(tok);
      this.sendJson(res, 200, { ok: true }, MCP_CORS_HEADERS);
      return true;
    }

    return false;
  }

  private async handleNodeMcp(req: IncomingMessage, res: ServerResponse, hostId: string): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    if (req.headers.origin && req.headers.origin !== this.resolveRequestOrigin(req)) {
      return this.sendJson(res, 403, { error: 'invalid_origin' });
    }
    if (req.method !== 'POST') return this.sendJson(res, 405, { error: 'post_required' }, { Allow: 'POST' });
    const token = /^Bearer (pipi_mcp_[A-Za-z0-9_-]{43})$/i.exec(req.headers.authorization ?? '')?.[1];
    const socket = this.rooms.get(hostId)?.hostSocket;
    const meta = socket && this.conns.get(socket.id);
    const unauthorized = () => this.sendJson(res, 401, { error: 'invalid_token' }, { 'WWW-Authenticate': 'Bearer' });
    if (!token) return unauthorized();
    if (!meta?.managedNode || meta.role !== 'host' || meta.hostId !== hostId || meta.ws.readyState !== 'open') {
      return this.sendJson(res, 503, { error: 'node_unavailable' });
    }
    if (!meta.mcpDigests?.has(createHash('sha256').update(token).digest('hex'))) return unauthorized();
    let rpc: { jsonrpc?: string; id?: string | number; method?: string; params?: { name?: string; _meta?: Record<string, unknown> } };
    try {
      rpc = JSON.parse(await this.readBodyText(req));
    } catch (error) {
      if (error instanceof Error && error.message === 'body_too_large') return this.sendJson(res, 413, { error: error.message });
      return this.sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    }
    const { id, method, params } = rpc ?? {};
    if (rpc?.jsonrpc !== '2.0' || typeof method !== 'string' ||
        (typeof id !== 'string' && typeof id !== 'number' && !(id === undefined && method.startsWith('notifications/')))) {
      return this.sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } });
    }
    const version = req.headers['mcp-protocol-version'];
    const declared = params?._meta?.['io.modelcontextprotocol/protocolVersion'];
    if (version !== undefined && (typeof version !== 'string' || !mcpVersions.includes(version))) {
      return this.sendJson(res, 400, { jsonrpc: '2.0', id, error: { code: -32022, message: 'Unsupported protocol version',
        data: { requested: version, supported: mcpVersions } } });
    }
    const modern = version === mcpVersions[0];
    if ((modern || declared !== undefined) && (!modern || declared !== version || req.headers['mcp-method'] !== method ||
        (method === 'tools/call' && (!params?.name || req.headers['mcp-name'] !== params.name)))) {
      return this.sendJson(res, 400, { jsonrpc: '2.0', id, error: { code: -32020, message: 'MCP header mismatch' } });
    }
    if (id === undefined) {
      res.writeHead(202).end();
      return;
    }
    this.forwardMcp(meta, res, { type: 'mcp_request', token, method, params, modern }, (status, body) => {
      if (status === 401) return unauthorized();
      if (status !== 200) return this.sendJson(res, status, body);
      const { result, error } = body as { result?: object; error?: object };
      if (error) return this.sendJson(res, modern ? 400 : 200, { jsonrpc: '2.0', id, error });
      this.sendJson(res, 200, { jsonrpc: '2.0', id, result: modern ? { resultType: 'complete', ...result } : result });
    });
  }

  private async handleMcpAdmin(req: IncomingMessage, res: ServerResponse, hostId: string) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.headers.origin && req.headers.origin !== this.resolveRequestOrigin(req)) {
      return this.sendJson(res, 403, { error: 'invalid_origin' });
    }
    const user = this.auth.authenticateToken(this.extractSessionToken(req));
    if (!user) return this.sendJson(res, 401, { error: 'unauthenticated' });
    if (!this.deviceDirectory(user.id).some((device) => device.hostId === hostId)) {
      return this.sendJson(res, 404, { error: 'unknown_device' });
    }
    const socket = this.rooms.get(hostId)?.hostSocket;
    const meta = socket && this.conns.get(socket.id);
    if (meta?.role !== 'host' || meta.hostId !== hostId || meta.managedNode?.userId !== user.id ||
        !meta.managedNode.mcpAdmin || socket?.readyState !== 'open') {
      return this.sendJson(res, 503, { error: 'mcp_admin_unavailable' });
    }
    const change = req.method === 'GET' ? { action: 'list' } : await this.readJsonBody(req);
    if (!change?.action) return this.sendJson(res, 400, { error: 'invalid_change' });
    this.forwardMcp(meta, res, { type: 'mcp_admin', change }, (status, body) => {
      this.sendJson(res, status === 200 && (body as { error?: string }).error ? 400 : status, body);
    });
  }

  private forwardMcp(meta: ConnMeta, res: ServerResponse, packet: Record<string, unknown>, respond: (status: number, body: unknown) => void) {
    const pending = meta.mcpPending ??= new Map();
    const requestId = randomUUID();
    const finish = (status: number, body: unknown) => {
      if (!pending.delete(requestId)) return;
      clearTimeout(timeout);
      if (!res.destroyed) respond(status, body);
    };
    const timeout = setTimeout(() => finish(504, { error: 'execution_unconfirmed' }), 35_000);
    pending.set(requestId, finish);
    res.once('close', () => { pending.delete(requestId); clearTimeout(timeout); });
    if (!meta.ws.sendText(JSON.stringify({ ...packet, requestId }))) {
      finish(503, { error: 'node_unavailable' });
    }
  }

  private async handleHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;
    const method = (req.method ?? 'GET').toUpperCase();

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');

    if (await this.handleOAuthRoutes(req, res, url)) return;

    if (path === '/mcp') return this.handleAccountMcp(req, res);
    const nodeMcp = /^\/mcp\/([a-zA-Z0-9_-]{8,64})$/.exec(path);
    if (nodeMcp) return this.handleNodeMcp(req, res, nodeMcp[1]!);
    const mcpAdmin = /^\/api\/devices\/([a-zA-Z0-9_-]{8,64})\/mcp$/.exec(path);
    if (mcpAdmin && (method === 'GET' || method === 'PUT')) return this.handleMcpAdmin(req, res, mcpAdmin[1]!);

    // Live interactive MCP test bench for authenticated Web Console users
    if (path === '/api/mcp/test' && method === 'POST') {
      res.setHeader('Cache-Control', 'no-store');
      const user = this.auth.authenticateToken(this.extractSessionToken(req));
      if (!user) return this.sendJson(res, 401, { ok: false, error: 'unauthenticated' });
      const body = await this.readJsonBody(req);
      const hostId = String(body.hostId ?? 'auto').trim();
      const toolName = String(body.tool ?? 'node_info').trim();
      const toolArgs = (body.arguments && typeof body.arguments === 'object' ? body.arguments : {}) as Record<string, unknown>;
      const devices = this.deviceDirectory(user.id);
      const { target, meta, onlineHosts } = this.resolveOnlineMcpHost(devices, hostId);
      if (!meta || !target) {
        return this.sendJson(res, 503, {
          ok: false,
          error: 'device_offline_or_not_mcp_ready',
          onlineDevices: onlineHosts.map((d) => ({ hostId: d.hostId, name: d.name })),
        });
      }
      const started = Date.now();
      this.forwardMcp(meta, res, {
        type: 'mcp_request',
        token: '',
        hubAuthorized: true,
        hubScope: 'control',
        method: 'tools/call',
        params: { name: toolName, arguments: toolArgs },
        modern: false,
      }, (status, reply) => {
        this.sendJson(res, status === 200 ? 200 : status, {
          ok: status === 200,
          device: { hostId: target.hostId, name: target.name },
          tool: toolName,
          durationMs: Date.now() - started,
          reply,
        });
      });
      return;
    }

    if (path === '/api/mcp/keys' && (method === 'GET' || method === 'POST')) {
      res.setHeader('Cache-Control', 'no-store');
      if (req.headers.origin && req.headers.origin !== this.resolveRequestOrigin(req)) {
        return this.sendJson(res, 403, { error: 'invalid_origin' });
      }
      const user = this.auth.authenticateToken(this.extractSessionToken(req));
      if (!user) return this.sendJson(res, 401, { ok: false, error: 'unauthenticated' });
      if (method === 'GET') {
        return this.sendJson(res, 200, { ok: true, keys: this.auth.listMcpKeys(user.id) });
      }
      const body = await this.readJsonBody(req);
      const created = this.auth.createMcpKey(user.id, {
        name: String(body.name ?? ''),
        clientPreset: typeof body.clientPreset === 'string' ? body.clientPreset : undefined,
        targetHostId: typeof body.targetHostId === 'string' && body.targetHostId.trim() ? body.targetHostId.trim() : undefined,
        scope: body.scope === 'observe' ? 'observe' : 'control',
      });
      if (!created.ok) return this.sendJson(res, 400, created);
      const origin = this.resolveRequestOrigin(req);
      return this.sendJson(res, 200, {
        ok: true,
        key: created.key,
        token: created.token,
        endpointUrl: `${origin}/mcp`,
      });
    }

    const delMcpKey = /^\/api\/mcp\/keys\/([a-zA-Z0-9_-]{6,64})$/.exec(path);
    if (delMcpKey && method === 'DELETE') {
      res.setHeader('Cache-Control', 'no-store');
      if (req.headers.origin && req.headers.origin !== this.resolveRequestOrigin(req)) {
        return this.sendJson(res, 403, { error: 'invalid_origin' });
      }
      const user = this.auth.authenticateToken(this.extractSessionToken(req));
      if (!user) return this.sendJson(res, 401, { ok: false, error: 'unauthenticated' });
      const removed = this.auth.revokeMcpKey(user.id, delMcpKey[1]!);
      return this.sendJson(res, removed ? 200 : 404, { ok: removed });
    }

    if (path === '/healthz') {
      this.sendJson(res, 200, { ok: true, service: 'pipibot-relay', zeroKnowledgeE2EE: true, ...this.getStats() });
      return;
    }

    if (path === '/api/relay/stats') {
      this.sendJson(res, 200, this.getStats());
      return;
    }

    // --- Unified Account & Device Registry API ---
    if (path === '/api/auth/providers' && method === 'GET') {
      this.sendJson(res, 200, this.auth.getEnabledProviders());
      return;
    }

    if (path === '/api/auth/email/send' && method === 'POST') {
      const body = await this.readJsonBody(req);
      const result = await this.auth.sendEmailOtp(String(body.email ?? ''));
      this.sendJson(res, result.ok ? 200 : 400, result);
      return;
    }

    if (path === '/api/auth/email/verify' && method === 'POST') {
      const body = await this.readJsonBody(req);
      const result = this.auth.verifyEmailOtp(
        String(body.email ?? ''),
        String(body.code ?? ''),
        String(body.clientLabel ?? 'Web'),
      );
      if (result.ok && result.accessToken) {
        const cookie = `pipibot_session=${encodeURIComponent(result.accessToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`;
        this.sendJson(res, 200, result, { 'Set-Cookie': cookie });
      } else {
        this.sendJson(res, 400, result);
      }
      return;
    }

    const oauthStartMatch = /^\/api\/auth\/oauth\/(apple|github|google)\/start$/.exec(path);
    if (oauthStartMatch && method === 'GET') {
      const provider = oauthStartMatch[1] as OAuthProviderKind;
      const result = this.auth.buildOAuthStartUrl(provider, {
        userCode: url.searchParams.get('code') ?? undefined,
        redirectTo: url.searchParams.get('redirect') ?? '/login',
        originOverride: this.resolveRequestOrigin(req),
      });
      if (result.ok && result.url) {
        res.writeHead(302, { Location: result.url });
        res.end();
      } else {
        this.sendJson(res, 400, result);
      }
      return;
    }

    const oauthCbMatch = /^\/api\/auth\/oauth\/(apple|github|google)\/callback$/.exec(path);
    if (oauthCbMatch && (method === 'GET' || method === 'POST')) {
      const provider = oauthCbMatch[1] as OAuthProviderKind;
      let code = url.searchParams.get('code') ?? undefined;
      let state = url.searchParams.get('state') ?? undefined;
      if (method === 'POST') {
        const raw = await this.readBodyText(req);
        const form = new URLSearchParams(raw);
        code = code ?? form.get('code') ?? undefined;
        state = state ?? form.get('state') ?? undefined;
      }
      const result = await this.auth.handleOAuthCallback(provider, {
        code,
        state,
        originOverride: this.resolveRequestOrigin(req),
      });
      if (result.ok && result.accessToken) {
        const cookie = `pipibot_session=${encodeURIComponent(result.accessToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`;
        res.writeHead(302, { Location: result.redirectTo || '/login', 'Set-Cookie': cookie });
        res.end();
      } else {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(result.error || 'OAuth callback failed');
      }
      return;
    }

    if (path === '/api/auth/device/start' && method === 'POST') {
      const body = await this.readJsonBody(req);
      const flow = this.auth.startDeviceFlow(
        String(body.clientLabel ?? 'PiPiBot CLI'),
        this.resolveRequestOrigin(req),
      );
      this.sendJson(res, 200, flow);
      return;
    }

    if (path === '/api/auth/device/approve' && method === 'POST') {
      const user = this.auth.authenticateToken(this.extractSessionToken(req));
      if (!user) {
        this.sendJson(res, 401, { ok: false, error: '请先登录账号' });
        return;
      }
      const body = await this.readJsonBody(req);
      const result = this.auth.approveDeviceFlow(String(body.userCode ?? ''), user.id);
      this.sendJson(res, result.ok ? 200 : 400, result);
      return;
    }

    if (path === '/api/auth/device/poll' && method === 'POST') {
      const body = await this.readJsonBody(req);
      const result = this.auth.pollDeviceFlow(String(body.deviceCode ?? ''));
      this.sendJson(res, 200, result);
      return;
    }

    if (path === '/api/auth/me' && method === 'GET') {
      const token = this.extractSessionToken(req);
      const user = this.auth.authenticateToken(token);
      if (!user) {
        this.sendJson(res, 401, { ok: false, error: 'unauthenticated' });
        return;
      }
      const devices = this.deviceDirectory(user.id);
      const managedNodes = Object.fromEntries(devices.flatMap(({ hostId }) => {
        const socket = this.rooms.get(hostId)?.hostSocket;
        const node = socket?.readyState === 'open' ? this.conns.get(socket.id)?.managedNode : undefined;
        if (node?.userId !== user.id) return [];
        const { version, mcpAdmin, appliedRevision, autoUpgradeEnabled } = node;
        return [[hostId, { version, mcpAdmin, appliedRevision, autoUpgradeEnabled }]];
      }));
      this.sendJson(res, 200, {
        ok: true,
        user,
        devices,
        mcpKeys: this.auth.listMcpKeys(user.id),
        accessToken: token,
        managedNodes,
        managedNodePolicy: this.auth.getManagedNodePolicy(user.id),
      }, {
        'Cache-Control': 'no-store',
      });
      return;
    }

    if (path === '/api/auth/logout' && method === 'POST') {
      this.auth.revokeToken(this.extractSessionToken(req));
      this.sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'pipibot_session=; Path=/; HttpOnly; Max-Age=0' });
      return;
    }

    if (path === '/api/devices/register' && method === 'POST') {
      const user = this.auth.authenticateToken(this.extractSessionToken(req));
      if (!user) {
        this.sendJson(res, 401, { ok: false, error: 'unauthenticated' });
        return;
      }
      const body = await this.readJsonBody(req);
      const hostId = String(body.hostId ?? '').trim();
      if (!hostId) {
        this.sendJson(res, 400, { ok: false, error: 'missing_host_id' });
        return;
      }
      const rawPlatform = String(body.platform ?? 'macos').toLowerCase();
      const platform: DevicePlatformKind =
        rawPlatform === 'linux' || rawPlatform === 'windows' || rawPlatform === 'ios' || rawPlatform === 'web'
          ? rawPlatform
          : 'macos';
      const device = this.auth.registerDevice(user.id, {
        name: String(body.name ?? 'My Machine'),
        platform,
        hostId,
        hostPubKey: String(body.hostPubKey ?? ''),
        capabilities: Array.isArray(body.capabilities) ? body.capabilities.map(String) : [],
        workspacePath: typeof body.workspacePath === 'string' ? body.workspacePath : undefined,
      });
      this.sendJson(res, 200, { ok: true, device });
      return;
    }

    if (path === '/api/devices' && method === 'GET') {
      const user = this.auth.authenticateToken(this.extractSessionToken(req));
      if (!user) {
        this.sendJson(res, 401, { ok: false, error: 'unauthenticated' });
        return;
      }
      this.sendJson(res, 200, { ok: true, devices: this.deviceDirectory(user.id) });
      return;
    }

    if (path === '/api/devices/policy' && method === 'PUT') {
      const user = this.auth.authenticateToken(this.extractSessionToken(req));
      if (!user) {
        this.sendJson(res, 401, { ok: false, error: 'unauthenticated' });
        return;
      }
      const settings = parseManagedNodeSettings(await this.readJsonBody(req));
      if (!settings) {
        this.sendJson(res, 400, { ok: false, error: 'invalid_managed_node_policy' });
        return;
      }
      const policy = this.auth.saveManagedNodePolicy(user.id, settings);
      if (!policy) {
        this.sendJson(res, 503, { ok: false, error: 'managed_node_policy_save_failed' });
        return;
      }
      const frame = JSON.stringify({ type: 'managed_node_policy', policy });
      for (const meta of this.conns.values()) {
        if (meta.role === 'host' && meta.managedNode?.userId === user.id) meta.ws.sendText(frame);
      }
      this.sendJson(res, 200, { ok: true, policy });
      return;
    }

    if (path === '/api/devices/handoffs' && (method === 'GET' || method === 'POST')) {
      const user = this.auth.authenticateToken(this.extractSessionToken(req));
      if (!user) {
        this.sendJson(res, 401, { ok: false, error: 'unauthenticated' });
        return;
      }
      if (method === 'GET') {
        const handoffs = this.auth.listManagedHandoffs(user.id).slice(0, 50)
          .map(({ envelope, userId, ...status }) => status);
        this.sendJson(res, 200, { ok: true, handoffs }, { 'Cache-Control': 'no-store' });
        return;
      }
      const input = parseQueuedHandoff(user.id, await this.readJsonBody(req, 192 * 1024));
      const devices = this.deviceDirectory(user.id);
      if (!input || !devices.some((d) => d.hostId === input.sourceHostId && d.handoffHarnesses) ||
          !devices.some((d) => d.hostId === input.targetHostId && d.handoffHarnesses?.some((h) => h.id === input.agent))) {
        this.sendJson(res, 400, { ok: false, error: 'invalid_handoff' });
        return;
      }
      const handoff = this.auth.enqueueManagedHandoff(input);
      if (!handoff) {
        this.sendJson(res, 503, { ok: false, error: 'handoff_save_failed' });
        return;
      }
      const socket = this.rooms.get(handoff.targetHostId)?.hostSocket;
      if (socket && this.conns.get(socket.id)?.managedNode?.userId === user.id) {
        this.deliverManagedHandoff(socket, handoff);
      }
      this.sendJson(res, 202, { ok: true, id: handoff.id });
      return;
    }

    const delDevMatch = /^\/api\/devices\/([a-zA-Z0-9_-]+)$/.exec(path);
    if (delDevMatch && method === 'DELETE') {
      const user = this.auth.authenticateToken(this.extractSessionToken(req));
      if (!user) {
        this.sendJson(res, 401, { ok: false, error: 'unauthenticated' });
        return;
      }
      const removed = this.auth.removeDevice(user.id, delDevMatch[1]!);
      this.sendJson(res, removed ? 200 : 404, { ok: removed });
      return;
    }

    // --- Embedded / Low-Resource Edge Device Bridge (Python3 Lite & POSIX Shell Edge) ---
    if (path === '/api/edge/heartbeat' && method === 'POST') {
      const user = this.auth.authenticateToken(this.extractSessionToken(req));
      if (!user) {
        this.sendJson(res, 401, { ok: false, error: 'unauthenticated' });
        return;
      }
      const body = await this.readJsonBody(req);
      const hostId = String(body.hostId ?? '').trim();
      if (!hostId) {
        this.sendJson(res, 400, { ok: false, error: 'missing_host_id' });
        return;
      }
      let edge = this.edgeNodes.get(hostId);
      if (!edge) {
        edge = {
          hostId,
          userId: user.id,
          hostName: String(body.hostName ?? hostId),
          arch: String(body.arch ?? 'unknown'),
          memMB: Number(body.memMB) || 0,
          uptimeSeconds: Number(body.uptimeSeconds) || 0,
          workspacePath: String(body.workspacePath ?? '/'),
          mode: body.mode === 'edge' ? 'edge' : 'lite',
          lastSeenAt: Date.now(),
          queue: [],
          inflight: new Map(),
        };
        this.edgeNodes.set(hostId, edge);
      } else if (edge.userId !== user.id) {
        this.sendJson(res, 403, { ok: false, error: 'forbidden' });
        return;
      }
      edge.lastSeenAt = Date.now();
      if (typeof body.cliVersion === 'string') edge.version = body.cliVersion.slice(0, 32);
      if (typeof body.hostName === 'string' && body.hostName) edge.hostName = body.hostName;
      if (typeof body.arch === 'string' && body.arch) edge.arch = body.arch;
      if (typeof body.memMB === 'number') edge.memMB = body.memMB;
      if (typeof body.uptimeSeconds === 'number') edge.uptimeSeconds = body.uptimeSeconds;
      if (typeof body.workspacePath === 'string' && body.workspacePath) edge.workspacePath = body.workspacePath;
      this.auth.touchDeviceByHostId(user.id, hostId);

      // Immediate dequeue if a command is already waiting
      const nextTask = edge.queue.shift();
      if (nextTask) {
        edge.inflight.set(nextTask.id, nextTask);
        this.sendJson(res, 200, {
          ok: true,
          task: { id: nextTask.id, command: nextTask.command, timeoutMs: nextTask.timeoutMs, cwd: nextTask.cwd },
        });
        return;
      }

      // Long-poll up to 20s waiting for a command
      const awaited = await new Promise<EdgeTask | null>((resolvePromise) => {
        const timer = setTimeout(() => {
          if (edge!.waiter === onTask) edge!.waiter = undefined;
          resolvePromise(null);
        }, 20_000);
        const onTask = (t: EdgeTask | null) => {
          clearTimeout(timer);
          edge!.waiter = undefined;
          resolvePromise(t);
        };
        if (edge!.waiter) edge!.waiter(null);
        edge!.waiter = onTask;
      });

      edge.lastSeenAt = Date.now();
      if (awaited) {
        edge.inflight.set(awaited.id, awaited);
        this.sendJson(res, 200, {
          ok: true,
          task: { id: awaited.id, command: awaited.command, timeoutMs: awaited.timeoutMs, cwd: awaited.cwd },
        });
      } else {
        this.sendJson(res, 200, { ok: true, task: null });
      }
      return;
    }

    if (path === '/api/edge/result' && method === 'POST') {
      const user = this.auth.authenticateToken(this.extractSessionToken(req));
      if (!user) {
        this.sendJson(res, 401, { ok: false, error: 'unauthenticated' });
        return;
      }
      const body = await this.readJsonBody(req);
      const hostId = String(body.hostId ?? '').trim();
      const taskId = String(body.taskId ?? '').trim();
      const edge = this.edgeNodes.get(hostId);
      if (!edge || edge.userId !== user.id) {
        this.sendJson(res, 404, { ok: false, error: 'edge_node_not_found' });
        return;
      }
      edge.lastSeenAt = Date.now();
      const task = edge.inflight.get(taskId);
      if (task) {
        edge.inflight.delete(taskId);
        clearTimeout(task.timer);
        task.resolve({
          ok: Number(body.exitCode ?? 0) === 0,
          exitCode: Number(body.exitCode ?? 0),
          stdout: String(body.stdout ?? ''),
          stderr: String(body.stderr ?? ''),
        });
      }
      this.sendJson(res, 200, { ok: true });
      return;
    }

    if (path === '/api/edge/snapshot' && method === 'GET') {
      const user = this.auth.authenticateToken(this.extractSessionToken(req));
      if (!user) {
        this.sendJson(res, 401, { ok: false, error: 'unauthenticated' });
        return;
      }
      const hostId = (url.searchParams.get('hostId') ?? '').trim();
      const edge = this.edgeNodes.get(hostId);
      if (!edge || edge.userId !== user.id) {
        this.sendJson(res, 200, {
          hostName: hostId,
          platform: 'linux',
          workspacePath: '/',
          harnesses: [],
          sessions: [],
          edgeMode: true,
          online: false,
        });
        return;
      }
      this.sendJson(res, 200, {
        hostName: edge.hostName,
        platform: `linux (${edge.arch} · ${edge.mode})`,
        version: edge.version,
        arch: edge.arch,
        memMB: edge.memMB,
        uptimeSeconds: edge.uptimeSeconds,
        workspacePath: edge.workspacePath,
        harnesses: [],
        sessions: [
          {
            id: `edge_shell_${hostId}`,
            harnessId: 'shell',
            agent: `Edge Shell (${edge.arch} · ${edge.memMB ? edge.memMB + 'MB' : edge.mode})`,
            mode: 'cli',
            model: '',
            cwd: edge.workspacePath,
            status: Date.now() - edge.lastSeenAt < 45_000 ? 'running' : 'exited',
            exitCode: null,
            outputLines: [],
          },
        ],
        edgeMode: true,
        online: Date.now() - edge.lastSeenAt < 45_000,
      });
      return;
    }

    if (path === '/api/edge/exec' && method === 'POST') {
      const user = this.auth.authenticateToken(this.extractSessionToken(req));
      if (!user) {
        this.sendJson(res, 401, { ok: false, error: 'unauthenticated' });
        return;
      }
      const body = await this.readJsonBody(req);
      const hostId = String(body.hostId ?? '').trim();
      const command = String(body.command ?? '').trim();
      if (!hostId || !command) {
        this.sendJson(res, 400, { ok: false, error: 'missing_host_or_command' });
        return;
      }
      const edge = this.edgeNodes.get(hostId);
      if (!edge || edge.userId !== user.id || Date.now() - edge.lastSeenAt >= 45_000) {
        this.sendJson(res, 503, { ok: false, error: 'edge_node_offline' });
        return;
      }
      const timeoutMs = Math.max(2000, Math.min(30_000, Number(body.timeoutMs) || 20_000));
      const result = await new Promise<{ ok: boolean; exitCode: number; stdout: string; stderr: string }>((resolvePromise) => {
        const taskId = `et_${randomUUID().slice(0, 8)}`;
        const timer = setTimeout(() => {
          edge.inflight.delete(taskId);
          const qIdx = edge.queue.findIndex((t) => t.id === taskId);
          if (qIdx >= 0) edge.queue.splice(qIdx, 1);
          resolvePromise({ ok: false, exitCode: 124, stdout: '', stderr: '嵌入式节点执行超时' });
        }, timeoutMs + 4000);
        const task: EdgeTask = {
          id: taskId,
          command,
          timeoutMs,
          cwd: typeof body.cwd === 'string' ? body.cwd : undefined,
          resolve: resolvePromise,
          timer,
        };
        if (edge.waiter) {
          edge.waiter(task);
        } else {
          edge.queue.push(task);
        }
      });
      this.sendJson(res, 200, result);
      return;
    }

    if (path === '/cli/version.json') {
      const origin = this.resolveRequestOrigin(req) || 'https://pipibot.jimizhou.com';
      const sha = (content: string) => createHash('sha256').update(content, 'utf8').digest('hex');
      const nodeCandidates = [
        join(dirname(fileURLToPath(import.meta.url)), '../cli/pipibot.ts'),
        join(dirname(fileURLToPath(import.meta.url)), '../../daemon/src/relay-agent-host.ts'),
      ];
      const nodeFound = nodeCandidates.find((p) => existsSync(p));
      const nodeSrc = nodeFound ? readFileSync(nodeFound, 'utf8') : '';
      const liteSrc = renderPythonLiteAgent(origin);
      const edgeSrc = renderPosixEdgeAgent(origin);
      const versionMatch = nodeSrc.match(/PIPIBOT_CLI_VERSION\s*=\s*['"]([^'"]+)['"]/);
      const cliVersion = versionMatch?.[1] || PIPIBOT_EDGE_CLI_VERSION;
      this.sendJson(res, 200, {
        version: cliVersion,
        protocol: 1,
        features: ['fleet-tasks', 'direct-rpc', 'artifact-chunks', 'edge-bridge', 'node-mcp', 'mcp-catalog', 'mcp-admin'],
        updatedAt: new Date().toISOString(),
        artifacts: {
          node: nodeSrc
            ? { url: `${origin}/cli/pipibot.ts`, sha256: sha(nodeSrc), bytes: Buffer.byteLength(nodeSrc, 'utf8') }
            : null,
          lite: { url: `${origin}/cli/pipibot-lite.py`, sha256: sha(liteSrc), bytes: Buffer.byteLength(liteSrc, 'utf8') },
          edge: { url: `${origin}/cli/pipibot-edge.sh`, sha256: sha(edgeSrc), bytes: Buffer.byteLength(edgeSrc, 'utf8') },
        },
      });
      return;
    }

    if (path === '/install.sh') {
      const origin = this.resolveRequestOrigin(req) || 'https://pipibot.jimizhou.com';
      const script = renderAdaptiveInstallScript(origin);
      res.writeHead(200, {
        'Content-Type': 'text/x-shellscript; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-PipiBot-CLI-Version': PIPIBOT_EDGE_CLI_VERSION,
      });
      res.end(script);
      return;
    }

    if (path === '/cli/pipibot-lite.py') {
      const origin = this.resolveRequestOrigin(req) || 'https://pipibot.jimizhou.com';
      const body = renderPythonLiteAgent(origin);
      const digest = createHash('sha256').update(body, 'utf8').digest('hex');
      res.writeHead(200, {
        'Content-Type': 'text/x-python; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-PipiBot-CLI-Version': PIPIBOT_EDGE_CLI_VERSION,
        'X-PipiBot-CLI-SHA256': digest,
      });
      res.end(body);
      return;
    }

    if (path === '/cli/pipibot-edge.sh') {
      const origin = this.resolveRequestOrigin(req) || 'https://pipibot.jimizhou.com';
      const body = renderPosixEdgeAgent(origin);
      const digest = createHash('sha256').update(body, 'utf8').digest('hex');
      res.writeHead(200, {
        'Content-Type': 'text/x-shellscript; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-PipiBot-CLI-Version': PIPIBOT_EDGE_CLI_VERSION,
        'X-PipiBot-CLI-SHA256': digest,
      });
      res.end(body);
      return;
    }

    if (path === '/cli/pipibot.ts') {
      const candidates = [
        join(dirname(fileURLToPath(import.meta.url)), '../cli/pipibot.ts'),
        join(dirname(fileURLToPath(import.meta.url)), '../../daemon/src/relay-agent-host.ts'),
      ];
      const found = candidates.find((p) => existsSync(p));
      if (!found) {
        this.sendJson(res, 404, { error: 'cli_bundle_not_found' });
        return;
      }
      const body = readFileSync(found, 'utf8');
      const digest = createHash('sha256').update(body, 'utf8').digest('hex');
      const versionMatch = body.match(/PIPIBOT_CLI_VERSION\s*=\s*['"]([^'"]+)['"]/);
      res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-PipiBot-CLI-Version': versionMatch?.[1] || PIPIBOT_EDGE_CLI_VERSION,
        'X-PipiBot-CLI-SHA256': digest,
      });
      res.end(body);
      return;
    }

    if (path === '/login' || path === '/devices' || path === '/mcp-hub') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(renderLoginAndDevicesHTML());
      return;
    }

    if (path === '/manifest.webmanifest' || path === '/manifest.json') {
      res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8' });
      res.end(renderUniversalManifest());
      return;
    }

    if (path === '/icon.svg' || path === '/icon-192.svg') {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
      res.end(renderUniversalIconSVG());
      return;
    }

    if (path === '/apple-touch-icon.png') {
      const iconPath = join(PUBLIC_ASSET_DIR, 'app-icon.png');
      if (existsSync(iconPath)) {
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=300' });
        res.end(readFileSync(iconPath));
        return;
      }
    }

    const assetMatch = /^\/assets\/([a-z0-9._-]+\.(png|svg|webp|jpg))$/i.exec(path);
    if (assetMatch) {
      const fileName = assetMatch[1]!;
      const ext = assetMatch[2]!.toLowerCase();
      const mime = STATIC_ASSET_MIME[ext];
      const fullPath = join(PUBLIC_ASSET_DIR, fileName);
      if (mime && !fileName.includes('..') && existsSync(fullPath)) {
        res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'public, max-age=300' });
        res.end(readFileSync(fullPath));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'asset_not_found' }));
      return;
    }

    // Dedicated brand website routes: `/` (Overview), `/features`, `/download`
    if (path === '/') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=120',
      });
      res.end(renderBrandLandingHTML());
      return;
    }

    if (path === '/features') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=120',
      });
      res.end(renderBrandFeaturesHTML());
      return;
    }

    if (path === '/download') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=120',
      });
      res.end(renderBrandDownloadHTML());
      return;
    }

    // Companion PWA entry points: /app, /pair, /c/<hostId> serve the consumer-grade 5-Tab E2EE Mobile PWA
    if (path === '/app' || path === '/pair' || /^\/c\/[a-zA-Z0-9_-]{4,64}$/.test(path)) {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(renderUniversalPWAHTML({ relayMode: true }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'not_found' }));
  }

  private deliverManagedHandoff(socket: MinimalWebSocket, handoff: ManagedHandoffRecord): void {
    if (handoff.status !== 'queued' || !handoff.envelope) return;
    const { id, taskId, envelope } = handoff;
    socket.sendText(JSON.stringify({ type: 'managed_handoff', id, taskId, envelope }));
  }

  private handleWsMessage(meta: ConnMeta, rawText: string): void {
    const now = Date.now();
    meta.lastSeenAt = now;

    // Sliding-window rate limit per connection
    if (now - meta.windowStartMs >= 60_000) {
      meta.windowStartMs = now;
      meta.windowMsgCount = 0;
    }
    meta.windowMsgCount += 1;
    if (meta.windowMsgCount > this.options.maxMessagesPerMinutePerConn) {
      this.totalRateLimited += 1;
      meta.ws.sendText(JSON.stringify({ type: 'error', code: 'rate_limited' }));
      return;
    }

    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      meta.ws.sendText(JSON.stringify({ type: 'error', code: 'invalid_json' }));
      return;
    }

    const type = String(msg.type ?? '');
    if (type === 'ping') {
      meta.ws.sendText(JSON.stringify({ type: 'pong', ts: now }));
      return;
    }

    if (type === 'mcp_grants' && meta.role === 'host' && meta.managedNode) {
      meta.mcpDigests = new Set(Array.isArray(msg.digests) ? msg.digests.filter((digest) =>
        typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest)) : []);
      return;
    }
    if (type === 'mcp_response' && meta.role === 'host' && typeof msg.requestId === 'string') {
      const finish = meta.mcpPending?.get(msg.requestId);
      if (msg.unauthorized) finish?.(401, undefined);
      else if (msg.reply && typeof msg.reply === 'object') finish?.(200, msg.reply);
      else finish?.(502, { error: 'invalid_node_response' });
      return;
    }

    if (type === 'managed_node_policy_applied' && meta.role === 'host' && meta.managedNode) {
      if (msg.revision === this.auth.getManagedNodePolicy(meta.managedNode.userId).revision &&
          typeof msg.autoUpgradeEnabled === 'boolean') {
        meta.managedNode.appliedRevision = msg.revision as number;
        meta.managedNode.autoUpgradeEnabled = msg.autoUpgradeEnabled;
      }
      return;
    }

    if (type === 'managed_handoff_status' && meta.role === 'host' && meta.hostId && meta.managedNode) {
      const { id, status, error } = msg;
      if (typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id) &&
          (status === 'running' || status === 'completed' || status === 'failed' || status === 'interrupted')) {
        this.auth.reportManagedHandoff(meta.managedNode.userId, meta.hostId, id, {
          status,
          sessionId: msg.sessionId === 'agt_' + id ? msg.sessionId as string : undefined,
          error: typeof error === 'string' ? error.slice(0, 80) : undefined,
        });
      }
      return;
    }

    if (type === 'host_register') {
      const hostId = String(msg.hostId ?? '').trim();
      const inviteKey = String(msg.inviteKey ?? '').trim();
      if (!/^[a-zA-Z0-9_-]{8,64}$/.test(hostId)) {
        meta.ws.sendText(JSON.stringify({ type: 'error', code: 'invalid_host_id' }));
        return;
      }
      if (this.inviteKeySet.size > 0 && !this.inviteKeySet.has(inviteKey)) {
        meta.ws.sendText(JSON.stringify({ type: 'error', code: 'invite_key_required' }));
        meta.ws.close(4003, 'Invite key required');
        return;
      }

      let room = this.rooms.get(hostId);
      if (!room) {
        room = { hostId, hostSocket: null, clients: new Map(), lastActiveAt: now };
        this.rooms.set(hostId, room);
      }
      if (room.hostSocket && room.hostSocket.id !== meta.ws.id) {
        room.hostSocket.close(4009, 'Replaced by newer host connection');
      }
      room.hostSocket = meta.ws;
      room.lastActiveAt = now;
      meta.role = 'host';
      meta.hostId = hostId;
      meta.managedNode = undefined;
      meta.mcpDigests = undefined;

      // Optional unified-account auto-registration when host supplies an accessToken
      const accessToken = typeof msg.accessToken === 'string' ? msg.accessToken : undefined;
      if (accessToken) {
        const user = this.auth.authenticateToken(accessToken);
        if (user) {
          if (typeof msg.hostPubKey === 'string' && msg.hostPubKey.trim()) {
            const rawPlat = String(msg.platform ?? 'macos').toLowerCase();
            const platform: DevicePlatformKind =
              rawPlat === 'linux' || rawPlat === 'windows' || rawPlat === 'ios' || rawPlat === 'web' ? rawPlat : 'macos';
            const runtime = msg.runtime as Record<string, unknown> | undefined;
            const labels = (list: unknown) => Array.isArray(list)
              ? list.filter((v) => typeof v === 'string' && /^[a-zA-Z0-9_.-]{1,64}$/.test(v)).slice(0, 100) : [];
            meta.direct = Array.isArray(msg.direct) ? msg.direct.filter((v) =>
              typeof v === 'string' && /^http:\/\/(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[789]\d|1[01]\d|12[0-7])\.|127\.)[0-9.]+:\d{1,5}$/.test(v)).slice(0, 6) : [];
            this.auth.registerDevice(user.id, {
              runtime: runtime ? {
                role: runtime.role === 'home' ? 'home' : 'worker',
                arch: String(runtime.arch).slice(0, 32), version: String(msg.managedNodeVersion).slice(0, 32),
                tags: labels(runtime.tags), tools: labels(runtime.tools),
                cores: Number(runtime.cores), memoryMB: Number(runtime.memoryMB),
              } : undefined,
              name: String(msg.deviceName ?? hostId),
              platform,
              hostId,
              hostPubKey: msg.hostPubKey,
              capabilities: Array.isArray(msg.capabilities) ? msg.capabilities.map(String) : [],
              handoffHarnesses: parseHandoffHarnesses(msg.handoffHarnesses),
              workspacePath: typeof msg.workspacePath === 'string' ? msg.workspacePath : undefined,
            });
            if (typeof msg.managedNodeVersion === 'string' && /^\d+\.\d+\.\d+$/.test(msg.managedNodeVersion)) {
              meta.managedNode = { userId: user.id, version: msg.managedNodeVersion, mcpAdmin: msg.mcpAdmin === true };
            }
          } else {
            this.auth.touchDeviceByHostId(user.id, hostId);
          }
        }
      }

      let latestCliVersion: string | undefined;
      let latestCliSha256: string | undefined;
      const cliCandidates = [
        join(dirname(fileURLToPath(import.meta.url)), '../cli/pipibot.ts'),
        join(dirname(fileURLToPath(import.meta.url)), '../../daemon/src/relay-agent-host.ts'),
      ];
      for (const candidate of cliCandidates) {
        if (!existsSync(candidate)) continue;
        try {
          const src = readFileSync(candidate, 'utf8');
          latestCliVersion = src.match(/PIPIBOT_CLI_VERSION\s*=\s*['"]([^'"]+)['"]/)?.[1];
          latestCliSha256 = createHash('sha256').update(src).digest('hex');
        } catch {
          // ignore
        }
        break;
      }
      meta.ws.sendText(JSON.stringify({
        type: 'registered',
        hostId,
        clientsOnline: room.clients.size,
        ...(latestCliVersion ? { latestCliVersion } : {}),
        ...(latestCliSha256 ? { latestCliSha256 } : {}),
      }));
      if (meta.managedNode) {
        const policy = this.auth.getManagedNodePolicy(meta.managedNode.userId);
        meta.ws.sendText(JSON.stringify({ type: 'managed_node_policy', policy }));
        for (const handoff of this.auth.listManagedHandoffs(meta.managedNode.userId)) {
          if (handoff.targetHostId === hostId) this.deliverManagedHandoff(meta.ws, handoff);
        }
      }
      for (const clientWs of room.clients.values()) {
        clientWs.sendText(JSON.stringify({ type: 'host_status', hostId, online: true }));
      }
      return;
    }

    if (type === 'client_join') {
      const hostId = String(msg.hostId ?? '').trim();
      const clientId = String(msg.clientId ?? '').trim();
      if (!/^[a-zA-Z0-9_-]{8,64}$/.test(hostId) || !/^[a-zA-Z0-9_-]{4,64}$/.test(clientId)) {
        meta.ws.sendText(JSON.stringify({ type: 'error', code: 'invalid_join_params' }));
        return;
      }
      let room = this.rooms.get(hostId);
      if (!room) {
        room = { hostId, hostSocket: null, clients: new Map(), lastActiveAt: now };
        this.rooms.set(hostId, room);
      }
      if (room.clients.size >= this.options.maxClientsPerHost && !room.clients.has(clientId)) {
        this.totalRateLimited += 1;
        meta.ws.sendText(JSON.stringify({ type: 'error', code: 'host_client_limit_reached' }));
        meta.ws.close(4029, 'Host client limit reached');
        return;
      }
      room.clients.set(clientId, meta.ws);
      room.lastActiveAt = now;
      meta.role = 'client';
      meta.hostId = hostId;
      meta.clientId = clientId;
      const hostOnline = Boolean(room.hostSocket && room.hostSocket.readyState === 'open');
      meta.ws.sendText(JSON.stringify({ type: 'joined', hostId, clientId, hostOnline }));
      if (hostOnline && room.hostSocket) {
        room.hostSocket.sendText(JSON.stringify({ type: 'client_status', clientId, online: true }));
      }
      return;
    }

    if (type === 'envelope') {
      // Strictly zero-knowledge forwarding: never inspect, log, or alter `ct` / `nonce`.
      const hostId = meta.hostId ?? String(msg.hostId ?? '').trim();
      const clientId = String(msg.clientId ?? meta.clientId ?? '').trim();
      const room = this.rooms.get(hostId);
      if (!room) {
        meta.ws.sendText(JSON.stringify({ type: 'error', code: 'host_not_found' }));
        return;
      }
      room.lastActiveAt = now;

      if (meta.role === 'client') {
        if (!room.hostSocket || room.hostSocket.readyState !== 'open') {
          meta.ws.sendText(JSON.stringify({ type: 'error', code: 'host_offline' }));
          return;
        }
        room.hostSocket.sendText(rawText);
        this.totalEnvelopesRelayed += 1;
      } else if (meta.role === 'host') {
        const target = room.clients.get(clientId);
        if (target && target.readyState === 'open') {
          target.sendText(rawText);
          this.totalEnvelopesRelayed += 1;
        }
      }
    }
  }

  private handleWsClose(meta: ConnMeta): void {
    meta.mcpPending?.forEach((finish) => finish(503, { error: 'execution_unconfirmed' }));
    this.conns.delete(meta.ws.id);
    const curIpCount = this.ipConnCount.get(meta.ip) ?? 0;
    if (curIpCount <= 1) this.ipConnCount.delete(meta.ip);
    else this.ipConnCount.set(meta.ip, curIpCount - 1);

    if (!meta.hostId) return;
    const room = this.rooms.get(meta.hostId);
    if (!room) return;

    if (meta.role === 'host' && room.hostSocket?.id === meta.ws.id) {
      room.hostSocket = null;
      for (const clientWs of room.clients.values()) {
        clientWs.sendText(JSON.stringify({ type: 'host_status', hostId: room.hostId, online: false }));
      }
    } else if (meta.role === 'client' && meta.clientId) {
      room.clients.delete(meta.clientId);
      if (room.hostSocket && room.hostSocket.readyState === 'open') {
        room.hostSocket.sendText(JSON.stringify({ type: 'client_status', clientId: meta.clientId, online: false }));
      }
    }

    if (!room.hostSocket && room.clients.size === 0) {
      this.rooms.delete(meta.hostId);
    }
  }

  private reapIdleConnections(): void {
    const now = Date.now();
    for (const meta of this.conns.values()) {
      if (now - meta.lastSeenAt > this.options.idleTimeoutMs) {
        meta.ws.close(1000, 'Idle timeout');
      } else {
        meta.ws.ping();
      }
    }
  }

  /**
   * Optional RFC 5389 UDP STUN Binding Request reflector (XOR-MAPPED-ADDRESS)
   * to assist direct WebRTC ICE candidate discovery without external STUN servers.
   */
  private startStunReflector(port: number): Promise<number> {
    return new Promise((resolve, reject) => {
      const sock = dgram.createSocket('udp4');
      sock.on('message', (msg, rinfo) => {
        // STUN Binding Request: type 0x0001, magic cookie 0x2112A442 at bytes 4..7, min 20 bytes
        if (msg.length < 20) return;
        if (msg.readUInt16BE(0) !== 0x0001) return;
        if (msg.readUInt32BE(4) !== 0x2112a442) return;

        const ipParts = rinfo.address.split('.').map((n) => Number(n));
        if (ipParts.length !== 4 || ipParts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return;

        // Build Binding Success Response (0x0101) with XOR-MAPPED-ADDRESS (0x0020)
        const resp = Buffer.alloc(32);
        resp.writeUInt16BE(0x0101, 0); // Binding Success
        resp.writeUInt16BE(12, 2); // Attr length
        resp.writeUInt32BE(0x2112a442, 4); // Magic Cookie
        msg.copy(resp, 8, 8, 20); // Transaction ID

        // XOR-MAPPED-ADDRESS attr header
        resp.writeUInt16BE(0x0020, 20);
        resp.writeUInt16BE(8, 22);
        resp[24] = 0x00;
        resp[25] = 0x01; // IPv4
        resp.writeUInt16BE(rinfo.port ^ 0x2112, 26);
        const ipInt = ((ipParts[0]! << 24) | (ipParts[1]! << 16) | (ipParts[2]! << 8) | ipParts[3]!) >>> 0;
        resp.writeUInt32BE((ipInt ^ 0x2112a442) >>> 0, 28);
        sock.send(resp, rinfo.port, rinfo.address);
      });
      sock.once('error', reject);
      sock.bind(port, '0.0.0.0', () => {
        sock.off('error', reject);
        this.stunSocket = sock;
        resolve(sock.address().port);
      });
    });
  }
}
