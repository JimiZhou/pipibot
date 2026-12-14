/**
 * @pipibot/relay - oauth-consent-page.ts
 * Standard OAuth 2.1 + PKCE Authorization Consent Page for MCP clients
 * (Gemini, ChatGPT, Claude Connectors, Cursor).
 * Styled in the same Favonis monochrome hairline craft as login-page.ts.
 */

export interface OAuthConsentPageProps {
  clientId: string;
  clientName: string;
  redirectUri: string;
  state: string;
  scope: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  resource: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderOAuthConsentHTML(props: OAuthConsentPageProps): string {
  const safeJson = JSON.stringify(props).replace(/</g, '\\u003c');
  const displayName = escapeHtml(props.clientName || '外部 AI 客户端');
  const redirectHost = (() => {
    try {
      return new URL(props.redirectUri).host;
    } catch {
      return props.redirectUri;
    }
  })();

  return `<!DOCTYPE html>
<html lang="zh-CN" data-theme="light">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>授权 ${displayName} 连接 — PiPiBot MCP</title>
<link rel="icon" type="image/png" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&family=Noto+Sans+SC:wght@400;500;600;700&display=swap" rel="stylesheet">
<script>
(function(){
  try {
    var saved = localStorage.getItem('pipibot_theme');
    var theme = saved === 'dark' || saved === 'light' ? saved : (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light');
    document.documentElement.dataset.theme = theme;
  } catch (e) {}
})();
</script>
<style>
:root {
  --bg: #FCFCFC;
  --surface: #FFFFFF;
  --surface-sub: #F6F6F6;
  --surface-hover: #F2F2F2;
  --border: #E8E8E8;
  --border-strong: #D6D6D6;
  --fg: #141414;
  --fg-sub: #5A5A5A;
  --fg-muted: #8A8A8A;
  --btn-bg: #141414;
  --btn-fg: #FFFFFF;
  --green: #16A34A;
  --green-soft: rgba(22, 163, 74, 0.10);
  --red: #DC2626;
  --shadow: 0 1px 2px rgba(0,0,0,0.03), 0 18px 44px rgba(0,0,0,0.06);
  --font: 'Inter', 'Noto Sans SC', -apple-system, BlinkMacSystemFont, sans-serif;
  --mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace;
}
[data-theme="dark"] {
  --bg: #181818;
  --surface: #222222;
  --surface-sub: #2A2A2A;
  --surface-hover: #303030;
  --border: rgba(255,255,255,0.09);
  --border-strong: rgba(255,255,255,0.16);
  --fg: #F2F2F2;
  --fg-sub: #A3A3A3;
  --fg-muted: #737373;
  --btn-bg: #F2F2F2;
  --btn-fg: #141414;
  --green: #34D399;
  --green-soft: rgba(52, 211, 153, 0.13);
  --red: #F87171;
  --shadow: 0 1px 0 rgba(255,255,255,0.05) inset, 0 24px 64px rgba(0,0,0,0.5);
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  min-height: 100vh;
  background:
    radial-gradient(circle at 50% 0%, rgba(120,120,120,0.06), transparent 55%),
    var(--bg);
  color: var(--fg);
  font-family: var(--font);
  font-size: 14px;
  line-height: 1.5;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 28px 18px;
  -webkit-font-smoothing: antialiased;
}
.card {
  width: 100%;
  max-width: 460px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 22px;
  padding: 28px 26px;
  box-shadow: var(--shadow);
}
.brand-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  margin-bottom: 18px;
}
.app-badge {
  width: 46px;
  height: 46px;
  border-radius: 13px;
  border: 1px solid var(--border);
  background: var(--surface-sub);
  display: grid;
  place-items: center;
  font-weight: 700;
  font-size: 16px;
  color: var(--fg);
  overflow: hidden;
}
.app-badge img { width: 100%; height: 100%; object-fit: cover; }
.link-dots { color: var(--fg-muted); font-size: 14px; letter-spacing: 2px; }
h1 {
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.02em;
  text-align: center;
}
.host-pill {
  margin: 8px auto 20px;
  display: table;
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--surface-sub);
  border: 1px solid var(--border);
  font-family: var(--mono);
  font-size: 11.5px;
  color: var(--fg-sub);
}
.field { margin-bottom: 14px; }
.field label {
  display: block;
  font-size: 12px;
  font-weight: 500;
  color: var(--fg-sub);
  margin-bottom: 6px;
}
.input, select {
  width: 100%;
  height: 40px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-sub);
  color: var(--fg);
  font-family: inherit;
  font-size: 13.5px;
  outline: none;
}
.input:focus, select:focus { border-color: var(--fg); }
.perm-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--surface-sub);
  border: 1px solid var(--border);
  margin-bottom: 18px;
}
.perm-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--fg-sub);
}
.dot { width: 6px; height: 6px; border-radius: 50%; background: var(--green); flex: 0 0 auto; }
.user-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-radius: 11px;
  border: 1px solid var(--border);
  background: var(--surface-sub);
  margin-bottom: 16px;
  font-size: 12.5px;
}
.user-strip strong { font-weight: 600; color: var(--fg); }
.link-btn {
  border: none;
  background: transparent;
  color: var(--fg-sub);
  font-size: 12px;
  cursor: pointer;
  text-decoration: underline;
}
.actions {
  display: grid;
  grid-template-columns: 1fr 1.4fr;
  gap: 10px;
  margin-top: 8px;
}
.btn {
  height: 42px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--fg);
  font-family: inherit;
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;
  transition: transform 0.1s ease, opacity 0.14s ease;
}
.btn:active { transform: scale(0.985); }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-primary { background: var(--btn-bg); color: var(--btn-fg); border-color: transparent; }
.row { display: flex; gap: 8px; }
.row .input { flex: 1; }
.row .btn { padding: 0 16px; border-radius: 10px; height: 40px; flex: 0 0 auto; }
.status { margin-top: 12px; font-size: 12.5px; color: var(--fg-sub); text-align: center; min-height: 18px; }
.status.err { color: var(--red); }
.foot { margin-top: 16px; font-size: 11.5px; color: var(--fg-muted); text-align: center; }
[hidden] { display: none !important; }
</style>
</head>
<body>
<div class="card">
  <div class="brand-row">
    <div class="app-badge"><img src="/apple-touch-icon.png" alt="PiPiBot"></div>
    <span class="link-dots">···</span>
    <div class="app-badge">${escapeHtml((props.clientName || 'AI').slice(0, 2).toUpperCase())}</div>
  </div>
  <h1>授权 ${displayName} 访问设备</h1>
  <div class="host-pill">${escapeHtml(redirectHost)}</div>

  <div id="authBlock" hidden>
    <div class="field">
      <label for="emailInput">先登录你的 PiPiBot 账号</label>
      <div class="row">
        <input id="emailInput" class="input" type="email" placeholder="输入邮箱地址" autocomplete="email">
        <button id="sendOtpBtn" class="btn" type="button">获取验证码</button>
      </div>
    </div>
    <div id="otpRow" class="field" hidden>
      <div class="row">
        <input id="otpInput" class="input" type="text" inputmode="numeric" maxlength="6" placeholder="6 位验证码">
        <button id="verifyOtpBtn" class="btn btn-primary" type="button">登录</button>
      </div>
    </div>
  </div>

  <div id="consentBlock" hidden>
    <div class="user-strip">
      <span>当前账号：<strong id="userLabel">-</strong></span>
      <button id="switchUserBtn" class="link-btn" type="button">切换账号</button>
    </div>

    <div class="field">
      <label for="deviceSelect">允许访问的设备范围</label>
      <select id="deviceSelect"></select>
    </div>

    <div class="field">
      <label for="scopeSelect">权限级别</label>
      <select id="scopeSelect">
        <option value="mcp:control">完整控制（文件读写、Shell、剪贴板、打开应用）</option>
        <option value="mcp:read">只读查看（设备列表、系统信息、读取文件与目录）</option>
      </select>
    </div>

    <div class="perm-list">
      <div class="perm-item"><span class="dot"></span>采用标准 OAuth 2.1 + PKCE（S256）安全授权</div>
      <div class="perm-item"><span class="dot"></span>授权后可在 PiPiBot 控制台随时一键撤销</div>
    </div>

    <div class="actions">
      <button id="denyBtn" class="btn" type="button">拒绝</button>
      <button id="approveBtn" class="btn btn-primary" type="button">授权连接</button>
    </div>
  </div>

  <div id="statusMsg" class="status">正在验证登录状态…</div>
</div>
<div class="foot">PiPiBot OAuth 2.1 · 仅向你信任的 AI 客户端授予本机操作权限</div>

<script>
const PARAMS = ${safeJson};
const $ = (id) => document.getElementById(id);
let accessToken = localStorage.getItem('pipibot_access_token') || '';

function setStatus(msg, isErr) {
  $('statusMsg').textContent = msg || '';
  $('statusMsg').className = isErr ? 'status err' : 'status';
}

async function api(path, opts = {}) {
  const headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
  if (accessToken) headers.Authorization = 'Bearer ' + accessToken;
  const r = await fetch(path, Object.assign({}, opts, { headers }));
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

function populateDevices(devices) {
  const sel = $('deviceSelect');
  sel.innerHTML = '';
  const allOpt = document.createElement('option');
  allOpt.value = '';
  const onlineCount = devices.filter(d => d.isOnline).length;
  allOpt.textContent = '全部设备（' + onlineCount + '/' + devices.length + ' 在线，自动路由）';
  sel.appendChild(allOpt);
  devices.forEach(d => {
    const opt = document.createElement('option');
    opt.value = d.hostId;
    opt.textContent = d.name + (d.isOnline ? ' · 在线' : ' · 离线') + ' (' + d.platform.toUpperCase() + ')';
    sel.appendChild(opt);
  });
}

async function boot() {
  const r = await api('/api/auth/me');
  if (!r.ok || !r.data.user) {
    $('authBlock').hidden = false;
    $('consentBlock').hidden = true;
    setStatus('');
    return;
  }
  if (r.data.accessToken) {
    accessToken = r.data.accessToken;
    localStorage.setItem('pipibot_access_token', accessToken);
  }
  $('authBlock').hidden = true;
  $('consentBlock').hidden = false;
  $('userLabel').textContent = r.data.user.email || r.data.user.displayName;
  populateDevices(r.data.devices || []);
  if ((PARAMS.scope || '').includes('mcp:read') && !(PARAMS.scope || '').includes('mcp:control')) {
    $('scopeSelect').value = 'mcp:read';
  }
  setStatus('');
}

$('sendOtpBtn').onclick = async () => {
  const email = $('emailInput').value.trim();
  if (!email) return setStatus('请输入邮箱地址', true);
  setStatus('正在发送验证码…');
  const r = await api('/api/auth/email/send-otp', { method: 'POST', body: JSON.stringify({ email }) });
  if (!r.ok) return setStatus(r.data.error || '发送失败', true);
  $('otpRow').hidden = false;
  setStatus(r.data.devCode ? '验证码：' + r.data.devCode : '验证码已发送至邮箱');
  $('otpInput').focus();
};

$('verifyOtpBtn').onclick = async () => {
  const email = $('emailInput').value.trim();
  const code = $('otpInput').value.trim();
  const r = await api('/api/auth/email/verify-otp', { method: 'POST', body: JSON.stringify({ email, code }) });
  if (!r.ok || !r.data.accessToken) return setStatus(r.data.error || '验证码错误', true);
  accessToken = r.data.accessToken;
  localStorage.setItem('pipibot_access_token', accessToken);
  await boot();
};

$('switchUserBtn').onclick = () => {
  accessToken = '';
  localStorage.removeItem('pipibot_access_token');
  $('consentBlock').hidden = true;
  $('authBlock').hidden = false;
  setStatus('');
};

$('denyBtn').onclick = () => {
  const u = new URL(PARAMS.redirectUri);
  u.searchParams.set('error', 'access_denied');
  if (PARAMS.state) u.searchParams.set('state', PARAMS.state);
  location.replace(u.toString());
};

$('approveBtn').onclick = async () => {
  $('approveBtn').disabled = true;
  setStatus('正在签发授权…');
  const r = await api('/oauth/authorize', {
    method: 'POST',
    body: JSON.stringify({
      client_id: PARAMS.clientId,
      redirect_uri: PARAMS.redirectUri,
      state: PARAMS.state,
      code_challenge: PARAMS.codeChallenge,
      code_challenge_method: PARAMS.codeChallengeMethod,
      resource: PARAMS.resource,
      scope: $('scopeSelect').value,
      target_host_id: $('deviceSelect').value || undefined,
    }),
  });
  if (!r.ok || !r.data.redirectUrl) {
    $('approveBtn').disabled = false;
    return setStatus(r.data.error_description || r.data.error || '授权失败', true);
  }
  location.replace(r.data.redirectUrl);
};

boot();
</script>
</body>
</html>`;
}
