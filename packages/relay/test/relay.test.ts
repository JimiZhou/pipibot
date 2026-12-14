/**
 * PiPiBot — Clean-room MIT implementation.
 * @pipibot/relay automated E2EE, WebSocket Relay, WebRTC Signaling & Multi-Tenant Limit tests.
 */

import assert from 'node:assert/strict';
import { promisify } from 'node:util';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { FleetPeer, resolveWindowsAgent, PIPIBOT_CLI_VERSION, checkAndUpgradeCli, PipiCliAgentRelayHost } from '../../daemon/src/relay-agent-host.ts';
import { PipiAuthService } from '../src/auth.ts';

import {
  deriveSessionKey,
  formatUniversalPairingLink,
  generateE2EEIdentity,
  openE2EEFrame,
  parseUniversalPairingLink,
  sealE2EEFrame,
  type E2EEEncryptedEnvelope,
} from '../src/e2e.ts';
import { PipiE2EERelayServer } from '../src/server.ts';
import { connectMinimalWebSocket } from '../src/ws-minimal.ts';

test('E2EE P-256 ECDH + HKDF-SHA256 + AES-256-GCM round-trip & anti-replay', () => {
  const host = generateE2EEIdentity();
  const client = generateE2EEIdentity();
  const sid = 'sess_test_001';

  const clientKey = deriveSessionKey(client.privateKeyHex, host.publicKeyB64Url, host.hostId, sid);
  const hostKey = deriveSessionKey(host.privateKeyHex, client.publicKeyB64Url, host.hostId, sid);
  assert.deepEqual(clientKey, hostKey);

  const env1 = sealE2EEFrame({
    sessionKey: clientKey,
    hostId: host.hostId,
    clientId: 'web_01',
    sid,
    dir: 'c2h',
    seq: 1,
    clientPubKey: client.publicKeyB64Url,
    plaintext: { kind: 'http_req', path: '/api/v1/mobile/snapshot', secretCheck: 'hello-jarvis' },
  });

  // Zero-knowledge check: ciphertext must never contain plaintext
  assert.equal(JSON.stringify(env1).includes('hello-jarvis'), false);

  const opened = openE2EEFrame<{ secretCheck: string }>(hostKey, env1, 0);
  assert.equal(opened.secretCheck, 'hello-jarvis');

  // Replay protection: reusing seq 1 must throw
  assert.throws(() => openE2EEFrame(hostKey, env1, 1), /Replay detected/);

  // Universal pairing link puts secret exclusively in #fragment
  const linkStr = formatUniversalPairingLink({
    relayOrigin: 'https://pipibot.jimizhou.com',
    hostId: host.hostId,
    hostPublicKeyB64Url: host.publicKeyB64Url,
    oneTimeToken: 'ABCD-2345',
    lanHintURL: 'http://192.168.1.50:4242',
  });
  const parsedUrl = new URL(linkStr);
  assert.equal(parsedUrl.pathname, `/c/${host.hostId}`);
  assert.equal(parsedUrl.search, '');
  assert.ok(parsedUrl.hash.includes('t=ABCD-2345'));

  const parsedLink = parseUniversalPairingLink(linkStr);
  assert.ok(parsedLink);
  assert.equal(parsedLink.hostId, host.hostId);
  assert.equal(parsedLink.oneTimeToken, 'ABCD-2345');
  assert.equal(parsedLink.hostPublicKeyB64Url, host.publicKeyB64Url);
});

test('PipiE2EERelayServer serves universal 5-Tab PWA, relays opaque E2EE & WebRTC signaling, and enforces limits', async () => {
  const relay = new PipiE2EERelayServer({
    host: '127.0.0.1',
    port: 0,
    maxConnectionsPerIp: 10,
    maxClientsPerHost: 2,
  });
  const { port } = await relay.start();
  const baseHttp = `http://127.0.0.1:${port}`;
  const baseWs = `ws://127.0.0.1:${port}/ws`;

  try {
    const health = await fetch(`${baseHttp}/healthz`);
    assert.equal(health.status, 200);
    const healthJson = (await health.json()) as { ok: boolean; zeroKnowledgeE2EE: boolean };
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.zeroKnowledgeE2EE, true);

    const host = generateE2EEIdentity();
    const client = generateE2EEIdentity();

    const landingRes = await fetch(`${baseHttp}/`);
    assert.equal(landingRes.status, 200);
    const landingHtml = await landingRes.text();
    assert.ok(landingHtml.includes('https://github.com/JimiZhou/pipibot'));
    assert.ok(landingHtml.includes('/assets/app-icon.png'));
    assert.ok(landingHtml.includes('/assets/mac-workspace.png'));
    assert.ok(landingHtml.includes('/assets/mac-group.png'));
    assert.ok(landingHtml.includes('/assets/mac-mission.png'));
    assert.ok(landingHtml.includes('story-track'));
    assert.ok(landingHtml.includes('story-hud'));
    assert.equal(landingHtml.includes('stage-mac'), false);

    const featuresRes = await fetch(`${baseHttp}/features`);
    assert.equal(featuresRes.status, 200);
    const featuresHtml = await featuresRes.text();
    assert.ok(featuresHtml.includes('/assets/mac-group.png'));
    assert.ok(featuresHtml.includes('/assets/mac-mission.png'));

    const downloadRes = await fetch(`${baseHttp}/download`);
    assert.equal(downloadRes.status, 200);
    const downloadHtml = await downloadRes.text();
    assert.ok(downloadHtml.includes('macOS'));
    assert.ok(downloadHtml.includes('/devices'));
    assert.ok(downloadHtml.includes('https://github.com/JimiZhou/pipibot/releases'));

    // Verify real static PNG assets & path traversal protection
    for (const asset of [
      '/assets/app-icon.png',
      '/assets/mac-workspace.png',
      '/assets/mac-workspace-dark.png',
      '/assets/mac-group.png',
      '/assets/mac-mission.png',
      '/apple-touch-icon.png',
    ]) {
      const aRes = await fetch(`${baseHttp}${asset}`);
      assert.equal(aRes.status, 200, `Expected 200 for ${asset}`);
      assert.equal(aRes.headers.get('content-type'), 'image/png');
      const buf = Buffer.from(await aRes.arrayBuffer());
      assert.equal(buf[0], 0x89);
      assert.equal(buf[1], 0x50);
      assert.equal(buf[2], 0x4e);
      assert.equal(buf[3], 0x47);
    }
    const missingAsset = await fetch(`${baseHttp}/assets/does-not-exist.png`);
    assert.equal(missingAsset.status, 404);
    const traversalAsset = await fetch(`${baseHttp}/assets/..%2Fpackage.json`);
    assert.equal(traversalAsset.status, 404);

    const pwaRes = await fetch(`${baseHttp}/c/${host.hostId}`);
    assert.equal(pwaRes.status, 200);
    const pwaHtml = await pwaRes.text();
    assert.ok(pwaHtml.includes('PiPiBot'));
    assert.ok(pwaHtml.includes('id="viewDevices"'));
    assert.ok(pwaHtml.includes('id="viewMcp"'));

    const appRes = await fetch(`${baseHttp}/app`);
    assert.equal(appRes.status, 200);

    const hostWs = await connectMinimalWebSocket(baseWs);
    const hostMsgs: string[] = [];
    hostWs.onMessage((t) => hostMsgs.push(t));
    hostWs.sendText(JSON.stringify({ type: 'host_register', hostId: host.hostId }));

    await waitUntil(() => hostMsgs.some((m) => m.includes('"registered"')));

    const clientWs = await connectMinimalWebSocket(baseWs);
    const clientMsgs: string[] = [];
    clientWs.onMessage((t) => clientMsgs.push(t));
    clientWs.sendText(JSON.stringify({ type: 'client_join', hostId: host.hostId, clientId: 'ios_pwa_1' }));

    await waitUntil(() => clientMsgs.some((m) => m.includes('"joined"') && m.includes('"hostOnline":true')));

    // Send encrypted WebRTC offer + HTTP request from client -> host over relay
    const sid = 's_live_1';
    const cKey = deriveSessionKey(client.privateKeyHex, host.publicKeyB64Url, host.hostId, sid);
    const hKey = deriveSessionKey(host.privateKeyHex, client.publicKeyB64Url, host.hostId, sid);

    const sealedOffer = sealE2EEFrame({
      sessionKey: cKey,
      hostId: host.hostId,
      clientId: 'ios_pwa_1',
      sid,
      dir: 'c2h',
      seq: 1,
      clientPubKey: client.publicKeyB64Url,
      plaintext: { kind: 'rtc_offer', sdp: 'v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\n' },
    });
    clientWs.sendText(JSON.stringify(sealedOffer));

    await waitUntil(() => hostMsgs.some((m) => m.includes('"envelope"')));
    const rawForwarded = hostMsgs.find((m) => m.includes('"envelope"'))!;
    assert.equal(rawForwarded.includes('rtc_offer'), false); // Relay never sees plaintext!
    const decryptedOffer = openE2EEFrame<{ kind: string; sdp: string }>(
      hKey,
      JSON.parse(rawForwarded) as E2EEEncryptedEnvelope,
      0,
    );
    assert.equal(decryptedOffer.kind, 'rtc_offer');

    // Host replies encrypted h2c
    const sealedReply = sealE2EEFrame({
      sessionKey: hKey,
      hostId: host.hostId,
      clientId: 'ios_pwa_1',
      sid,
      dir: 'h2c',
      seq: 1,
      plaintext: { kind: 'http_res', reqId: 'r1', body: { ok: true } },
    });
    hostWs.sendText(JSON.stringify(sealedReply));

    await waitUntil(() => clientMsgs.some((m) => m.includes('"envelope"')));
    const rawReply = clientMsgs.find((m) => m.includes('"envelope"'))!;
    const decryptedReply = openE2EEFrame<{ kind: string; body: { ok: boolean } }>(
      cKey,
      JSON.parse(rawReply) as E2EEEncryptedEnvelope,
      0,
    );
    assert.equal(decryptedReply.body.ok, true);

    const stats = relay.getStats();
    assert.equal(stats.onlineHosts, 1);
    assert.equal(stats.onlineClients, 1);
    assert.equal(stats.totalEnvelopesRelayed, 2);

    clientWs.close();
    hostWs.close();
  } finally {
    await relay.stop();
  }
});

test('PipiE2EERelayServer invite key gate rejects unauthorized hosts when configured', async () => {
  const relay = new PipiE2EERelayServer({
    host: '127.0.0.1',
    port: 0,
    inviteKeys: ['secret-invite-42'],
  });
  const { port } = await relay.start();
  const baseWs = `ws://127.0.0.1:${port}/ws`;
  try {
    const badHost = await connectMinimalWebSocket(baseWs);
    const msgs: string[] = [];
    badHost.onMessage((m) => msgs.push(m));
    badHost.sendText(JSON.stringify({ type: 'host_register', hostId: 'abcdef1234567890', inviteKey: 'wrong' }));
    await waitUntil(() => msgs.some((m) => m.includes('invite_key_required')));
    badHost.close();
  } finally {
    await relay.stop();
  }
});

test('PipiE2EERelayServer unified auth (Email OTP + Device Flow + Device Registry + /login UI)', async () => {
  const relay = new PipiE2EERelayServer({
    host: '127.0.0.1',
    port: 0,
    auth: { inMemory: true, exposeDevOtp: true },
  });
  const { port } = await relay.start();
  const baseHttp = `http://127.0.0.1:${port}`;
  try {
    // 1. /login page renders cleanly
    const loginHtml = await (await fetch(`${baseHttp}/login`)).text();
    assert.ok(loginHtml.includes('PiPiBot'));

    // 2. Email OTP send & verify
    const sendResp = await fetch(`${baseHttp}/api/auth/email/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'founder@pipibot.dev' }),
    });
    const sendData = (await sendResp.json()) as { ok: boolean; devCode?: string };
    assert.equal(sendData.ok, true);
    assert.ok(sendData.devCode && sendData.devCode.length === 6);

    const verifyResp = await fetch(`${baseHttp}/api/auth/email/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'founder@pipibot.dev', code: sendData.devCode }),
    });
    const verifyData = (await verifyResp.json()) as { ok: boolean; accessToken?: string; user?: { email?: string } };
    assert.equal(verifyData.ok, true);
    assert.ok(verifyData.accessToken);
    assert.equal(verifyData.user?.email, 'founder@pipibot.dev');

    // 3. CLI Device Flow: start -> approve -> poll
    const devStart = (await (await fetch(`${baseHttp}/api/auth/device/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientLabel: 'Linux GPU CLI' }),
    })).json()) as { deviceCode: string; userCode: string };
    assert.ok(devStart.userCode.startsWith('PIPI-'));

    const approveResp = await fetch(`${baseHttp}/api/auth/device/approve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${verifyData.accessToken}`,
      },
      body: JSON.stringify({ userCode: devStart.userCode }),
    });
    assert.equal(((await approveResp.json()) as { ok: boolean }).ok, true);

    const pollData = (await (await fetch(`${baseHttp}/api/auth/device/poll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceCode: devStart.deviceCode }),
    })).json()) as { status: string; accessToken?: string };
    assert.equal(pollData.status, 'approved');
    assert.ok(pollData.accessToken);

    // 4. Register & list devices under unified account
    const regResp = await fetch(`${baseHttp}/api/devices/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pollData.accessToken}`,
      },
      body: JSON.stringify({
        name: 'Yujie Mac Mini',
        platform: 'macos',
        hostId: 'host1234567890ab',
        hostPubKey: 'pub_test_key',
        capabilities: ['Claude Code', 'Codex', 'Pi'],
      }),
    });
    const regData = (await regResp.json()) as { ok: boolean; device: { id: string } };
    assert.equal(regData.ok, true);

    const listData = (await (await fetch(`${baseHttp}/api/devices`, {
      headers: { Authorization: `Bearer ${verifyData.accessToken}` },
    })).json()) as { devices: Array<{ name: string; capabilities: string[] }> };
    assert.equal(listData.devices.length, 1);
    assert.equal(listData.devices[0]?.name, 'Yujie Mac Mini');
    assert.ok(listData.devices[0]?.capabilities.includes('Claude Code'));
  } finally {
    await relay.stop();
  }
});

test('Device & MCP Hub Web Console renders cleanly with valid JS and supports revocable Hub MCP Keys for ChatGPT/Claude', async () => {
  const relay = new PipiE2EERelayServer({
    host: '127.0.0.1',
    port: 0,
    auth: { inMemory: true, exposeDevOtp: true },
  });
  const { port } = await relay.start();
  const baseHttp = `http://127.0.0.1:${port}`;
  try {
    // 1. /app, /devices, /login all serve the focused Device & MCP Console with valid JS
    for (const route of ['/app', '/devices', '/login']) {
      const res = await fetch(`${baseHttp}${route}`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes('id="viewDevices"'));
      assert.ok(html.includes('id="viewMcp"'));
      assert.ok(html.includes('id="mcpModal"'));
      assert.ok(html.includes('data-preset="chatgpt"'));
      assert.ok(html.includes('data-preset="gemini"'));
      const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
      assert.ok(scriptMatch?.[1]);
      assert.doesNotThrow(() => new Function(scriptMatch[1]!));
    }

    // 2. Sign in, register two devices, and issue a device-pinned read-only Hub MCP key
    const auth = relay.getAuthService();
    const { devCode } = await auth.sendEmailOtp('hub-mcp@pipibot.dev');
    assert.ok(devCode);
    const { accessToken } = auth.verifyEmailOtp('hub-mcp@pipibot.dev', devCode);
    assert.ok(accessToken);
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` };

    await fetch(`${baseHttp}/api/devices/register`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'MacBook Pro', platform: 'macos', hostId: 'mac_host_1234', hostPubKey: 'pk1' }),
    });
    await fetch(`${baseHttp}/api/devices/register`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Home Linux', platform: 'linux', hostId: 'lin_host_5678', hostPubKey: 'pk2' }),
    });

    const createRes = await fetch(`${baseHttp}/api/mcp/keys`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'chatgpt-mac', clientPreset: 'chatgpt', targetHostId: 'mac_host_1234', scope: 'observe' }),
    });
    assert.equal(createRes.status, 200);
    const created = (await createRes.json()) as { ok: boolean; token: string; endpointUrl: string; key: { id: string; targetHostId?: string } };
    assert.equal(created.ok, true);
    assert.ok(created.token.startsWith('pipi_hub_'));
    assert.equal(created.key.targetHostId, 'mac_host_1234');

    // 3. Call POST /mcp with the issued Hub key: list_devices returns ONLY pinned device
    const mcpListRes = await fetch(`${baseHttp}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${created.token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_devices', arguments: {} } }),
    });
    const parseMcpStreamable = async <T>(res: Response): Promise<T> => {
      const text = await res.text();
      const ct = res.headers.get('content-type') ?? '';
      if (ct.includes('text/event-stream')) {
        const line = text.split('\n').find((l) => l.startsWith('data: '));
        assert.ok(line, `expected SSE data line in: ${text}`);
        return JSON.parse(line.slice(6)) as T;
      }
      return JSON.parse(text) as T;
    };
    assert.equal(mcpListRes.status, 200);
    const mcpListBody = await parseMcpStreamable<{ result: { content: Array<{ text: string }> } }>(mcpListRes);
    const parsedDevices = JSON.parse(mcpListBody.result.content[0]!.text) as { devices: Array<{ hostId: string }>; pinnedHostId: string };
    assert.equal(parsedDevices.pinnedHostId, 'mac_host_1234');
    assert.equal(parsedDevices.devices.length, 1);
    assert.equal(parsedDevices.devices[0]!.hostId, 'mac_host_1234');

    // 4. Read-only key blocks mutating tools like run_shell
    const mcpBlockedRes = await fetch(`${baseHttp}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${created.token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'call_device_tool', arguments: { tool: 'run_shell', arguments: { command: 'whoami' } } } }),
    });
    const blockedBody = await parseMcpStreamable<{ result: { isError?: boolean; content: Array<{ text: string }> } }>(mcpBlockedRes);
    assert.match(blockedBody.result.content[0]!.text, /tool_forbidden_by_readonly_key/);
    assert.ok(blockedBody.result.content[0]!.text.includes('tool_forbidden_by_readonly_key'));

    // 5. Revoke key -> subsequent POST /mcp returns 401
    const revokeRes = await fetch(`${baseHttp}/api/mcp/keys/${created.key.id}`, { method: 'DELETE', headers });
    assert.equal(revokeRes.status, 200);
    const afterRevoke = await fetch(`${baseHttp}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${created.token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'ping' }),
    });
    assert.equal(afterRevoke.status, 401);
  } finally {
    await relay.stop();
  }
});

test('Managed nodes sync policy and resume an encrypted handoff after target and relay restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pipibot-managed-nodes-'));
  const stateFilePath = join(dir, 'auth.json');
  let relay = new PipiE2EERelayServer({ port: 0, auth: { stateFilePath, exposeDevOtp: true } });
  const { port } = await relay.start();
  const origin = 'http://127.0.0.1:' + port;
  const savedPath = process.env.PATH;
  const hosts: PipiCliAgentRelayHost[] = [];
  try {
    const auth = relay.getAuthService();
    const signIn = async (email: string) => {
      const { devCode } = await auth.sendEmailOtp(email);
      assert.ok(devCode);
      const { user, accessToken } = auth.verifyEmailOtp(email, devCode);
      assert.ok(user && accessToken);
      return { user, accessToken };
    };
    const owner = await signIn('fleet@pipibot.dev');
    const other = await signIn('other-fleet@pipibot.dev');
    const updatePolicy = (token: string, models: Record<string, string>, autoUpgrade: boolean) =>
      fetch(origin + '/api/devices/policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ models, autoUpgrade }),
      });
    assert.equal((await updatePolicy('', {}, true)).status, 401);
    assert.equal((await updatePolicy(owner.accessToken, { codex: '--invalid-option' }, false)).status, 400);
    assert.equal((await updatePolicy(owner.accessToken, { codex: 'fleet-codex', agy: 'fleet-agy' }, false)).status, 200);
    assert.deepEqual(new PipiAuthService({ stateFilePath }).getManagedNodePolicy(owner.user.id), {
      revision: 1, models: { codex: 'fleet-codex', agy: 'fleet-agy' }, autoUpgrade: false,
    });
    assert.deepEqual(auth.getManagedNodePolicy(other.user.id), { revision: 0, models: {}, autoUpgrade: true });
    const login = await (await fetch(origin + '/login')).text();
    const loginScript = /<script>([\s\S]*?)<\/script>/.exec(login)?.[1];
    assert.ok(loginScript);
    assert.doesNotThrow(() => new Function(loginScript));

    for (const bin of ['codex', 'agy']) {
      writeFileSync(join(dir, bin), [
        '#!/bin/sh',
        'cat >/dev/null',
        'if [ "$3" = fleet-codex ]; then while [ ! -f "$(dirname "$0")/continue" ]; do sleep 0.025; done; fi',
        'printf "finished via %s\\n" "$*"',
      ].join('\n'), { mode: 0o755 });
    }
    process.env.PATH = dir + ':' + savedPath;

    const sourceWorkspace = join(dir, 'source-workspace');
    const targetWorkspace = join(dir, 'target-workspace');
    execFileSync('git', ['init', '-q', sourceWorkspace]);
    writeFileSync(join(sourceWorkspace, 'progress.txt'), 'initial task state\n');
    execFileSync('git', ['-C', sourceWorkspace, 'add', 'progress.txt']);
    execFileSync('git', ['-C', sourceWorkspace, '-c', 'user.name=PiPiBot', '-c', 'user.email=local@pipibot.dev', 'commit', '-qm', 'Create test worktree']);
    execFileSync('git', ['clone', '-q', sourceWorkspace, targetWorkspace]);
    writeFileSync(join(sourceWorkspace, 'progress.txt'), 'tracked progress from the source node\n');

    const startHost = async (deviceName: string, identity = generateE2EEIdentity()) => {
      const host = new PipiCliAgentRelayHost({
        ...owner,
        relayOrigin: origin,
        hostId: identity.hostId,
        hostPublicKeyB64Url: identity.publicKeyB64Url,
        hostPrivateKeyB64Url: Buffer.from(identity.privateKeyHex, 'hex').toString('base64url'),
        updatedAt: new Date().toISOString(),
      }, {
        deviceName,
        workspacePath: deviceName === 'Source node' ? sourceWorkspace : targetWorkspace,
        sessionDir: join(dir, identity.hostId),
      });
      hosts.push(host);
      await host.start();
      return identity;
    };
    const source = await startHost('Source node');
    const target = await startHost('Target node');

    const connect = async (host: typeof source) => {
      const client = generateE2EEIdentity();
      const clientId = client.hostId;
      const sid = 'managed_test';
      const key = deriveSessionKey(client.privateKeyHex, host.publicKeyB64Url, host.hostId, sid);
      const ws = await connectMinimalWebSocket('ws://127.0.0.1:' + port + '/ws');
      const messages: Record<string, unknown>[] = [];
      ws.onMessage((raw) => messages.push(JSON.parse(raw)));
      ws.sendText(JSON.stringify({ type: 'client_join', clientId, hostId: host.hostId }));
      await waitUntil(() => messages.some((msg) => msg.type === 'joined' && msg.hostOnline === true));
      let seq = 0;
      return async <T>(method: string, path: string, body?: object, token = owner.accessToken): Promise<T> => {
        const reqId = String(++seq);
        const frame = sealE2EEFrame({
          sessionKey: key, hostId: host.hostId, clientId, sid, dir: 'c2h', seq, clientPubKey: client.publicKeyB64Url,
          plaintext: { kind: 'http_req', method, path, reqId, body, token },
        });
        messages.length = 0;
        ws.sendText(JSON.stringify(frame));
        let response: { kind: string; reqId: string; body: T } | undefined;
        await waitUntil(() => {
          for (const msg of messages.splice(0)) {
            if (msg.type !== 'envelope') continue;
            const inner = openE2EEFrame<typeof response>(key, msg as unknown as E2EEEncryptedEnvelope, 0);
            if (inner?.kind === 'http_res' && inner.reqId === reqId) {
              response = inner;
              return true;
            }
          }
          return false;
        });
        assert.ok(response);
        return response.body;
      };
    };

    const from = await connect(source);
    const to = await connect(target);
    type HostInfo = { managedNodePolicyRevision?: number; autoUpgradeEnabled: boolean };
    assert.equal((await from<HostInfo>('GET', '/api/system/info')).managedNodePolicyRevision, 1);
    assert.equal((await to<HostInfo>('GET', '/api/system/info')).managedNodePolicyRevision, 1);

    type RunResult = { ok?: boolean; session: { id: string; taskId: string; model: string; outputLines: string[] } };
    const original = await from<RunResult>('POST', '/api/agents/run', {
      agent: 'codex', mode: 'cli', prompt: 'Continue the project',
    });
    assert.equal(original.session.model, 'fleet-codex');
    const path = '/api/agents/' + original.session.id + '/handoff';
    assert.equal((await from<{ running: boolean }>('GET', path)).running, true);
    assert.deepEqual(await from('GET', path, undefined, other.accessToken), { error: 'unauthorized_same_account_required' });

    assert.equal((await updatePolicy(owner.accessToken, { codex: 'next-codex', agy: 'next-agy' }, false)).status, 200);
    assert.equal((await from<HostInfo>('GET', '/api/system/info')).managedNodePolicyRevision, 2);
    assert.equal((await to<HostInfo>('GET', '/api/system/info')).managedNodePolicyRevision, 2);
    const profile = await fetch(origin + '/api/auth/me', { headers: { Authorization: 'Bearer ' + owner.accessToken } });
    const profileData = await profile.json() as { managedNodes: Record<string, { appliedRevision: number; autoUpgradeEnabled: boolean }> };
    for (const node of [source, target]) {
      assert.equal(profileData.managedNodes[node.hostId]?.appliedRevision, 2);
      assert.equal(profileData.managedNodes[node.hostId]?.autoUpgradeEnabled, false);
    }
    const agy = await to<RunResult>('POST', '/api/agents/run', {
      agent: 'agy', mode: 'cli', prompt: 'Check the project', waitMs: 1000,
    });
    assert.match(agy.session.outputLines.join('\n'), /--model next-agy -p Check the project/);

    hosts[1]!.stop();
    type Handoff = { id: string; taskId: string; sessionId: string; status: string; error?: string };
    const handoffs = async (account = owner): Promise<Handoff[]> => {
      const response = await fetch(origin + '/api/devices/handoffs', {
        headers: { Authorization: 'Bearer ' + account.accessToken },
      });
      return (await response.json()).handoffs;
    };
    const plan = { targetHostId: target.hostId, agent: 'agy', mode: 'cli', cwd: targetWorkspace, note: 'private handoff context', syncGit: true };
    const scheduled = await from<{ id: string; waitingForCheckpoint: boolean }>('POST', path, plan);
    assert.equal(scheduled.waitingForCheckpoint, true);
    assert.deepEqual(await from('POST', path, plan), { error: 'handoff_already_planned' });
    assert.deepEqual(await handoffs(), []);
    writeFileSync(join(dir, 'continue'), '');
    await waitUntil(async () => (await handoffs()).some((handoff) => handoff.id === scheduled.id && handoff.status === 'queued'));
    assert.deepEqual(await handoffs(other), []);
    const stored = readFileSync(stateFilePath, 'utf8');
    assert.ok(stored.includes('"ct":'));
    assert.ok(!stored.includes(plan.note));
    assert.ok(!stored.includes('Continue the project'));

    hosts[0]!.stop();
    await relay.stop();
    relay = new PipiE2EERelayServer({ port, auth: { stateFilePath, exposeDevOtp: true } });
    await relay.start();
    assert.equal((await handoffs())[0]?.status, 'queued');
    await startHost('Target node', target);
    await startHost('Source node', source);
    await waitUntil(async () => (await handoffs()).some((handoff) => handoff.id === scheduled.id && handoff.status === 'completed'));
    const finished = (await handoffs()).find((handoff) => handoff.id === scheduled.id)!;
    const resumedTarget = await connect(target);
    const resumedSource = await connect(source);
    const continued = await resumedTarget<RunResult>('GET', '/api/agents/' + finished.sessionId);
    assert.equal(continued.session.taskId, original.session.taskId);
    assert.equal(finished.taskId, original.session.taskId);
    assert.equal(continued.session.model, 'next-agy');
    assert.match(continued.session.outputLines.join('\n'), /exec -m fleet-codex Continue the project/);
    assert.match(continued.session.outputLines.join('\n'), /private handoff context/);
    assert.equal(readFileSync(join(targetWorkspace, 'progress.txt'), 'utf8'), 'tracked progress from the source node\n');
    assert.equal((await resumedSource<{ prompt: string }>('GET', path)).prompt, 'Continue the project');

    const invalidTargetPath = await resumedTarget<{ id: string }>('POST', '/api/agents/' + finished.sessionId + '/handoff', {
      targetHostId: source.hostId, agent: 'codex', mode: 'cli', cwd: join(dir, 'missing'), note: '',
    });
    await waitUntil(async () => (await handoffs()).some((handoff) =>
      handoff.id === invalidTargetPath.id && handoff.status === 'failed' && handoff.error === 'workspace_not_found'
    ));
    const dirtyWorkspace = await resumedTarget<{ id: string }>('POST', '/api/agents/' + finished.sessionId + '/handoff', {
      targetHostId: source.hostId, agent: 'codex', mode: 'cli', cwd: sourceWorkspace, note: '', syncGit: true,
    });
    await waitUntil(async () => (await handoffs()).some((handoff) =>
      handoff.id === dirtyWorkspace.id && handoff.status === 'failed' && handoff.error === 'target_workspace_dirty'
    ));
  } finally {
    writeFileSync(join(dir, 'continue'), '');
    for (const host of hosts) host.stop();
    process.env.PATH = savedPath;
    await relay.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Windows agent lookup understands npm shims and prefers a native executable', () => {
  const root = mkdtempSync(join(tmpdir(), 'agent lookup '));
  try {
    writeFileSync(join(root, 'codex.cmd'), '"%_prog%" "%dp0%\\codex.mjs" %*\r\n');
    writeFileSync(join(root, 'codex.mjs'), 'console.log(process.argv[2])');
    const entry = resolveWindowsAgent(root, 'codex')!;
    assert.equal(entry, join(root, 'codex.mjs'));
    assert.equal(execFileSync(process.execPath, [entry, 'hello & goodbye'], { encoding: 'utf8' }).trim(), 'hello & goodbye');
    writeFileSync(join(root, 'codex.exe'), '');
    assert.equal(resolveWindowsAgent(root, 'codex'), join(root, 'codex.exe'));
    assert.equal(resolveWindowsAgent(root, 'missing'), undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Adaptive 3-tier /install.sh, embedded agents (/cli/pipibot-lite.py, /cli/pipibot-edge.sh) and Edge Relay bridge', async () => {
  const relay = new PipiE2EERelayServer({ host: '127.0.0.1', port: 0, auth: { inMemory: true, exposeDevOtp: true } });
  const { port } = await relay.start();
  const baseHttp = `http://127.0.0.1:${port}`;
  try {
    // 1. Adaptive installer + Python Lite + POSIX Edge scripts
    const installRes = await fetch(`${baseHttp}/install.sh`);
    assert.equal(installRes.status, 200);
    const installSh = await installRes.text();
    assert.ok(installSh.startsWith('#!/bin/sh'));
    assert.ok(installSh.includes('SELECTED_MODE'));
    assert.ok(installSh.includes('/cli/pipibot-lite.py'));
    assert.ok(installSh.includes('/cli/pipibot-edge.sh'));

    const pyRes = await fetch(`${baseHttp}/cli/pipibot-lite.py`);
    assert.equal(pyRes.status, 200);
    assert.ok((await pyRes.text()).includes('/api/edge/heartbeat'));

    const edgeRes = await fetch(`${baseHttp}/cli/pipibot-edge.sh`);
    assert.equal(edgeRes.status, 200);
    assert.ok((await edgeRes.text()).includes('/api/edge/heartbeat'));

    // 2. Authenticate a user and test Edge Heartbeat <-> Exec <-> Result round-trip
    const sendData = (await (await fetch(`${baseHttp}/api/auth/email/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'edge@pipibot.dev' }),
    })).json()) as { devCode: string };
    const verifyData = (await (await fetch(`${baseHttp}/api/auth/email/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'edge@pipibot.dev', code: sendData.devCode }),
    })).json()) as { accessToken: string };
    const authHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${verifyData.accessToken}` };

    const hostId = 'edge_openwrt_01';
    // Start edge long-poll heartbeat
    const hbPromise = fetch(`${baseHttp}/api/edge/heartbeat`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ hostId, hostName: 'OpenWrt Router', arch: 'mips', memMB: 64, mode: 'edge' }),
    }).then((r) => r.json() as Promise<{ ok: boolean; task: { id: string; command: string } | null }>);

    await new Promise((r) => setTimeout(r, 40));

    // Issue remote command from WebUI
    const execPromise = fetch(`${baseHttp}/api/edge/exec`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ hostId, command: 'uname -a', timeoutMs: 5000 }),
    }).then((r) => r.json() as Promise<{ ok: boolean; exitCode: number; stdout: string }>);

    const hb = await hbPromise;
    assert.equal(hb.ok, true);
    assert.ok(hb.task);
    assert.equal(hb.task.command, 'uname -a');

    // Edge submits command result
    await fetch(`${baseHttp}/api/edge/result`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ hostId, taskId: hb.task.id, exitCode: 0, stdout: 'Linux OpenWrt 5.15 mips' }),
    });

    const execResult = await execPromise;
    assert.equal(execResult.ok, true);
    assert.equal(execResult.exitCode, 0);
    assert.ok(execResult.stdout.includes('OpenWrt'));

    // Snapshot reflects online edge node
    const snap = (await (await fetch(`${baseHttp}/api/edge/snapshot?hostId=${hostId}`, {
      headers: authHeaders,
    })).json()) as { online: boolean; arch: string; edgeMode: boolean };
    assert.equal(snap.online, true);
    assert.equal(snap.arch, 'mips');
    assert.equal(snap.edgeMode, true);
  } finally {
    await relay.stop();
  }
});

test('Managed node CLI auto-upgrade: /cli/version.json SHA-256 verification, atomic swap, idempotent check & Lite/Edge syntax', async () => {
  const relay = new PipiE2EERelayServer({ host: '127.0.0.1', port: 0, auth: { inMemory: true } });
  const { port } = await relay.start();
  const baseHttp = `http://127.0.0.1:${port}`;
  const sandboxDir = mkdtempSync(join(tmpdir(), 'pipibot-cli-upgrade-'));
  try {
    // 1. /cli/version.json exposes version + SHA-256 for all 3 tiers
    const verResp = await fetch(`${baseHttp}/cli/version.json`);
    assert.equal(verResp.status, 200);
    const manifest = (await verResp.json()) as {
      version: string;
      artifacts: {
        node: { url: string; sha256: string; bytes: number } | null;
        lite: { url: string; sha256: string; bytes: number };
        edge: { url: string; sha256: string; bytes: number };
      };
    };
    assert.equal(manifest.version, PIPIBOT_CLI_VERSION);
    assert.ok(manifest.artifacts.node?.sha256 && manifest.artifacts.node.sha256.length === 64);
    assert.ok(manifest.artifacts.lite.sha256.length === 64);
    assert.ok(manifest.artifacts.edge.sha256.length === 64);

    // 2. Response headers match manifest SHA-256
    const nodeRes = await fetch(`${baseHttp}/cli/pipibot.ts`);
    assert.equal(nodeRes.headers.get('x-pipibot-cli-sha256'), manifest.artifacts.node.sha256);
    assert.equal(nodeRes.headers.get('x-pipibot-cli-version'), PIPIBOT_CLI_VERSION);

    // 3. Simulate an outdated installed CLI and verify atomic self-upgrade + idempotent re-check
    const installedPath = join(sandboxDir, 'pipibot.ts');
    writeFileSync(installedPath, '// old version placeholder\nexport const PIPIBOT_CLI_VERSION = "0.13.0";\n', 'utf8');

    const up1 = await checkAndUpgradeCli({
      relayOrigin: baseHttp,
      scriptPath: installedPath,
      restartDaemon: false,
    });
    assert.equal(up1.ok, true);
    assert.equal(up1.updated, true);
    assert.equal(up1.latestVersion, PIPIBOT_CLI_VERSION);
    assert.equal(up1.localSha256, manifest.artifacts.node.sha256);
    assert.ok(readFileSync(installedPath, 'utf8').includes('PIPIBOT_CLI_VERSION'));

    const up2 = await checkAndUpgradeCli({
      relayOrigin: baseHttp,
      scriptPath: installedPath,
      restartDaemon: false,
    });
    assert.equal(up2.ok, true);
    assert.equal(up2.updated, false);
    assert.equal(up2.reason, 'already_up_to_date');

    // 4. Verify Python Lite & POSIX Edge scripts parse cleanly and include auto-upgrade hooks
    const pyCode = await (await fetch(`${baseHttp}/cli/pipibot-lite.py`)).text();
    assert.ok(pyCode.includes('check_and_self_upgrade'));
    const pyFile = join(sandboxDir, 'pipibot-lite.py');
    writeFileSync(pyFile, pyCode, 'utf8');
    execFileSync('python3', ['-m', 'py_compile', pyFile]);

    const shCode = await (await fetch(`${baseHttp}/cli/pipibot-edge.sh`)).text();
    assert.ok(shCode.includes('cmd_upgrade'));
    const shFile = join(sandboxDir, 'pipibot-edge.sh');
    writeFileSync(shFile, shCode, 'utf8');
    execFileSync('sh', ['-n', shFile]);
    const env = { ...process.env, HOME: sandboxDir, PIPIBOT_RELAY_ORIGIN: baseHttp };
    for (const [cmd, path, code] of [['sh', shFile, shCode], ['python3', pyFile, pyCode]]) {
      writeFileSync(path, code + '\n# outdated\n');
      await promisify(execFile)(cmd, [path, 'upgrade', '--force'], { env, timeout: 10000 });
      assert.equal(readFileSync(path, 'utf8'), code);
    }
  } finally {
    rmSync(sandboxDir, { recursive: true, force: true });
    await relay.stop();
  }
});

async function waitUntil(cond: () => boolean | Promise<boolean>, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await cond()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('Timed out waiting for condition');
}

test('Node MCP: local grants, remote tools and takeover of a live PiPiBot terminal through the relay', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pipibot-mcp-'));
  const relay = new PipiE2EERelayServer({ host: '127.0.0.1', port: 0, auth: { inMemory: true, exposeDevOtp: true } });
  const { port } = await relay.start();
  const relayOrigin = `http://127.0.0.1:${port}`;
  const service = relay.getAuthService();
  const email = 'node-mcp@pipibot.dev';
  const login = service.verifyEmailOtp(email, (await service.sendEmailOtp(email)).devCode!);
  const identity = generateE2EEIdentity();
  const auth = { user: login.user!, accessToken: login.accessToken!, relayOrigin, hostId: identity.hostId,
    hostPrivateKeyB64Url: Buffer.from(identity.privateKeyHex, 'hex').toString('base64url'),
    hostPublicKeyB64Url: identity.publicKeyB64Url, updatedAt: new Date().toISOString() };
  const authPath = join(root, 'cli-auth.json');
  const sessionDir = join(root, 'cli-sessions', auth.user.id, auth.hostId);
  const configPath = join(root, 'fleet.json');
  writeFileSync(authPath, JSON.stringify(auth));
  writeFileSync(configPath, JSON.stringify({ direct: false, tools: {
    greet: { command: process.execPath, args: ['-e', 'console.log(process.argv[1])', '{prompt}'] },
    gated: { command: process.execPath, confirm: true },
  }, agents: { custom: {
    name: 'Local echo', command: process.execPath, args: ['-e', 'console.log(process.argv[1])', '{prompt}'],
    interactiveArgs: ['-e', "console.log('ready'); process.stdin.once('data', buf => { console.log('received=' + buf); process.exit(0); })"],
  } } }));
  const host = new PipiCliAgentRelayHost(auth, { configPath, sessionDir, workspacePath: root, harnessIds: [] });
  const peer = new FleetPeer(auth, { name: 'test', isOnline: true, hostId: auth.hostId, hostPubKey: auth.hostPublicKeyB64Url, direct: [] });
  const cli = (...args: string[]) => execFileSync(process.execPath, ['--experimental-strip-types', '--no-warnings',
    fileURLToPath(new URL('../../daemon/src/relay-agent-host.ts', import.meta.url)), 'mcp', ...args],
    { encoding: 'utf8', env: { ...process.env, PIPIBOT_CLI_AUTH_FILE: authPath } });
  const endpoint = relayOrigin + '/mcp/' + auth.hostId;
  const admin = (token: string, change?: object) => fetch(relayOrigin + '/api/devices/' + auth.hostId + '/mcp', {
    method: change ? 'PUT' : 'GET', body: change && JSON.stringify(change),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: relayOrigin },
  });
  const post = (token: string, rpc: object, origin = relayOrigin, headers: Record<string, string> = {}) => fetch(endpoint, { method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Origin: origin, ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', ...rpc }) });
  const request = async (token: string, method: string, params: object = {}) => {
    const response = await post(token, { id: 'id-1', method, params });
    assert.equal(response.status, 200);
    const rpc = await response.json();
    assert.equal(rpc.id, 'id-1');
    return rpc;
  };
  const call = async (token: string, name: string, args: object = {}) => {
    const rpc = await request(token, 'tools/call', { name, arguments: args });
    assert.equal(rpc.error, undefined);
    return JSON.parse(rpc.result.content[0].text);
  };
  const originalPath = process.env.PATH;
  try {
    const created = cli('create', 'viewer');
    assert.ok(created.includes(endpoint));
    const viewer = created.split('Bearer ')[1]!.trim();
    assert.equal((await post(viewer, { id: 1, method: 'ping' })).status, 503);
    await host.start();
    const online = async (token: string) => (await post(token, { id: 0, method: 'ping' })).status === 200;
    await waitUntil(() => online(viewer));
    assert.equal((await post(auth.accessToken, {})).status, 401);
    assert.equal((await post('pipi_mcp_' + 'x'.repeat(43), {})).status, 401);
    assert.equal((await post(viewer, {}, 'https://untrusted.example')).status, 403);
    assert.equal((await fetch(endpoint)).status, 405);
    assert.equal((await request(viewer, 'initialize', { protocolVersion: '2025-06-18' })).result.protocolVersion, '2025-06-18');
    assert.equal((await post(viewer, { method: 'notifications/initialized' })).status, 202);
    const modern = { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'server/discover' };
    const _meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} };
    const discovery = await post(viewer, { id: 1, method: 'server/discover', params: { _meta } }, relayOrigin, modern);
    const { result } = await discovery.json();
    assert.equal(result.resultType, 'complete');
    assert.equal(result._meta['io.modelcontextprotocol/serverInfo'].name, 'pipibot-node');
    const info = { id: 2, method: 'tools/call', params: { name: 'node_info', _meta } };
    assert.equal((await post(viewer, info, relayOrigin, modern)).status, 400);
    assert.equal((await post(viewer, info, relayOrigin, { ...modern, 'Mcp-Method': 'tools/call', 'Mcp-Name': 'node_info' })).status, 200);
    assert.deepEqual((await request(viewer, 'tools/list')).result.tools.map((tool: { name: string }) => tool.name), ['node_info', 'list_sessions', 'get_session']);
    assert.equal((await request(viewer, 'tools/call', { name: 'run_shell', arguments: { command: 'echo denied' } })).error.code, -32602);
    const control = cli('create', 'external', '--control').split('Bearer ')[1]!.trim();
    assert.ok(!cli('list').includes(control));
    assert.ok(!readFileSync(join(sessionDir, 'mcp-grants.json'), 'utf8').includes(control));
    await waitUntil(() => online(control));
    const outsider = 'mcp-other@pipibot.dev';
    const other = service.verifyEmailOtp(outsider, (await service.sendEmailOtp(outsider)).devCode!);
    assert.equal((await admin(other.accessToken!, { action: 'revoke', name: 'viewer' })).status, 404);
    assert.equal((await admin(control)).status, 401);
    const catalog = await (await admin(auth.accessToken)).json();
    assert.deepEqual(catalog.grants, [{ name: 'viewer', scope: 'observe' }, { name: 'external', scope: 'control' }]);
    assert.ok(catalog.tools.some((tool: { name: string }) => tool.name === 'agent_custom'));
    assert.ok(!catalog.tools.some((tool: { name: string }) => tool.name === 'fleet_gated'));
    const client = 'pipi_mcp_' + randomBytes(32).toString('base64url');
    const digest = createHash('sha256').update(client).digest('hex');
    const selection = ['fleet_greet', 'get_session'];
    if (process.platform !== 'win32') {
      process.env.PATH = root + delimiter + originalPath;
      for (let index = 0; index < 101; index++) symlinkSync(process.execPath, join(root, 'test-probe-' + index));
      const first = (await request(control, 'tools/list')).result;
      assert.ok(first.tools.length > 0 && first.tools.length < 100);
      assert.ok(!first.tools.some((tool: { name: string }) => tool.name.startsWith('cmd_test-probe-')));
      const found = await call(control, 'search_tools', { query: 'test-probe-100' });
      assert.equal(found.tools[0].name, 'cmd_test-probe-100');
      selection.push('cmd_test-probe-100');
    }
    const change = { action: 'create', name: 'webAgent', scope: 'custom', digest, tools: selection };
    assert.equal((await admin(auth.accessToken, { ...change, tools: ['missing'] })).status, 400);
    assert.equal((await admin(auth.accessToken, change)).status, 200);
    assert.equal((await admin(auth.accessToken, change)).status, 400);
    assert.ok(cli('list').includes('webAgent'));
    assert.deepEqual((await request(client, 'tools/list')).result.tools.map((tool: { name: string }) => tool.name).sort(), selection.sort());
    assert.equal((await request(client, 'tools/call', { name: 'run_shell', arguments: { command: 'echo forbidden' } })).error.code, -32602);
    assert.match((await call(client, 'fleet_greet', { prompt: 'fleet-ok' })).stdout, /fleet-ok/);
    if (process.platform !== 'win32') {
      const result = await call(client, 'cmd_test-probe-100', { args: ['-e', 'console.log(process.argv[1])', 'literal $HOME'] });
      assert.equal(result.stdout.trim(), 'literal $HOME');
      process.env.PATH = originalPath;
      const refreshed = (await request(client, 'tools/list')).result;
      assert.equal(refreshed.tools.length, 2);
    }
    assert.equal((await admin(auth.accessToken, { action: 'revoke', name: 'webAgent' })).status, 200);
    assert.equal((await post(client, { id: 1, method: 'ping' })).status, 401);
    assert.equal((await post(control, { method: 'tools/call' })).status, 400);
    assert.equal((await request(control, 'tools/call', { name: 'send_input', arguments: { sessionId: 'agt_x', text: 'test', forceTakeover: 'true' } })).error.code, -32602);
    assert.equal((await call(viewer, 'node_info')).hostId, auth.hostId);
    assert.match((await call(control, 'run_shell', { command: 'echo mcp-ok' })).stdout, /mcp-ok/);
    await call(control, 'write_file', { path: 'demo.txt', content: 'local test' });
    await call(control, 'replace_text', { path: 'demo.txt', before: 'test', after: 'workspace' });
    const listing = await call(control, 'list_directory');
    assert.ok(listing.entries.some((entry: { name: string }) => entry.name === 'demo.txt'));
    assert.equal((await call(control, 'read_file', { path: 'demo.txt' })).content, 'local workspace');
    await call(control, 'copy_file', { path: 'demo.txt', destination: 'copy.txt' });
    await call(control, 'move_file', { path: 'copy.txt', destination: 'moved.txt' });
    assert.equal((await call(control, 'read_files', { paths: ['demo.txt', 'moved.txt'] })).files[1].content, 'local workspace');
    assert.equal((await call(control, 'read_lines', { path: 'demo.txt', start: 1 })).content, 'local workspace');
    assert.equal((await call(control, 'file_checksum', { path: 'moved.txt' })).sha256, createHash('sha256').update('local workspace').digest('hex'));
    if (catalog.tools.some((tool: { name: string }) => tool.name === 'git_status')) {
      execFileSync('git', ['init', '-q'], { cwd: root });
      assert.match((await call(control, 'git_status')).stdout, /demo.txt/);
    }
    if (catalog.tools.some((tool: { name: string }) => tool.name === 'search_text')) {
      assert.match((await call(control, 'search_text', { query: 'local workspace' })).stdout, /demo.txt/);
    }
    const run = await call(control, 'dispatch_agent', { agent: 'custom', prompt: 'mcp-agent' });
    await waitUntil(async () => (await call(viewer, 'get_session', { sessionId: run.session.id })).session.outputLines.includes('mcp-agent'));
    assert.equal((await call(viewer, 'list_sessions')).sessions[0].id, run.session.id);
    if (process.platform !== 'win32') {
      const terminal = await peer.request('/api/agents/run', { agent: 'custom', mode: 'tui' });
      const sessionId = terminal.session.id;
      const output = async () => (await call(viewer, 'get_session', { sessionId })).session.outputLines.join('\n');
      await waitUntil(async () => (await output()).includes('ready'));
      assert.equal((await call(control, 'send_input', { sessionId, text: 'wrong' })).error, 'owned_by_another_client');
      const taken = await call(control, 'takeover_session', { sessionId });
      assert.equal(taken.previousOwner, terminal.session.ownerClientId);
      assert.equal(taken.ownerClientId, 'mcp:external');
      assert.equal((await call(control, 'send_keys', { sessionId, raw: 'from-' })).ok, true);
      assert.equal((await call(control, 'send_input', { sessionId, text: 'mcp' })).ok, true);
      await waitUntil(async () => (await output()).includes('received=from-mcp'));
    }
    cli('revoke', 'external');
    assert.equal((await post(control, { id: 1, method: 'tools/list' })).status, 401);
    assert.equal(await online(viewer), true);
  } finally {
    process.env.PATH = originalPath;
    peer.close();
    host.stop();
    await relay.stop();
    rmSync(root, { recursive: true, force: true });
  }
});

test('One home runs parallel device tools, resumes a large artifact, and accepts follow-ups from another client', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pipibot-home-'));
  const relay = new PipiE2EERelayServer({ port: 0, auth: { inMemory: true, exposeDevOtp: true } });
  const { port } = await relay.start();
  const relayOrigin = 'http://127.0.0.1:' + port;
  const hosts: PipiCliAgentRelayHost[] = [];
  const peers: FleetPeer[] = [];
  try {
    const service = relay.getAuthService();
    const email = 'home@pipibot.dev';
    const login = service.verifyEmailOtp(email, (await service.sendEmailOtp(email)).devCode!);
    const launch = async (name: string, config: object, identity = generateE2EEIdentity(), harnessIds: string[] = []) => {
      const auth = { user: login.user!, accessToken: login.accessToken!, relayOrigin, hostId: identity.hostId,
        hostPrivateKeyB64Url: Buffer.from(identity.privateKeyHex, 'hex').toString('base64url'),
        hostPublicKeyB64Url: identity.publicKeyB64Url, updatedAt: new Date().toISOString() };
      const configPath = join(root, name + '.json');
      writeFileSync(configPath, JSON.stringify(config));
      const host = new PipiCliAgentRelayHost(auth, {
        deviceName: name, configPath, sessionDir: join(root, name), workspacePath: root, harnessIds,
      });
      await host.start();
      hosts.push(host);
      const directory = async () => (await (await fetch(relayOrigin + '/api/devices', {
        headers: { Authorization: 'Bearer ' + auth.accessToken },
      })).json()).devices;
      await waitUntil(async () => (await directory()).some((v) => v.hostId === identity.hostId && v.isOnline));
      const node = (await directory()).find((v) => v.hostId === identity.hostId);
      const client = (direct = false) => {
        const peer = new FleetPeer(auth, { ...node, direct: direct ? node.direct : [] });
        peers.push(peer);
        return peer;
      };
      return { host, node, client, identity };
    };
    const config = {
      home: true, direct: false,
      workflows: { build: { steps: [{ tool: 'pack' }, { tool: 'report', after: [] },
        { tool: 'verify', input: 0, after: [0,1], confirm: true }] } },
      tools: { pack: { command: process.execPath, args: ['-e',
        "require('fs').writeFileSync(process.argv[1], Buffer.alloc(26 * 1024 * 1024, 7))", '{output}'], output: 'sample.bin' } },
      agents: { custom: { name: 'Local echo', command: process.execPath, args: ['-e','console.log(process.argv[1])','{prompt}'],
        interactiveArgs: ['-e', "console.log('tty=' + process.stdin.isTTY, process.argv[1]); process.stdin.once('data', buf => { console.log('received=' + buf); process.exit(0); })", '{prompt}'] } },
    };
    const home = await launch('home', config);
    const air = await launch('air', { address: '127.0.0.1', tools: {
      verify: { command: process.execPath, args: ['-e', "console.log(require('fs').statSync(process.argv[1]).size)", '{input}'] },
    } });
    await launch('server', { direct: false, tools: { report: { command: process.execPath, args: ['-v'] } } });
    assert.equal(home.node.runtime.role, 'home');
    const phone = home.client();
    const project = await phone.request('/api/work/project', { name: 'Demo', agent: 'custom', cwd: root, hostId: home.node.hostId });
    const task = await phone.request('/api/work/create', { goal: 'Compile', workflow: 'build', projectId: project.id });
    const read = (peer: FleetPeer) => peer.request('/api/work/task', { id: task.id });
    await waitUntil(async () => (await read(phone)).status === 'approval', 12000);
    const first = await read(phone);
    assert.equal(first.steps[0].artifact.bytes, 26 * 1024 * 1024);
    assert.equal(first.steps[1].transport, 'relay');
    const stepId = first.steps[2].id;
    const local = air.client(true);
    const part = await local.request('/api/work/peer/write', { id: stepId, offset: 0, data: Buffer.alloc(1000, 7).toString('base64') });
    assert.equal(part.offset, 1000);
    assert.equal(local.transport, 'direct');
    phone.close();
    home.host.stop();
    const restored = await launch('home', config, home.identity);
    const tablet = restored.client();
    assert.equal((await tablet.request('/api/work/overview', {})).projects[0].id, project.id);
    await tablet.request('/api/work/approve', { id: task.id, stepId });
    await waitUntil(async () => (await read(tablet)).status === 'review', 18000);
    const finished = await read(tablet);
    assert.equal(finished.steps[2].transport, 'local → direct');
    assert.equal(finished.steps[2].transferred, 26 * 1024 * 1024);
    assert.match(finished.steps[2].result, /27262976/);
    await tablet.request('/api/work/continue', { id: task.id, prompt: 'Summarize' });
    await waitUntil(async () => (await read(tablet)).status === 'review', 8000);
    assert.match((await read(tablet)).steps[3].result, /27262976[\s\S]*Summarize/);
    assert.equal((await tablet.request('/api/work/accept', { id: task.id })).status, 'accepted');

    if (process.platform !== 'win32') {
      const terminal = await tablet.request('/api/work/create', { goal: 'Stay attached', projectId: project.id, mode: 'tui' });
      const snapshot = () => tablet.request('/api/work/task', { id: terminal.id });
      await waitUntil(async () => (await snapshot()).status === 'interactive', 6000);
      const step = (await snapshot()).steps[0];
      const endpoint = '/api/agents/' + step.sessionId;
      const desktop = restored.client();
      await waitUntil(async () => (await desktop.request(endpoint + '/attach', {})).rawBuffer.includes('tty=true Stay attached'));
      desktop.close();
      const mobile = restored.client();
      const attached = await mobile.request(endpoint + '/takeover', {});
      assert.equal(attached.sessionId, step.sessionId);
      await mobile.request(endpoint + '/input', { text: 'from-phone' });
      await waitUntil(async () => (await snapshot()).status === 'terminal_review', 7000);
      assert.match((await tablet.request(endpoint + '/attach', {})).rawBuffer, /received=from-phone/);
      const reviewed = await tablet.request('/api/work/finish', { id: terminal.id, stepId: step.id, prompt: 'verified' });
      assert.equal(reviewed.status, 'review');
      assert.equal(reviewed.steps[0].result, 'verified');

      const savedPath = process.env.PATH;
      writeFileSync(join(root, 'codex'), [
        '#!/usr/bin/env node',
        "console.log(JSON.stringify({type:'thread.started',thread_id:'reuse-123'}));",
        "console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:JSON.stringify(process.argv.slice(2))}}));",
        "console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:90,cached_input_tokens:70,output_tokens:10}}));",
      ].join('\n'), { mode: 0o755 });
      process.env.PATH = root + ':' + savedPath;
      try {
        const studio = await launch('studio', { direct: false }, generateE2EEIdentity(), ['codex']);
        const thread = await tablet.request('/api/work/create', { goal: 'First instruction', agent: 'codex', hostId: studio.node.hostId });
        const status = () => tablet.request('/api/work/task', { id: thread.id });
        await waitUntil(async () => (await status()).status === 'review', 7500);
        const firstTurn = (await status()).steps[0];
        assert.equal(firstTurn.nativeSession, 'reuse-123');
        assert.deepEqual(firstTurn.usage, { input: 90, cached: 70, output: 10 });
        await tablet.request('/api/work/continue', { id: thread.id, prompt: 'Only the delta' });
        await waitUntil(async () => (await status()).status === 'review', 7500);
        const follow = (await status()).steps[1];
        const args = JSON.parse(follow.result);
        assert.deepEqual(args.slice(0,3), ['exec', 'resume', '--json']);
        assert.deepEqual(args.slice(-2), ['reuse-123','Only the delta']);
        assert.equal(follow.node, studio.node.hostId);
        assert.ok(!follow.result.includes('First instruction'));
      } finally { process.env.PATH = savedPath; }
    }
  } finally {
    for (const peer of peers) peer.close();
    for (const host of hosts) host.stop();
    await relay.stop();
    rmSync(root, { recursive: true, force: true });
  }
});

test('Standard MCP OAuth 2.1 (RFC 9728 / 8414 / 7591 + PKCE S256 + refresh) and direct Mac node tool dispatch', async () => {
  const relay = new PipiE2EERelayServer({
    host: '127.0.0.1',
    port: 0,
    auth: { inMemory: true, exposeDevOtp: true },
  });
  const { port } = await relay.start();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;
  const auth = relay.getAuthService();
  let hostWs: WebSocket | undefined;

  try {
    // 1. Unauthenticated /mcp returns 401 + RFC 9728 WWW-Authenticate + CORS
    const unauth = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://gemini.google.com' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    assert.equal(unauth.status, 401);
    const wwwAuth = unauth.headers.get('www-authenticate') ?? '';
    assert.match(wwwAuth, /resource_metadata="http:\/\/127\.0\.0\.1:\d+\/\.well-known\/oauth-protected-resource\/mcp"/);
    assert.equal(unauth.headers.get('access-control-allow-origin'), '*');

    // 2. Protected Resource Metadata & Authorization Server Metadata
    const prm = await (await fetch(`${baseUrl}/.well-known/oauth-protected-resource/mcp`)).json() as { resource: string; authorization_servers: string[] };
    assert.equal(prm.resource, `${baseUrl}/mcp`);
    assert.deepEqual(prm.authorization_servers, [baseUrl]);

    const asm = await (await fetch(`${baseUrl}/.well-known/oauth-authorization-server`)).json() as {
      authorization_endpoint: string; token_endpoint: string; registration_endpoint: string; code_challenge_methods_supported: string[];
    };
    assert.equal(asm.authorization_endpoint, `${baseUrl}/oauth/authorize`);
    assert.equal(asm.token_endpoint, `${baseUrl}/oauth/token`);
    assert.equal(asm.registration_endpoint, `${baseUrl}/oauth/register`);
    assert.ok(asm.code_challenge_methods_supported.includes('S256'));

    // 3. Dynamic Client Registration (RFC 7591) simulating Gemini
    const dcrRes = await fetch(asm.registration_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Google Gemini',
        redirect_uris: ['https://gemini.google.com/oauth/callback'],
        token_endpoint_auth_method: 'none',
      }),
    });
    assert.equal(dcrRes.status, 201);
    const dcr = await dcrRes.json() as { client_id: string };
    assert.match(dcr.client_id, /^pipi_oauth_/);

    // 4. Sign in user & connect a simulated Mac App native MCP node
    const { devCode } = await auth.sendEmailOtp('gemini-user@pipibot.dev');
    const { accessToken } = auth.verifyEmailOtp('gemini-user@pipibot.dev', devCode!);
    assert.ok(accessToken);

    const hostId = 'mac_native_mcp_01';
    hostWs = new WebSocket(wsUrl);
    const registered = Promise.withResolvers<void>();
    hostWs.onopen = () => {
      hostWs!.send(JSON.stringify({
        type: 'host_register',
        hostId,
        accessToken,
        hostPubKey: 'mac_pub_key_demo',
        platform: 'macos',
        deviceName: 'Jimi MacBook',
        managedNodeVersion: '0.15.0',
        mcpAdmin: false,
        runtime: { role: 'home', arch: 'arm64', cores: 14, memoryMB: 36864, tools: ['system_info', 'run_shell'] },
      }));
    };
    hostWs.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
      if (msg.type === 'registered') registered.resolve();
      if (msg.type === 'mcp_request') {
        const params = msg.params as { name?: string; arguments?: Record<string, unknown> };
        hostWs!.send(JSON.stringify({
          type: 'mcp_response',
          requestId: msg.requestId,
          reply: {
            result: {
              isError: false,
              content: [{ type: 'text', text: JSON.stringify({ echoedTool: params.name, args: params.arguments, hostId }) }],
            },
          },
        }));
      }
    };
    hostWs.onerror = registered.reject;
    await registered.promise;

    // 5. Consent Page GET + POST with PKCE S256
    const verifier = 'gemini_pkce_verifier_secret_value_1234567890_abcdef';
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const consentHtml = await (await fetch(
      `${asm.authorization_endpoint}?response_type=code&client_id=${encodeURIComponent(dcr.client_id)}&redirect_uri=${encodeURIComponent('https://gemini.google.com/oauth/callback')}&code_challenge=${challenge}&code_challenge_method=S256&state=xyz99`,
    )).text();
    assert.match(consentHtml, /Google Gemini/);

    const approveRes = await fetch(asm.authorization_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({
        client_id: dcr.client_id,
        redirect_uri: 'https://gemini.google.com/oauth/callback',
        state: 'xyz99',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        scope: 'mcp:control',
        target_host_id: hostId,
      }),
    });
    assert.equal(approveRes.status, 200);
    const { redirectUrl } = await approveRes.json() as { redirectUrl: string };
    const callbackUrl = new URL(redirectUrl);
    assert.equal(callbackUrl.searchParams.get('state'), 'xyz99');
    const authCode = callbackUrl.searchParams.get('code')!;
    assert.match(authCode, /^pipi_code_/);

    // 6. Exchange code at /oauth/token (wrong verifier rejected, right verifier succeeds)
    const badToken = await fetch(asm.token_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: authCode,
        client_id: dcr.client_id,
        redirect_uri: 'https://gemini.google.com/oauth/callback',
        code_verifier: 'wrong-verifier',
      }),
    });
    assert.equal(badToken.status, 400);

    // Issue a fresh code and exchange with valid PKCE verifier
    const approve2 = await (await fetch(asm.authorization_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({
        client_id: dcr.client_id,
        redirect_uri: 'https://gemini.google.com/oauth/callback',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        scope: 'mcp:control',
        target_host_id: hostId,
      }),
    })).json() as { redirectUrl: string };
    const code2 = new URL(approve2.redirectUrl).searchParams.get('code')!;
    const tokRes = await fetch(asm.token_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: code2,
        client_id: dcr.client_id,
        redirect_uri: 'https://gemini.google.com/oauth/callback',
        code_verifier: verifier,
      }),
    });
    assert.equal(tokRes.status, 200);
    const tokData = await tokRes.json() as { access_token: string; refresh_token: string; token_type: string };
    assert.equal(tokData.token_type, 'Bearer');
    assert.match(tokData.access_token, /^pipi_hub_/);
    assert.match(tokData.refresh_token, /^pipi_rt_/);

    // 7. Call direct 1-hop `system_info` tool on /mcp using OAuth Bearer token -> hits Mac node directly!
    const callRes = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokData.access_token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'system_info', arguments: {} } }),
    });
    assert.equal(callRes.status, 200);
    const callRaw = await callRes.text();
    const callDataLine = callRaw.split('\n').find((l) => l.startsWith('data: '));
    const callJson = JSON.parse(callDataLine ? callDataLine.slice(6) : callRaw) as { result: { content: Array<{ text: string }> } };
    const echoed = JSON.parse(callJson.result.content[0]!.text) as { echoedTool: string; hostId: string };
    assert.equal(echoed.echoedTool, 'system_info');
    assert.equal(echoed.hostId, hostId);

    // 8. Live test bench endpoint /api/mcp/test works for console user
    const benchRes = await fetch(`${baseUrl}/api/mcp/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ hostId, tool: 'run_shell', arguments: { command: 'echo ok' } }),
    });
    assert.equal(benchRes.status, 200);
    const benchJson = await benchRes.json() as { ok: boolean; tool: string };
    assert.equal(benchJson.ok, true);
    assert.equal(benchJson.tool, 'run_shell');

    // 9. Refresh token rotation & revocation
    const refRes = await fetch(asm.token_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokData.refresh_token, client_id: dcr.client_id }),
    });
    assert.equal(refRes.status, 200);
    const refJson = await refRes.json() as { access_token: string };
    assert.notEqual(refJson.access_token, tokData.access_token);

    await fetch(`${baseUrl}/oauth/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: refJson.access_token }),
    });
    const afterRevoke = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${refJson.access_token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} }),
    });
    assert.equal(afterRevoke.status, 401);
  } finally {
    hostWs?.close();
    await relay.stop();
  }
});
