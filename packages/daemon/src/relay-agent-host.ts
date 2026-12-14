/**
 * PiPiBot — Clean-room MIT implementation.
 * Copyright (c) 2026 JimiZhou & PipiBot Contributors. Licensed under the MIT License.
 *
 * @pipibot/daemon - relay-agent-host.ts
 * Herdr-style CLI Agent Takeover Host + Unified Account Device Login (`pipibot login` / `pipibot up`):
 * - Authenticates via Device Flow against `https://pipibot.jimizhou.com` (Email OTP / Apple / GitHub / Google).
 * - Auto-detects installed CLI coding agents (`claude`, `codex`, `opencode`, `pi`, `ollama`).
 * - Maintains a persistent, auto-reconnecting Zero-Knowledge E2EE WebSocket to the free public relay.
 * - Exposes remote agent listing, task execution, live output observation, and `--takeover` ownership control.
 */

import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createECDH, createHash, createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import { setDefaultResultOrder } from 'node:dns';
import { chmodSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { arch, cpus, freemem, homedir, hostname, platform, tmpdir, totalmem, uptime } from 'node:os';
import { dirname, isAbsolute, join, resolve, delimiter, basename } from 'node:path';
import { accessSync, constants, appendFileSync, createReadStream, unwatchFile, watchFile } from 'node:fs';
import { copyFile, open, rename } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

try {
  setDefaultResultOrder('ipv4first');
} catch {
  // Ignore on runtimes without ipv4first
}

const execFileAsync = promisify(execFile);

/**
 * Resilient JSON HTTP helper:
 * Uses Node native `fetch()` first, and transparently falls back to `curl`
 * when the host relies on `HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY` or has IPv6/undici quirks.
 */
async function resilientJsonFetch<T = Record<string, unknown>>(
  url: string,
  options?: { method?: string; headers?: Record<string, string>; body?: string },
): Promise<{ ok: boolean; status: number; data: T }> {
  const method = (options?.method ?? 'GET').toUpperCase();
  const headers = options?.headers ?? {};
  try {
    const resp = await fetch(url, { method, headers, body: options?.body });
    const text = await resp.text();
    const data = (text ? JSON.parse(text) : {}) as T;
    return { ok: resp.ok, status: resp.status, data };
  } catch (fetchErr) {
    // Fallback to curl (honors system proxy env vars & Happy Eyeballs IPv4 fallback)
    try {
      const args = ['-sS', '-X', method, '-w', '\n%{http_code}'];
      for (const [k, v] of Object.entries(headers)) {
        args.push('-H', `${k}: ${v}`);
      }
      if (options?.body !== undefined) {
        args.push('--data-raw', options.body);
      }
      args.push(url);
      const { stdout } = await execFileAsync('curl', args, { timeout: 20_000, maxBuffer: 4 * 1024 * 1024 });
      const lastNl = stdout.lastIndexOf('\n');
      const status = lastNl >= 0 ? Number(stdout.slice(lastNl + 1).trim()) : 200;
      const bodyStr = lastNl >= 0 ? stdout.slice(0, lastNl) : stdout;
      const data = (bodyStr.trim() ? JSON.parse(bodyStr) : {}) as T;
      return { ok: status >= 200 && status < 300, status, data };
    } catch (curlErr) {
      const cause = (fetchErr as { cause?: { message?: string; code?: string } })?.cause;
      const detail = cause?.code || cause?.message || (fetchErr instanceof Error ? fetchErr.message : String(fetchErr));
      const curlDetail = curlErr instanceof Error ? curlErr.message : String(curlErr);
      throw new Error(`网络请求失败 (${url}): ${detail} | curl fallback: ${curlDetail}`);
    }
  }
}

export const DEFAULT_RELAY_ORIGIN = 'https://pipibot.jimizhou.com';
export const PIPIBOT_CLI_VERSION = '0.18.2';

/**
 * Resilient plain-text HTTP GET helper with curl proxy fallback (used by CLI auto-upgrade).
 */
async function resilientTextFetch(url: string): Promise<{ ok: boolean; status: number; text: string }> {
  try {
    const resp = await fetch(url, { method: 'GET' });
    const text = await resp.text();
    return { ok: resp.ok, status: resp.status, text };
  } catch (fetchErr) {
    try {
      const { stdout } = await execFileAsync('curl', ['-fsSL', url], { timeout: 25_000, maxBuffer: 8 * 1024 * 1024 });
      return { ok: true, status: 200, text: stdout };
    } catch (curlErr) {
      const detail = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
      const curlDetail = curlErr instanceof Error ? curlErr.message : String(curlErr);
      throw new Error(`下载失败 (${url}): ${detail} | curl fallback: ${curlDetail}`);
    }
  }
}

export interface CliUpgradeResult {
  ok: boolean;
  updated: boolean;
  currentVersion: string;
  latestVersion: string;
  localSha256: string;
  remoteSha256: string;
  reason?: string;
  restarted?: boolean;
}

function sha256Hex(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

function isInsideGitSourceCheckout(scriptPath: string): boolean {
  const normalized = scriptPath.replace(/\\/g, '/');
  return normalized.includes('/packages/daemon/src/relay-agent-host.ts') && existsSync(join(dirname(scriptPath), '../../../.git'));
}

export function isAutoUpgradeEnabled(): boolean {
  const raw = (process.env.PIPIBOT_AUTO_UPGRADE ?? '1').trim().toLowerCase();
  return !['0', 'false', 'no', 'off'].includes(raw);
}

/**
 * Checks `${relayOrigin}/cli/version.json`, verifies SHA-256 & TypeScript syntax, and atomically
 * replaces the installed PiPiBot CLI bundle (`~/.pipibot/bin/pipibot.ts`).
 */
export async function checkAndUpgradeCli(options?: {
  relayOrigin?: string;
  scriptPath?: string;
  force?: boolean;
  dryRun?: boolean;
  restartDaemon?: boolean;
}): Promise<CliUpgradeResult> {
  const relayOrigin = (options?.relayOrigin ?? process.env.PIPIBOT_RELAY_ORIGIN ?? DEFAULT_RELAY_ORIGIN).replace(/\/+$/, '');
  const scriptPath = options?.scriptPath ?? fileURLToPath(import.meta.url);
  const force = Boolean(options?.force);
  const dryRun = Boolean(options?.dryRun);

  let localSha256 = '';
  try {
    if (existsSync(scriptPath)) {
      localSha256 = sha256Hex(readFileSync(scriptPath));
    }
  } catch {
    localSha256 = '';
  }

  if (!force && !dryRun && isInsideGitSourceCheckout(scriptPath)) {
    return {
      ok: true,
      updated: false,
      currentVersion: PIPIBOT_CLI_VERSION,
      latestVersion: PIPIBOT_CLI_VERSION,
      localSha256,
      remoteSha256: localSha256,
      reason: 'git_source_checkout_protected',
    };
  }

  const manifestResp = await resilientJsonFetch<{
    version?: string;
    artifacts?: { node?: { url?: string; sha256?: string; bytes?: number } | null };
  }>(`${relayOrigin}/cli/version.json`);

  if (!manifestResp.ok || !manifestResp.data?.artifacts?.node) {
    return {
      ok: false,
      updated: false,
      currentVersion: PIPIBOT_CLI_VERSION,
      latestVersion: PIPIBOT_CLI_VERSION,
      localSha256,
      remoteSha256: '',
      reason: `manifest_unavailable_http_${manifestResp.status}`,
    };
  }

  const latestVersion = String(manifestResp.data.version || PIPIBOT_CLI_VERSION);
  const remoteSha256 = String(manifestResp.data.artifacts.node.sha256 || '');
  const downloadUrl = String(manifestResp.data.artifacts.node.url || `${relayOrigin}/cli/pipibot.ts`);

  if (remoteSha256 && localSha256 && remoteSha256 === localSha256 && !force) {
    return {
      ok: true,
      updated: false,
      currentVersion: PIPIBOT_CLI_VERSION,
      latestVersion,
      localSha256,
      remoteSha256,
      reason: 'already_up_to_date',
    };
  }

  if (dryRun) {
    return {
      ok: true,
      updated: false,
      currentVersion: PIPIBOT_CLI_VERSION,
      latestVersion,
      localSha256,
      remoteSha256,
      reason: 'update_available',
    };
  }

  const dl = await resilientTextFetch(downloadUrl);
  if (!dl.ok || !dl.text.includes('PIPIBOT_CLI_VERSION')) {
    return {
      ok: false,
      updated: false,
      currentVersion: PIPIBOT_CLI_VERSION,
      latestVersion,
      localSha256,
      remoteSha256,
      reason: `download_invalid_http_${dl.status}`,
    };
  }

  const actualSha = sha256Hex(dl.text);
  if (actualSha !== remoteSha256) {
    return {
      ok: false,
      updated: false,
      currentVersion: PIPIBOT_CLI_VERSION,
      latestVersion,
      localSha256,
      remoteSha256,
      reason: `sha256_mismatch_expected_${remoteSha256.slice(0, 8)}_got_${actualSha.slice(0, 8)}`,
    };
  }

  mkdirSync(dirname(scriptPath), { recursive: true });
  // Must end with `.ts` so Node's `--experimental-strip-types --check` parses TypeScript syntax!
  const tmpPath = join(dirname(scriptPath), `.pipibot-upgrade-${process.pid}-${Date.now()}.ts`);
  try {
    writeFileSync(tmpPath, dl.text, 'utf8');
    // Verify TypeScript bundle strips & boots cleanly across Node 22–26+ (Node 26 `--check` ignores strip-types)
    try {
      const checkOut = await execFileAsync(process.execPath, ['--experimental-strip-types', '--no-warnings', tmpPath, '--version'], {
        timeout: 12_000,
      });
      if (!String(checkOut.stdout ?? '').includes('PiPiBot Node CLI')) {
        throw new Error('version_probe_unexpected_output');
      }
    } catch (syntaxErr) {
      try { unlinkSync(tmpPath); } catch { /* ignore */ }
      return {
        ok: false,
        updated: false,
        currentVersion: PIPIBOT_CLI_VERSION,
        latestVersion,
        localSha256,
        remoteSha256,
        reason: `syntax_check_failed: ${syntaxErr instanceof Error ? syntaxErr.message : String(syntaxErr)}`,
      };
    }
    try { chmodSync(tmpPath, 0o755); } catch { /* ignore */ }
    renameSync(tmpPath, scriptPath);
  } catch (err) {
    try { unlinkSync(tmpPath); } catch { /* ignore */ }
    return {
      ok: false,
      updated: false,
      currentVersion: PIPIBOT_CLI_VERSION,
      latestVersion,
      localSha256,
      remoteSha256,
      reason: `atomic_swap_failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  let restarted = false;
  if (options?.restartDaemon) {
    restarted = triggerRunningDaemonRestart(scriptPath);
  }

  return {
    ok: true,
    updated: true,
    currentVersion: PIPIBOT_CLI_VERSION,
    latestVersion,
    localSha256: actualSha,
    remoteSha256: remoteSha256 || actualSha,
    reason: 'upgraded',
    restarted,
  };
}

function triggerRunningDaemonRestart(scriptPath: string): boolean {
  const scope = detectSystemdServiceScope();
  if (scope) {
    try {
      const sysArgs = scope === 'user' ? ['--user', 'restart', SYSTEMD_SERVICE_NAME] : ['restart', SYSTEMD_SERVICE_NAME];
      execFileSync('systemctl', sysArgs, { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  }
  const pid = readRunningDaemonPid();
  if (pid && pid !== process.pid) {
    try {
      process.kill(pid, 'SIGTERM');
      try { unlinkSync(daemonPidPath()); } catch { /* ignore */ }
    } catch {
      // ignore
    }
    try {
      mkdirSync(dirname(daemonLogPath()), { recursive: true });
      const logFd = openSync(daemonLogPath(), 'a');
      const child = spawn(
        process.execPath,
        ['--dns-result-order=ipv4first', '--experimental-strip-types', '--no-warnings', scriptPath, 'up'],
        {
          detached: true,
          stdio: ['ignore', logFd, logFd],
          env: { ...process.env, NODE_USE_ENV_PROXY: '1' },
        },
      );
      child.unref();
      if (child.pid) {
        writeFileSync(daemonPidPath(), `${child.pid}\n`, 'utf8');
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

export interface SavedCliAuth {
  relayOrigin: string;
  accessToken: string;
  user: { id: string; email?: string; displayName: string };
  hostId: string;
  hostPrivateKeyB64Url: string;
  hostPublicKeyB64Url: string;
  updatedAt: string;
}

interface ManagedNodePolicy {
  revision: number;
  models: Record<string, string>;
  autoUpgrade: boolean;
}

type AgentUsage = { input: number; output: number; cached?: number };
export interface ManagedAgentSession {
  usage?: AgentUsage;
  agentError?: string;
  answer?: string;
  nativeSession?: string;
  outputName?: string;
  artifact?: Artifact;
  id: string;
  harnessId: string;
  agent: string;
  mode: 'acp' | 'tui' | 'cli';
  model: string;
  cwd: string;
  prompt: string;
  goal: string;
  taskId: string;
  receivedHandoffId?: string;
  nextHandoff?: ManagedHandoffPlan;
  interrupted?: boolean;
  lastSavedAt?: number;
  status: 'running' | 'exited';
  ownerClientId: string | null;
  startedAt: string;
  exitCode: number | null;
  outputLines: string[];
  rawBuffer: string;
  streamSeq: number;
  subscribers: Set<string>;
  pendingStreamChunk: string;
  flushTimer?: ReturnType<typeof setTimeout>;
  proc?: ChildProcess;
}

interface ManagedHandoffPlan {
  id: string;
  targetHostId: string;
  targetPublicKey: string;
  agent: string;
  mode: 'cli' | 'acp';
  cwd: string;
  note: string;
  syncGit: boolean;
  submitted?: boolean;
}

interface ManagedHandoffInput {
  taskId: string;
  agent: string;
  mode: 'cli' | 'acp';
  cwd: string;
  goal: string;
  prompt: string;
  token: string;
  gitCheckpoint?: { base: string; patch: string } | { error: string };
}

type SavedAgentSession = Omit<ManagedAgentSession, 'proc' | 'subscribers' | 'pendingStreamChunk' | 'flushTimer' | 'lastSavedAt'>;

function deriveRelaySessionKey(ecdh: ReturnType<typeof createECDH>, peerKey: string, hostId: string, sid: string): Buffer {
  const shared = ecdh.computeSecret(Buffer.from(peerKey, 'base64url'));
  return Buffer.from(hkdfSync(
    'sha256', shared, Buffer.from('pipibot-e2ee-v1:' + hostId),
    Buffer.from('pipibot-aes256gcm-session:' + sid), 32,
  ));
}

function captureGitHandoff(cwd: string): NonNullable<ManagedHandoffInput['gitCheckpoint']> {
  try {
    const options = { cwd, timeout: 3000, maxBuffer: 24 * 1024, stdio: 'pipe' as const };
    const base = execFileSync('git', ['rev-parse', 'HEAD'], options).toString().trim();
    const root = execFileSync('git', ['rev-parse', '--show-toplevel'], options).toString().trim();
    const gitOptions = { ...options, cwd: root };
    const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], gitOptions);
    if (untracked.length) return { error: 'source_has_untracked_files' };
    const patch = execFileSync('git', ['diff', '--binary', '--no-ext-diff', '--no-textconv', 'HEAD', '--'], gitOptions);
    return { base, patch: patch.toString('base64') };
  } catch {
    return { error: 'source_git_checkpoint_unavailable' };
  }
}

function restoreGitHandoff(cwd: string, checkpoint: NonNullable<ManagedHandoffInput['gitCheckpoint']>): string | undefined {
  if ('error' in checkpoint) return checkpoint.error;
  if (typeof checkpoint.base !== 'string' || typeof checkpoint.patch !== 'string') return 'invalid_git_checkpoint';
  try {
    const options = { cwd, timeout: 3000, maxBuffer: 24 * 1024, stdio: 'pipe' as const };
    const base = execFileSync('git', ['rev-parse', 'HEAD'], options).toString().trim();
    if (base !== checkpoint.base) return 'target_git_head_mismatch';
    const root = execFileSync('git', ['rev-parse', '--show-toplevel'], options).toString().trim();
    const gitOptions = { ...options, cwd: root };
    if (execFileSync('git', ['status', '--porcelain'], gitOptions).length) return 'target_workspace_dirty';
    if (checkpoint.patch) {
      execFileSync('git', ['apply', '-'], { ...gitOptions, input: Buffer.from(checkpoint.patch, 'base64') });
    }
  } catch {
    return 'target_git_checkpoint_failed';
  }
  return undefined;
}

export interface RemoteBrowserTabInfo {
  id: string;
  title: string;
  url: string;
  webSocketDebuggerUrl?: string;
}

interface RemoteBrowserState {
  running: boolean;
  attachedExternal: boolean;
  cdpPort: number;
  width: number;
  height: number;
  url: string;
  title: string;
  targetId: string;
  lastFrame: string;
  lastFrameAt: number;
  proc?: ChildProcess;
  cdpWs?: WebSocket;
  cdpSeq: number;
  cdpPending: Map<number, { resolve: (val: Record<string, unknown>) => void; reject: (err: Error) => void }>;
  subscribers: Set<string>;
}

export function cliAuthFilePath(): string {
  return process.env.PIPIBOT_CLI_AUTH_FILE ?? join(homedir(), '.pipibot', 'cli-auth.json');
}

function generateP256Identity(): { hostId: string; privateKeyB64Url: string; publicKeyB64Url: string } {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const priv = ecdh.getPrivateKey();
  const pub = ecdh.getPublicKey(undefined, 'uncompressed');
  const hostId = createHash('sha256').update(pub).digest('hex').slice(0, 16);
  return {
    hostId,
    privateKeyB64Url: priv.toString('base64url'),
    publicKeyB64Url: pub.toString('base64url'),
  };
}

export function loadCliAuth(): SavedCliAuth | null {
  const path = cliAuthFilePath();
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as SavedCliAuth;
  } catch {
    return null;
  }
}

export function saveCliAuth(auth: SavedCliAuth): void {
  const path = cliAuthFilePath();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(auth, null, 2), 'utf8');
  try {
    chmodSync(path, 0o600);
  } catch {
    // Ignore on non-POSIX
  }
}

export function clearCliAuth(): void {
  const path = cliAuthFilePath();
  if (existsSync(path)) {
    writeFileSync(path, '{}', 'utf8');
  }
}

export interface DetectedCliHarness {
  id: string;
  name: string;
  binary: string;
  defaultModel: string;
  models: string[];
  configSource?: string;
  supportedModes: Array<'cli' | 'tui' | 'acp'>;
}

function readJsonSafe(filePath: string): Record<string, unknown> | null {
  try {
    if (!existsSync(filePath)) return null;
    return JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function candidateHomeDirs(): string[] {
  const dirs: string[] = [homedir()];
  const cwd = process.cwd();
  const m = /^(\/home\/[^/]+|\/Users\/[^/]+)/.exec(cwd);
  if (m?.[1] && !dirs.includes(m[1])) dirs.push(m[1]);
  const sudoUser = process.env.SUDO_USER;
  if (sudoUser && sudoUser !== 'root') {
    const uHome = platform() === 'darwin' ? `/Users/${sudoUser}` : `/home/${sudoUser}`;
    if (existsSync(uHome) && !dirs.includes(uHome)) dirs.push(uHome);
  }
  return dirs;
}

function readHarnessModels(id: string): { defaultModel: string; models: string[]; configSource?: string } {
  const homes = candidateHomeDirs();
  const dedupe = (list: Array<string | undefined | null>) =>
    [...new Set(list.map((x) => (x ?? '').trim()).filter(Boolean))];

  if (id === 'claude-code') {
    let configured: string | undefined;
    let source: string | undefined;
    const extra: string[] = [];
    for (const home of homes) {
      for (const cfgPath of [join(home, '.claude', 'settings.json'), join(home, '.claude', 'settings.local.json'), join(home, '.claude.json')]) {
        const cfg = readJsonSafe(cfgPath);
        if (!cfg) continue;
        if (!source) source = cfgPath;
        const env = (cfg.env as Record<string, unknown> | undefined) ?? {};
        const cModel = (cfg.model as string | undefined) || (env.ANTHROPIC_MODEL as string | undefined) || (env.ANTHROPIC_DEFAULT_SONNET_MODEL as string | undefined);
        if (cModel && !configured) configured = cModel;
        for (const k of ['ANTHROPIC_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_HAIKU_MODEL']) {
          if (typeof env[k] === 'string') extra.push(String(env[k]));
        }
        if (Array.isArray(cfg.availableModels)) {
          for (const am of cfg.availableModels) if (typeof am === 'string') extra.push(am);
        }
      }
    }
    const models = dedupe([configured, ...extra]);
    if (models.length) return { defaultModel: models[0]!, models, configSource: source };
    return { defaultModel: '', models: ['(跟随 Claude 默认配置)'], configSource: source };
  }

  if (id === 'codex') {
    let configured: string | undefined;
    let source: string | undefined;
    const extra: string[] = [];
    for (const home of homes) {
      const cfgPath = join(home, '.codex', 'config.toml');
      if (!existsSync(cfgPath)) continue;
      if (!source) source = cfgPath;
      try {
        const raw = readFileSync(cfgPath, 'utf8');
        const m = /^\s*model\s*=\s*["']([^"']+)["']/m.exec(raw);
        if (m?.[1] && !configured) configured = m[1];
        for (const match of raw.matchAll(/\bmodel\s*=\s*["']([^"']+)["']/g)) {
          if (match[1]) extra.push(match[1]);
        }
      } catch {
        // ignore
      }
    }
    const models = dedupe([configured, ...extra]);
    if (models.length) return { defaultModel: models[0]!, models, configSource: source };
    return { defaultModel: '', models: ['(跟随 Codex 默认配置)'], configSource: source };
  }

  if (id === 'pi' || id === 'omp') {
    let configured: string | undefined;
    let source: string | undefined;
    const extra: string[] = [];
    for (const home of homes) {
      const paths =
        id === 'omp'
          ? [join(home, '.omp', 'config.json'), join(home, '.config', 'omp', 'config.json'), join(home, '.pi', 'agent', 'settings.json'), join(home, '.pi', 'agent', 'models.json')]
          : [join(home, '.pi', 'agent', 'settings.json'), join(home, '.pi', 'agent', 'models.json')];
      for (const p of paths) {
        const cfg = readJsonSafe(p);
        if (!cfg) continue;
        if (!source) source = p;
        const defaultProvider = typeof cfg.defaultProvider === 'string' ? cfg.defaultProvider : '';
        const defaultModel = typeof cfg.defaultModel === 'string' ? cfg.defaultModel : (typeof cfg.model === 'string' ? cfg.model : '');
        if (defaultModel && !configured) {
          configured = defaultProvider && !defaultModel.includes('/') ? `${defaultProvider}/${defaultModel}` : defaultModel;
        }
        if (Array.isArray(cfg.models)) {
          for (const item of cfg.models) {
            if (typeof item === 'string') extra.push(item);
            else if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).id === 'string') {
              extra.push(String((item as Record<string, unknown>).id));
            }
          }
        }
        if (cfg.providers && typeof cfg.providers === 'object') {
          for (const [prov, pCfg] of Object.entries(cfg.providers as Record<string, unknown>)) {
            const pModels = (pCfg as Record<string, unknown> | null)?.models;
            if (Array.isArray(pModels)) {
              for (const pm of pModels) {
                const mid = typeof pm === 'string' ? pm : (pm as Record<string, unknown> | null)?.id;
                if (typeof mid === 'string') extra.push(`${prov}/${mid}`);
              }
            }
          }
        }
      }
    }
    const models = dedupe([configured, ...extra]);
    if (models.length) return { defaultModel: models[0]!, models, configSource: source };
    return { defaultModel: '', models: ['(跟随 Pi 默认配置)'], configSource: source };
  }

  if (id === 'agy') {
    let configured: string | undefined;
    let source: string | undefined;
    const extra: string[] = [];
    for (const home of homes) {
      for (const p of [join(home, '.gemini', 'antigravity', 'config.json'), join(home, '.config', 'agy', 'config.json')]) {
        const cfg = readJsonSafe(p);
        if (!cfg) continue;
        if (!source) source = p;
        if (typeof cfg.model === 'string' && !configured) configured = cfg.model;
        else if (typeof cfg.defaultModel === 'string' && !configured) configured = cfg.defaultModel;
        if (Array.isArray(cfg.models)) {
          for (const m of cfg.models) if (typeof m === 'string') extra.push(m);
        }
      }
    }
    const models = dedupe([configured, ...extra]);
    if (models.length) return { defaultModel: models[0]!, models, configSource: source };
    return { defaultModel: '', models: ['(跟随 AGY 默认配置)'], configSource: source };
  }

  if (id === 'opencode') {
    let configured: string | undefined;
    let source: string | undefined;
    const extra: string[] = [];
    for (const home of homes) {
      const cfgPath = join(home, '.config', 'opencode', 'opencode.json');
      const cfg = readJsonSafe(cfgPath);
      if (!cfg) continue;
      if (!source) source = cfgPath;
      if (typeof cfg.model === 'string' && !configured) configured = cfg.model;
      if (cfg.provider && typeof cfg.provider === 'object') {
        for (const [prov, pCfg] of Object.entries(cfg.provider as Record<string, unknown>)) {
          const pModels = (pCfg as Record<string, unknown> | null)?.models;
          if (pModels && typeof pModels === 'object') {
            for (const mKey of Object.keys(pModels as Record<string, unknown>)) {
              extra.push(`${prov}/${mKey}`);
            }
          }
        }
      }
    }
    const models = dedupe([configured, ...extra]);
    if (models.length) return { defaultModel: models[0]!, models, configSource: source };
    return { defaultModel: '', models: ['(跟随 OpenCode 默认配置)'], configSource: source };
  }

  return { defaultModel: '', models: ['(默认配置)'] };
}

export function resolveWindowsAgent(dir: string, bin: string): string | undefined {
  const executable = join(dir, bin + '.exe');
  if (existsSync(executable)) return executable;
  const shim = join(dir, bin + '.cmd');
  if (!existsSync(shim)) return;
  // Run npm's JS entry with Node so prompts never pass through cmd.exe.
  const target = readFileSync(shim, 'utf8').match(/"%dp0%\\([^"\r\n]+\.[cm]?js)"\s+%\*/i)?.[1];
  if (!target) return;
  return join(dir, ...target.split('\\'));
}

export function detectLocalCliAgents(): DetectedCliHarness[] {
  const searchDirs = [
    ...(process.env.PATH ?? '').split(delimiter),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    join(homedir(), '.local', 'bin'),
    join(homedir(), '.npm-global', 'bin'),
  ].filter(Boolean);

  const candidates: Array<{ id: string; name: string; bin: string; modes: Array<'cli' | 'tui' | 'acp'> }> = [
    { id: 'claude-code', name: 'Claude Code', bin: 'claude', modes: ['cli', 'tui', 'acp'] },
    { id: 'codex', name: 'OpenAI Codex', bin: 'codex', modes: ['cli', 'tui', 'acp'] },
    { id: 'pi', name: 'Pi Agent', bin: 'pi', modes: ['cli', 'tui', 'acp'] },
    { id: 'agy', name: 'AGY (Antigravity)', bin: 'agy', modes: ['cli', 'tui', 'acp'] },
    { id: 'omp', name: 'OMP (Oh-My-Pi)', bin: 'omp', modes: ['cli', 'tui', 'acp'] },
    { id: 'opencode', name: 'OpenCode', bin: 'opencode', modes: ['cli', 'tui', 'acp'] },
    { id: 'ollama', name: 'Ollama', bin: 'ollama', modes: ['cli'] },
  ];

  const found: DetectedCliHarness[] = [];
  for (const c of candidates) {
    for (const dir of searchDirs) {
      const full = platform() === 'win32' ? resolveWindowsAgent(dir, c.bin) : join(dir, c.bin);
      if (full && existsSync(full)) {
        const modelInfo = readHarnessModels(c.id);
        found.push({
          id: c.id,
          name: c.name,
          binary: full,
          defaultModel: modelInfo.defaultModel,
          models: modelInfo.models,
          configSource: modelInfo.configSource,
          supportedModes: platform() === 'win32' ? c.modes.filter((mode) => mode !== 'tui') : c.modes,
        });
        break;
      }
    }
  }
  return found;
}

export async function runCliDeviceLogin(relayOrigin = DEFAULT_RELAY_ORIGIN): Promise<SavedCliAuth> {
  const origin = relayOrigin.replace(/\/+$/, '');
  const startResp = await resilientJsonFetch<{
    deviceCode: string;
    userCode: string;
    verificationUrl: string;
    expiresIn: number;
    interval: number;
  }>(`${origin}/api/auth/device/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientLabel: `CLI · ${hostname()}` }),
  });
  if (!startResp.ok) {
    throw new Error(`无法连接认证服务 (${startResp.status})`);
  }
  const flow = startResp.data;

  console.log('\n🔐 PiPiBot 统一账号登录');
  console.log(`   授权码：${flow.userCode}`);
  console.log(`   请在浏览器打开并确认：${flow.verificationUrl}\n`);

  // Try opening browser automatically only when a desktop display is available (skip on headless SSH/Linux)
  try {
    const isLinuxDesktop = platform() === 'linux' && Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
    const opener = platform() === 'darwin' ? 'open' : isLinuxDesktop ? 'xdg-open' : null;
    if (opener) {
      const p = spawn(opener, [flow.verificationUrl], { stdio: 'ignore', detached: true });
      p.on('error', () => {
        // Non-fatal if opener binary is unavailable
      });
      p.unref();
    }
  } catch {
    // Non-fatal in headless SSH
  }

  const deadline = Date.now() + flow.expiresIn * 1000;
  const intervalMs = Math.max(1500, (flow.interval || 2) * 1000);

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, intervalMs));
    let pollResp: {
      ok: boolean;
      data: {
        status: 'pending' | 'approved' | 'expired';
        accessToken?: string;
        user?: { id: string; email?: string; displayName: string };
      };
    };
    try {
      pollResp = await resilientJsonFetch(`${origin}/api/auth/device/poll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceCode: flow.deviceCode }),
      });
    } catch {
      continue;
    }
    if (!pollResp.ok) continue;
    const poll = pollResp.data;
    if (poll.status === 'expired') {
      throw new Error('登录授权已过期，请重新运行 pipibot login');
    }
    if (poll.status === 'approved' && poll.accessToken && poll.user) {
      const existing = loadCliAuth();
      const identity =
        existing?.hostId && existing?.hostPrivateKeyB64Url && existing?.hostPublicKeyB64Url
          ? {
              hostId: existing.hostId,
              privateKeyB64Url: existing.hostPrivateKeyB64Url,
              publicKeyB64Url: existing.hostPublicKeyB64Url,
            }
          : generateP256Identity();

      const saved: SavedCliAuth = {
        relayOrigin: origin,
        accessToken: poll.accessToken,
        user: poll.user,
        hostId: identity.hostId,
        hostPrivateKeyB64Url: identity.privateKeyB64Url,
        hostPublicKeyB64Url: identity.publicKeyB64Url,
        updatedAt: new Date().toISOString(),
      };
      saveCliAuth(saved);
      console.log(`✅ 登录成功！欢迎 ${poll.user.email || poll.user.displayName}`);
      console.log(`   下一步：运行 \`pipibot up\` 将本机接入免费加密中转，手机/网页端即可随时接管本机 Agent。\n`);
      return saved;
    }
  }
  throw new Error('登录超时，请重试');
}

export async function listAccountDevices(relayOrigin?: string): Promise<void> {
  const auth = loadCliAuth();
  if (!auth?.accessToken) {
    console.log('尚未登录，请先运行：pipibot login');
    return;
  }
  const origin = (relayOrigin ?? auth.relayOrigin ?? DEFAULT_RELAY_ORIGIN).replace(/\/+$/, '');
  const resp = await resilientJsonFetch<{
    devices: Array<{ id: string; name: string; platform: string; hostId: string; isOnline: boolean; capabilities: string[] }>;
  }>(`${origin}/api/devices`, {
    headers: { Authorization: `Bearer ${auth.accessToken}` },
  });
  if (!resp.ok) {
    console.log(`获取设备列表失败 (${resp.status})，请重新登录：pipibot login`);
    return;
  }
  const data = resp.data;
  if (!data.devices.length) {
    console.log('当前账号下暂无已注册设备。在本机运行 `pipibot up` 即可上线。');
    return;
  }
  console.log(`\n📱 我的 PiPiBot 设备（${auth.user.email || auth.user.displayName}）：`);
  for (const d of data.devices) {
    const status = d.isOnline ? '🟢 在线' : '⚪ 离线';
    const caps = d.capabilities?.length ? ` [${d.capabilities.join(', ')}]` : '';
    console.log(`  ${status}  ${d.name} (${d.platform}) · hostId=${d.hostId}${caps}`);
  }
  console.log('');
}

// MARK: - Herdr-style Local Agent Supervisor + E2EE Relay Host


type FleetTool = { label?: string; command: string; args?: string[]; cwd?: string; output?: string; confirm?: boolean };
type FleetProject = { id: string; name: string; hostId: string; cwd: string; agent: string; instructions?: string };
type StepPlan = {
  label?: string;
  tool?: string; agent?: string; hostId?: string; tag?: string; prompt?: string;
  mode?: 'tui'; after?: number[]; input?: number; confirm?: boolean; projectId?: string;
};
type FleetConfig = {
  agents?: Record<string, { name: string; command: string; args: string[]; interactiveArgs?: string[] }>;
  fallbackModel?: string; home?: boolean; direct?: boolean; address?: string; tags?: string[];
  tools?: Record<string, FleetTool>; instructions?: string;
  projects?: FleetProject[];
  workflows?: Record<string, { steps: StepPlan[]; keywords?: string[] }>;
};
type FleetNode = {
  name: string; hostId: string; hostPubKey: string; isOnline: boolean; direct?: string[];
  workspacePath?: string; handoffHarnesses?: { id: string; supportedModes: string[] }[];
  runtime?: { tools: string[]; tags: string[]; role: string; cores: number; memoryMB: number };
};
type Artifact = { id: string; name: string; bytes: number; sha256: string };
type FleetStep = StepPlan & {
  id: string; status: string; node?: string; hostName?: string; sessionId?: string;
  result?: string; artifact?: Artifact; transferred?: number; transport?: string;
  usage?: AgentUsage; error?: string; approved?: boolean; nativeSession?: string; cwd?: string;
};
type FleetTask = {
  id: string; goal: string; project?: FleetProject; workflow?: string; updatedAt: string;
  steps: FleetStep[]; status: string;
};
const chunkBytes = 192 * 1024;
const edgeActions = new Map([['system.info', 'uname -a'], ['disk.usage', 'df -k'], ['uptime', 'uptime']]);

function saveRecord(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file + '.tmp', JSON.stringify(value), { mode: 0o600 });
  renameSync(file + '.tmp', file);
}

function cliSessionDir(auth: SavedCliAuth): string {
  return join(dirname(cliAuthFilePath()), 'cli-sessions', auth.user.id, auth.hostId);
}

type McpGrant = { name: string; scope: 'observe' | 'control' | 'custom'; digest: string; tools?: string[] };
type McpChange = { action: 'create' | 'revoke'; name: string; scope?: McpGrant['scope']; digest?: string; tools?: string[] };

function readMcpGrants(file: string): McpGrant[] {
  if (!existsSync(file)) return [];
  const grants = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(grants) || !grants.every((grant) => typeof grant?.name === 'string' &&
      typeof grant.digest === 'string' && (['observe', 'control'].includes(grant.scope) ||
        (grant.scope === 'custom' && Array.isArray(grant.tools))))) throw new Error('invalid_mcp_grants');
  return grants;
}

function changeMcpGrant(file: string, change: McpChange, catalog?: McpTool[]) {
  const { action, name, scope, digest, tools } = change;
  if (typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(name)) throw new Error('invalid_name');
  const grants = readMcpGrants(file);
  const existing = grants.find((grant) => grant.name === name);
  if (action === 'revoke') {
    if (!existing) throw new Error('mcp_grant_not_found');
    saveRecord(file, grants.filter((grant) => grant !== existing));
    return;
  }
  if (existing) throw new Error('mcp_name_taken');
  if (action !== 'create' || typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest) ||
      !scope || !['observe', 'control', 'custom'].includes(scope)) throw new Error('invalid_grant');
  if (scope === 'custom') {
    const available = new Set(catalog?.map((tool) => tool.name));
    if (!Array.isArray(tools) || !tools.length || tools.some((tool) => !available.has(tool))) throw new Error('invalid_tools');
  }
  saveRecord(file, [...grants, { name, scope, digest, tools: scope === 'custom' ? tools : undefined }]);
}

function manageMcpGrants([action, name, option, ...extra]: string[]): void {
  const auth = loadCliAuth();
  if (!auth?.user || !auth.hostId) throw new Error('请先执行 pipibot login');
  const file = join(cliSessionDir(auth), 'mcp-grants.json');
  const url = new URL('/mcp/' + auth.hostId, auth.relayOrigin);
  if (action === 'list' && !name) {
    console.log(url.href);
    for (const grant of readMcpGrants(file)) console.log(`${grant.name}\t${grant.scope}`);
    return;
  }
  if (!name || (action !== 'create' && action !== 'revoke') ||
      extra.length || (option && !(action === 'create' && option === '--control'))) {
    throw new Error('用法: pipibot mcp create <name> [--control] | list | revoke <name>');
  }
  if (action === 'revoke') {
    changeMcpGrant(file, { action, name });
    console.log(`已撤销 ${name}`);
    return;
  }
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error('MCP 中继必须使用 HTTPS');
  }
  const scope = option === '--control' ? 'control' : 'observe';
  const token = 'pipi_mcp_' + randomBytes(32).toString('base64url');
  changeMcpGrant(file, { action, name, scope, digest: sha256Hex(token) });
  console.log(`${name} (${scope}) · ${scope === 'control' ? '可接管会话并以当前用户执行任意命令' : '可读取会话及输出'} · Token 仅显示一次`);
  console.log(`URL: ${url.href}\nAuthorization: Bearer ${token}`);
}

type McpTool = {
  name: string; description: string; path: string; observe?: boolean;
  fields: string[]; required: string[];
  binary?: string; agent?: string; fleetTool?: FleetTool; browserAction?: string;
  recipe?: (input: Record<string, string>) => string[];
};

type McpParams = { protocolVersion?: string; name?: string; arguments?: unknown; cursor?: string };
const mcpServerInfo = { name: 'pipibot-node', version: PIPIBOT_CLI_VERSION };
const mcpSessionId = /^agt_[a-zA-Z0-9_-]+$/;

const nodeMcpTools: McpTool[] = [
  { name: 'node_info', description: 'Get node, workspace and installed agent IDs and modes.', path: '', observe: true, fields: [], required: [] },
  { name: 'list_sessions', description: 'List up to 50 recent agent and terminal sessions with owners and status.', path: '', observe: true, fields: [], required: [] },
  { name: 'get_session', description: 'Poll status and recent output by sessionId.', path: '', observe: true, fields: ['sessionId'], required: ['sessionId'] },
  { name: 'dispatch_agent', description: 'Start an installed agent by ID (default cli, prompt required unless tui). Poll get_session. For a terminal use agent shell without prompt.', path: '/api/agents/run', fields: ['agent', 'prompt', 'mode', 'cwd'], required: ['agent'] },
  { name: 'takeover_session', description: 'Transfer input ownership of a running interactive TUI to this client.', path: '/api/agents/:id/takeover', fields: ['sessionId'], required: ['sessionId'] },
  { name: 'send_input', description: 'Send a line and Enter to an owned interactive session. Use takeover_session first for another owner.', path: '/api/agents/:id/input', fields: ['sessionId', 'text'], required: ['sessionId', 'text'] },
  { name: 'send_keys', description: 'Send raw keystrokes without Enter to an owned TUI, e.g. Escape or arrow keys.', path: '/api/agents/:id/input', fields: ['sessionId', 'raw'], required: ['sessionId', 'raw'] },
  { name: 'stop_session', description: 'Request termination of a running session.', path: '/api/agents/:id/stop', fields: ['sessionId'], required: ['sessionId'] },
  { name: 'run_shell', description: 'Run a command as the node user (15s timeout). Returns stdout, stderr and exitCode.', path: '/api/shell/exec', fields: ['command', 'cwd'], required: ['command'] },
  { name: 'list_directory', description: 'List up to 120 directory entries. Relative paths use the node workspace.', path: '/api/files/list', fields: ['path'], required: [] },
  { name: 'read_file', description: 'Read the beginning of a UTF-8 file on this node.', path: '/api/files/read', fields: ['path'], required: ['path'] },
  { name: 'file_info', description: 'Get file size, type and modification time.', path: '', fields: ['path'], required: ['path'] },
  { name: 'file_checksum', description: 'Compute the SHA-256 digest of a file.', path: '', fields: ['path'], required: ['path'] },
  { name: 'read_files', description: 'Read up to 10 UTF-8 files, first 8 KiB per file.', path: '', fields: ['paths'], required: ['paths'] },
  { name: 'read_lines', description: 'Read up to 200 lines of a UTF-8 file from a 1-based line number.', path: '', fields: ['path', 'start'], required: ['path', 'start'] },
  { name: 'copy_file', description: 'Copy a file without overwriting an existing destination.', path: '', fields: ['path', 'destination'], required: ['path', 'destination'] },
  { name: 'move_file', description: 'Rename or move a file to a new path.', path: '', fields: ['path', 'destination'], required: ['path', 'destination'] },
  { name: 'create_directory', description: 'Create a directory and missing parents.', path: '', fields: ['path'], required: ['path'] },
  { name: 'write_file', description: 'Create or overwrite a UTF-8 file.', path: '', fields: ['path', 'content'], required: ['path', 'content'] },
  { name: 'replace_text', description: 'Replace exactly one matching text fragment in a UTF-8 file.', path: '', fields: ['path', 'before', 'after'], required: ['path', 'before', 'after'] },
  { name: 'system_info', description: 'Inspect CPU, memory, uptime, workspace Git state and active agents.', path: '', fields: [], required: [] },
  { name: 'search_tools', description: 'Find available tools by substring, including local commands. Use the returned name with tools/call.', path: '', fields: ['query'], required: ['query'] },
];

const browserMcpActions: Record<string, [string, ...string[]]> = {
  launch: ['Launch or attach to Chromium and optionally open a URL.', 'url'],
  tabs: ['List browser tab IDs and titles.'],
  'switch-tab': ['Switch to a tab by targetId.', 'targetId'],
  navigate: ['Open a web page.', 'url'],
  snapshot: ['Read visible text and interactive element references.'],
  screenshot: ['Capture a JPEG of the browser viewport.'],
  'click-ref': ['Click an element from browser_snapshot.', 'ref'],
  click: ['Click viewport coordinates.', 'x', 'y'],
  wheel: ['Scroll vertically in pixels.', 'deltaY'],
  type: ['Insert text into the focused field.', 'text'],
  key: ['Press a key, e.g. Enter or Tab.', 'key'],
  back: ['Go back in history.'], forward: ['Go forward in history.'],
  reload: ['Reload the current page.'], stop: ['Stop the managed browser or detach.'],
};

function discoverMcpCommands() {
  const commands = new Map<string, McpTool>();
  for (const directory of new Set((process.env.PATH ?? '').split(delimiter).filter(isAbsolute))) {
    let names: string[];
    try { names = readdirSync(directory); } catch { continue; }
    for (const name of names) {
      if (platform() === 'win32' && !/\.exe$/i.test(name)) continue;
      const binary = join(directory, name);
      const command = platform() === 'win32' ? name.slice(0, -4).toLowerCase() : name;
      const id = /^[A-Za-z0-9_-]{1,60}$/.test(command) ? 'cmd_' + command :
        'bin_' + name.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 47) + '_' + sha256Hex(name).slice(0, 12);
      if (commands.has(id)) continue;
      try {
        accessSync(binary, constants.X_OK);
        if (!statSync(binary).isFile()) continue;
      } catch { continue; }
      commands.set(id, { name: id, binary, description: 'Run ' + name + ' with separate argv strings (no shell, 15s timeout).',
        path: '', fields: ['args', 'cwd'], required: [] });
    }
  }
  const recipes: McpTool[] = [];
  const add = (program: string, name: string, description: string, recipe: NonNullable<McpTool['recipe']>, ...required: string[]) => {
    const binary = commands.get('cmd_' + program)?.binary;
    if (binary) recipes.push({ name, description, binary, recipe, path: '', fields: [...required, 'cwd'], required });
  };
  add('git', 'git_root', 'Locate the repository root.', () => ['rev-parse', '--show-toplevel']);
  add('git', 'git_status', 'Check the branch and modified files.', () => ['status', '--short', '--branch']);
  add('git', 'git_diff', 'Inspect unstaged changes.', () => ['diff', '--no-ext-diff']);
  add('git', 'git_staged_diff', 'Inspect changes staged for commit.', () => ['diff', '--cached', '--no-ext-diff']);
  add('git', 'git_history', 'Read the latest 30 commit summaries.', () => ['log', '-30', '--oneline', '--decorate']);
  add('git', 'git_branches', 'List local and remote branches.', () => ['branch', '--all']);
  add('git', 'git_worktrees', 'List worktree paths, commits and branches.', () => ['worktree', 'list', '--porcelain']);
  add('git', 'git_files', 'List tracked files.', () => ['ls-files']);
  add('git', 'git_blame', 'Show line authorship for one file.', (input) => ['blame', '--', input.path!], 'path');
  add('git', 'git_search', 'Find literal text in tracked files.', (input) => ['grep', '-n', '-F', '-e', input.query!], 'query');
  add('rg', 'find_files', 'Find files by glob, respecting ignore files.', (input) => ['--files', '--glob', input.glob!], 'glob');
  add('rg', 'search_text', 'Find literal text recursively with file and line numbers.', (input) => ['-n', '-F', '--', input.query!, '.'], 'query');
  return recipes.concat([...commands.values()].sort((left, right) => left.name.localeCompare(right.name)));
}

const mcpNumericFields = new Set(['x', 'y', 'deltaY', 'start']);
const mcpArrayFields = new Set(['args', 'paths']);

function mcpToolSchema(tool: McpTool) {
  const properties = Object.fromEntries(tool.fields.map((key) => [key, mcpArrayFields.has(key) ? {
    type: 'array', items: { type: 'string' }, ...(key === 'paths' ? { minItems: 1, maxItems: 10 } : {}),
  } : key === 'start' ? { type: 'integer', minimum: 1 } : {
    type: mcpNumericFields.has(key) ? 'number' : 'string', ...(key === 'mode' ? { enum: ['cli', 'tui', 'acp'] } : {}),
    ...(key === 'sessionId' ? { pattern: mcpSessionId.source } : {}),
  }]));
  return { name: tool.name, description: tool.description,
    inputSchema: { type: 'object', properties, required: tool.required, additionalProperties: false } };
}

function validMcpInput(tool: McpTool, args: unknown): args is Record<string, unknown> {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return false;
  if (tool.required.some((field) => !Object.hasOwn(args, field))) return false;
  return Object.entries(args).every(([key, value]) => {
    if (!tool.fields.includes(key)) return false;
    if (mcpArrayFields.has(key)) return Array.isArray(value) && value.every((item) => typeof item === 'string') &&
      (key !== 'paths' || (value.length > 0 && value.length <= 10));
    if (key === 'start') return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
    if (mcpNumericFields.has(key)) return typeof value === 'number';
    return typeof value === 'string' && (key !== 'path' || value.trim().length > 0);
  });
}

function mcpOutput(value: unknown, isError = false) {
  return { result: { isError, content: [{ type: 'text', text: JSON.stringify(value) }] } };
}

async function digestFile(path: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

function parseFleetConfig(path: string): FleetConfig {
  if (!existsSync(path)) return {};
  const config: FleetConfig = JSON.parse(readFileSync(path, 'utf8'));
  for (const [id, tool] of Object.entries(config.tools ?? {})) {
    if (!/^[a-zA-Z0-9_.-]{1,64}$/.test(id) || !tool.command ||
        (tool.args && (!Array.isArray(tool.args) || tool.args.some((arg) => typeof arg !== 'string')))) {
      throw new Error('invalid_tool: ' + id);
    }
  }
  for (const [name, flow] of Object.entries(config.workflows ?? {})) {
    if (!Array.isArray(flow.steps) || !flow.steps.length || flow.steps.some((step, i) =>
      (step.after ?? []).concat(step.input ?? []).some((dep) => !Number.isInteger(dep) || dep < 0 || dep >= i))) {
      throw new Error('invalid_workflow: ' + name);
    }
  }
  return config;
}

function sealPeer(key: Buffer, sid: string, dir: string, seq: number, payload: unknown) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(['v1', sid, dir, seq].join('|')));
  const ct = Buffer.concat([cipher.update(JSON.stringify(payload)), cipher.final(), cipher.getAuthTag()]);
  return { sid, dir, seq, nonce: nonce.toString('base64url'), ct: ct.toString('base64url') };
}

function decryptPeer(key: Buffer, frame: { sid: string; dir: string; seq: number; ct: string; nonce: string }) {
  const data = Buffer.from(frame.ct, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(frame.nonce, 'base64url'));
  decipher.setAAD(Buffer.from(['v1', frame.sid, frame.dir, frame.seq].join('|')));
  decipher.setAuthTag(data.subarray(-16));
  return JSON.parse(Buffer.concat([decipher.update(data.subarray(0, -16)), decipher.final()]).toString());
}

// One outstanding request per peer. Keep the connection for the entire file transfer.
export class FleetPeer {
  private readonly auth: SavedCliAuth;
  private readonly node: FleetNode;
  private readonly identity = generateP256Identity();
  private readonly sid = randomUUID();
  private readonly key: Buffer;
  private seq = 0;
  private ws?: WebSocket;
  private direct?: string;
  private discovered = false;
  transport = 'relay';

  constructor(auth: SavedCliAuth, node: FleetNode) {
    this.auth = auth;
    this.node = node;
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(Buffer.from(this.identity.privateKeyB64Url, 'base64url'));
    this.key = deriveRelaySessionKey(ecdh, node.hostPubKey, node.hostId, this.sid);
  }

  close() { this.ws?.close(); }

  private async relay(frame: object) {
    const ws = this.ws ??= new WebSocket(this.auth.relayOrigin.replace(/^http/, 'ws') + '/ws');
    return new Promise<any>((resolve, reject) => {
      const fail = () => { clearTimeout(timer); reject(new Error('peer_unreachable')); };
      const timer = setTimeout(fail, 20000);
      ws.onclose = ws.onerror = fail;
      ws.onmessage = (event) => {
        const msg = JSON.parse(String(event.data));
        if (msg.type === 'joined') {
          if (!msg.hostOnline) return fail();
          ws.send(JSON.stringify(frame));
        } else if (msg.type === 'envelope') {
          clearTimeout(timer);
          resolve(msg);
        } else if (msg.type === 'error') fail();
      };
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(frame));
      else ws.onopen = () => ws.send(JSON.stringify({
        type: 'client_join', hostId: this.node.hostId, clientId: this.identity.hostId,
      }));
    });
  }

  async request(path: string, body: object) {
    const reqId = String(++this.seq);
    const frame = {
      type: 'envelope', v: 1, hostId: this.node.hostId, clientId: this.identity.hostId,
      clientPubKey: this.identity.publicKeyB64Url,
      ...sealPeer(this.key, this.sid, 'c2h', this.seq, {
        kind: 'http_req', reqId, method: 'POST', path, body, token: this.auth.accessToken,
      }),
    };
    if (!this.discovered) {
      this.discovered = true;
      try {
        this.direct = await Promise.any((this.node.direct ?? []).map(async (origin) => {
          const response = await fetch(origin + '/identity', { redirect: 'error', signal: AbortSignal.timeout(800) });
          if (await response.text() !== this.node.hostId) throw new Error('wrong_peer');
          return origin;
        }));
      } catch { /* No reachable local address. */ }
    }
    let reply;
    if (this.direct) {
      try {
        const response = await fetch(this.direct + '/work', {
          method: 'POST', redirect: 'error', body: JSON.stringify(frame), signal: AbortSignal.timeout(12000),
        });
        reply = decryptPeer(this.key, await response.json());
        this.transport = 'direct';
      } catch {
        this.direct = undefined;
        if (!path.startsWith('/api/work/peer/') && !['/api/work/task', '/api/work/overview'].includes(path)) {
          throw new Error('request_unconfirmed');
        }
      }
    }
    if (!reply) {
      reply = decryptPeer(this.key, await this.relay(frame));
      this.transport = 'relay';
    }
    if (reply.reqId !== reqId) throw new Error('unexpected_response');
    if (reply.body.error) throw new Error(reply.body.error);
    return reply.body;
  }
}


export class PipiCliAgentRelayHost {

  private readonly fleet: FleetConfig;
  private readonly tasks = new Map<string, FleetTask>();
  private projects: FleetProject[] = [];
  private readonly executing = new Set<string>();
  private workTimer?: ReturnType<typeof setInterval>;
  private directServer?: ReturnType<typeof createServer>;
  private directURLs: string[] = [];
  private scheduling = false;

  private async listenDirect() {
    if (!this.sessionDir || this.fleet.direct === false) return;
    const addresses = this.fleet.address ? [this.fleet.address] : Object.values(networkInterfaces()).flat()
      .filter((nic) => nic?.family === 'IPv4' && !nic.internal &&
        /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[789]\d|1[01]\d|12[0-7])\.)/.test(nic.address))
      .map((nic) => nic!.address);
    if (!addresses.length) return;
    const server = this.directServer = createServer(async (req, res) => {
      if (req.url === '/identity') return res.end(this.auth.hostId);
      if (req.url !== '/work' || req.method !== 'POST' || Number(req.headers['content-length']) > 512 * 1024) {
        res.writeHead(404).end(); return;
      }
      try {
        const chunks: Buffer[] = [];
        let length = 0;
        for await (const chunk of req) {
          if ((length += chunk.length) > 512 * 1024) throw new Error('frame_too_large');
          chunks.push(chunk);
        }
        const frame = JSON.parse(Buffer.concat(chunks).toString());
        const key = this.deriveSessionKey(frame.clientPubKey, frame.sid);
        const msg = decryptPeer(key, frame);
        if (frame.dir !== 'c2h' || !msg.path.startsWith('/api/work/')) throw new Error('invalid_work_request');
        const response = await this.handleRpc(frame.clientId, frame.sid, msg);
        res.end(JSON.stringify({ type: 'envelope', v: 1, hostId: this.auth.hostId, clientId: frame.clientId,
          ...sealPeer(key, frame.sid, 'h2c', frame.seq, { kind: 'http_res', reqId: msg.reqId, ...response }) }));
      } catch { res.writeHead(400).end(); }
    });
    await new Promise<void>((ready) => {
      server.once('error', () => ready());
      server.listen(0, this.fleet.address || '0.0.0.0', () => {
        const address = server.address();
        if (address && typeof address !== 'string') this.directURLs = addresses.map((ip) => 'http://' + ip + ':' + address.port);
        ready();
      });
    });
  }

  private workFile(id: string, name: string) {
    return join(this.sessionDir!, 'work', id, name);
  }

  private async workerRequest(action: string, body: Record<string, any>) {
    const id = body.id;
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('invalid_step');
    const input = this.workFile(id, 'input');
    const output = this.workFile(id, 'output');
    const session = this.sessions.get('agt_' + id);
    switch (action) {
      case 'read': {
        const file = await open(output, 'r');
        try {
          const data = Buffer.alloc(chunkBytes);
          const { bytesRead } = await file.read(data, 0, chunkBytes, body.offset);
          return { data: data.subarray(0, bytesRead).toString('base64') };
        } finally { await file.close(); }
      }
      case 'offset':
        return { offset: statSync(input, { throwIfNoEntry: false })?.size ?? 0 };
      case 'write': {
        mkdirSync(dirname(input), { recursive: true, mode: 0o700 });
        const offset = statSync(input, { throwIfNoEntry: false })?.size ?? 0;
        if (offset === body.offset) appendFileSync(input, Buffer.from(body.data, 'base64'), { mode: 0o600 });
        return { offset: statSync(input).size };
      }
      case 'cancel':
        session?.proc?.kill('SIGTERM');
        return { ok: true };
      case 'result': {
        if (!session) throw new Error('session_not_found');
        if (session.mode === 'tui') {
          return { status: session.status === 'running' ? 'interactive' : session.exitCode === 0 ? 'terminal_review' : 'failed' };
        }
        if (session.status === 'running') return { status: 'running', result: this.handoffOutput(session).slice(-800) };
        let artifact = session.artifact;
        if (!artifact && session.exitCode === 0 && session.outputName) {
          if (!existsSync(output)) throw new Error('output_missing');
          artifact = { id, name: session.outputName, bytes: statSync(output).size, sha256: await digestFile(output) };
          session.artifact = artifact;
          this.persistSession(session);
        }
        return {
          status: session.interrupted ? 'interrupted' : session.exitCode === 0 ? 'done' : 'failed',
          result: (session.agentError || session.answer || this.handoffOutput(session)).slice(-4000), artifact, nativeSession: session.nativeSession, usage: session.usage,
        };
      }
      case 'start': {
        if (session) return { sessionId: session.id };
        if (body.sha256 && await digestFile(input) !== body.sha256) {
          unlinkSync(input);
          throw new Error('checksum_mismatch');
        }
        const tool: FleetTool | undefined = body.tool && Object.hasOwn(this.fleet.tools ?? {}, body.tool)
          ? this.fleet.tools![body.tool] : undefined;
        if (body.tool && !tool) throw new Error('tool_unavailable');
        if (tool?.confirm && !body.approved) return { approval: true, label: tool.label };
        if (tool?.args?.includes('{input}') && !body.sha256) throw new Error('input_required');
        const cwd = this.resolveTargetPath(tool?.cwd || body.cwd);
        if (!statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) throw new Error('workspace_not_found');
        const harness = !tool && this.detectedAgents.find((a) => a.id === body.agent);
        if (!tool && !harness) throw new Error('harness_unavailable');
        const interactive = body.mode === 'tui';
        const adapter = harness && this.fleet.agents?.[harness.id];
        if (body.nativeSession && (body.agent === 'pipibot-local' ||
            (adapter && !(interactive ? adapter.interactiveArgs : adapter.args)?.includes('{session}')))) {
          throw new Error('invalid_session');
        }
        if (interactive && (!harness || !harness.supportedModes.includes('tui') || platform() === 'win32')) {
          throw new Error('interactive_unavailable');
        }
        if (harness && [...this.sessions.values()].some((s) => s.status === 'running' && s.cwd === cwd)) {
          throw new Error('workspace_busy');
        }
        const prompt = body.sha256 && harness ? body.prompt + '\n\nInput file: ' + input : body.prompt;
        mkdirSync(dirname(output), { recursive: true, mode: 0o700 });
        const started = this.startAgentSession(body.agent || body.tool, prompt, null, cwd, undefined,
          interactive ? 'tui' : harness && harness.supportedModes.includes('acp') ? 'acp' : 'cli',
          undefined, { id, taskId: body.taskId, goal: body.goal, work: true, tool, nativeSession: body.nativeSession,
            input: body.sha256 ? input : undefined, output });
        return { sessionId: started.id, label: tool?.label };
      }
      default: throw new Error('unknown_worker_action');
    }
  }

  private restoreWork() {
    if (!this.sessionDir || !this.fleet.home) return;
    const dir = join(this.sessionDir, 'tasks');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const projectsFile = join(this.sessionDir, 'projects.json');
    const added: FleetProject[] = existsSync(projectsFile) ? JSON.parse(readFileSync(projectsFile, 'utf8')) : [];
    this.projects = [...(this.fleet.projects ?? []), ...added];
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) {
      const task: FleetTask = JSON.parse(readFileSync(join(dir, file), 'utf8'));
      for (const step of task.steps) {
        if (step.status === 'edge_running') {
          step.status = 'interrupted';
          step.error = 'check_device_before_retry';
        }
      }
      this.tasks.set(task.id, task);
      this.saveTask(task);
    }
  }

  private saveTask(task: FleetTask) {
    const steps = task.steps;
    if (task.status !== 'cancelled' && task.status !== 'accepted') {
      task.status = steps.every((s) => s.status === 'done') ? 'review'
        : steps.some((s) => s.status === 'approval') ? 'approval'
        : steps.some((s) => s.status === 'interactive') ? 'interactive'
        : steps.some((s) => s.status === 'terminal_review') ? 'terminal_review'
        : steps.some((s) => ['failed', 'interrupted'].includes(s.status)) ? 'failed'
        : steps.some((s) => ['running','transferring','edge_running'].includes(s.status)) ? 'running'
        : steps.some((s) => s.status === 'waiting') ? 'waiting' : 'queued';
    }
    saveRecord(join(this.sessionDir!, 'tasks', task.id + '.json'), task);
  }

  private async directory() {
    const result = await resilientJsonFetch<{devices: FleetNode[]}>(this.auth.relayOrigin + '/api/devices', {
      headers: { Authorization: 'Bearer ' + this.auth.accessToken },
    });
    if (!result.ok) throw new Error('directory_unavailable');
    return result.data.devices;
  }

  private async workRequest(path: string, body: Record<string, any>) {
    if (!this.sessionDir) throw new Error('storage_required');
    if (path.startsWith('peer/')) return this.workerRequest(path.slice(5), body);
    if (!this.fleet.home) throw new Error('not_home');
    if (path === 'overview') {
      const tasks = [...this.tasks.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return {
        projects: this.projects, workflows: Object.keys(this.fleet.workflows ?? {}),
        tasks: tasks.slice(0, 100).map(({ id, goal, updatedAt, status, project }) =>
          ({ id, goal: goal.slice(0, 160), updatedAt, status, project: project?.name })),
      };
    }
    if (path === 'project') {
      const { name, cwd, hostId, agent, instructions } = body;
      if (![name, cwd, hostId, agent].every((v) => typeof v === 'string' && v.trim()) ||
          !(await this.directory()).some((n) => n.hostId === hostId && n.handoffHarnesses?.some((h) => h.id === agent))) {
        throw new Error('invalid_project');
      }
      const project = { id: randomUUID(), name: name.trim(), cwd, hostId, agent, instructions };
      this.projects.push(project);
      saveRecord(join(this.sessionDir, 'projects.json'), this.projects.slice(this.fleet.projects?.length ?? 0));
      return project;
    }
    if (path === 'create') {
      const goal = String(body.goal ?? '').trim();
      const project = this.projects.find((p) => p.id === body.projectId);
      if (!goal || goal.length > 6000 || (body.projectId && !project)) throw new Error('invalid_goal_or_project');
      const flows = this.fleet.workflows ?? {};
      const automatic = !body.tool && !body.agent && !body.hostId && !body.mode && !body.session;
      const workflow = body.workflow || (automatic ? Object.keys(flows).find((name) =>
        flows[name].keywords?.some((keyword) => goal.includes(keyword))) : undefined);
      if (body.session && (!project || body.workflow || body.tool || (body.agent && body.agent !== project.agent) ||
          (body.hostId && body.hostId !== project.hostId) || typeof body.session !== 'string' ||
          !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,159}$/.test(body.session))) throw new Error('invalid_session');
      if (workflow && !Object.hasOwn(flows, workflow)) throw new Error('unknown_workflow');
      const plan: StepPlan[] = workflow ? flows[workflow].steps : [
        { tool: body.tool || undefined, agent: body.agent || undefined, hostId: body.hostId || undefined,
          mode: body.mode === 'tui' ? 'tui' : undefined, tag: body.tag || undefined },
      ];
      const task: FleetTask = {
        id: randomUUID(), goal, status: 'queued', updatedAt: new Date().toISOString(), project, workflow,
        steps: plan.map((p, i) => ({ ...p, id: randomUUID(), status: 'queued', after: p.after ?? (i ? [i - 1] : []) })),
      };
      if (body.session) task.steps[0].nativeSession = body.session;
      this.tasks.set(task.id, task);
      this.saveTask(task);
      void this.scheduleWork();
      return task;
    }
    const task = this.tasks.get(body.id);
    if (!task) throw new Error('task_not_found');
    if (path === 'task') return task;
    if (task.status === 'cancelled') throw new Error('task_cancelled');
    const step = task.steps.find((s) => s.id === body.stepId);
    switch (path) {
      case 'finish':
        if (step?.status !== 'terminal_review') throw new Error('not_ready');
        step.status = 'done';
        step.result = String(body.prompt || '').trim().slice(0, 4000);
        break;
      case 'approve':
        if (step?.status !== 'approval') throw new Error('not_awaiting_approval');
        step.approved = true;
        step.status = 'queued';
        break;
      case 'retry':
        if (!step || !['failed','interrupted'].includes(step.status)) throw new Error('not_failed');
        task.steps[task.steps.indexOf(step)] = {
          ...step, id: randomUUID(), status: 'queued', sessionId: undefined, error: undefined, approved: false,
          node: undefined, hostName: undefined, result: undefined, usage: undefined, transport: undefined, transferred: undefined,
        };
        break;
      case 'continue': {
        if (typeof body.prompt !== 'string' || !body.prompt.trim() || !['review', 'accepted'].includes(task.status)) throw new Error('invalid_followup');
        const last = task.steps.findLast((s) => !s.tool);
        const input = body.inputId ? task.steps.findIndex((s) => s.id === body.inputId && s.artifact) : undefined;
        if (input === -1) throw new Error('artifact_missing');
        task.steps.push({ id: randomUUID(), status: 'queued', prompt: body.prompt.trim().slice(0, 4000),
          tool: body.tool || undefined, input, agent: body.tool ? undefined : body.agent || last?.agent,
          hostId: body.hostId || (body.tool ? undefined : last?.node), projectId: last?.projectId, after: task.steps.map((_, i) => i) });
        task.status = 'queued';
        break;
      }
      case 'accept':
        if (task.status !== 'review') throw new Error('not_ready');
        task.status = 'accepted';
        break;
      case 'cancel': {
        if (task.status === 'accepted') throw new Error('task_accepted');
        task.status = 'cancelled';
        this.saveTask(task);
        const nodes = await this.directory();
        for (const item of task.steps) {
          if (['done','failed'].includes(item.status)) continue;
          const node = nodes.find((n) => n.hostId === item.node);
          if (item.sessionId && node?.isOnline) {
            const peer = this.peer(node);
            try { await peer.request('cancel', { id: item.id }); }
            finally { peer.close(); }
          }
          item.status = item.status === 'edge_running' || (item.sessionId && !node?.isOnline) ? 'stop_unconfirmed' : 'cancelled';
        }
        break;
      }
      default: throw new Error('unknown_task_action');
    }
    task.updatedAt = new Date().toISOString();
    this.saveTask(task);
    void this.scheduleWork();
    return task;
  }

  private peer(node: FleetNode) {
    if (node.hostId === this.auth.hostId) return {
      transport: 'local', close() {}, request: (action: string, body: object) => this.workerRequest(action, body),
    };
    const link = new FleetPeer(this.auth, node);
    return {
      get transport() { return link.transport; }, close: () => link.close(),
      request: (action: string, body: object) => link.request('/api/work/peer/' + action, body),
    };
  }

  private async scheduleWork() {
    if (this.stopped || this.scheduling || !this.fleet.home) return;
    const tasks = [...this.tasks.values()].filter((task) => !['cancelled','accepted','review'].includes(task.status));
    const ready = tasks.flatMap((task) => task.steps.filter((step) =>
      !this.executing.has(step.id) && ['queued','waiting','running','interactive','transferring'].includes(step.status)
      && [...(step.after ?? []), ...(step.input === undefined ? [] : [step.input])].every((i) => task.steps[i].status === 'done')
    ).map((step) => ({ task, step })));
    if (!ready.length) return;
    this.scheduling = true;
    try {
      const nodes = await this.directory();
      for (const { task, step } of ready) {
        this.executing.add(step.id);
        void this.advance(task, step, nodes).catch((error) => {
          if (task.status === 'cancelled' || this.stopped) return;
          step.error = error.message;
          step.status = ['peer_unreachable', 'workspace_busy'].includes(error.message) ? 'waiting'
            : error.message === 'session_not_found' ? 'interrupted'
            : error.message === 'approval_required' ? 'approval' : 'failed';
        }).finally(() => {
          this.executing.delete(step.id);
          if (this.stopped) return;
          task.updatedAt = new Date().toISOString();
          this.saveTask(task);
        });
      }
    } catch (err) { console.warn('[fleet] directory', String(err)); }
    finally { this.scheduling = false; }
  }

  private async advance(task: FleetTask, step: FleetStep, nodes: FleetNode[]) {
    const project = step.projectId ? this.projects.find((p) => p.id === step.projectId) : task.project;
    if (step.projectId && !project) throw new Error('project_not_found');
    const agent = step.tool ? undefined : step.agent || project?.agent;
    const pinned = step.node || step.hostId || (!step.tool && project?.hostId);
    const eligible = nodes.filter((node) => node.runtime && (!pinned || pinned === node.hostId)
      && (!step.tag || node.runtime.tags.includes(step.tag))
      && (step.tool ? node.runtime.tools.includes(step.tool) : node.handoffHarnesses?.some((h) => (!agent || h.id === agent) && h.supportedModes.includes(step.mode ?? 'cli'))));
    const score = (n: FleetNode) => (!step.tool && !agent && n.handoffHarnesses?.every((h) => h.id === 'pipibot-local') ? -100000 : 0)
      + (n.hostId === project?.hostId ? 10000 : 0) + (n.runtime?.cores ?? 0);
    const node = eligible.filter((n) => n.isOnline).sort((a,b) => score(b) - score(a))[0];
    if (!node) {
      step.status = 'waiting';
      step.error = eligible.length ? 'device_offline' : 'no_matching_device';
      return;
    }
    step.error = undefined;
    step.node = node.hostId;
    step.hostName = node.name;
    const edge = node.hostPubKey === 'edge-https';
    if (edge) step.label = ({ 'system.info': '查看系统信息', 'disk.usage': '查看磁盘用量', uptime: '查看运行时间' } as Record<string,string>)[step.tool!];
    if ((edge || step.confirm) && !step.approved) { step.status = 'approval'; return; }
    if (task.status === 'cancelled' || this.stopped) return;
    if (edge) {
      const command = edgeActions.get(step.tool!);
      if (!command || step.input !== undefined) throw new Error('edge_action_unsupported');
      step.status = 'edge_running';
      step.transport = 'https';
      this.saveTask(task);
      const response = await fetch(this.auth.relayOrigin + '/api/edge/exec', {
        method: 'POST', headers: { Authorization: 'Bearer ' + this.auth.accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ hostId: node.hostId, command }),
      });
      const result = await response.json();
      step.status = result.ok ? 'done' : 'failed';
      step.result = [result.stdout, result.stderr, result.error].filter(Boolean).join('\n').slice(-4000);
      return;
    }

    const target = this.peer(node);
    try {
      if (!step.sessionId) {
        const source = step.input === undefined ? undefined : task.steps[step.input];
        if (source) {
          const artifact = source.artifact;
          if (!artifact) throw new Error('artifact_missing');
          const origin = nodes.find((n) => n.hostId === source.node && n.isOnline);
          if (!origin) { step.status = 'waiting'; step.error = 'source_offline'; return; }
          const reader = this.peer(origin);
          try {
            step.status = 'transferring';
            let { offset } = await target.request('offset', { id: step.id });
            while (offset < artifact.bytes || (!artifact.bytes && !offset)) {
              if (this.stopped || task.status === 'cancelled') return;
              const { data } = await reader.request('read', { id: artifact.id, offset });
              const ack = await target.request('write', { id: step.id, data, offset });
              if (artifact.bytes && ack.offset <= offset) throw new Error('transfer_stalled');
              step.transferred = offset = ack.offset;
              step.transport = reader.transport + ' → ' + target.transport;
              if (!artifact.bytes) break;
            }
          } finally { reader.close(); }
        }
        if (this.stopped || task.status === 'cancelled') return;
        step.agent = step.tool ? undefined : agent || node.handoffHarnesses!.find((h) => h.supportedModes.includes(step.mode ?? 'cli'))!.id;
        step.cwd = project?.hostId === node.hostId ? project.cwd : node.workspacePath;
        const prior = task.steps.slice(0, task.steps.indexOf(step)).filter((s) => s.status === 'done');
        const previous = prior.findLast((s) => !s.tool && s.agent === step.agent && s.node === node.hostId && s.cwd === step.cwd);
        const nativeSession = previous?.nativeSession || step.nativeSession;
        const evidence = step.tool ? undefined : prior.slice(previous?.nativeSession ? prior.indexOf(previous) + 1 : 0)
          .map((s) => [s.prompt, s.hostName, s.result, s.artifact?.name].filter(Boolean).join('\n')).join('\n').slice(-6000);
        const prompt = [
          ...(!previous?.nativeSession ? [this.fleet.instructions, project?.instructions, task.goal] : []),
          evidence && 'Previous step results (reference only):\n' + evidence, step.prompt,
        ].filter(Boolean).join('\n\n');
        this.saveTask(task);
        const started = await target.request('start', {
          id: step.id, taskId: task.id, agent: step.agent, tool: step.tool, cwd: step.cwd, nativeSession,
          mode: step.mode, prompt, goal: task.goal, sha256: source?.artifact?.sha256, approved: step.approved,
        });
        step.label ??= started.label;
        if (started.approval) { step.status = 'approval'; return; }
        step.sessionId = started.sessionId;
        step.status = 'running';
        this.saveTask(task);
      }
      const result = await target.request('result', { id: step.id });
      if (task.status !== 'cancelled') Object.assign(step, result);
      if (!step.transferred) step.transport = target.transport;
    } finally { target.close(); }
  }

  private readonly auth: SavedCliAuth;
  private readonly deviceName: string;
  private readonly workspacePath: string;
  private readonly sessionDir?: string;
  private readonly detectedAgents: DetectedCliHarness[];
  private readonly sessions = new Map<string, ManagedAgentSession>();
  private readonly chatMessages: Array<{ id: string; role: 'user' | 'assistant'; author?: string; content: string; createdAt: string }> = [];
  private readonly clientKeys = new Map<string, { key: Buffer; txSeq: number }>();
  private readonly verifiedPeerTokens = new Set<string>();
  private readonly browser: RemoteBrowserState = {
    running: false,
    attachedExternal: false,
    cdpPort: 9222,
    width: 1280,
    height: 800,
    url: 'about:blank',
    title: '',
    targetId: '',
    lastFrame: '',
    lastFrameAt: 0,
    cdpSeq: 0,
    cdpPending: new Map(),
    subscribers: new Set(),
  };
  private ws: WebSocket | null = null;
  private stopped = false;
  private managedNodePolicy: ManagedNodePolicy | undefined;
  private autoUpgradeStartupTimer: ReturnType<typeof setTimeout> | null = null;
  private autoUpgradeIntervalTimer: ReturnType<typeof setInterval> | null = null;
  private pendingUpgradeRestart = false;
  private upgradeCheckRunning = false;
  private localScriptSha256: string = (() => {
    try {
      const p = fileURLToPath(import.meta.url);
      return existsSync(p) ? sha256Hex(readFileSync(p)) : '';
    } catch {
      return '';
    }
  })();

  constructor(auth: SavedCliAuth, options?: { deviceName?: string; workspacePath?: string; sessionDir?: string; harnessIds?: string[]; configPath?: string; home?: boolean }) {
    this.auth = auth;
    this.deviceName = options?.deviceName?.trim() || hostname();
    this.workspacePath = options?.workspacePath?.trim() || process.cwd();
    this.detectedAgents = detectLocalCliAgents().filter((agent) => !options?.harnessIds || options.harnessIds.includes(agent.id));
    this.sessionDir = options?.sessionDir;
    this.fleet = options?.configPath ? parseFleetConfig(options.configPath) : { direct: false };
    if (options?.home) this.fleet.home = true;
    for (const [id, adapter] of Object.entries(this.fleet.agents ?? {})) {
      if (!/^[a-z0-9_-]{1,48}$/.test(id) || this.detectedAgents.some((a) => a.id === id) ||
          ['shell', 'sh', 'bash', 'zsh', 'ollama', 'pipibot-local'].includes(id) || typeof adapter.command !== 'string' || !adapter.command ||
          [adapter.args, adapter.interactiveArgs ?? []].some((args) => !Array.isArray(args) || args.some((arg) => typeof arg !== 'string'))) throw new Error('invalid_agent: ' + id);
      this.detectedAgents.push({ id, name: adapter.name || id, binary: adapter.command, defaultModel: '', models: [],
        supportedModes: adapter.interactiveArgs ? ['cli', 'tui'] : ['cli'] });
    }
    const local = this.detectedAgents.find((a) => a.id === 'ollama');
    this.detectedAgents = this.detectedAgents.filter((a) => a.id !== 'ollama');
    if (local && this.fleet.fallbackModel) {
      this.detectedAgents.push({ ...local, id: 'pipibot-local', name: 'PiPiBot', defaultModel: this.fleet.fallbackModel });
    }
    this.restoreSessions();
    this.restoreWork();
  }

  private restoreSessions(): void {
    if (!this.sessionDir || !existsSync(this.sessionDir)) return;
    for (const file of readdirSync(this.sessionDir)) {
      if (!/^agt_[a-f0-9-]{8,36}\.json$/.test(file)) continue;
      try {
        const saved = JSON.parse(readFileSync(join(this.sessionDir, file), 'utf8')) as SavedAgentSession;
        const session: ManagedAgentSession = { ...saved, subscribers: new Set(), pendingStreamChunk: '', ownerClientId: null, lastSavedAt: Date.now() };
        if (session.status === 'running') {
          session.status = 'exited';
          session.exitCode = 128;
          session.interrupted = true;
        }
        this.sessions.set(session.id, session);
      } catch (error) {
        console.error('[pipibot-session] Failed to restore', file, error);
      }
    }
  }

  private persistSession(session: ManagedAgentSession): boolean {
    if (!this.sessionDir || session.mode === 'tui') return true;
    try {
      const { proc, subscribers, pendingStreamChunk, flushTimer, lastSavedAt, ...saved } = session;
      const path = join(this.sessionDir, session.id + '.json');
      mkdirSync(this.sessionDir, { recursive: true, mode: 0o700 });
      writeFileSync(path + '.tmp', JSON.stringify(saved), { mode: 0o600 });
      renameSync(path + '.tmp', path);
      session.lastSavedAt = Date.now();
      return true;
    } catch (error) {
      console.error('[pipibot-session] Failed to save', session.id, error);
      return false;
    }
  }

  private installedAgents(): DetectedCliHarness[] {
    return this.detectedAgents.map((agent) => {
      const model = this.managedNodePolicy?.models[agent.id];
      if (!model) return agent;
      return { ...agent, defaultModel: model, models: [...new Set([model, ...agent.models])], configSource: 'managed-node-policy' };
    });
  }

  private autoUpgradeEnabled(): boolean {
    return this.managedNodePolicy?.autoUpgrade !== false &&
      isAutoUpgradeEnabled() && !isInsideGitSourceCheckout(fileURLToPath(import.meta.url));
  }

  private handoffOutput(session: ManagedAgentSession): string {
    return PipiCliAgentRelayHost.stripAnsi(session.outputLines.slice(session.outputLines[0]?.includes('] 启动 ') ? 1 : 0).join('\n')).slice(-8000).trim();
  }

  private async planHandoff(session: ManagedAgentSession, body: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
    const { targetHostId, agent, mode, cwd, note, syncGit = false } = body;
    if (!this.sessionDir || session.mode === 'tui' || !session.goal) {
      return { status: 400, body: { error: 'handoff_requires_managed_headless_session' } };
    }
    if (typeof targetHostId !== 'string' || targetHostId === this.auth.hostId || typeof agent !== 'string' ||
        (mode !== 'cli' && mode !== 'acp') || typeof cwd !== 'string' || !cwd.trim() || cwd.length > 1024 ||
        typeof note !== 'string' || note.length > 4000 || typeof syncGit !== 'boolean') {
      return { status: 400, body: { error: 'invalid_handoff' } };
    }
    const headers = { Authorization: 'Bearer ' + this.auth.accessToken };
    try {
      const profile = await resilientJsonFetch<{ devices?: Array<{
        hostId: string;
        hostPubKey: string;
        handoffHarnesses?: Array<{ id: string; supportedModes: string[] }>;
      }> }>(this.auth.relayOrigin + '/api/auth/me', { headers });
      const target = profile.data.devices?.find((d) => d.hostId === targetHostId);
      if (!target?.handoffHarnesses?.some((h) => h.id === agent && h.supportedModes.includes(mode))) {
        return { status: 400, body: { error: 'harness_unavailable' } };
      }
      const previous = session.nextHandoff;
      if (previous) {
        const queue = await resilientJsonFetch<{ handoffs?: Array<{ id: string; status: string }> }>(
          this.auth.relayOrigin + '/api/devices/handoffs', { headers },
        );
        const status = queue.data.handoffs?.find((item) => item.id === previous.id)?.status;
        if (status !== 'failed' && status !== 'interrupted') {
          return { status: 409, body: { error: 'handoff_already_planned' } };
        }
      }
      const plan = { id: randomUUID(), targetHostId, targetPublicKey: target.hostPubKey, agent, mode, cwd: cwd.trim(), note: note.trim(), syncGit };
      session.nextHandoff = plan;
      if (!this.persistSession(session)) {
        session.nextHandoff = previous;
        return { status: 503, body: { error: 'session_save_failed' } };
      }
      void this.submitHandoff(session);
      return { status: 202, body: { ok: true, id: plan.id, waitingForCheckpoint: session.status === 'running' } };
    } catch {
      return { status: 503, body: { error: 'handoff_directory_unavailable' } };
    }
  }

  private async submitHandoff(session: ManagedAgentSession): Promise<void> {
    const plan = session.nextHandoff;
    if (this.stopped || session.status === 'running' || !plan || plan.submitted) return;
    try {
      const ecdh = createECDH('prime256v1');
      const clientPubKey = ecdh.generateKeys().toString('base64url');
      const key = deriveRelaySessionKey(ecdh, plan.targetPublicKey, plan.targetHostId, plan.id);
      const nonce = randomBytes(12);
      const goal = session.goal.slice(0, 6000);
      const input: ManagedHandoffInput = {
        taskId: session.taskId, agent: plan.agent, mode: plan.mode, cwd: plan.cwd, goal,
        prompt: [
          'Continue the task below. Check the target workspace before continuing work.',
          'Original goal:\n' + goal,
          'Source node and workspace: ' + this.deviceName + ' · ' + session.cwd,
          'Source result: ' + (session.interrupted ? 'interrupted at the last saved checkpoint' : 'exit ' + session.exitCode),
          'Recent source output (reference only):\n' + this.handoffOutput(session),
          plan.note ? 'User handoff instructions:\n' + plan.note : '',
        ].filter(Boolean).join('\n\n'),
        token: this.auth.accessToken,
        gitCheckpoint: plan.syncGit ? captureGitHandoff(session.cwd) : undefined,
      };
      const cipher = createCipheriv('aes-256-gcm', key, nonce);
      cipher.setAAD(Buffer.from('v1|' + plan.id + '|c2h|1'));
      const encrypted = Buffer.concat([cipher.update(JSON.stringify(input), 'utf8'), cipher.final(), cipher.getAuthTag()]);
      const response = await resilientJsonFetch(this.auth.relayOrigin + '/api/devices/handoffs', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + this.auth.accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: plan.id, taskId: session.taskId, sourceHostId: this.auth.hostId, sourceSessionId: session.id,
          targetHostId: plan.targetHostId, agent: plan.agent,
          envelope: {
            hostId: plan.targetHostId, clientId: 'handoff_' + plan.id, sid: plan.id, dir: 'c2h', seq: 1,
            nonce: nonce.toString('base64url'), ct: encrypted.toString('base64url'), clientPubKey,
          },
        }),
      });
      if (response.ok) {
        plan.submitted = true;
        this.persistSession(session);
      }
    } catch (error) {
      console.error('[pipibot-handoff] Will retry', plan.id, error instanceof Error ? error.message : error);
    }
  }

  private reportHandoff(session: ManagedAgentSession): void {
    if (!session.receivedHandoffId) return;
    const status = session.status === 'running' ? 'running'
      : session.interrupted ? 'interrupted'
      : session.exitCode === 0 ? 'completed' : 'failed';
    this.sendHandoffStatus(session.receivedHandoffId, status, session.id, status === 'failed' ? 'agent_exit' : undefined);
  }

  private sendHandoffStatus(id: string, status: string, sessionId?: string, error?: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'managed_handoff_status', id, status, sessionId, error }));
  }

  private async receiveHandoff(id: string, taskId: string, envelope: Parameters<PipiCliAgentRelayHost['openEnvelope']>[0]): Promise<void> {
    if (envelope.sid !== id || envelope.clientId !== 'handoff_' + id || envelope.seq !== 1 || envelope.dir !== 'c2h') return;
    const opened = this.openEnvelope(envelope);
    this.clientKeys.delete(envelope.clientId + ':' + envelope.sid);
    const input = opened?.plaintext as Partial<ManagedHandoffInput> | undefined;
    if (!input || input.taskId !== taskId || typeof input.token !== 'string' || !await this.verifyPeerToken(input.token)) {
      this.sendHandoffStatus(id, 'failed', undefined, 'handoff_authentication_failed');
      return;
    }
    const existing = this.sessions.get('agt_' + id);
    if (existing) {
      this.reportHandoff(existing);
      return;
    }
    if (typeof input.agent !== 'string' || typeof input.cwd !== 'string' || !input.cwd.trim() ||
        typeof input.goal !== 'string' || typeof input.prompt !== 'string' || !input.prompt.trim() ||
        (input.mode !== 'cli' && input.mode !== 'acp')) {
      this.sendHandoffStatus(id, 'failed', undefined, 'invalid_handoff');
      return;
    }
    if (!this.detectedAgents.some((agent) => agent.id === input.agent && agent.supportedModes.includes(input.mode!))) {
      this.sendHandoffStatus(id, 'failed', undefined, 'harness_unavailable');
      return;
    }
    try {
      const cwd = this.resolveTargetPath(input.cwd);
      if (!statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) {
        this.sendHandoffStatus(id, 'failed', undefined, 'workspace_not_found');
        return;
      }
      if (input.gitCheckpoint) {
        const error = restoreGitHandoff(cwd, input.gitCheckpoint);
        if (error) {
          this.sendHandoffStatus(id, 'failed', undefined, error);
          return;
        }
      }
      const session = this.startAgentSession(input.agent, input.prompt, null, cwd, undefined, input.mode, undefined, { id, taskId, goal: input.goal });
      this.reportHandoff(session);
    } catch {
      this.sendHandoffStatus(id, 'failed', undefined, 'session_start_failed');
    }
  }

  private deriveSessionKey(clientPubKeyB64Url: string, sid: string): Buffer {
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(Buffer.from(this.auth.hostPrivateKeyB64Url, 'base64url'));
    return deriveRelaySessionKey(ecdh, clientPubKeyB64Url, this.auth.hostId, sid);
  }

  private openEnvelope(env: {
    sid: string;
    dir: string;
    seq: number;
    nonce: string;
    ct: string;
    clientId: string;
    clientPubKey?: string;
  }): { key: Buffer; plaintext: Record<string, unknown> } | null {
    try {
      const sessKey = `${env.clientId}:${env.sid}`;
      let entry = this.clientKeys.get(sessKey);
      if (!entry && env.clientPubKey) {
        entry = { key: this.deriveSessionKey(env.clientPubKey, env.sid), txSeq: 0 };
        this.clientKeys.set(sessKey, entry);
      }
      if (!entry) return null;
      return { key: entry.key, plaintext: decryptPeer(entry.key, env) };
    } catch {
      return null;
    }
  }

  private sendEncryptedResponse(clientId: string, sid: string, payload: unknown): void {
    const entry = this.clientKeys.get(`${clientId}:${sid}`);
    if (!entry || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({
      type: 'envelope', v: 1, hostId: this.auth.hostId, clientId,
      ...sealPeer(entry.key, sid, 'h2c', ++entry.txSeq, payload),
    }));
  }

  private async verifyPeerToken(token: string | undefined): Promise<boolean> {
    const trimmed = (token ?? '').trim();
    if (!trimmed) return false;
    if (trimmed === this.auth.accessToken || this.verifiedPeerTokens.has(trimmed)) {
      return true;
    }
    try {
      const resp = await resilientJsonFetch<{ ok?: boolean; user?: { id?: string } }>(`${this.auth.relayOrigin}/api/auth/me`, {
        headers: { Authorization: `Bearer ${trimmed}` },
      });
      if (!resp.ok) return false;
      const data = resp.data;
      if (data.ok && data.user?.id && data.user.id === this.auth.user.id) {
        this.verifiedPeerTokens.add(trimmed);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  private resolveTargetPath(inputPath?: string): string {
    const raw = (inputPath ?? '').trim();
    if (!raw) return this.workspacePath;
    if (raw.startsWith('~/')) {
      return join(homedir(), raw.slice(2));
    }
    return isAbsolute(raw) ? resolve(raw) : resolve(this.workspacePath, raw);
  }

  private static stripAnsi(input: string): string {
    // Remove ANSI CSI/OSC escape sequences for clean terminal transcript rendering
    return input
      .replace(/\x1B\[[0-9;?]*[ -/]*[@-~]/g, '')
      .replace(/\x1B\][^\x07\x1B]*(?:\x07|\x1B\\)/g, '')
      .replace(/\r/g, '');
  }

  private static shellQuote(arg: string): string {
    return `'${arg.replace(/'/g, `'\\''`)}'`;
  }

  private static parseStructuredAcpLine(rawLine: string, session: ManagedAgentSession): string | null {
    const trimmed = rawLine.trim();
    if (!trimmed) return null;
    if (!trimmed.startsWith('{')) return trimmed;
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      if (obj.type === 'turn.failed' || (obj.type === 'result' && obj.is_error === true)) {
        const error = obj.error as {message?: string} | undefined;
        session.agentError = String(error?.message ?? obj.result ?? 'agent_failed');
        return session.agentError;
      }
      if ((obj.type === 'turn.completed' || obj.type === 'result') && obj.usage) {
        const u = obj.usage as Record<string, number>;
        if (Number.isInteger(u.input_tokens) && Number.isInteger(u.output_tokens)) {
          session.usage = { input: u.input_tokens, output: u.output_tokens, cached: u.cached_input_tokens ?? u.cache_read_input_tokens };
        }
      }
      const native = session.harnessId === 'codex' ? obj.thread_id
        : session.harnessId === 'opencode' ? obj.sessionID
        : session.harnessId === 'agy' ? obj.conversation_id ?? obj.session_id
        : session.harnessId === 'claude-code' ? obj.session_id
        : ['omp', 'pi'].includes(session.harnessId) && obj.type === 'session' ? obj.id : undefined;
      if (typeof native === 'string' && native) session.nativeSession = native;
      const part = obj.part as { text?: string } | undefined;
      if (part?.text) return session.answer = part.text;
      if (obj.type === 'message_end' && obj.message) {
        const message = obj.message as {role: string; content: {type: string; text: string}[]};
        if (message.role === 'assistant') return session.answer = message.content.filter((item) => item.type === 'text').map((item) => item.text).join('\n');
      }
      // Claude Code stream-json & streaming deltas
      if (obj.type === 'stream_event' && obj.event && typeof obj.event === 'object') {
        const ev = obj.event as Record<string, unknown>;
        if (ev.type === 'content_block_delta' && ev.delta && typeof ev.delta === 'object') {
          const d = ev.delta as Record<string, unknown>;
          if (typeof d.text === 'string' && d.text) return d.text;
        }
        return null;
      }
      if (obj.type === 'content_block_delta' && obj.delta && typeof obj.delta === 'object') {
        const d = obj.delta as Record<string, unknown>;
        if (typeof d.text === 'string' && d.text) return d.text;
        return null;
      }
      if (obj.type === 'assistant' && obj.message && typeof obj.message === 'object') {
        const content = (obj.message as Record<string, unknown>).content;
        if (Array.isArray(content)) {
          const parts: string[] = [];
          for (const block of content) {
            if (!block || typeof block !== 'object') continue;
            const b = block as Record<string, unknown>;
            if (b.type === 'text' && typeof b.text === 'string') parts.push(b.text);
            else if (b.type === 'tool_use' && typeof b.name === 'string') parts.push(`🔧 调用工具 \`${b.name}\``);
          }
          return parts.length ? parts.join('\n') : null;
        }
      }
      if (obj.type === 'result' && typeof obj.result === 'string' && obj.result.trim()) {
        session.answer = obj.result.trim();
        return session.outputLines.at(-1) === session.answer ? null : session.answer;
      }
      // Codex exec --json
      if (obj.type === 'item.completed' && obj.item && typeof obj.item === 'object') {
        const item = obj.item as Record<string, unknown>;
        if (item.type === 'agent_message' && typeof item.text === 'string') return session.answer = item.text.trim();
        if (item.type === 'command_execution' && typeof item.command === 'string') {
          return `⚡ \`${item.command}\`${typeof item.aggregated_output === 'string' && item.aggregated_output.trim() ? '\n```\n' + item.aggregated_output.trim().slice(0, 1200) + '\n```' : ''}`;
        }
      }
      // Generic ACP / Pi / OpenCode JSON events
      if (typeof obj.text === 'string' && obj.text.trim()) return obj.text.trim();
      if (typeof obj.content === 'string' && obj.content.trim()) return obj.content.trim();
      if (typeof obj.delta === 'string' && obj.delta) return obj.delta;
      if (obj.error) return `⚠️ ${typeof obj.error === 'string' ? obj.error : JSON.stringify(obj.error)}`;
      return null;
    } catch {
      return trimmed;
    }
  }

  private static serializeSession(sess: ManagedAgentSession, includeOutput = true, includeTitle = true): Record<string, unknown> {
    return {
      id: sess.id,
      harnessId: sess.harnessId,
      agent: sess.agent,
      mode: sess.mode,
      model: sess.model,
      cwd: sess.cwd,
      taskTitle: includeTitle ? sess.goal.replace(/\s+/g, ' ').slice(0, 100) : undefined,
      canHandoff: sess.mode !== 'tui' && !!sess.prompt,
      taskId: sess.taskId,
      handoffDurable: !!sess.lastSavedAt,
      interrupted: sess.interrupted,
      nextHandoffId: sess.nextHandoff?.id,
      status: sess.status,
      ownerClientId: sess.ownerClientId,
      startedAt: sess.startedAt,
      exitCode: sess.exitCode,
      outputLines: includeOutput ? sess.outputLines.slice(-80) : [],
      streamSeq: sess.streamSeq,
    };
  }

  private sessionInventory(includeTitle = true): Array<Record<string, unknown>> {
    return [...this.sessions.values()]
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
      .slice(-50)
      .map((session) => PipiCliAgentRelayHost.serializeSession(session, false, includeTitle));
  }

  private broadcastToSubscribers(subscribers: Set<string>, payload: unknown): void {
    for (const subKey of [...subscribers]) {
      if (!this.clientKeys.has(subKey)) {
        subscribers.delete(subKey);
        continue;
      }
      const sep = subKey.indexOf(':');
      if (sep <= 0) continue;
      const clientId = subKey.slice(0, sep);
      const sid = subKey.slice(sep + 1);
      this.sendEncryptedResponse(clientId, sid, payload);
    }
  }

  private flushSessionStream(session: ManagedAgentSession): void {
    if (session.flushTimer) {
      clearTimeout(session.flushTimer);
      session.flushTimer = undefined;
    }
    if (!session.pendingStreamChunk) return;
    const chunk = session.pendingStreamChunk;
    session.pendingStreamChunk = '';
    session.streamSeq += 1;
    const streamKind = session.mode === 'tui' ? 'pty' : session.mode === 'acp' ? 'acp' : 'stdout';
    this.broadcastToSubscribers(session.subscribers, {
      kind: 'agent_stream',
      sessionId: session.id,
      seq: session.streamSeq,
      stream: streamKind,
      chunk,
      status: session.status,
      exitCode: session.exitCode,
    });
  }

  private queueSessionStream(session: ManagedAgentSession, chunk: string): void {
    if (!chunk) return;
    session.rawBuffer += chunk;
    if (session.rawBuffer.length > 131072) {
      session.rawBuffer = session.rawBuffer.slice(session.rawBuffer.length - 131072);
    }
    if (session.subscribers.size === 0) return;
    session.pendingStreamChunk += chunk;
    if (session.pendingStreamChunk.length >= 8192) {
      this.flushSessionStream(session);
      return;
    }
    if (!session.flushTimer) {
      session.flushTimer = setTimeout(() => this.flushSessionStream(session), 35);
    }
  }

  startAgentSession(
    agentId: string,
    prompt: string,
    ownerClientId: string | null,
    cwdOverride?: string,
    modelOverride?: string,
    modeOverride?: string,
    initialSubscriberKey?: string,
    handoff?: { id: string; taskId: string; goal: string; work?: boolean; tool?: FleetTool;
      nativeSession?: string; input?: string; output?: string },
  ): ManagedAgentSession {
    const id = 'agt_' + (handoff?.id ?? randomUUID().slice(0, 8));
    const normalized = agentId.trim().toLowerCase();
    const isShell = !handoff?.tool && (normalized === 'shell' || normalized === 'sh' || normalized === 'bash' || normalized === 'zsh');
    const found = isShell
      ? null
      : this.installedAgents().find(
          (a) =>
            a.id.toLowerCase() === normalized ||
            a.name.toLowerCase() === normalized ||
            (normalized === 'claude' && a.id === 'claude-code') ||
            (normalized === 'openai codex' && a.id === 'codex'),
        );
    const targetCwd = this.resolveTargetPath(cwdOverride);
    const selectedModel = isShell ? '' : ((modelOverride ?? '').trim() || found?.defaultModel || '');
    const rawMode = (modeOverride ?? (isShell ? 'tui' : 'cli')).trim().toLowerCase();
    const selectedMode: 'acp' | 'tui' | 'cli' = isShell
      ? 'tui'
      : rawMode === 'acp'
        ? 'acp'
        : rawMode === 'tui'
          ? 'tui'
          : 'cli';
    const modeTag = selectedMode === 'acp' ? 'JSON' : selectedMode === 'tui' ? 'TUI PTY' : 'CLI';
    const displayAgentName = isShell ? 'Interactive Shell' : (found?.name ?? agentId);
    const label = `${displayAgentName}${selectedModel ? ` · ${selectedModel}` : ''} [${modeTag}]`;
    const cleanPrompt = prompt.trim();
    const headerLine = `[${new Date().toLocaleTimeString()}] 启动 ${label}${cleanPrompt ? `: ${cleanPrompt}` : ''}`;
    const subscribers = new Set<string>();
    if (initialSubscriberKey) subscribers.add(initialSubscriberKey);
    const session: ManagedAgentSession = {
      id,
      harnessId: isShell ? 'shell' : (found?.id ?? agentId),
      agent: label,
      mode: selectedMode,
      model: selectedModel,
      cwd: targetCwd,
      prompt: cleanPrompt,
      goal: handoff?.goal ?? cleanPrompt,
      taskId: handoff?.taskId ?? randomUUID(),
      receivedHandoffId: handoff?.work ? undefined : handoff?.id,
      outputName: handoff?.tool?.output ? basename(handoff.tool.output) : undefined,
      nativeSession: handoff?.nativeSession,
      status: 'running',
      ownerClientId,
      startedAt: new Date().toISOString(),
      exitCode: null,
      outputLines: [headerLine],
      rawBuffer: selectedMode === 'tui' ? `\x1b[2m${headerLine}\x1b[0m\r\n` : `${headerLine}\n`,
      streamSeq: 0,
      subscribers,
      pendingStreamChunk: '',
    };
    if (!this.persistSession(session)) throw new Error('session_save_failed');
    this.sessions.set(id, session);

    if (isShell || found || handoff?.tool) {
      let binary = found?.binary ?? '';
      let args: string[] = [];
      const adapter = Object.hasOwn(this.fleet.agents ?? {}, normalized) ? this.fleet.agents![normalized] : undefined;
      if (handoff?.tool || adapter) {
        const tool = handoff?.tool;
        binary = tool?.command || adapter!.command;
        const template = tool ? tool.args ?? [] : selectedMode === 'tui' ? adapter!.interactiveArgs ?? adapter!.args : adapter!.args;
        args = template.map((arg) => arg === '{prompt}' ? cleanPrompt : arg === '{goal}' ? session.goal
          : arg === '{session}' ? handoff?.nativeSession ?? '' : arg === '{input}' ? handoff?.input ?? '' : arg === '{output}' ? handoff?.output ?? '' : arg);
      } else if (isShell) {
        binary = platform() === 'win32' ? 'cmd.exe' : (process.env.SHELL || '/bin/bash');
        args = platform() === 'win32' ? [] : ['-i'];
      } else if (found?.id === 'pipibot-local') {
        args = ['run', this.fleet.fallbackModel!, cleanPrompt];
      } else if (found) {
        if (selectedMode === 'acp') {
          // The legacy acp wire value selects each CLI’s structured JSON output.
          if (found.id === 'claude-code') {
            args = selectedModel
              ? ['--output-format', 'stream-json', '--verbose', '--model', selectedModel, '-p', cleanPrompt]
              : ['--output-format', 'stream-json', '--verbose', '-p', cleanPrompt];
          } else if (found.id === 'codex') {
            args = selectedModel ? ['exec', '--json', '-m', selectedModel, cleanPrompt] : ['exec', '--json', cleanPrompt];
          } else if (found.id === 'pi' || found.id === 'omp') {
            args = selectedModel ? ['--mode', 'json', '--model', selectedModel, '-p', cleanPrompt] : ['--mode', 'json', '-p', cleanPrompt];
          } else if (found.id === 'opencode') {
            args = selectedModel ? ['run', '--format', 'json', '-m', selectedModel, cleanPrompt] : ['run', '--format', 'json', cleanPrompt];
          } else if (found.id === 'agy') {
            args = ['--output-format', 'stream-json', ...(selectedModel ? ['--model', selectedModel] : []), '-p', cleanPrompt];
          } else {
            args = cleanPrompt ? [cleanPrompt] : [];
          }
        } else if (selectedMode === 'tui') {
          // Interactive TUI invocation inside a real POSIX PTY (supports empty prompt for direct interactive TUI!)
          if (found.id === 'claude-code') {
            args = [...(selectedModel ? ['--model', selectedModel] : []), ...(cleanPrompt ? [cleanPrompt] : [])];
          } else if (found.id === 'codex') {
            args = [...(selectedModel ? ['-m', selectedModel] : []), ...(cleanPrompt ? [cleanPrompt] : [])];
          } else if (found.id === 'pi' || found.id === 'omp') {
            args = [...(selectedModel ? ['--model', selectedModel] : []), ...(cleanPrompt ? [cleanPrompt] : [])];
          } else if (found.id === 'opencode') {
            args = [...(selectedModel ? ['-m', selectedModel] : []), ...(cleanPrompt ? ['--prompt', cleanPrompt] : [])];
          } else if (found.id === 'agy') {
            args = [...(selectedModel ? ['--model', selectedModel] : []), ...(cleanPrompt ? ['-i', cleanPrompt] : [])];
          } else {
            args = cleanPrompt ? [cleanPrompt] : [];
          }
        } else {
          // Headless CLI mode (default for PiPiBot autonomous orchestration)
          if (found.id === 'claude-code') {
            args = selectedModel ? ['--model', selectedModel, '-p', cleanPrompt] : ['-p', cleanPrompt];
          } else if (found.id === 'codex') {
            args = selectedModel ? ['exec', '-m', selectedModel, cleanPrompt] : ['exec', cleanPrompt];
          } else if (found.id === 'pi' || found.id === 'omp') {
            args = selectedModel ? ['--model', selectedModel, '-p', cleanPrompt] : ['-p', cleanPrompt];
          } else if (found.id === 'agy') {
            args = selectedModel ? ['--model', selectedModel, '-p', cleanPrompt] : ['-p', cleanPrompt];
          } else if (found.id === 'opencode') {
            args = ['run', ...(selectedModel ? ['-m', selectedModel] : []), cleanPrompt];
          } else {
            args = cleanPrompt ? [cleanPrompt] : [];
          }
        }
      }

      if (handoff?.nativeSession && found) {
        const ref = handoff.nativeSession;
        if (found.id === 'codex') args = selectedMode === 'tui' ? ['resume', ref, ...args] : ['exec', 'resume', ...args.slice(1, -1), ref, cleanPrompt];
        if (found.id === 'claude-code') args.unshift('--resume', ref);
        if (found.id === 'agy') args.unshift('--conversation', ref);
        if (found.id === 'opencode') args.splice(selectedMode === 'tui' ? 0 : 1, 0, '--session', ref);
        if (found.id === 'omp') args.unshift('--resume=' + ref);
        if (found.id === 'pi') args.unshift('--session', ref);
      }
      if (platform() === 'win32' && /\.[cm]?js$/i.test(binary)) {
        args.unshift(binary);
        binary = process.execPath;
      }
      let proc: ChildProcess;
      if (selectedMode === 'tui' && platform() !== 'win32') {
        const ptyEnv = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', COLUMNS: '120', LINES: '36' };
        if (platform() === 'darwin') {
          // macOS script rejects Node's socket-backed stdin. Feed it a POSIX pipe, keeping argv literal.
          proc = spawn('/bin/bash', ['-c', 'exec /usr/bin/script -q /dev/null "$@" < <(/bin/cat 2>/dev/null)', 'script', binary, ...args], {
            cwd: targetCwd,
            stdio: ['pipe', 'pipe', 'pipe'],
            env: ptyEnv,
          });
        } else {
          const fullCmd = [binary, ...args].map((a) => PipiCliAgentRelayHost.shellQuote(a)).join(' ');
          proc = spawn('script', ['-qefc', fullCmd, '/dev/null'], {
            cwd: targetCwd,
            stdio: ['pipe', 'pipe', 'pipe'],
            env: ptyEnv,
          });
        }
      } else {
        proc = spawn(binary, args, {
          cwd: targetCwd,
          stdio: ['pipe', 'pipe', 'pipe'],
          env: selectedMode === 'acp' ? process.env : { ...process.env, FORCE_COLOR: '1' },
        });
      }

      session.proc = proc;
      if (selectedMode !== 'tui') proc.stdin?.end();
      else proc.once('exit', () => proc.stdin?.end());
      if (isShell && cleanPrompt && proc.stdin?.writable) {
        setTimeout(() => {
          if (proc.stdin?.writable) proc.stdin.write(`${cleanPrompt}\r`);
        }, 120);
      }

      let lineBuf = '';
      const append = (rawText: string) => {
        if (selectedMode === 'acp') {
          lineBuf += rawText;
          const parts = lineBuf.split(/\r?\n/);
          lineBuf = parts.pop() ?? '';
          for (const p of parts) {
            const parsed = PipiCliAgentRelayHost.parseStructuredAcpLine(p, session);
            if (parsed) {
              session.outputLines.push(parsed);
              const needsNl = !parsed.endsWith('\n') && parsed.length > 24;
              this.queueSessionStream(session, needsNl ? `${parsed}\n` : parsed);
            }
          }
        } else if (selectedMode === 'tui') {
          // Preserve raw ANSI sequences for native terminal rendering!
          this.queueSessionStream(session, rawText);
          const stripped = PipiCliAgentRelayHost.stripAnsi(rawText);
          const lines = stripped.split(/\r?\n/).filter((l) => l.trim().length > 0);
          if (lines.length) session.outputLines.push(...lines);
        } else {
          this.queueSessionStream(session, rawText);
          const lines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
          if (lines.length) session.outputLines.push(...lines);
        }
        if (session.outputLines.length > 400) {
          session.outputLines.splice(0, session.outputLines.length - 400);
        }
        if (this.sessionDir && selectedMode !== 'tui' && Date.now() - (session.lastSavedAt ?? 0) > 1500) {
          this.persistSession(session);
        }
      };
      proc.stdout?.setEncoding('utf8').on('data', append);
      proc.stderr?.setEncoding('utf8').on('data', selectedMode === 'acp' ? (text: string) => {
        session.outputLines.push(text.trim());
        if (session.outputLines.length > 400) session.outputLines.shift();
        this.queueSessionStream(session, text);
      } : append);
      let spawnFailed = false;
      proc.on('error', (err) => {
        spawnFailed = true;
        session.outputLines.push(err.message);
        this.queueSessionStream(session, `\n${err.message}\n`);
      });
      proc.on('close', (code) => {
        if (selectedMode === 'acp' && lineBuf.trim()) {
          const parsed = PipiCliAgentRelayHost.parseStructuredAcpLine(lineBuf, session);
          if (parsed) {
            session.outputLines.push(parsed);
            this.queueSessionStream(session, `${parsed}\n`);
          }
          lineBuf = '';
        }
        this.flushSessionStream(session);
        session.status = 'exited';
        session.exitCode = session.agentError && code === 0 ? 1 : code ?? (spawnFailed ? 127 : 128);
        session.proc = undefined;
        this.persistSession(session);
        this.reportHandoff(session);
        void this.submitHandoff(session);
        session.streamSeq += 1;
        this.broadcastToSubscribers(session.subscribers, {
          kind: 'agent_stream',
          sessionId: session.id,
          seq: session.streamSeq,
          stream: 'status',
          chunk: '',
          status: 'exited',
          exitCode: session.exitCode,
        });
      });
    } else {
      session.status = 'exited';
      session.exitCode = 127;
      session.outputLines.push(`未在本机检测到 Agent：${agentId}`);
      session.rawBuffer += `未在本机检测到 Agent：${agentId}\n`;
      this.persistSession(session);
    }
    return session;
  }

  private async runProcess(
    command: string | { binary: string; args: string[] },
    cwdOverride?: string,
    timeoutMsRaw?: number,
  ): Promise<{ ok: boolean; exitCode: number; stdout: string; stderr: string; cwd: string; durationMs: number }> {
    const cwd = this.resolveTargetPath(cwdOverride);
    const timeoutMs = Math.max(1000, Math.min(30_000, Number(timeoutMsRaw) || 15_000));
    const startedAt = Date.now();
    const { binary, args } = typeof command !== 'string' ? command : platform() === 'win32'
      ? { binary: 'cmd.exe', args: ['/c', command] } : { binary: '/bin/sh', args: ['-lc', command] };
    const maxBytes = 32 * 1024;

    return await new Promise((resolvePromise) => {
      let stdout = '';
      let stderr = '';
      let settled = false;
      const proc = spawn(binary, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });

      const finish = (exitCode: number) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolvePromise({
          ok: exitCode === 0,
          exitCode,
          stdout: stdout.slice(0, maxBytes),
          stderr: stderr.slice(0, maxBytes),
          cwd,
          durationMs: Date.now() - startedAt,
        });
      };

      const timer = setTimeout(() => {
        stderr += `\n[pipibot-daemon] 命令超时（>${timeoutMs}ms）已终止`;
        proc.kill('SIGTERM');
        finish(124);
      }, timeoutMs);

      proc.stdout?.on('data', (chunk: Buffer) => {
        if (stdout.length < maxBytes) stdout += chunk.toString('utf8');
      });
      proc.stderr?.on('data', (chunk: Buffer) => {
        if (stderr.length < maxBytes) stderr += chunk.toString('utf8');
      });
      proc.on('error', (err) => {
        stderr += err.message;
        finish(1);
      });
      proc.on('exit', (code) => {
        finish(code ?? 0);
      });
    });
  }

  private async collectSystemInfo(): Promise<Record<string, unknown>> {
    let gitBranch: string | null = null;
    let gitDirtyCount: number | null = null;
    try {
      const { stdout: branchOut } = await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd: this.workspacePath,
        timeout: 2000,
      });
      gitBranch = branchOut.trim() || null;
      const { stdout: statusOut } = await execFileAsync('git', ['status', '--porcelain'], {
        cwd: this.workspacePath,
        timeout: 2000,
      });
      gitDirtyCount = statusOut.trim() ? statusOut.trim().split(/\r?\n/).length : 0;
    } catch {
      // Not a git repo or git unavailable
    }

    let cliSha256 = '';
    try {
      cliSha256 = sha256Hex(readFileSync(fileURLToPath(import.meta.url))).slice(0, 12);
    } catch {
      // ignore
    }

    return {
      deviceName: this.deviceName,
      hostname: hostname(),
      platform: platform(),
      arch: arch(),
      cliVersion: PIPIBOT_CLI_VERSION,
      cliSha256,
      autoUpgradeEnabled: this.autoUpgradeEnabled(),
      managedNodePolicyRevision: this.managedNodePolicy?.revision,
      uptimeSeconds: Math.floor(uptime()),
      cpuCount: cpus().length,
      totalMemoryMB: Math.round(totalmem() / (1024 * 1024)),
      freeMemoryMB: Math.round(freemem() / (1024 * 1024)),
      workspacePath: this.workspacePath,
      gitBranch,
      gitDirtyCount,
      installedAgents: this.installedAgents(),
      activeSessions: [...this.sessions.values()].filter((s) => s.status === 'running').length,
    };
  }

  // MARK: - Remote Headless Browser CDP Screencast (Gemini Spark / Mariner-style Live Viewport)

  private static detectChromeBinary(): string | null {
    const envPath = (process.env.PIPIBOT_CHROME_PATH ?? process.env.CHROME_PATH ?? '').trim();
    if (envPath && existsSync(envPath)) return envPath;

    const candidates =
      platform() === 'darwin'
        ? [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Chromium.app/Contents/MacOS/Chromium',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
          ]
        : [
            '/usr/bin/google-chrome',
            '/usr/bin/google-chrome-stable',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
            '/snap/bin/chromium',
            '/usr/bin/microsoft-edge',
          ];

    for (const p of candidates) {
      if (existsSync(p)) return p;
    }

    // Check PATH via `which`
    for (const bin of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
      try {
        const resolved = execFileSync(platform() === 'win32' ? 'where' : 'which', [bin], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
          timeout: 1500,
        })
          .trim()
          .split(/\r?\n/)[0];
        if (resolved && existsSync(resolved)) return resolved;
      } catch {
        // ignore
      }
    }

    // Check Playwright-installed Chromium cache
    const pwRoots = [
      join(homedir(), '.cache', 'ms-playwright'),
      join(homedir(), 'Library', 'Caches', 'ms-playwright'),
    ];
    for (const root of pwRoots) {
      if (!existsSync(root)) continue;
      try {
        const dirs = readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse();
        for (const d of dirs) {
          const bins = [
            join(root, d, 'chrome-linux', 'chrome'),
            join(root, d, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
            join(root, d, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
          ];
          for (const b of bins) {
            if (existsSync(b)) return b;
          }
        }
      } catch {
        // ignore
      }
    }
    return null;
  }

  private async fetchCdpTabs(port: number): Promise<RemoteBrowserTabInfo[]> {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 1500);
      const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) return [];
      const arr = (await res.json()) as Array<Record<string, unknown>>;
      return arr
        .filter((t) => t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string')
        .map((t) => ({
          id: String(t.id ?? ''),
          title: String(t.title ?? ''),
          url: String(t.url ?? ''),
          webSocketDebuggerUrl: String(t.webSocketDebuggerUrl ?? ''),
        }));
    } catch {
      return [];
    }
  }

  private sendCdp(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>> {
    const ws = this.browser.cdpWs;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('browser_cdp_not_connected'));
    }
    this.browser.cdpSeq += 1;
    const id = this.browser.cdpSeq;
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        this.browser.cdpPending.delete(id);
        rejectPromise(new Error(`cdp_timeout:${method}`));
      }, 8000);
      this.browser.cdpPending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolvePromise(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          rejectPromise(err);
        },
      });
      ws.send(JSON.stringify({ id, method, params: params ?? {} }));
    });
  }

  private async connectCdpTarget(tab: RemoteBrowserTabInfo): Promise<void> {
    if (this.browser.cdpWs) {
      try {
        this.browser.cdpWs.close();
      } catch {
        // ignore
      }
      this.browser.cdpWs = undefined;
    }
    if (!tab.webSocketDebuggerUrl) throw new Error('missing_cdp_ws_url');

    await new Promise<void>((resolvePromise, rejectPromise) => {
      const cdpWs = new WebSocket(tab.webSocketDebuggerUrl!);
      const timer = setTimeout(() => {
        try {
          cdpWs.close();
        } catch {
          // ignore
        }
        rejectPromise(new Error('cdp_ws_connect_timeout'));
      }, 5000);

      cdpWs.addEventListener('open', () => {
        clearTimeout(timer);
        this.browser.cdpWs = cdpWs;
        this.browser.targetId = tab.id;
        this.browser.url = tab.url || this.browser.url;
        this.browser.title = tab.title || this.browser.title;
        resolvePromise();
      });

      cdpWs.addEventListener('error', () => {
        clearTimeout(timer);
        rejectPromise(new Error('cdp_ws_error'));
      });

      cdpWs.addEventListener('close', () => {
        if (this.browser.cdpWs === cdpWs) {
          this.browser.cdpWs = undefined;
          for (const p of this.browser.cdpPending.values()) {
            p.reject(new Error('cdp_closed'));
          }
          this.browser.cdpPending.clear();
        }
      });

      cdpWs.addEventListener('message', (ev) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        if (typeof msg.id === 'number' && this.browser.cdpPending.has(msg.id)) {
          const pending = this.browser.cdpPending.get(msg.id)!;
          this.browser.cdpPending.delete(msg.id);
          if (msg.error) {
            pending.reject(new Error(JSON.stringify(msg.error)));
          } else {
            pending.resolve((msg.result as Record<string, unknown>) ?? {});
          }
          return;
        }
        if (msg.method === 'Page.frameNavigated' && msg.params && typeof msg.params === 'object') {
          const frame = (msg.params as Record<string, unknown>).frame as Record<string, unknown> | undefined;
          if (frame && !frame.parentId && typeof frame.url === 'string') {
            this.browser.url = frame.url;
          }
          return;
        }
        if (msg.method === 'Page.screencastFrame' && msg.params && typeof msg.params === 'object') {
          const params = msg.params as { data?: string; sessionId?: number; metadata?: Record<string, unknown> };
          if (typeof params.sessionId === 'number') {
            void this.sendCdp('Page.screencastFrameAck', { sessionId: params.sessionId }).catch(() => {});
          }
          if (typeof params.data === 'string' && params.data.length > 0 && params.data.length < 440_000) {
            this.browser.lastFrame = params.data;
            const now = Date.now();
            if (now - this.browser.lastFrameAt >= 95) {
              this.browser.lastFrameAt = now;
              this.broadcastToSubscribers(this.browser.subscribers, {
                kind: 'browser_frame',
                data: params.data,
                url: this.browser.url,
                title: this.browser.title,
                width: this.browser.width,
                height: this.browser.height,
                ts: now,
              });
            }
          }
        }
      });
    });

    await this.sendCdp('Page.enable').catch(() => {});
    await this.sendCdp('Emulation.setDeviceMetricsOverride', {
      width: this.browser.width,
      height: this.browser.height,
      deviceScaleFactor: 1,
      mobile: false,
    }).catch(() => {});
    await this.sendCdp('Page.startScreencast', {
      format: 'jpeg',
      quality: 65,
      maxWidth: this.browser.width,
      maxHeight: this.browser.height,
      everyNthFrame: 1,
    }).catch(() => {});
  }

  private async launchOrAttachBrowser(opts: {
    url?: string;
    width?: number;
    height?: number;
    cdpPort?: number;
    attachOnly?: boolean;
    subscriberKey?: string;
  }): Promise<Record<string, unknown>> {
    if (opts.subscriberKey) this.browser.subscribers.add(opts.subscriberKey);
    const width = Math.max(480, Math.min(1920, Number(opts.width) || this.browser.width || 1280));
    const height = Math.max(360, Math.min(1200, Number(opts.height) || this.browser.height || 800));
    this.browser.width = width;
    this.browser.height = height;

    const requestedPort = Number(opts.cdpPort) || 0;
    const probePort = requestedPort || (this.browser.running ? this.browser.cdpPort : 9222);

    // 1. Try attaching to an already running CDP browser (e.g. started by agent/Playwright or existing session)
    let tabs = await this.fetchCdpTabs(probePort);
    if (tabs.length > 0) {
      this.browser.cdpPort = probePort;
      this.browser.running = true;
      if (!this.browser.proc) this.browser.attachedExternal = true;
      const targetTab = tabs.find((t) => t.id === this.browser.targetId) ?? tabs[0]!;
      await this.connectCdpTarget(targetTab);
      if (opts.url && opts.url.trim()) {
        const navUrl = /^https?:\/\//i.test(opts.url.trim()) ? opts.url.trim() : `https://${opts.url.trim()}`;
        await this.sendCdp('Page.navigate', { url: navUrl }).catch(() => {});
        this.browser.url = navUrl;
      }
      return {
        ok: true,
        running: true,
        attachedExternal: this.browser.attachedExternal,
        cdpPort: this.browser.cdpPort,
        url: this.browser.url,
        title: this.browser.title,
        width: this.browser.width,
        height: this.browser.height,
        tabs: tabs.map(({ id, title, url }) => ({ id, title, url })),
        lastFrame: this.browser.lastFrame,
      };
    }

    if (opts.attachOnly) {
      return {
        ok: false,
        error: `未在端口 ${probePort} 检测到已运行的 Chrome CDP 实例`,
        chromeAvailable: Boolean(PipiCliAgentRelayHost.detectChromeBinary()),
      };
    }

    // 2. Spawn a dedicated headless Chrome/Chromium instance with remote debugging
    const chromeBin = PipiCliAgentRelayHost.detectChromeBinary();
    if (!chromeBin) {
      return {
        ok: false,
        error: '当前节点未检测到 Chrome / Chromium（可安装 chromium 或设置 PIPIBOT_CHROME_PATH）',
        chromeAvailable: false,
      };
    }

    const spawnPort = requestedPort || 9333;
    const profileDir = join(tmpdir(), `pipibot-chrome-${spawnPort}`);
    mkdirSync(profileDir, { recursive: true });
    const startUrl = opts.url?.trim()
      ? (/^https?:\/\//i.test(opts.url.trim()) ? opts.url.trim() : `https://${opts.url.trim()}`)
      : 'about:blank';

    const chromeArgs = [
      '--headless=new',
      `--remote-debugging-port=${spawnPort}`,
      '--remote-debugging-address=127.0.0.1',
      `--window-size=${width},${height}`,
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      ...(platform() === 'linux' ? ['--no-sandbox'] : []),
      startUrl,
    ];

    const proc = spawn(chromeBin, chromeArgs, {
      stdio: ['ignore', 'ignore', 'ignore'],
      detached: false,
    });
    this.browser.proc = proc;
    this.browser.attachedExternal = false;
    this.browser.cdpPort = spawnPort;
    proc.on('exit', () => {
      if (this.browser.proc === proc) {
        this.browser.proc = undefined;
        this.browser.running = false;
        this.browser.cdpWs = undefined;
      }
    });

    // Wait up to 6s for CDP HTTP endpoint to become ready
    const deadline = Date.now() + 6000;
    while (Date.now() < deadline) {
      tabs = await this.fetchCdpTabs(spawnPort);
      if (tabs.length > 0) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    if (tabs.length === 0) {
      try {
        proc.kill('SIGTERM');
      } catch {
        // ignore
      }
      this.browser.proc = undefined;
      return { ok: false, error: '无头浏览器启动超时，请检查本机 Chromium 依赖' };
    }

    this.browser.running = true;
    await this.connectCdpTarget(tabs[0]!);
    return {
      ok: true,
      running: true,
      attachedExternal: false,
      cdpPort: spawnPort,
      url: this.browser.url,
      title: this.browser.title,
      width: this.browser.width,
      height: this.browser.height,
      tabs: tabs.map(({ id, title, url }) => ({ id, title, url })),
      lastFrame: this.browser.lastFrame,
    };
  }

  private async handleBrowserAction(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!this.browser.running || !this.browser.cdpWs) {
      return { ok: false, error: 'browser_not_running' };
    }
    const type = String(body.type ?? '').toLowerCase();
    try {
      if (type === 'navigate') {
        const rawUrl = String(body.url ?? '').trim();
        if (!rawUrl) return { ok: false, error: 'empty_url' };
        const url = /^[a-zA-Z]+:\/\//.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
        await this.sendCdp('Page.navigate', { url });
        this.browser.url = url;
        return { ok: true, url };
      }
      if (type === 'click') {
        const x = Math.round(Number(body.x) || 0);
        const y = Math.round(Number(body.y) || 0);
        await this.sendCdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
        await this.sendCdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
        await this.sendCdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
        return { ok: true };
      }
      if (type === 'wheel') {
        const x = Math.round(Number(body.x) || this.browser.width / 2);
        const y = Math.round(Number(body.y) || this.browser.height / 2);
        const deltaX = Math.round(Number(body.deltaX) || 0);
        const deltaY = Math.round(Number(body.deltaY) || 240);
        await this.sendCdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX, deltaY });
        return { ok: true };
      }
      if (type === 'type') {
        const text = String(body.text ?? '');
        if (text) await this.sendCdp('Input.insertText', { text });
        return { ok: true };
      }
      if (type === 'key') {
        const key = String(body.key ?? 'Enter');
        const keyMap: Record<string, { code: string; windowsVirtualKeyCode: number; text?: string }> = {
          Enter: { code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
          Backspace: { code: 'Backspace', windowsVirtualKeyCode: 8 },
          Tab: { code: 'Tab', windowsVirtualKeyCode: 9 },
          Escape: { code: 'Escape', windowsVirtualKeyCode: 27 },
          ArrowUp: { code: 'ArrowUp', windowsVirtualKeyCode: 38 },
          ArrowDown: { code: 'ArrowDown', windowsVirtualKeyCode: 40 },
          ArrowLeft: { code: 'ArrowLeft', windowsVirtualKeyCode: 37 },
          ArrowRight: { code: 'ArrowRight', windowsVirtualKeyCode: 39 },
        };
        const mapped = keyMap[key] ?? { code: key, windowsVirtualKeyCode: 0, text: key.length === 1 ? key : undefined };
        await this.sendCdp('Input.dispatchKeyEvent', {
          type: 'keyDown',
          key,
          code: mapped.code,
          windowsVirtualKeyCode: mapped.windowsVirtualKeyCode,
          text: mapped.text,
        });
        await this.sendCdp('Input.dispatchKeyEvent', {
          type: 'keyUp',
          key,
          code: mapped.code,
          windowsVirtualKeyCode: mapped.windowsVirtualKeyCode,
        });
        return { ok: true };
      }
      if (type === 'reload') {
        await this.sendCdp('Page.reload', { ignoreCache: false });
        return { ok: true };
      }
      if (type === 'back' || type === 'forward') {
        const hist = (await this.sendCdp('Page.getNavigationHistory')) as {
          currentIndex?: number;
          entries?: Array<{ id: number }>;
        };
        const cur = hist.currentIndex ?? 0;
        const nextIdx = type === 'back' ? cur - 1 : cur + 1;
        const entry = hist.entries?.[nextIdx];
        if (entry) {
          await this.sendCdp('Page.navigateToHistoryEntry', { entryId: entry.id });
        }
        return { ok: true };
      }
      if (type === 'click-ref') {
        const ref = String(body.ref ?? '').replace(/"/g, '');
        if (!ref) return { ok: false, error: 'missing_ref' };
        const evalRes = (await this.sendCdp('Runtime.evaluate', {
          expression: `(() => {
            const el = (window.__pipiRefs || {})["${ref}"];
            if (!el || !el.isConnected) return null;
            el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
            const r = el.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0) return null;
            return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
          })()`,
          returnByValue: true,
        })) as { result?: { value?: string } };
        const raw = evalRes.result?.value;
        if (!raw) return { ok: false, error: `element_not_found:${ref}` };
        const coords = JSON.parse(raw) as { x: number; y: number };
        await this.sendCdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: coords.x, y: coords.y });
        await this.sendCdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: coords.x, y: coords.y, button: 'left', clickCount: 1 });
        await this.sendCdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: coords.x, y: coords.y, button: 'left', clickCount: 1 });
        return { ok: true, ref, x: coords.x, y: coords.y };
      }
      if (type === 'switch-tab') {
        const targetId = String(body.targetId ?? '');
        const tabs = await this.fetchCdpTabs(this.browser.cdpPort);
        const foundTab = tabs.find((t) => t.id === targetId);
        if (!foundTab) return { ok: false, error: 'tab_not_found' };
        await this.connectCdpTarget(foundTab);
        return { ok: true, url: this.browser.url, title: this.browser.title };
      }
      return { ok: false, error: 'unknown_browser_action' };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'browser_action_failed' };
    }
  }

  private async captureBrowserSnapshot(includeScreenshot = true): Promise<Record<string, unknown>> {
    if (!this.browser.running || !this.browser.cdpWs) {
      return { ok: false, error: 'browser_not_running' };
    }
    try {
      const domScript = `(() => {
        window.__pipiRefs = {};
        const vw = window.innerWidth || 1280;
        const vh = window.innerHeight || 800;
        const nodes = Array.from(document.querySelectorAll('a, button, input, textarea, select, [role="button"], [role="link"], [role="tab"], [role="menuitem"], summary'));
        const elements = [];
        let idx = 0;
        for (const el of nodes) {
          if (elements.length >= 45) break;
          const style = window.getComputedStyle(el);
          if (!style || style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') === 0) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 6 || r.height < 6) continue;
          if (r.bottom < -120 || r.top > vh + 240 || r.right < 0 || r.left > vw) continue;
          const tag = (el.tagName || '').toLowerCase();
          const role = el.getAttribute('role') || (tag === 'a' ? 'link' : tag);
          const label = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || el.getAttribute('title') || el.value || '').replace(/\\s+/g, ' ').trim();
          const href = tag === 'a' ? (el.getAttribute('href') || '') : '';
          if (!label && !href && tag !== 'input' && tag !== 'textarea') continue;
          idx += 1;
          const ref = 'e' + idx;
          window.__pipiRefs[ref] = el;
          elements.push({ ref, tag, role, label: label.slice(0, 96), href: href ? href.slice(0, 140) : null, inputType: tag === 'input' ? (el.getAttribute('type') || 'text') : null, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), width: Math.round(r.width), height: Math.round(r.height) });
        }
        const mainRoot = document.querySelector('main, article, [role="main"]') || document.body;
        const rawText = (mainRoot && mainRoot.innerText ? mainRoot.innerText : (document.body ? document.body.innerText : '')) || '';
        const visibleText = rawText.replace(/\\r/g, '').replace(/[ \\t]+/g, ' ').replace(/\\n{3,}/g, '\\n\\n').trim().slice(0, 6800);
        return JSON.stringify({ url: location.href, title: document.title || '', scrollY: Math.round(window.scrollY || 0), scrollHeight: Math.round(document.documentElement ? document.documentElement.scrollHeight : 0), viewportHeight: Math.round(vh), visibleText, elements });
      })()`;
      const evalRes = (await this.sendCdp('Runtime.evaluate', {
        expression: domScript,
        returnByValue: true,
      })) as { result?: { value?: string } };
      const parsed = evalRes.result?.value ? (JSON.parse(evalRes.result.value) as Record<string, unknown>) : {};
      let screenshotBase64: string | undefined;
      if (includeScreenshot) {
        const shot = (await this.sendCdp('Page.captureScreenshot', { format: 'jpeg', quality: 70, fromSurface: true }).catch(() => null)) as { data?: string } | null;
        if (shot?.data) screenshotBase64 = shot.data;
      }
      return { ok: true, ...parsed, screenshotBase64 };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'browser_snapshot_failed' };
    }
  }

  private stopBrowser(): void {
    if (this.browser.cdpWs) {
      try {
        void this.sendCdp('Page.stopScreencast').catch(() => {});
        this.browser.cdpWs.close();
      } catch {
        // ignore
      }
      this.browser.cdpWs = undefined;
    }
    if (this.browser.proc && !this.browser.attachedExternal) {
      try {
        this.browser.proc.kill('SIGTERM');
      } catch {
        // ignore
      }
      this.browser.proc = undefined;
    }
    this.browser.running = false;
    this.browser.attachedExternal = false;
    this.browser.lastFrame = '';
  }

  private async handleRpc(
    clientId: string,
    sid: string,
    req: { id?: string; method?: string; path?: string; token?: string; body?: Record<string, unknown> },
  ): Promise<Record<string, unknown>> {
    const method = (req.method ?? 'GET').toUpperCase();
    const path = req.path ?? '/';
    const body = req.body ?? {};
    const subKey = `${clientId}:${sid}`;

    // Privileged endpoints require same-account token verification
    const requiresAuth =
      path.startsWith('/api/work/') ||
      path.startsWith('/api/system/') ||
      path === '/api/shell/exec' ||
      path === '/api/agents' ||
      path.startsWith('/api/agents/') ||
      path === '/api/v1/mobile/chat' ||
      path === '/api/files/read' ||
      path === '/api/files/list' ||
      path.startsWith('/api/browser/') ||
      path.includes('/attach') ||
      path.includes('/input') ||
      path.includes('/stop') ||
      path.endsWith('/handoff') ||
      path.includes('/takeover');

    if (requiresAuth) {
      const authorized = await this.verifyPeerToken(req.token);
      if (!authorized) {
        return { status: 401, body: { error: 'unauthorized_same_account_required' } };
      }
    }

    if (path.startsWith('/api/work/') && method === 'POST') {
      try { return { status: 200, body: await this.workRequest(path.slice(10), body) }; }
      catch (error) { return { status: 400, body: { error: error instanceof Error ? error.message : 'request_failed' } }; }
    }

    // WebUI Companion `/api/v1/mobile/snapshot` compatibility for Linux/CLI nodes
    if (path === '/api/v1/mobile/snapshot' && method === 'GET') {
      const harnesses = this.installedAgents();
      const bots = harnesses.map((a) => ({
        id: a.id,
        name: a.name,
        role: `纯外接 CLI Harness · ${a.defaultModel}`,
        kind: 'harness',
        defaultModel: a.defaultModel,
        models: a.models,
        configSource: a.configSource,
        supportedModes: a.supportedModes,
      }));
      return {
        status: 200,
        body: {
          hostName: this.deviceName,
          platform: platform(),
          workspacePath: this.workspacePath,
          bots,
          harnesses,
          messages: this.chatMessages.slice(-80),
          approvals: [],
          draftGates: [],
          evolutions: [],
          worktrees: [],
          triggers: [],
          sentinelIssues: [],
          usageSummary: { todayCostUSD: 0 },
          sessions: this.sessionInventory(await this.verifyPeerToken(req.token)),
          browser: {
            running: this.browser.running,
            url: this.browser.url,
            title: this.browser.title,
            cdpPort: this.browser.cdpPort,
            chromeAvailable: Boolean(PipiCliAgentRelayHost.detectChromeBinary()),
          },
        },
      };
    }

    if (path === '/api/v1/mobile/chat' && method === 'POST') {
      const text = String(body.text ?? '').trim();
      if (!text) return { status: 400, body: { error: 'empty_text' } };
      const harnessId = String(body.botId ?? body.agent ?? this.detectedAgents[0]?.id ?? 'claude-code');
      const model = typeof body.model === 'string' ? body.model : undefined;
      const mode = typeof body.mode === 'string' ? body.mode : 'acp';
      this.chatMessages.push({
        id: `m_${randomUUID().slice(0, 8)}`,
        role: 'user',
        content: text,
        createdAt: new Date().toISOString(),
      });
      const sess = this.startAgentSession(harnessId, text, clientId, undefined, model, mode, subKey);
      const replyMsg = {
        id: `m_${randomUUID().slice(0, 8)}`,
        role: 'assistant' as const,
        author: sess.agent,
        content: `⏳ 正在 ${this.deviceName} 上通过 ${sess.agent} 执行…`,
        createdAt: new Date().toISOString(),
      };
      this.chatMessages.push(replyMsg);
      const syncOutput = () => {
        const bodyLines = sess.outputLines.slice(1);
        replyMsg.content = bodyLines.length
          ? bodyLines.join('\n')
          : (sess.status === 'running' ? `⏳ 正在 ${this.deviceName} 上通过 ${sess.agent} 执行…` : '（执行完成，无输出）');
      };
      if (sess.proc) {
        sess.proc.stdout?.on('data', syncOutput);
        sess.proc.stderr?.on('data', syncOutput);
        sess.proc.on('close', syncOutput);
      } else {
        syncOutput();
      }
      return { status: 200, body: { ok: true, sessionId: sess.id, session: PipiCliAgentRelayHost.serializeSession(sess) } };
    }

    // Remote Headless Browser CDP endpoints
    if (path === '/api/browser/status' && method === 'GET') {
      const tabs = this.browser.running ? await this.fetchCdpTabs(this.browser.cdpPort) : [];
      return {
        status: 200,
        body: {
          ok: true,
          running: this.browser.running,
          attachedExternal: this.browser.attachedExternal,
          cdpPort: this.browser.cdpPort,
          url: this.browser.url,
          title: this.browser.title,
          width: this.browser.width,
          height: this.browser.height,
          chromeAvailable: Boolean(PipiCliAgentRelayHost.detectChromeBinary()),
          tabs: tabs.map(({ id, title, url }) => ({ id, title, url })),
        },
      };
    }

    if (path === '/api/browser/attach' && method === 'POST') {
      this.browser.subscribers.add(subKey);
      const tabs = this.browser.running ? await this.fetchCdpTabs(this.browser.cdpPort) : [];
      return {
        status: 200,
        body: {
          ok: true,
          running: this.browser.running,
          attachedExternal: this.browser.attachedExternal,
          cdpPort: this.browser.cdpPort,
          url: this.browser.url,
          title: this.browser.title,
          width: this.browser.width,
          height: this.browser.height,
          chromeAvailable: Boolean(PipiCliAgentRelayHost.detectChromeBinary()),
          tabs: tabs.map(({ id, title, url }) => ({ id, title, url })),
          lastFrame: this.browser.lastFrame,
        },
      };
    }

    if (path === '/api/browser/launch' && method === 'POST') {
      const res = await this.launchOrAttachBrowser({
        url: typeof body.url === 'string' ? body.url : undefined,
        width: typeof body.width === 'number' ? body.width : undefined,
        height: typeof body.height === 'number' ? body.height : undefined,
        cdpPort: typeof body.cdpPort === 'number' ? body.cdpPort : undefined,
        attachOnly: Boolean(body.attachOnly),
        subscriberKey: subKey,
      });
      return { status: res.ok ? 200 : 400, body: res };
    }

    if (path === '/api/browser/navigate' && method === 'POST') {
      const res = await this.handleBrowserAction({ type: 'navigate', url: body.url });
      return { status: res.ok ? 200 : 400, body: res };
    }

    if (path === '/api/browser/action' && method === 'POST') {
      const res = await this.handleBrowserAction(body);
      return { status: res.ok ? 200 : 400, body: res };
    }

    if (path === '/api/browser/snapshot' && (method === 'GET' || method === 'POST')) {
      const includeScreenshot = body.includeScreenshot !== false;
      const res = await this.captureBrowserSnapshot(includeScreenshot);
      return { status: res.ok ? 200 : 400, body: res };
    }

    if (path === '/api/browser/stop' && method === 'POST') {
      this.stopBrowser();
      return { status: 200, body: { ok: true } };
    }

    if (path === '/api/system/info' && method === 'GET') {
      const info = await this.collectSystemInfo();
      return { status: 200, body: info };
    }

    if (path === '/api/system/upgrade' && method === 'POST') {
      const force = Boolean(body.force);
      const dryRun = Boolean(body.checkOnly);
      const res = await checkAndUpgradeCli({
        relayOrigin: this.auth.relayOrigin,
        force,
        dryRun,
        restartDaemon: false,
      });
      if (res.updated && !dryRun) {
        this.scheduleGracefulRestartForUpgrade();
      }
      return {
        status: res.ok ? 200 : 500,
        body: {
          ...res,
          restartScheduled: res.updated && !dryRun,
        },
      };
    }

    return this.handleNodeAction(clientId, subKey, method, path, body);
  }

  private async handleNodeAction(clientId: string, subKey: string, method: string, path: string, body: Record<string, unknown>):
    Promise<{ status: number; body: Record<string, unknown> }> {
    if (path === '/api/shell/exec' && method === 'POST') {
      const command = String(body.command ?? '').trim();
      if (!command) return { status: 400, body: { error: 'empty_command' } };
      const result = await this.runProcess(
        command,
        typeof body.cwd === 'string' ? body.cwd : undefined,
        typeof body.timeoutMs === 'number' ? body.timeoutMs : undefined,
      );
      return { status: 200, body: result };
    }

    if (path === '/api/files/list' && (method === 'GET' || method === 'POST')) {
      const targetDir = this.resolveTargetPath(typeof body.path === 'string' ? body.path : undefined);
      try {
        const entries = readdirSync(targetDir, { withFileTypes: true })
          .slice(0, 120)
          .map((e) => {
            let size = 0;
            try {
              if (e.isFile()) size = statSync(join(targetDir, e.name)).size;
            } catch {
              // ignore
            }
            return { name: e.name, isDirectory: e.isDirectory(), size };
          });
        return { status: 200, body: { path: targetDir, entries } };
      } catch (err) {
        return { status: 400, body: { error: err instanceof Error ? err.message : 'list_failed' } };
      }
    }

    if (path === '/api/files/read' && method === 'POST') {
      const filePath = this.resolveTargetPath(typeof body.path === 'string' ? body.path : '');
      const maxBytes = Math.max(512, Math.min(64 * 1024, Number(body.maxBytes) || 24 * 1024));
      try {
        const content = readFileSync(filePath, 'utf8').slice(0, maxBytes);
        return { status: 200, body: { path: filePath, content } };
      } catch (err) {
        return { status: 400, body: { error: err instanceof Error ? err.message : 'read_failed' } };
      }
    }

    if (path === '/api/agents' && method === 'GET') {
      return {
        status: 200,
        body: {
          deviceName: this.deviceName,
          workspacePath: this.workspacePath,
          installedAgents: this.installedAgents(),
          sessions: this.sessionInventory(),
        },
      };
    }

    const singleSessionMatch = /^\/api\/agents\/([a-zA-Z0-9_-]+)$/.exec(path);
    if (singleSessionMatch && method === 'GET') {
      const sess = this.sessions.get(singleSessionMatch[1]!);
      if (!sess) return { status: 404, body: { error: 'session_not_found' } };
      return { status: 200, body: { ok: true, session: PipiCliAgentRelayHost.serializeSession(sess) } };
    }

    const handoffMatch = /^\/api\/agents\/([a-zA-Z0-9_-]+)\/handoff$/.exec(path);
    if (handoffMatch && (method === 'GET' || method === 'POST')) {
      const sess = this.sessions.get(handoffMatch[1]!);
      if (!sess) return { status: 404, body: { error: 'session_not_found' } };
      if (method === 'POST') return this.planHandoff(sess, body);
      if (sess.mode === 'tui' || !sess.prompt) return { status: 400, body: { error: 'handoff_requires_headless_session' } };
      if (sess.status === 'running' && !this.sessionDir) return { status: 409, body: { error: 'session_still_running' } };
      return {
        status: 200,
        body: {
          ok: true,
          source: this.deviceName,
          cwd: sess.cwd,
          agent: sess.harnessId,
          mode: sess.mode,
          exitCode: sess.exitCode,
          running: sess.status === 'running',
          interrupted: sess.interrupted ?? false,
          prompt: sess.goal,
          recentOutput: this.handoffOutput(sess),
        },
      };
    }

    if (path === '/api/agents/run' && method === 'POST') {
      const agent = String(body.agent ?? this.detectedAgents[0]?.id ?? 'shell');
      const mode = typeof body.mode === 'string' ? body.mode : (agent === 'shell' ? 'tui' : 'cli');
      const model = typeof body.model === 'string' ? body.model : undefined;
      const prompt = String(body.prompt ?? '').trim();
      if (!prompt && mode !== 'tui' && agent !== 'shell') {
        return { status: 400, body: { error: 'empty_prompt' } };
      }
      const harness = this.detectedAgents.find((a) => a.id === agent);
      if (mode === 'tui' && harness && !harness.supportedModes.includes('tui')) {
        return { status: 400, body: { error: 'interactive_unavailable' } };
      }
      const cwd = typeof body.cwd === 'string' ? body.cwd : undefined;
      if (!statSync(this.resolveTargetPath(cwd), { throwIfNoEntry: false })?.isDirectory()) {
        return { status: 400, body: { error: 'workspace_not_found' } };
      }
      const sess = this.startAgentSession(
        agent,
        prompt,
        clientId,
        cwd,
        model,
        mode,
        subKey,
      );
      const waitMs = Math.max(0, Math.min(25_000, Number(body.waitMs) || 0));
      if (waitMs > 0 && sess.status === 'running') {
        const deadline = Date.now() + waitMs;
        while (sess.status === 'running' && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 250));
        }
      }
      return {
        status: 200,
        body: {
          ok: true,
          session: PipiCliAgentRelayHost.serializeSession(sess),
          rawBuffer: sess.rawBuffer,
          streamSeq: sess.streamSeq,
        },
      };
    }

    const attachMatch = /^\/api\/agents\/([a-zA-Z0-9_-]+)\/attach$/.exec(path);
    if (attachMatch && method === 'POST') {
      const sess = this.sessions.get(attachMatch[1]!);
      if (!sess) return { status: 404, body: { error: 'session_not_found' } };
      sess.subscribers.add(subKey);
      return {
        status: 200,
        body: {
          ok: true,
          session: PipiCliAgentRelayHost.serializeSession(sess),
          rawBuffer: sess.rawBuffer,
          streamSeq: sess.streamSeq,
        },
      };
    }

    const detachMatch = /^\/api\/agents\/([a-zA-Z0-9_-]+)\/detach$/.exec(path);
    if (detachMatch && method === 'POST') {
      const sess = this.sessions.get(detachMatch[1]!);
      if (sess) sess.subscribers.delete(subKey);
      return { status: 200, body: { ok: true } };
    }

    const takeoverMatch = /^\/api\/agents\/([a-zA-Z0-9_-]+)\/takeover$/.exec(path);
    if (takeoverMatch && method === 'POST') {
      const sess = this.sessions.get(takeoverMatch[1]!);
      if (!sess) return { status: 404, body: { error: 'session_not_found' } };
      const previousOwner = sess.ownerClientId;
      sess.ownerClientId = clientId;
      if (subKey) sess.subscribers.add(subKey);
      return { status: 200, body: { ok: true, sessionId: sess.id, previousOwner, ownerClientId: clientId } };
    }

    const inputMatch = /^\/api\/agents\/([a-zA-Z0-9_-]+)\/input$/.exec(path);
    if (inputMatch && method === 'POST') {
      const sess = this.sessions.get(inputMatch[1]!);
      if (!sess) return { status: 404, body: { error: 'session_not_found' } };
      if (sess.ownerClientId && sess.ownerClientId !== clientId && !body.forceTakeover) {
        return { status: 409, body: { error: 'owned_by_another_client', ownerClientId: sess.ownerClientId } };
      }
      sess.ownerClientId = clientId;
      if (subKey) sess.subscribers.add(subKey);
      if (sess.proc?.stdin?.writable) {
        if (typeof body.raw === 'string') {
          sess.proc.stdin.write(body.raw);
          return { status: 200, body: { ok: true } };
        }
        const text = String(body.text ?? '');
        const eol = sess.mode === 'tui' ? '\r' : '\n';
        sess.proc.stdin.write(`${text}${eol}`);
        if (text) sess.outputLines.push(`> ${text}`);
        return { status: 200, body: { ok: true } };
      }
      return { status: 400, body: { error: 'session_not_running' } };
    }

    const stopMatch = /^\/api\/agents\/([a-zA-Z0-9_-]+)\/stop$/.exec(path);
    if (stopMatch && method === 'POST') {
      const sess = this.sessions.get(stopMatch[1]!);
      if (!sess) return { status: 404, body: { error: 'session_not_found' } };
      sess.proc?.kill('SIGTERM');
      return { status: 200, body: { ok: true } };
    }

    // Default snapshot compatible with PiPiBot mobile PWA `/api/state`
    return {
      status: 200,
      body: {
        hostName: this.deviceName,
        platform: platform(),
        workspacePath: this.workspacePath,
        installedAgents: this.detectedAgents,
        sessions: [...this.sessions.values()].map((s) => PipiCliAgentRelayHost.serializeSession(s)),
      },
    };
  }

  private mcpCatalog?: McpTool[];

  private discoverMcpTools(): McpTool[] {
    const tools = [...nodeMcpTools];
    for (const agent of this.installedAgents()) {
      tools.push({ name: 'agent_' + agent.id, description: 'Start ' + agent.name + ' (' + agent.supportedModes.join(', ') + '). Poll get_session.',
        path: '/api/agents/run', agent: agent.id, fields: ['prompt', 'mode', 'cwd'], required: agent.supportedModes.includes('tui') ? [] : ['prompt'] });
    }
    for (const [id, fleetTool] of Object.entries(this.fleet.tools ?? {})) {
      if (fleetTool.confirm) continue;
      const fields = ['prompt', 'goal', 'input', 'output', 'session'].filter((field) => fleetTool.args?.includes('{' + field + '}'));
      tools.push({ name: 'fleet_' + id, fleetTool, description: fleetTool.label || id, path: '', fields, required: fields });
    }
    if (this.browser.running || PipiCliAgentRelayHost.detectChromeBinary()) {
      for (const [browserAction, [description, ...fields]] of Object.entries(browserMcpActions)) {
        tools.push({ name: 'browser_' + browserAction.replace('-', '_'), description, browserAction,
          path: '', fields, required: browserAction === 'launch' ? [] : fields });
      }
    }
    this.mcpCatalog = tools.concat(discoverMcpCommands());
    return this.mcpCatalog;
  }

  private async mcpBrowser(action: string, body: Record<string, unknown>) {
    let result: Record<string, unknown>;
    if (action === 'launch') result = await this.launchOrAttachBrowser({ url: body.url as string | undefined });
    else if (action === 'tabs') {
      const tabs = this.browser.running ? await this.fetchCdpTabs(this.browser.cdpPort) : [];
      result = { running: this.browser.running, tabs: tabs.map(({ id, title, url }) => ({ id, title, url })) };
    } else if (action === 'snapshot' || action === 'screenshot') {
      result = await this.captureBrowserSnapshot(action === 'screenshot');
      if (action === 'screenshot' && result.ok) {
        if (!result.screenshotBase64) return mcpOutput({ error: 'screenshot_unavailable' }, true);
        return { result: { content: [{ type: 'image', mimeType: 'image/jpeg', data: result.screenshotBase64 }] } };
      }
    } else if (action === 'stop') {
      this.stopBrowser();
      result = { ok: true };
    } else result = await this.handleBrowserAction({ ...body, type: action });
    return mcpOutput(result, result.ok === false);
  }

  private async mcpFile(name: string, args: Record<string, unknown>) {
    if (name === 'read_files') {
      const files = await Promise.all((args.paths as string[]).map(async (entry) => {
        const path = this.resolveTargetPath(entry);
        const file = await open(path, 'r');
        try {
          const { buffer, bytesRead } = await file.read(Buffer.alloc(8192));
          return { path, content: buffer.toString('utf8', 0, bytesRead) };
        } finally { await file.close(); }
      }));
      return mcpOutput({ files });
    }
    const path = this.resolveTargetPath(args.path as string);
    if (name === 'file_info') {
      const stat = statSync(path);
      return mcpOutput({ path, size: stat.size, isDirectory: stat.isDirectory(), modifiedAt: stat.mtime });
    }
    if (name === 'file_checksum') return mcpOutput({ path, sha256: await digestFile(path) });
    if (name === 'read_lines') {
      const lines: string[] = [];
      const file = await open(path, 'r');
      const start = args.start as number;
      try {
        let number = 0;
        for await (const line of file.readLines()) {
          if (++number >= start) lines.push(line);
          if (lines.length === 200) break;
        }
      } finally { await file.close(); }
      return mcpOutput({ path, start, content: lines.join('\n').slice(0, 24000) });
    }
    if (name === 'create_directory') mkdirSync(path, { recursive: true });
    if (name === 'copy_file') await copyFile(path, this.resolveTargetPath(args.destination as string), constants.COPYFILE_EXCL);
    if (name === 'move_file') {
      const destination = this.resolveTargetPath(args.destination as string);
      if (existsSync(destination)) return mcpOutput({ error: 'destination_exists' }, true);
      await rename(path, destination);
    }
    if (name === 'write_file') writeFileSync(path, args.content as string);
    if (name === 'replace_text') {
      const content = readFileSync(path, 'utf8');
      const before = args.before as string;
      if (!before || !content.includes(before) || content.indexOf(before) !== content.lastIndexOf(before)) {
        return mcpOutput({ error: 'expected_one_match' }, true);
      }
      writeFileSync(path, content.replace(before, () => args.after as string));
    }
    return mcpOutput({ path, ok: true });
  }

  private async handleMcp(grant: McpGrant, method: string, params?: McpParams) {
    if (method === 'server/discover') {
      return { result: { supportedVersions: ['2026-07-28'], capabilities: { tools: {} } } };
    }
    if (method === 'initialize') {
      const versions = ['2025-11-25', '2025-06-18', '2025-03-26'];
      const protocolVersion = versions.find((version) => version === params?.protocolVersion) ?? versions[0];
      return { result: { protocolVersion, capabilities: { tools: {} }, serverInfo: mcpServerInfo } };
    }
    if (method === 'ping') return { result: {} };
    const catalog = grant.scope === 'observe' ? nodeMcpTools :
      !this.mcpCatalog || (method === 'tools/list' && !params?.cursor) ? this.discoverMcpTools() : this.mcpCatalog;
    const selected = new Set(grant.tools);
    const tools = grant.scope === 'control' ? catalog : catalog.filter((tool) =>
      grant.scope === 'observe' ? tool.observe : selected.has(tool.name));
    if (method === 'tools/list') {
      // Avoid flooding LLM context with hundreds of raw $PATH `cmd_*`/`bin_*` binaries;
      // expose only high-signal core, recipe, agent, browser, and fleet tools by default.
      // Raw PATH binaries remain discoverable via `search_tools` and callable via `tools/call`.
      const coreTools = grant.scope === 'control'
        ? tools.filter((entry) => !entry.binary || Boolean(entry.recipe))
        : tools;
      const offset = Number(params?.cursor ?? 0);
      if (!Number.isSafeInteger(offset) || offset < 0) return { error: { code: -32602, message: 'Invalid cursor' } };
      const end = offset + 100;
      return { result: { tools: coreTools.slice(offset, end).map(mcpToolSchema), nextCursor: end < coreTools.length ? String(end) : undefined } };
    }
    if (method !== 'tools/call') return { error: { code: -32601, message: 'Method not found' } };
    const tool = tools.find((entry) => entry.name === params?.name);
    if (!tool) return { error: { code: -32602, message: 'Unknown or unauthorized tool' } };
    const args = params?.arguments === undefined ? {} : params.arguments;
    if (!validMcpInput(tool, args)) {
      return { error: { code: -32602, message: 'Invalid tool arguments' } };
    }
    if (tool.binary) {
      const input = args as { args?: string[]; cwd?: string };
      console.log('[pipibot-mcp]', grant.name, tool.name);
      const argv = tool.recipe ? tool.recipe(args as Record<string, string>) : input.args ?? [];
      const result = await this.runProcess({ binary: tool.binary, args: argv }, input.cwd);
      return mcpOutput(result, !result.ok);
    }
    const body = args as Record<string, string>;
    if (tool.agent) body.agent = tool.agent;
    const { sessionId, agent, mode } = body;
    if (tool.name === 'node_info') {
      return mcpOutput({ hostId: this.auth.hostId, deviceName: this.deviceName, platform: platform(), workspacePath: this.workspacePath,
        installedAgents: this.installedAgents().map(({ id, name, defaultModel, supportedModes }) => ({ id, name, defaultModel, supportedModes })) });
    }
    if (tool.name === 'list_sessions') return mcpOutput({ sessions: this.sessionInventory() });
    if (tool.name === 'search_tools') {
      const query = body.query!.toLowerCase();
      const matches = tools.filter((entry) => (entry.name + ' ' + entry.description).toLowerCase().includes(query));
      return mcpOutput({ total: matches.length, tools: matches.slice(0, 50).map(mcpToolSchema) });
    }
    if (tool.name === 'dispatch_agent' || tool.agent) {
      const harness = this.detectedAgents.find((entry) => entry.id === agent);
      if (agent === 'shell' ? (mode !== undefined && mode !== 'tui') : !harness?.supportedModes.some((entry) => entry === (mode ?? 'cli'))) {
        return mcpOutput({ error: 'agent_or_mode_unavailable' }, true);
      }
    }
    if (tool.fields.includes('sessionId')) {
      if (!sessionId || !mcpSessionId.test(sessionId)) return { error: { code: -32602, message: 'Invalid sessionId' } };
      const session = this.sessions.get(sessionId);
      if (!session) return mcpOutput({ error: 'session_not_found' }, true);
      if (tool.name === 'get_session') {
        const snapshot = PipiCliAgentRelayHost.serializeSession(session, false);
        return mcpOutput({ session: { ...snapshot, outputLines: session.outputLines.slice(-80).join('\n').slice(-24000).split('\n') } });
      }
      if (session.status !== 'running') return mcpOutput({ error: 'session_not_running' }, true);
      if (tool.name !== 'stop_session' && session.mode !== 'tui') return mcpOutput({ error: 'session_not_interactive' }, true);
    }
    console.log('[pipibot-mcp]', grant.name, tool.name, sessionId ?? '');
    if (tool.browserAction) return this.mcpBrowser(tool.browserAction, body);
    if (tool.name === 'system_info') return mcpOutput(await this.collectSystemInfo());
    if (tool.fleetTool) {
      const template = tool.fleetTool;
      const argv = (template.args ?? []).map((arg) => /^\{(prompt|goal|input|output|session)\}$/.test(arg) ? body[arg.slice(1, -1)]! : arg);
      const result = await this.runProcess({ binary: template.command, args: argv }, template.cwd);
      return mcpOutput(result, !result.ok);
    }
    if (!tool.path) return this.mcpFile(tool.name, args);
    const response = await this.handleNodeAction('mcp:' + grant.name, '', 'POST', tool.path.replace(':id', sessionId ?? ''), body);
    return mcpOutput(response.body, response.status >= 400 || response.body.ok === false);
  }

  async start(): Promise<void> {
    await this.listenDirect();
    if (this.fleet.home) this.workTimer = setInterval(() => { void this.scheduleWork(); }, 2000);
    const wsUrl = this.auth.relayOrigin.replace(/^http/, 'ws') + '/ws';
    const plat = platform() === 'darwin' ? 'macos' : platform() === 'win32' ? 'windows' : 'linux';

    console.log(`\n🚀 PiPiBot CLI 远程主机已启动（Herdr 模式）`);
    console.log(`   设备名称：${this.deviceName} (${plat})`);
    console.log(`   工作目录：${this.workspacePath}`);
    console.log(`   已检测 Agent：${this.detectedAgents.map((a) => a.name).join(' · ') || '无（可安装 claude / codex / opencode）'}`);
    console.log(`   手机 / 网页访问：${this.auth.relayOrigin}/login\n`);

    const connect = () => {
      if (this.stopped) return;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      const grantFile = this.sessionDir && join(this.sessionDir, 'mcp-grants.json');
      const currentGrants = () => {
        try {
          return grantFile ? readMcpGrants(grantFile) : [];
        } catch {
          console.error('[pipibot-mcp] 无法读取授权文件，已禁用 MCP');
          return [];
        }
      };
      const publishGrants = () => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'mcp_grants', digests: currentGrants().map((grant) => grant.digest) }));
        }
      };
      const heartbeat = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
          for (const session of this.sessions.values()) void this.submitHandoff(session);
        }
      }, 30_000);
      heartbeat.unref?.();

      ws.addEventListener('open', () => {
        ws.send(
          JSON.stringify({
            type: 'host_register',
            hostId: this.auth.hostId,
            accessToken: this.auth.accessToken,
            deviceName: this.deviceName,
            platform: plat,
            hostPubKey: this.auth.hostPublicKeyB64Url,
            capabilities: this.detectedAgents.map((a) => a.name),
            workspacePath: this.workspacePath,
            managedNodeVersion: PIPIBOT_CLI_VERSION,
            mcpAdmin: Boolean(grantFile),
            direct: this.directURLs,
            runtime: { role: this.fleet.home ? 'home' : 'worker', arch: arch(), cores: cpus().length,
              memoryMB: Math.round(totalmem() / 1048576), tags: this.fleet.tags ?? [],
              tools: [...new Set([...nodeMcpTools.map((t) => t.name), ...Object.keys(this.fleet.tools ?? {})])] },
            handoffHarnesses: this.sessionDir ? this.detectedAgents.map(({ id, name, supportedModes }) => ({
              id, name, supportedModes: platform() === 'win32' ? supportedModes.filter((m) => m !== 'tui') : supportedModes,
            })) : undefined,
          }),
        );
        console.log(`[pipibot-up] 🟢 已加密连接至 ${this.auth.relayOrigin} (hostId=${this.auth.hostId})`);
      });

      ws.addEventListener('message', async (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
          if (msg.type === 'registered') {
            if (grantFile) {
              watchFile(grantFile, { interval: 1000, persistent: false }, publishGrants);
              publishGrants();
            }
            for (const session of this.sessions.values()) {
              this.reportHandoff(session);
              void this.submitHandoff(session);
            }
            if (
              typeof msg.latestCliSha256 === 'string' &&
              msg.latestCliSha256 &&
              this.localScriptSha256 &&
              msg.latestCliSha256 !== this.localScriptSha256
            ) {
              setTimeout(() => { void this.triggerAutoUpgradeCheck(); }, 5_000).unref?.();
            }
            return;
          }
          if (msg.type === 'mcp_admin' && grantFile && typeof msg.requestId === 'string') {
            const packet = { type: 'mcp_response', requestId: msg.requestId };
            try {
              const change = msg.change as McpChange | { action: 'list' };
              const catalog = change.action === 'list' || (change.action === 'create' && change.scope === 'custom')
                ? this.discoverMcpTools() : undefined;
              if (change.action !== 'list') {
                changeMcpGrant(grantFile, change, catalog);
                publishGrants();
              }
              const grants = readMcpGrants(grantFile).map(({ name, scope, tools }) => ({ name, scope, tools }));
              const tools = change.action === 'list' ? catalog!.map((tool) => ({
                name: tool.name, observe: tool.observe, command: tool.binary && !tool.recipe ? basename(tool.binary) : undefined,
                description: tool.binary && !tool.recipe ? undefined : tool.description,
              })) : undefined;
              const payload = JSON.stringify({ ...packet, reply: { grants, tools } });
              ws.send(Buffer.byteLength(payload) <= 500 * 1024 ? payload :
                JSON.stringify({ ...packet, reply: { error: 'response_too_large' } }));
            } catch (error) {
              ws.send(JSON.stringify({ ...packet, reply: { error: error instanceof Error ? error.message : 'grant_update_failed' } }));
            }
            return;
          }
          if (msg.type === 'mcp_request' && typeof msg.requestId === 'string' && typeof msg.method === 'string') {
            let grant: McpGrant | undefined;
            if (msg.hubAuthorized === true) {
              grant = {
                name: 'hub-oauth',
                digest: '',
                scope: msg.hubScope === 'observe' ? 'observe' : 'control',
                tools: [],
              };
            } else if (typeof msg.token === 'string' && msg.token) {
              const digest = sha256Hex(msg.token);
              grant = currentGrants().find((entry) => entry.digest === digest);
            }
            const reply = grant ? await this.handleMcp(grant, msg.method, msg.params as McpParams)
              .catch(() => mcpOutput({ error: 'node_action_failed' }, true)) : undefined;
            if (msg.modern && reply && 'result' in reply && reply.result) {
              Object.assign(reply.result, { _meta: { 'io.modelcontextprotocol/serverInfo': mcpServerInfo } });
            }
            const packet = { type: 'mcp_response', requestId: msg.requestId, unauthorized: !grant, reply };
            const payload = JSON.stringify(packet);
            if (ws.readyState === WebSocket.OPEN) ws.send(Buffer.byteLength(payload) <= 500 * 1024 ? payload :
              JSON.stringify({ ...packet, reply: mcpOutput({ error: 'response_too_large' }, true) }));
            return;
          }
          if (msg.type === 'managed_handoff' && this.sessionDir && typeof msg.id === 'string' && typeof msg.taskId === 'string') {
            await this.receiveHandoff(msg.id, msg.taskId, msg.envelope as Parameters<PipiCliAgentRelayHost['openEnvelope']>[0]);
            return;
          }
          if (msg.type === 'managed_node_policy') {
            const policy = msg.policy as ManagedNodePolicy;
            this.managedNodePolicy = policy;
            ws.send(JSON.stringify({
              type: 'managed_node_policy_applied',
              revision: policy.revision,
              autoUpgradeEnabled: this.autoUpgradeEnabled(),
            }));
            return;
          }
          if (msg.type === 'client_status' && msg.online === false && typeof msg.clientId === 'string') {
            const prefix = `${msg.clientId}:`;
            for (const key of [...this.clientKeys.keys()]) {
              if (key.startsWith(prefix)) this.clientKeys.delete(key);
            }
            for (const s of this.sessions.values()) {
              for (const sub of [...s.subscribers]) {
                if (sub.startsWith(prefix)) s.subscribers.delete(sub);
              }
            }
            for (const sub of [...this.browser.subscribers]) {
              if (sub.startsWith(prefix)) this.browser.subscribers.delete(sub);
            }
            return;
          }
          if (msg.type === 'envelope') {
            const opened = this.openEnvelope(msg as Parameters<PipiCliAgentRelayHost['openEnvelope']>[0]);
            if (opened) {
              const clientId = String(msg.clientId ?? '');
              const sid = String(msg.sid ?? '');
              const response = await this.handleRpc(
                clientId,
                sid,
                opened.plaintext as { id?: string; reqId?: string; method?: string; path?: string; token?: string; body?: Record<string, unknown> },
              );
              const reqId = opened.plaintext.reqId ?? opened.plaintext.id;
              this.sendEncryptedResponse(clientId, sid, {
                kind: 'http_res',
                id: reqId,
                reqId,
                ...response,
              });
            }
          }
        } catch {
          // Ignore malformed frame
        }
      });

      ws.addEventListener('close', () => {
        clearInterval(heartbeat);
        if (grantFile) unwatchFile(grantFile, publishGrants);
        if (!this.stopped) {
          console.log('[pipibot-up] 连接断开，3 秒后自动重连...');
          setTimeout(connect, 3000);
        }
      });

      ws.addEventListener('error', () => {
        // Handled by close reconnect
      });
    };

    connect();
    this.startAutoUpgradeLoop();
  }

  private hasActiveRunningSessions(): boolean {
    return [...this.sessions.values()].some((s) => s.status === 'running');
  }

  private scheduleGracefulRestartForUpgrade(): void {
    this.pendingUpgradeRestart = true;
    const attemptRestart = () => {
      if (this.stopped) return;
      if (this.hasActiveRunningSessions() || this.executing.size) {
        setTimeout(attemptRestart, 5_000);
        return;
      }
      const scriptPath = fileURLToPath(import.meta.url);
      console.log('[pipibot-upgrade] 🔄 正在无缝热重启至新版 CLI...');
      const underSystemd = Boolean(process.env.INVOCATION_ID) && Boolean(detectSystemdServiceScope());
      if (underSystemd) {
        // Under systemd (Restart=always), exiting cleanly brings up the upgraded bundle immediately
        this.stop();
        process.exit(0);
      }
      // Detached non-systemd daemon: spawn upgraded replacement process before exiting
      try {
        mkdirSync(dirname(daemonLogPath()), { recursive: true });
        const logFd = openSync(daemonLogPath(), 'a');
        const child = spawn(
          process.execPath,
          ['--dns-result-order=ipv4first', '--experimental-strip-types', '--no-warnings', scriptPath, 'up', '--workspace', this.workspacePath, '--name', this.deviceName, ...(this.fleet.home ? ['--home'] : [])],
          {
            cwd: this.workspacePath,
            detached: true,
            stdio: ['ignore', logFd, logFd],
            env: { ...process.env, NODE_USE_ENV_PROXY: '1' },
          },
        );
        child.unref();
        if (child.pid) {
          writeFileSync(daemonPidPath(), `${child.pid}\n`, 'utf8');
        }
      } catch (err) {
        console.error('[pipibot-upgrade] 热重启失败：', err instanceof Error ? err.message : String(err));
        return;
      }
      this.stop();
      process.exit(0);
    };
    setTimeout(attemptRestart, 800);
  }

  private async triggerAutoUpgradeCheck(): Promise<void> {
    if (this.stopped || this.pendingUpgradeRestart || this.upgradeCheckRunning || !isAutoUpgradeEnabled() || !this.autoUpgradeEnabled()) return;
    const scriptPath = fileURLToPath(import.meta.url);
    if (isInsideGitSourceCheckout(scriptPath)) return;
    this.upgradeCheckRunning = true;
    try {
      const res = await checkAndUpgradeCli({
        relayOrigin: this.auth.relayOrigin,
        scriptPath,
        force: false,
        dryRun: false,
        restartDaemon: false,
      });
      if (res.updated) {
        this.localScriptSha256 = res.localSha256;
        console.log(`[pipibot-upgrade] ⬆️ 已自动下载并校验新版 CLI v${res.latestVersion} (${res.localSha256.slice(0, 8)})`);
        this.scheduleGracefulRestartForUpgrade();
      }
    } catch {
      // Silent retry on next interval
    } finally {
      this.upgradeCheckRunning = false;
    }
  }

  private startAutoUpgradeLoop(): void {
    if (!isAutoUpgradeEnabled()) return;
    const scriptPath = fileURLToPath(import.meta.url);
    if (isInsideGitSourceCheckout(scriptPath)) return;

    const intervalMs = Math.max(60_000, Number(process.env.PIPIBOT_AUTO_UPGRADE_INTERVAL_MS) || 30 * 60 * 1000);
    this.autoUpgradeStartupTimer = setTimeout(() => { void this.triggerAutoUpgradeCheck(); }, 15_000);
    this.autoUpgradeStartupTimer.unref?.();
    this.autoUpgradeIntervalTimer = setInterval(() => { void this.triggerAutoUpgradeCheck(); }, intervalMs);
    this.autoUpgradeIntervalTimer.unref?.();
  }

  stop(): void {
    this.directServer?.close();
    clearInterval(this.workTimer);
    this.stopped = true;
    if (this.autoUpgradeStartupTimer) {
      clearTimeout(this.autoUpgradeStartupTimer);
      this.autoUpgradeStartupTimer = null;
    }
    if (this.autoUpgradeIntervalTimer) {
      clearInterval(this.autoUpgradeIntervalTimer);
      this.autoUpgradeIntervalTimer = null;
    }
    this.ws?.close();
    this.stopBrowser();
    for (const s of this.sessions.values()) {
      if (s.flushTimer) clearTimeout(s.flushTimer);
      if (s.status === 'running') {
        s.interrupted = true;
        this.persistSession(s);
      }
      s.proc?.kill('SIGTERM');
    }
  }
}

// MARK: - Standalone Zero-Dependency CLI Entrypoint (`pipibot login` / `pipibot up [-d]` / `pipibot down` / `pipibot status` / `pipibot devices` / `pipibot agents`)

function daemonPidPath(): string {
  return join(homedir(), '.pipibot', 'daemon.pid');
}

function daemonLogPath(): string {
  return join(homedir(), '.pipibot', 'daemon.log');
}

const SYSTEMD_SERVICE_NAME = 'pipibot-node.service';

function hasSystemd(): boolean {
  if (platform() !== 'linux' || !existsSync('/run/systemd/system')) return false;
  try {
    execFileSync('systemctl', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function isRootUser(): boolean {
  return typeof process.getuid === 'function' && process.getuid() === 0;
}

function buildSystemdUnit(execBin: string, scriptPath: string, workspaceDir: string, extraArgs: string[]): string {
  const envLines: string[] = [
    `Environment=HOME=${homedir()}`,
    `Environment=NODE_USE_ENV_PROXY=1`,
    `Environment=PATH=${process.env.PATH || '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'}`,
  ];
  for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy', 'PIPIBOT_RELAY_ORIGIN']) {
    const val = process.env[key];
    if (val) {
      envLines.push(`Environment=${key}=${val}`);
    }
  }
  const argStr = extraArgs.map((a) => JSON.stringify(a)).join(' ');
  const execCmd = `${execBin} --dns-result-order=ipv4first --experimental-strip-types --no-warnings ${JSON.stringify(scriptPath)} up --workspace ${JSON.stringify(workspaceDir)}${argStr ? ' ' + argStr : ''}`;
  return `[Unit]
Description=PiPiBot Remote Agent Node (E2EE Relay Daemon)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${workspaceDir}
${envLines.join('\n')}
ExecStart=${execCmd}
Restart=always
RestartSec=3
KillSignal=SIGTERM
TimeoutStopSec=10

[Install]
WantedBy=${isRootUser() ? 'multi-user.target' : 'default.target'}
`;
}

function tryInstallAndStartSystemd(scriptPath: string, workspaceDir: string, extraArgs: string[]): { ok: boolean; scope?: 'system' | 'user'; unitPath?: string; error?: string } {
  if (!hasSystemd()) return { ok: false };
  const unitContent = buildSystemdUnit(process.execPath, scriptPath, workspaceDir, extraArgs);
  if (isRootUser()) {
    const unitPath = `/etc/systemd/system/${SYSTEMD_SERVICE_NAME}`;
    try {
      writeFileSync(unitPath, unitContent, 'utf8');
      execFileSync('systemctl', ['daemon-reload'], { stdio: 'ignore' });
      execFileSync('systemctl', ['enable', '--now', SYSTEMD_SERVICE_NAME], { stdio: 'ignore' });
      return { ok: true, scope: 'system', unitPath };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
  // Non-root user: attempt systemd --user
  try {
    const userUnitDir = join(homedir(), '.config', 'systemd', 'user');
    const unitPath = join(userUnitDir, SYSTEMD_SERVICE_NAME);
    mkdirSync(userUnitDir, { recursive: true });
    writeFileSync(unitPath, unitContent, 'utf8');
    execFileSync('systemctl', ['--user', 'daemon-reload'], { stdio: 'ignore' });
    execFileSync('systemctl', ['--user', 'enable', '--now', SYSTEMD_SERVICE_NAME], { stdio: 'ignore' });
    return { ok: true, scope: 'user', unitPath };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function detectSystemdServiceScope(): 'system' | 'user' | null {
  if (!hasSystemd()) return null;
  if (existsSync(`/etc/systemd/system/${SYSTEMD_SERVICE_NAME}`)) return 'system';
  if (existsSync(join(homedir(), '.config', 'systemd', 'user', SYSTEMD_SERVICE_NAME))) return 'user';
  return null;
}

function readRunningDaemonPid(): number | null {
  const pidFile = daemonPidPath();
  if (!existsSync(pidFile)) return null;
  try {
    const pid = Number(readFileSync(pidFile, 'utf8').trim());
    if (!Number.isInteger(pid) || pid <= 0) return null;
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
}

async function runStandaloneCli(argv: string[]): Promise<void> {
  const [cmd = 'help', ...rest] = argv;
  const flag = (name: string): string | undefined => {
    const idx = rest.indexOf(name);
    return idx >= 0 && idx + 1 < rest.length ? rest[idx + 1] : undefined;
  };
  const hasFlag = (name: string): boolean => rest.includes(name);
  const relayOrigin = flag('--relay') ?? process.env.PIPIBOT_RELAY_ORIGIN ?? DEFAULT_RELAY_ORIGIN;

  if (cmd === 'mcp') return manageMcpGrants(rest);
  if (cmd === 'version' || cmd === '--version' || cmd === '-v') {
    let shortSha = '';
    try {
      shortSha = sha256Hex(readFileSync(fileURLToPath(import.meta.url))).slice(0, 8);
    } catch {
      // ignore
    }
    console.log(`PiPiBot Node CLI v${PIPIBOT_CLI_VERSION}${shortSha ? ` (${shortSha})` : ''} · autoUpgrade=${isAutoUpgradeEnabled() ? 'on' : 'off'}`);
    return;
  }
  if (cmd === 'upgrade' || cmd === 'update') {
    const checkOnly = hasFlag('--check');
    const force = hasFlag('--force');
    console.log(`🔍 正在向 ${relayOrigin} 检查 PiPiBot CLI 更新...`);
    const res = await checkAndUpgradeCli({
      relayOrigin,
      force,
      dryRun: checkOnly,
      restartDaemon: !checkOnly,
    });
    if (!res.ok) {
      console.error(`❌ 升级失败：${res.reason ?? 'unknown_error'}`);
      process.exit(1);
    }
    if (res.reason === 'already_up_to_date') {
      console.log(`✅ 当前已是最新版本：v${res.currentVersion} (${res.localSha256.slice(0, 8)})`);
    } else if (res.reason === 'update_available') {
      console.log(`⬆️ 发现新版本：v${res.currentVersion} -> v${res.latestVersion} (${res.remoteSha256.slice(0, 8)})，运行 \`pipibot upgrade\` 立即升级。`);
    } else if (res.reason === 'git_source_checkout_protected') {
      console.log('ℹ️ 当前运行在 Git 源码目录中，已跳过覆盖；请使用 `git pull` 或加 `--force` 强制覆盖。');
    } else if (res.updated) {
      console.log(`✅ PiPiBot CLI 已升级至 v${res.latestVersion} (${res.localSha256.slice(0, 8)})${res.restarted ? '，后台守护进程已无缝重启' : ''}。`);
    }
    return;
  }
  if (cmd === 'login') {
    await runCliDeviceLogin(relayOrigin);
    return;
  }
  if (cmd === 'logout') {
    clearCliAuth();
    console.log('✅ 已退出 PiPiBot 统一账号登录。');
    return;
  }
  if (cmd === 'devices') {
    await listAccountDevices(relayOrigin);
    return;
  }
  if (cmd === 'agents') {
    const found = detectLocalCliAgents();
    if (!found.length) {
      console.log('未在本机检测到已安装的 CLI Agent Harness（支持 claude / codex / opencode / pi / ollama）。');
      return;
    }
    console.log('\n🤖 本机已检测到的 Agent Harness：');
    for (const a of found) {
      console.log(`  • ${a.name} (${a.id}) -> ${a.binary}`);
    }
    console.log('');
    return;
  }
  if (cmd === 'status') {
    const scope = detectSystemdServiceScope();
    const auth = loadCliAuth();
    if (scope) {
      const sysArgs = scope === 'user' ? ['--user', 'is-active', SYSTEMD_SERVICE_NAME] : ['is-active', SYSTEMD_SERVICE_NAME];
      let active = 'inactive';
      try {
        active = execFileSync('systemctl', sysArgs, { encoding: 'utf8' }).trim();
      } catch {
        active = 'inactive';
      }
      console.log(`守护进程状态：${active === 'active' ? `🟢 systemd 常驻运行中 (${SYSTEMD_SERVICE_NAME}, ${scope})` : `⚪ systemd 未运行 (${active})`}`);
    } else {
      const pid = readRunningDaemonPid();
      console.log(`守护进程状态：${pid ? `🟢 后台运行中 (PID=${pid})` : '⚪ 未在后台运行'}`);
      console.log(`日志文件：${daemonLogPath()}`);
    }
    if (auth?.user) {
      console.log(`当前账号：${auth.user.email || auth.user.displayName} (hostId=${auth.hostId})`);
    }
    return;
  }
  if (cmd === 'logs') {
    const scope = detectSystemdServiceScope();
    if (scope) {
      const jArgs = scope === 'user' ? ['--user', '-u', SYSTEMD_SERVICE_NAME, '-n', '60', '--no-pager'] : ['-u', SYSTEMD_SERVICE_NAME, '-n', '60', '--no-pager'];
      try {
        const out = execFileSync('journalctl', jArgs, { encoding: 'utf8' });
        console.log(out);
        return;
      } catch {
        // fallback to file log
      }
    }
    const logFile = daemonLogPath();
    if (!existsSync(logFile)) {
      console.log('暂无后台日志。使用 `pipibot up -d` 启动后台守护进程。');
      return;
    }
    const lines = readFileSync(logFile, 'utf8').split(/\r?\n/);
    console.log(lines.slice(-60).join('\n'));
    return;
  }
  if (cmd === 'down' || cmd === 'stop') {
    const scope = detectSystemdServiceScope();
    if (scope) {
      try {
        const sysArgs = scope === 'user' ? ['--user', 'disable', '--now', SYSTEMD_SERVICE_NAME] : ['disable', '--now', SYSTEMD_SERVICE_NAME];
        execFileSync('systemctl', sysArgs, { stdio: 'ignore' });
        console.log(`✅ 已停止并关闭 systemd 常驻服务 (${SYSTEMD_SERVICE_NAME})。`);
        return;
      } catch (err) {
        console.error('❌ 停止 systemd 服务失败：', err instanceof Error ? err.message : String(err));
      }
    }
    const pid = readRunningDaemonPid();
    if (!pid) {
      console.log('当前没有在后台运行的 PiPiBot 守护进程。');
      return;
    }
    try {
      process.kill(pid, 'SIGTERM');
      try { unlinkSync(daemonPidPath()); } catch { /* ignore */ }
      console.log(`✅ 已停止后台守护进程 (PID=${pid})。`);
    } catch (err) {
      console.error('❌ 停止失败：', err instanceof Error ? err.message : String(err));
    }
    return;
  }
  if (cmd === 'up') {
    let auth = loadCliAuth();
    if (!auth?.accessToken) {
      console.log('尚未登录 PiPiBot 账号，正在启动统一账号登录...');
      auth = await runCliDeviceLogin(relayOrigin);
    }
    const isDaemon = hasFlag('-d') || hasFlag('--daemon');
    if (isDaemon) {
      const workspaceDir = flag('--workspace') ?? process.cwd();
      const scriptPath = fileURLToPath(import.meta.url);
      const forwardArgs = rest.filter((a) => a !== '-d' && a !== '--daemon');
      // On Linux with systemd, automatically install & enable systemd service for 24/7 health + auto-restart
      const sysRes = tryInstallAndStartSystemd(scriptPath, workspaceDir, forwardArgs);
      if (sysRes.ok) {
        // Stop any legacy detached PID if present
        const oldPid = readRunningDaemonPid();
        if (oldPid) {
          try { process.kill(oldPid, 'SIGTERM'); } catch { /* ignore */ }
          try { unlinkSync(daemonPidPath()); } catch { /* ignore */ }
        }
        console.log(`✅ PiPiBot 已自动注册为 systemd 常驻服务（开机自启 + 异常自动拉起）`);
        console.log(`   服务单元：${sysRes.unitPath} (${sysRes.scope})`);
        console.log(`   查看状态：pipibot status`);
        console.log(`   查看日志：pipibot logs`);
        console.log(`   停止服务：pipibot down`);
        return;
      }

      const existingPid = readRunningDaemonPid();
      if (existingPid) {
        console.log(`ℹ️ PiPiBot 守护进程已在后台运行 (PID=${existingPid})。如需重启请先执行 \`pipibot down\`。`);
        return;
      }
      mkdirSync(dirname(daemonLogPath()), { recursive: true });
      const logFd = openSync(daemonLogPath(), 'a');
      const child = spawn(
        process.execPath,
        ['--dns-result-order=ipv4first', '--experimental-strip-types', '--no-warnings', scriptPath, 'up', ...forwardArgs],
        {
          cwd: workspaceDir,
          detached: true,
          stdio: ['ignore', logFd, logFd],
          env: { ...process.env, NODE_USE_ENV_PROXY: '1' },
        },
      );
      child.unref();
      if (child.pid) {
        writeFileSync(daemonPidPath(), `${child.pid}\n`, 'utf8');
        console.log(`✅ PiPiBot 已转入后台常驻运行 (PID=${child.pid})`);
        console.log(`   查看状态：pipibot status`);
        console.log(`   查看日志：pipibot logs`);
        console.log(`   停止服务：pipibot down`);
      }
      return;
    }

    const host = new PipiCliAgentRelayHost(auth, {
      configPath: join(dirname(cliAuthFilePath()), 'fleet.json'),
      home: hasFlag('--home'),
      deviceName: flag('--name'),
      workspacePath: flag('--workspace') ?? process.cwd(),
      sessionDir: cliSessionDir(auth),
    });
    const shutdown = () => {
      console.log('\n[pipibot-up] 正在优雅关闭...');
      host.stop();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    await host.start();
    return;
  }

  console.log(`PiPiBot CLI — 统一账号设备纳管 & Agent Harness 远程主机

用法:
  pipibot login                     使用统一账号授权登录（支持 Google / GitHub / 邮箱验证码）
  pipibot up [-d] [--home] [--name 名称] [--workspace 目录]
                                    接入端到端加密中转并上报本机 Agent Harness（加 -d 后台常驻）
  pipibot status                    查看后台守护进程运行状态
  pipibot logs                      查看后台守护进程最近日志
  pipibot down                      停止后台常驻守护进程
  pipibot upgrade [--check|--force] 检查并热升级到最新 CLI（后台守护每 6 小时自动检测升级）
  pipibot version                   查看当前 CLI 版本与 SHA-256 校验值
  pipibot devices                   查看账号下所有已纳管设备与在线状态
  pipibot mcp create <name> [--control]  签发本机只读 Token；--control 允许接管和任意命令执行
  pipibot mcp list                  查看本机 MCP URL 和已授权客户端
  pipibot mcp revoke <name>         撤销本机 MCP 客户端授权
  pipibot agents                    扫描本机已安装的 Agent Harness（Claude Code / Codex / OpenCode / Pi / Ollama）
  pipibot logout                    退出当前登录账号
`);
}

const isDirectExecution = (() => {
  try {
    return process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isDirectExecution) {
  runStandaloneCli(process.argv.slice(2)).catch((err) => {
    console.error('❌', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
