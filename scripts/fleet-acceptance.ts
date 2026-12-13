import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import { PipiCliAgentRelayHost } from '../packages/daemon/src/relay-agent-host.ts';
import { generateE2EEIdentity } from '../packages/relay/src/e2e.ts';
import { PipiE2EERelayServer } from '../packages/relay/src/server.ts';

const real = process.argv.includes('--real');
const root = mkdtempSync(join(tmpdir(), 'pipibot-fleet-acceptance-'));
const sourcePath = join(root, 'source-workspace');
const targetPath = join(root, 'target-workspace');
const email = 'fleet-acceptance@pipibot.test';
const authOptions = {
  stateFilePath: join(root, 'relay-state.json'),
  exposeDevOtp: true,
  resendApiKey: '',
  githubClientId: '',
  googleClientId: '',
  appleClientId: '',
};

process.env.PIPIBOT_AUTO_UPGRADE = '0';
execFileSync('git', ['init', '-q', sourcePath]);
writeFileSync(join(sourcePath, 'progress.txt'), 'Initial project state.\n');
execFileSync('git', ['-C', sourcePath, 'add', 'progress.txt']);
execFileSync('git', ['-C', sourcePath, '-c', 'user.name=PiPiBot', '-c', 'user.email=' + email, 'commit', '-qm', 'Acceptance workspace']);
execFileSync('git', ['clone', '-q', sourcePath, targetPath]);

if (!real) {
  writeFileSync(join(root, 'codex'), [
    '#!/bin/sh',
    'printf "Codex fixture started in %s\\n" "$PWD"',
    'sleep 12',
    'printf "Tracked change produced on the source node.\\n" > progress.txt',
    'printf "Codex fixture checkpoint ready.\\n"',
  ].join('\n'), { mode: 0o755 });
  writeFileSync(join(root, 'agy'), [
    '#!/bin/sh',
    'printf "Antigravity fixture resumed in %s\\n" "$PWD"',
    'printf "Workspace checkpoint: "',
    'cat progress.txt',
    'printf "Received task context:\\n%s\\n" "$*"',
  ].join('\n'), { mode: 0o755 });
  process.env.PATH = root + ':' + (process.env.PATH ?? '/usr/bin:/bin');
}

let relay = new PipiE2EERelayServer({ port: 0, auth: authOptions });
const { port } = await relay.start();
const origin = 'http://127.0.0.1:' + port;
const service = relay.getAuthService();
const { devCode } = await service.sendEmailOtp(email);
const account = service.verifyEmailOtp(email, devCode ?? '');
if (!account.user || !account.accessToken) throw new Error('无法初始化本地验收账号');

const sourceIdentity = generateE2EEIdentity();
const targetIdentity = generateE2EEIdentity();
const homeConfig = join(root, 'home.json');
const workerConfig = join(root, 'worker.json');
writeFileSync(homeConfig, JSON.stringify({
  home: true, address: '127.0.0.1', workflows: { '跨机验证': { steps: [
    { tool: 'pack' }, { tool: 'verify', label: '检查文件大小', input: 0, confirm: true },
  ] } },
  tools: { pack: { label: '准备文件', command: 'cp', args: ['progress.txt', '{output}'], output: 'report.txt' } },
}));
writeFileSync(workerConfig, JSON.stringify({
  address: '127.0.0.1', tools: { verify: { command: 'wc', args: ['-c', '{input}'] } },
}));
const makeHost = (identity: typeof sourceIdentity, deviceName: string, workspacePath: string) =>
  new PipiCliAgentRelayHost({
    user: account.user!,
    accessToken: account.accessToken!,
    relayOrigin: origin,
    hostId: identity.hostId,
    hostPrivateKeyB64Url: Buffer.from(identity.privateKeyHex, 'hex').toString('base64url'),
    hostPublicKeyB64Url: identity.publicKeyB64Url,
    updatedAt: new Date().toISOString(),
  }, { deviceName, workspacePath, configPath: identity === sourceIdentity ? homeConfig : workerConfig, sessionDir: join(root, identity.hostId), harnessIds: ['codex', 'agy'] });

const source = makeHost(sourceIdentity, '验收节点 A', sourcePath);
let target: PipiCliAgentRelayHost | undefined = makeHost(targetIdentity, '验收节点 B', targetPath);
await source.start();
await target.start();

console.log('验收入口 ' + origin + '/login');
console.log('登录邮箱 ' + email + '，网页会显示测试验证码。');
console.log(real ? '当前使用已安装的真实 Codex / Antigravity。' : '当前使用本地测试 Harness，不调用模型服务。');
console.log('终端命令 offline 让 B 离线，online 恢复 B，restart 重启中继，quit 退出。');
if (!process.argv.includes('--no-open')) execFileSync('/usr/bin/open', [origin + '/login']);

const input = createInterface({ input: process.stdin, output: process.stdout });
let quitting = false;
async function shutdown() {
  if (quitting) return;
  quitting = true;
  input.close();
  source.stop();
  target?.stop();
  await relay.stop();
  rmSync(root, { recursive: true, force: true });
}
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

for await (const command of input) {
  if (command.trim() === 'quit') break;
  if (command.trim() === 'offline' && target) {
    target.stop();
    target = undefined;
    console.log('验收节点 B 已停止。');
  } else if (command.trim() === 'online' && !target) {
    target = makeHost(targetIdentity, '验收节点 B', targetPath);
    await target.start();
  } else if (command.trim() === 'restart') {
    await relay.stop();
    relay = new PipiE2EERelayServer({ port, auth: authOptions });
    await relay.start();
    console.log('中继已重启，节点将自动重连。');
  }
}
await shutdown();
