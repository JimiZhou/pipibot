/**
 * @pipibot/relay - login-page.ts
 * Favonis-grade Device & MCP Control Center (`https://pipibot.jimizhou.com/devices` & `/login`).
 * Three focused surfaces:
 * 1. 我的设备 — live fleet status, hardware/workspace telemetry, MCP readiness, one-click connect & test.
 * 2. MCP 接入 — standard OAuth 2.1 (Gemini / ChatGPT / Claude) + revocable Bearer/Node keys.
 * 3. 在线调试 — live interactive MCP tool test bench to verify Mac / Linux nodes in real time.
 */

export function renderLoginAndDevicesHTML(): string {
  return `<!DOCTYPE html>
<html lang="zh-CN" data-theme="light">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>PiPiBot — 设备与 MCP 控制台</title>
<link rel="icon" type="image/png" href="/apple-touch-icon.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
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
  --bg: #FAFAFA;
  --dot: rgba(20, 20, 20, 0.055);
  --surface: #FFFFFF;
  --surface-sub: #F5F5F5;
  --surface-hover: #EFEFEF;
  --border: #E6E6E6;
  --border-strong: #D4D4D4;
  --fg: #141414;
  --fg-sub: #575757;
  --fg-muted: #8A8A8A;
  --btn-bg: #141414;
  --btn-fg: #FFFFFF;
  --btn-hover: #2A2A2A;
  --green: #16A34A;
  --green-soft: rgba(22, 163, 74, 0.10);
  --amber: #D97706;
  --amber-soft: rgba(217, 119, 6, 0.11);
  --blue: #2563EB;
  --blue-soft: rgba(37, 99, 235, 0.10);
  --red: #DC2626;
  --red-soft: rgba(220, 38, 38, 0.08);
  --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.03), 0 4px 12px rgba(0, 0, 0, 0.025);
  --shadow-md: 0 1px 2px rgba(0, 0, 0, 0.04), 0 16px 40px rgba(0, 0, 0, 0.065);
  --shadow-modal: 0 28px 72px rgba(0, 0, 0, 0.18);
  --font: 'Inter', 'Noto Sans SC', -apple-system, BlinkMacSystemFont, sans-serif;
  --mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
}

[data-theme="dark"] {
  --bg: #171717;
  --dot: rgba(255, 255, 255, 0.045);
  --surface: #202020;
  --surface-sub: #272727;
  --surface-hover: #2E2E2E;
  --border: rgba(255, 255, 255, 0.085);
  --border-strong: rgba(255, 255, 255, 0.15);
  --fg: #F2F2F2;
  --fg-sub: #A3A3A3;
  --fg-muted: #727272;
  --btn-bg: #F2F2F2;
  --btn-fg: #141414;
  --btn-hover: #DCDCDC;
  --green: #34D399;
  --green-soft: rgba(52, 211, 153, 0.13);
  --amber: #FBBF24;
  --amber-soft: rgba(251, 191, 36, 0.14);
  --blue: #60A5FA;
  --blue-soft: rgba(96, 165, 250, 0.14);
  --red: #F87171;
  --red-soft: rgba(248, 113, 113, 0.14);
  --shadow-sm: 0 1px 0 rgba(255, 255, 255, 0.04) inset, 0 4px 16px rgba(0, 0, 0, 0.25);
  --shadow-md: 0 1px 0 rgba(255, 255, 255, 0.05) inset, 0 22px 52px rgba(0, 0, 0, 0.45);
  --shadow-modal: 0 1px 0 rgba(255, 255, 255, 0.07) inset, 0 32px 84px rgba(0, 0, 0, 0.65);
}

* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { min-height: 100%; }
body {
  background-color: var(--bg);
  background-image:
    radial-gradient(circle at 50% -10%, rgba(128, 128, 128, 0.07), transparent 48%),
    radial-gradient(var(--dot) 1px, transparent 1px);
  background-size: 100% 100%, 24px 24px;
  color: var(--fg);
  font-family: var(--font);
  font-size: 14px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
  display: flex;
  flex-direction: column;
}
a { color: inherit; text-decoration: none; }
button, input, select, textarea { font-family: inherit; }
[hidden] { display: none !important; }

/* ─── Top Navigation ─────────────────────────────────────────────── */
.topbar {
  position: sticky;
  top: 0;
  z-index: 40;
  height: 60px;
  border-bottom: 1px solid var(--border);
  background: color-mix(in srgb, var(--bg) 82%, transparent);
  backdrop-filter: blur(18px) saturate(160%);
  -webkit-backdrop-filter: blur(18px) saturate(160%);
}
.topbar-inner {
  max-width: 1120px;
  height: 100%;
  margin: 0 auto;
  padding: 0 24px;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 16px;
}
.brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-weight: 650;
  font-size: 15px;
  letter-spacing: -0.02em;
  justify-self: start;
}
.brand img {
  width: 26px;
  height: 26px;
  border-radius: 7px;
  border: 1px solid var(--border);
}
.live-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  font-size: 11.5px;
  font-weight: 500;
  color: var(--fg-sub);
  font-variant-numeric: tabular-nums;
}
.pulse-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--green);
  box-shadow: 0 0 0 3px var(--green-soft);
}
.pulse-dot.off {
  background: var(--fg-muted);
  box-shadow: none;
}
.nav-tabs {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: var(--surface-sub);
  border: 1px solid var(--border);
}
.nav-tab {
  border: none;
  background: transparent;
  color: var(--fg-sub);
  height: 30px;
  padding: 0 14px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: background 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}
.nav-tab:hover { color: var(--fg); }
.nav-tab.active {
  background: var(--surface);
  color: var(--fg);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}
.nav-count {
  font-family: var(--mono);
  font-size: 11px;
  color: var(--fg-muted);
  font-variant-numeric: tabular-nums;
}
.nav-right {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-self: end;
}
.user-chip {
  font-size: 12.5px;
  color: var(--fg-sub);
  max-width: 190px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--surface);
  border: 1px solid var(--border);
}
.icon-btn {
  width: 34px;
  height: 34px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--fg-sub);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}
.icon-btn:hover { background: var(--surface-hover); color: var(--fg); border-color: var(--border-strong); }

/* ─── Buttons ─────────────────────────────────────────────────────── */
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 34px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--fg);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: transform 0.1s ease, background 0.14s ease, border-color 0.14s ease, opacity 0.14s ease;
}
.btn:hover { background: var(--surface-hover); border-color: var(--border-strong); }
.btn:active { transform: scale(0.985); }
.btn:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-primary { background: var(--btn-bg); color: var(--btn-fg); border-color: transparent; }
.btn-primary:hover { background: var(--btn-hover); border-color: transparent; }
.btn-ghost { border-color: transparent; background: transparent; color: var(--fg-sub); }
.btn-ghost:hover { background: var(--surface-sub); color: var(--fg); }
.btn-danger { color: var(--red); border-color: transparent; background: var(--red-soft); }
.btn-danger:hover { opacity: 0.85; border-color: transparent; }
.btn-sm { height: 30px; padding: 0 12px; font-size: 12.5px; }

/* ─── Main Container ─────────────────────────────────────────────── */
.main {
  flex: 1;
  width: 100%;
  max-width: 1120px;
  margin: 0 auto;
  padding: 36px 24px 64px;
}

/* ─── Login View ─────────────────────────────────────────────────── */
.auth-wrap {
  min-height: calc(100vh - 150px);
  display: flex;
  align-items: center;
  justify-content: center;
}
.auth-card {
  width: 100%;
  max-width: 420px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 22px;
  padding: 34px 30px;
  box-shadow: var(--shadow-md);
}
.auth-logo {
  width: 48px;
  height: 48px;
  border-radius: 13px;
  display: block;
  margin: 0 auto 18px;
  border: 1px solid var(--border);
}
.auth-title {
  text-align: center;
  font-size: 23px;
  font-weight: 650;
  letter-spacing: -0.025em;
  margin-bottom: 22px;
}
.oauth-stack { display: flex; flex-direction: column; gap: 10px; }
.oauth-btn {
  width: 100%;
  height: 42px;
  border-radius: 11px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--fg);
  font-size: 13.5px;
  font-weight: 500;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease;
}
.oauth-btn:hover { background: var(--surface-sub); border-color: var(--border-strong); }
.divider {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 18px 0;
  color: var(--fg-muted);
  font-size: 12px;
}
.divider::before, .divider::after { content: ''; flex: 1; height: 1px; background: var(--border); }
.input-row { display: flex; gap: 8px; }
.input, select, textarea {
  width: 100%;
  height: 40px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-sub);
  color: var(--fg);
  font-size: 13.5px;
  outline: none;
  transition: border-color 0.14s ease, background 0.14s ease;
}
textarea { height: auto; padding: 10px 12px; resize: vertical; font-family: var(--mono); font-size: 12.5px; }
.input:focus, select:focus, textarea:focus { border-color: var(--fg); background: var(--surface); }
.otp-group { margin-top: 10px; display: flex; gap: 8px; }
.auth-status { margin-top: 12px; font-size: 12.5px; color: var(--fg-sub); text-align: center; min-height: 18px; }
.auth-status.err { color: var(--red); }

/* ─── Section Header & Info Tip ──────────────────────────────────── */
.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 20px;
  flex-wrap: wrap;
}
.section-title-group { display: flex; align-items: center; gap: 8px; }
.section-title { font-size: 22px; font-weight: 650; letter-spacing: -0.025em; }
.section-actions { display: flex; align-items: center; gap: 8px; }
.info-wrap { position: relative; display: inline-flex; }
.info-btn {
  width: 21px;
  height: 21px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--fg-muted);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.info-btn:hover { color: var(--fg); border-color: var(--border-strong); }
.info-pop {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  z-index: 30;
  width: 310px;
  padding: 12px 14px;
  border-radius: 13px;
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-md);
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--fg-sub);
}

/* ─── Metrics Strip ──────────────────────────────────────────────── */
.stats-strip {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 16px;
  margin-bottom: 22px;
  box-shadow: var(--shadow-sm);
  overflow: hidden;
}
.stat-cell { padding: 16px 20px; border-right: 1px solid var(--border); }
.stat-cell:last-child { border-right: none; }
.stat-label { font-size: 12px; color: var(--fg-muted); margin-bottom: 5px; }
.stat-value {
  font-size: 24px;
  font-weight: 650;
  letter-spacing: -0.025em;
  font-variant-numeric: tabular-nums;
  display: flex;
  align-items: baseline;
  gap: 6px;
}
.stat-sub { font-size: 12px; font-weight: 500; color: var(--green); }

/* ─── Device Cards ───────────────────────────────────────────────── */
.device-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
.device-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 18px;
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  box-shadow: var(--shadow-sm);
  transition: border-color 0.16s ease, transform 0.16s ease, box-shadow 0.16s ease;
}
.device-card:hover {
  border-color: var(--border-strong);
  box-shadow: var(--shadow-md);
}
.device-top { display: flex; align-items: flex-start; gap: 13px; }
.device-icon {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  background: var(--surface-sub);
  border: 1px solid var(--border);
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  color: var(--fg);
}
.device-main { min-width: 0; flex: 1; }
.device-name-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.device-name { font-size: 15.5px; font-weight: 650; letter-spacing: -0.015em; }
.badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 550;
  line-height: 1.4;
}
.badge-online { background: var(--green-soft); color: var(--green); }
.badge-offline { background: var(--surface-sub); color: var(--fg-muted); }
.badge-oauth { background: var(--blue-soft); color: var(--blue); }
.badge-chip {
  background: var(--surface-sub);
  color: var(--fg-sub);
  border: 1px solid var(--border);
  font-weight: 500;
}
.dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.device-meta {
  margin-top: 3px;
  font-size: 12px;
  color: var(--fg-muted);
  font-family: var(--mono);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.device-workspace {
  font-size: 12px;
  color: var(--fg-sub);
  font-family: var(--mono);
  padding: 7px 10px;
  border-radius: 9px;
  background: var(--surface-sub);
  border: 1px solid var(--border);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.caps-row { display: flex; flex-wrap: wrap; gap: 6px; }
.device-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
  flex-wrap: wrap;
}
.device-foot-left { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }

/* ─── MCP Quick-Connect Bento ────────────────────────────────────── */
.endpoint-banner {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 18px;
  padding: 18px 22px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 18px;
  box-shadow: var(--shadow-sm);
  flex-wrap: wrap;
}
.endpoint-label {
  font-size: 12px;
  color: var(--fg-muted);
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}
.endpoint-url {
  font-family: var(--mono);
  font-size: 15px;
  font-weight: 550;
  letter-spacing: -0.01em;
  word-break: break-all;
}
.clients-bento {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 24px;
}
.client-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  box-shadow: var(--shadow-sm);
  transition: border-color 0.14s ease, transform 0.14s ease;
}
.client-card:hover { border-color: var(--border-strong); transform: translateY(-1px); }
.client-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.client-title { font-size: 14.5px; font-weight: 650; }
.client-steps {
  font-size: 12px;
  color: var(--fg-sub);
  line-height: 1.55;
  flex: 1;
}
.client-actions { display: flex; gap: 6px; padding-top: 6px; }

/* ─── Grants Table / List ────────────────────────────────────────── */
.subhead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}
.subhead h3 { font-size: 14px; font-weight: 600; color: var(--fg-sub); }
.grants-list { display: flex; flex-direction: column; gap: 8px; }
.grant-row {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 14px 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  box-shadow: var(--shadow-sm);
}
.grant-info { min-width: 0; flex: 1; }
.grant-title-row { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.grant-name { font-weight: 600; font-size: 14px; }
.grant-meta {
  margin-top: 4px;
  font-family: var(--mono);
  font-size: 12px;
  color: var(--fg-muted);
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}
.grant-actions { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; }

/* ─── Live MCP Tool Lab ──────────────────────────────────────────── */
.lab-grid {
  display: grid;
  grid-template-columns: 380px minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}
.panel {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 18px;
  padding: 20px;
  box-shadow: var(--shadow-sm);
}
.tool-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}
.tool-pill {
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface-sub);
  color: var(--fg-sub);
  font-family: var(--mono);
  font-size: 11.5px;
  cursor: pointer;
  transition: all 0.12s ease;
}
.tool-pill:hover { border-color: var(--border-strong); color: var(--fg); }
.tool-pill.active { background: var(--btn-bg); color: var(--btn-fg); border-color: transparent; }
.console-out {
  background: var(--surface-sub);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px 16px;
  font-family: var(--mono);
  font-size: 12.5px;
  line-height: 1.6;
  min-height: 320px;
  max-height: 520px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--fg);
}
.console-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}
.console-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-family: var(--mono);
  font-size: 12px;
  color: var(--fg-muted);
}

/* ─── Empty State ────────────────────────────────────────────────── */
.empty-box {
  background: var(--surface);
  border: 1px dashed var(--border-strong);
  border-radius: 18px;
  padding: 44px 24px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}
.empty-box p { color: var(--fg-sub); font-size: 14px; }

/* ─── Modals ─────────────────────────────────────────────────────── */
.modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 80;
  background: rgba(0, 0, 0, 0.44);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}
.modal {
  width: 100%;
  max-width: 560px;
  max-height: 90vh;
  overflow-y: auto;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 22px;
  box-shadow: var(--shadow-modal);
  padding: 24px;
}
.modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 18px;
}
.modal-title { font-size: 17px; font-weight: 650; letter-spacing: -0.015em; }
.field { margin-bottom: 14px; }
.field label {
  display: block;
  font-size: 12px;
  font-weight: 550;
  color: var(--fg-sub);
  margin-bottom: 6px;
}
.seg {
  display: inline-flex;
  padding: 3px;
  border-radius: 10px;
  background: var(--surface-sub);
  border: 1px solid var(--border);
  gap: 2px;
  flex-wrap: wrap;
}
.seg button {
  border: none;
  background: transparent;
  color: var(--fg-sub);
  padding: 6px 11px;
  border-radius: 7px;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
}
.seg button.active {
  background: var(--surface);
  color: var(--fg);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}
.code-box {
  position: relative;
  background: var(--surface-sub);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 12px 14px;
  font-family: var(--mono);
  font-size: 12px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-all;
}
.code-box .copy-inline { position: absolute; top: 8px; right: 8px; }
.notice-amber {
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--amber-soft);
  color: var(--amber);
  font-size: 12.5px;
  font-weight: 500;
  margin-bottom: 14px;
}
.notice-blue {
  padding: 11px 13px;
  border-radius: 10px;
  background: var(--blue-soft);
  color: var(--blue);
  font-size: 12.5px;
  font-weight: 500;
  margin-bottom: 14px;
}
.copy-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border-radius: 10px;
  background: var(--surface-sub);
  border: 1px solid var(--border);
  font-family: var(--mono);
  font-size: 12px;
}
.copy-row code { flex: 1; overflow-x: auto; white-space: nowrap; }
.tool-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  max-height: 160px;
  overflow-y: auto;
  padding: 10px;
  border-radius: 12px;
  background: var(--surface-sub);
  border: 1px solid var(--border);
}
.tool-item {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  font-family: var(--mono);
  color: var(--fg-sub);
  cursor: pointer;
}
.modal-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; }
.steps-list { list-style: none; display: flex; flex-direction: column; gap: 7px; margin-top: 12px; font-size: 12.5px; color: var(--fg-sub); }

/* ─── Toast & Footer ─────────────────────────────────────────────── */
.toast {
  position: fixed;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%) translateY(16px);
  opacity: 0;
  pointer-events: none;
  z-index: 120;
  padding: 9px 16px;
  border-radius: 999px;
  background: var(--fg);
  color: var(--bg);
  font-size: 13px;
  font-weight: 500;
  transition: opacity 0.16s ease, transform 0.16s ease;
}
.toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }

.footer {
  border-top: 1px solid var(--border);
  padding: 18px 24px;
  font-size: 12px;
  color: var(--fg-muted);
}
.footer-inner {
  max-width: 1120px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.footer-links { display: flex; gap: 16px; }
.footer-links a:hover { color: var(--fg); }

@media (max-width: 920px) {
  .clients-bento { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .lab-grid { grid-template-columns: 1fr; }
}
@media (max-width: 720px) {
  .topbar-inner { grid-template-columns: auto 1fr auto; padding: 0 14px; gap: 8px; }
  .live-pill, .user-chip { display: none; }
  .main { padding: 22px 14px 48px; }
  .stats-strip { grid-template-columns: repeat(2, 1fr); }
  .stat-cell { border-bottom: 1px solid var(--border); }
  .device-grid, .clients-bento { grid-template-columns: 1fr; }
  .grant-row { flex-direction: column; align-items: flex-start; }
  .grant-actions { width: 100%; justify-content: flex-end; }
}
</style>
</head>
<body>

<header class="topbar">
  <div class="topbar-inner">
    <div style="display:flex;align-items:center;gap:10px;justify-self:start">
      <a class="brand" href="/">
        <img src="/apple-touch-icon.png" alt="PiPiBot">
        <span>PiPiBot</span>
      </a>
      <span id="liveRelayPill" class="live-pill" hidden>
        <span id="liveRelayDot" class="pulse-dot off"></span>
        <span id="liveRelayText">离线</span>
      </span>
    </div>

    <nav id="navTabs" class="nav-tabs" hidden>
      <button class="nav-tab active" data-tab="devices">设备 <span id="tabDevCount" class="nav-count">0</span></button>
      <button class="nav-tab" data-tab="mcp">MCP <span id="tabMcpCount" class="nav-count">0</span></button>
      <button class="nav-tab" data-tab="lab">调试</button>
    </nav>

    <div class="nav-right">
      <button id="themeBtn" class="icon-btn" title="切换浅色/深色主题" aria-label="切换主题">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
      </button>
      <a id="downloadLink" class="btn btn-ghost btn-sm" href="/download">下载客户端</a>
      <span id="userChip" class="user-chip" hidden></span>
      <button id="logoutBtn" class="btn btn-ghost btn-sm" hidden>退出</button>
    </div>
  </div>
</header>

<main class="main">
  <!-- ── Login View ───────────────────────────────────────────────── -->
  <section id="viewAuth" class="auth-wrap">
    <div class="auth-card">
      <img class="auth-logo" src="/apple-touch-icon.png" alt="PiPiBot">
      <h1 class="auth-title">登录 PiPiBot</h1>

      <div id="oauthStack" class="oauth-stack" hidden></div>
      <div id="oauthDivider" class="divider" hidden>或使用邮箱</div>

      <div class="input-row">
        <input id="emailInput" class="input" type="email" placeholder="输入邮箱地址" autocomplete="email">
        <button id="sendOtpBtn" class="btn" type="button">获取验证码</button>
      </div>

      <div id="otpGroup" class="otp-group" hidden>
        <input id="otpInput" class="input" type="text" inputmode="numeric" maxlength="6" placeholder="6 位验证码">
        <button id="verifyOtpBtn" class="btn btn-primary" type="button">登录</button>
      </div>

      <div id="authStatus" class="auth-status"></div>
    </div>
  </section>

  <!-- ── Tab 1: Devices Fleet ────────────────────────────────────── -->
  <section id="viewDevices" hidden>
    <div class="section-head">
      <div class="section-title-group">
        <h1 class="section-title">我的设备</h1>
        <span class="info-wrap">
          <button class="info-btn" data-tip="devTip" type="button" aria-label="说明">i</button>
          <div id="devTip" class="info-pop" hidden>在 Mac 客户端登录同一账号，或通过 CLI 注册 Linux 服务器后，设备会自动上线并原生支持 MCP 远程调用，无需额外部署中继。</div>
        </span>
      </div>
      <div class="section-actions">
        <button id="refreshBtn" class="btn btn-sm" type="button">刷新</button>
        <button id="openAddDeviceBtn" class="btn btn-primary btn-sm" type="button">+ 添加设备</button>
      </div>
    </div>

    <div class="stats-strip">
      <div class="stat-cell">
        <div class="stat-label">在线设备</div>
        <div class="stat-value"><span id="statOnline">0</span><span id="statOnlineNote" class="stat-sub"></span></div>
      </div>
      <div class="stat-cell">
        <div class="stat-label">已绑设备</div>
        <div class="stat-value" id="statTotal">0</div>
      </div>
      <div class="stat-cell">
        <div class="stat-label">MCP 就绪节点</div>
        <div class="stat-value" id="statMcpReady">0</div>
      </div>
      <div class="stat-cell">
        <div class="stat-label">活跃 MCP 授权</div>
        <div class="stat-value" id="statMcp">0</div>
      </div>
    </div>

    <div id="deviceGrid" class="device-grid"></div>
    <div id="deviceEmpty" class="empty-box" hidden>
      <p>还没有已绑定的设备</p>
      <button id="emptyAddDeviceBtn" class="btn btn-primary" type="button">添加第一台设备</button>
    </div>
  </section>

  <!-- ── Tab 2: MCP Connections & OAuth 2.1 ──────────────────────── -->
  <section id="viewMcp" hidden>
    <div class="section-head">
      <div class="section-title-group">
        <h1 class="section-title">MCP 接入</h1>
        <span class="info-wrap">
          <button class="info-btn" data-tip="mcpTip" type="button" aria-label="说明">i</button>
          <div id="mcpTip" class="info-pop" hidden>支持标准 OAuth 2.1（PKCE S256 + 动态客户端注册，Gemini / ChatGPT / Claude 连接器直接填 URL 自动跳转授权）以及手动 Bearer Token 两种方式。</div>
        </span>
      </div>
      <div class="section-actions">
        <button id="openLabFromMcpBtn" class="btn btn-sm" type="button">在线试调</button>
        <button id="openIssueMcpBtn" class="btn btn-primary btn-sm" type="button">+ 签发 Bearer 密钥</button>
      </div>
    </div>

    <div class="endpoint-banner">
      <div>
        <div class="endpoint-label">
          <span>统一 MCP 服务器地址</span>
          <span class="badge badge-oauth">OAuth 2.1 就绪</span>
        </div>
        <div id="hubEndpointText" class="endpoint-url"></div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button id="copyHubEndpointBtn" class="btn btn-primary btn-sm" type="button">复制 MCP 地址</button>
        <button id="issueHubKeyBtn" class="btn btn-sm" type="button">签发 Bearer 密钥</button>
      </div>
    </div>

    <div class="clients-bento">
      <div class="client-card">
        <div class="client-head">
          <span class="client-title">Gemini</span>
          <span class="badge badge-oauth">标准 OAuth</span>
        </div>
        <div class="client-steps">1. 复制上方 MCP 地址<br>2. 在 Gemini 连接器粘贴 URL 并选 OAuth 授权，登录确认即可</div>
        <div class="client-actions">
          <button class="btn btn-sm btn-primary" data-quick-client="gemini" type="button">复制地址</button>
        </div>
      </div>

      <div class="client-card">
        <div class="client-head">
          <span class="client-title">ChatGPT</span>
          <span class="badge badge-chip">OAuth / Bearer</span>
        </div>
        <div class="client-steps">1. 打开设置 → 连接器 → 创建自定义 MCP<br>2. 填上方 URL，支持 OAuth 或签发 Bearer Token</div>
        <div class="client-actions">
          <button class="btn btn-sm" data-quick-client="chatgpt-url" type="button">复制地址</button>
          <button class="btn btn-sm btn-primary" data-quick-client="chatgpt-key" type="button">签发密钥</button>
        </div>
      </div>

      <div class="client-card">
        <div class="client-head">
          <span class="client-title">Claude</span>
          <span class="badge badge-chip">OAuth / CLI</span>
        </div>
        <div class="client-steps">支持 Claude.ai 网页 OAuth 连接，或签发密钥生成 Claude Code CLI 命令</div>
        <div class="client-actions">
          <button class="btn btn-sm btn-primary" data-quick-client="claude" type="button">生成 CLI</button>
        </div>
      </div>

      <div class="client-card">
        <div class="client-head">
          <span class="client-title">Cursor</span>
          <span class="badge badge-chip">JSON 配置</span>
        </div>
        <div class="client-steps">签发设备密钥，一键复制标准 mcpServers JSON 写入 .cursor/mcp.json</div>
        <div class="client-actions">
          <button class="btn btn-sm btn-primary" data-quick-client="cursor" type="button">生成 JSON</button>
        </div>
      </div>
    </div>

    <div class="subhead">
      <h3>已签发授权与密钥</h3>
    </div>
    <div id="grantsList" class="grants-list"></div>
    <div id="grantsEmpty" class="empty-box" hidden>
      <p>还没有活跃的 MCP 授权或密钥</p>
      <button id="emptyIssueMcpBtn" class="btn btn-primary" type="button">签发第一个密钥</button>
    </div>
  </section>

  <!-- ── Tab 3: Live MCP Tool Lab ────────────────────────────────── -->
  <section id="viewLab" hidden>
    <div class="section-head">
      <div class="section-title-group">
        <h1 class="section-title">在线调试</h1>
      </div>
      <div class="section-actions">
        <button id="labRefreshBtn" class="btn btn-sm" type="button">刷新设备</button>
      </div>
    </div>

    <div class="lab-grid">
      <div class="panel">
        <div class="field">
          <label for="labDeviceSelect">目标设备</label>
          <select id="labDeviceSelect"></select>
        </div>
        <div class="field">
          <label>常用工具</label>
          <div id="labToolPills" class="tool-pills"></div>
        </div>
        <div class="field">
          <label for="labToolName">工具名称</label>
          <input id="labToolName" class="input" type="text" value="system_info">
        </div>
        <div class="field">
          <label for="labArgsInput">参数（JSON）</label>
          <textarea id="labArgsInput" rows="4">{}</textarea>
        </div>
        <button id="labRunBtn" class="btn btn-primary" style="width:100%" type="button">执行工具</button>
      </div>

      <div class="panel">
        <div class="console-head">
          <div class="console-meta">
            <span id="labStatusBadge" class="badge badge-chip">等待执行</span>
            <span id="labLatency"></span>
          </div>
          <button id="labCopyOutBtn" class="btn btn-sm btn-ghost" type="button">复制结果</button>
        </div>
        <pre id="labOutput" class="console-out">选择一台在线设备并点击「执行工具」，即可实时验证 Mac / Linux 节点的 MCP 响应。</pre>
      </div>
    </div>
  </section>
</main>

<!-- ── Add Device Modal ──────────────────────────────────────────── -->
<div id="addDeviceModal" class="modal-backdrop" hidden>
  <div class="modal" role="dialog" aria-modal="true">
    <div class="modal-head">
      <div class="modal-title">添加设备</div>
      <button class="icon-btn" data-close="addDeviceModal" type="button" aria-label="关闭">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    </div>

    <div class="field">
      <div class="seg" id="addModeSeg">
        <button class="active" data-mode="mac" type="button">Mac 客户端（推荐）</button>
        <button data-mode="cli" type="button">Linux / 服务器 CLI</button>
      </div>
    </div>

    <div id="addModeMac">
      <div class="notice-blue">在 Mac 客户端登录同一账号后，无需额外命令行，自动上线并原生暴露文件、Shell、剪贴板、打开应用等 18 项 MCP 工具。</div>
      <div class="modal-foot" style="justify-content:flex-start">
        <a class="btn btn-primary" href="/download">下载 macOS 客户端</a>
      </div>
    </div>

    <div id="addModeCli" hidden>
      <div class="field">
        <label>在目标机器终端运行</label>
        <div class="code-box">
          <code id="cliInstallCmd"></code>
          <button id="copyCliCmdBtn" class="btn btn-sm copy-inline" type="button">复制</button>
        </div>
      </div>
    </div>
  </div>
</div>

<!-- ── Issue MCP Key Modal ───────────────────────────────────────── -->
<div id="mcpModal" class="modal-backdrop" hidden>
  <div class="modal" role="dialog" aria-modal="true">
    <div class="modal-head">
      <div class="modal-title">连接 AI 客户端 / 签发 MCP 密钥</div>
      <button class="icon-btn" data-close="mcpModal" type="button" aria-label="关闭">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    </div>

    <form id="mcpIssueForm">
      <div class="field">
        <label for="mcpTargetDevice">目标设备</label>
        <select id="mcpTargetDevice"></select>
      </div>
      <div class="field">
        <label for="mcpKeyName">连接名称</label>
        <input id="mcpKeyName" class="input" type="text" placeholder="例如 chatgpt-macbook" required maxlength="64">
      </div>
      <div class="field">
        <label>权限范围</label>
        <div class="seg" id="mcpScopeSeg">
          <button class="active" data-scope="control" type="button">完整控制</button>
          <button data-scope="observe" type="button">只读查看</button>
        </div>
      </div>
      <div id="mcpNodeToolsWrap" class="field" hidden>
        <label>设备直连工具白名单</label>
        <div id="mcpNodeTools" class="tool-grid"></div>
      </div>
      <div id="mcpFormErr" class="auth-status err"></div>
      <div class="modal-foot">
        <button class="btn" data-close="mcpModal" type="button">取消</button>
        <button id="mcpSubmitBtn" class="btn btn-primary" type="submit">生成并签发</button>
      </div>
    </form>

    <div id="mcpSecretView" hidden>
      <div class="notice-amber">密钥仅显示一次，请立即复制到你的 AI 客户端中。</div>
      <div class="field">
        <div class="seg" id="clientPresetSeg">
          <button class="active" data-preset="chatgpt" type="button">ChatGPT</button>
          <button data-preset="gemini" type="button">Gemini OAuth</button>
          <button data-preset="json" type="button">Claude / Cursor JSON</button>
          <button data-preset="cli" type="button">Claude Code CLI</button>
        </div>
      </div>

      <div id="presetChatgpt">
        <div class="field">
          <label>MCP 服务器 URL</label>
          <div class="copy-row">
            <code id="secretUrl"></code>
            <button class="btn btn-sm" data-copy-el="secretUrl" type="button">复制</button>
          </div>
        </div>
        <div class="field">
          <label>Bearer Token</label>
          <div class="copy-row">
            <code id="secretToken"></code>
            <button class="btn btn-sm btn-primary" data-copy-el="secretToken" type="button">复制</button>
          </div>
        </div>
        <ol class="steps-list">
          <li>1. 打开 ChatGPT → 设置 → 连接器（Connectors）→ 创建自定义 MCP</li>
          <li>2. 填入上方 URL，鉴权选 Bearer Token 并粘贴密钥（也支持直接选 OAuth 授权）</li>
        </ol>
      </div>

      <div id="presetGemini" hidden>
        <div class="notice-blue">Gemini 仅使用标准 OAuth 2.1，无需填写上方 Bearer Token，直接填入服务器地址即可自动跳转授权页。</div>
        <div class="field">
          <label>Gemini MCP 服务器 URL</label>
          <div class="copy-row">
            <code id="secretGeminiUrl"></code>
            <button class="btn btn-sm btn-primary" data-copy-el="secretGeminiUrl" type="button">复制</button>
          </div>
        </div>
      </div>

      <div id="presetJson" hidden>
        <div class="code-box">
          <code id="secretJson"></code>
          <button class="btn btn-sm copy-inline" data-copy-el="secretJson" type="button">复制</button>
        </div>
      </div>

      <div id="presetCli" hidden>
        <div class="code-box">
          <code id="secretCli"></code>
          <button class="btn btn-sm copy-inline" data-copy-el="secretCli" type="button">复制</button>
        </div>
      </div>

      <div class="modal-foot">
        <button id="mcpDoneBtn" class="btn btn-primary" type="button">我已保存，完成</button>
      </div>
    </div>
  </div>
</div>

<div id="toast" class="toast"></div>

<footer class="footer">
  <div class="footer-inner">
    <span>PiPiBot · 仅向可信的 AI 客户端授予设备控制权，所有 OAuth 授权与密钥均可随时一键撤销。</span>
    <div class="footer-links">
      <a href="/download">客户端下载</a>
      <a href="/">官网首页</a>
    </div>
  </div>
</footer>

<script>
const $ = (id) => document.getElementById(id);
const ORIGIN = location.origin;
const HUB_MCP_URL = ORIGIN + '/mcp';

const LAB_PRESETS = [
  { name: 'system_info', args: {} },
  { name: 'node_info', args: {} },
  { name: 'list_directory', args: { path: '~/Desktop' } },
  { name: 'git_status', args: {} },
  { name: 'get_clipboard', args: {} },
  { name: 'run_shell', args: { command: 'uname -a && date' } },
  { name: 'send_notification', args: { title: 'PiPiBot', message: 'MCP 远程连接测试成功' } },
];

const state = {
  token: localStorage.getItem('pipibot_access_token') || '',
  user: null,
  devices: [],
  managedNodes: {},
  hubKeys: [],
  nodeGrants: {},
  activeTab: 'devices',
  mcpScope: 'control',
  nodeToolCatalog: {},
  lastSecret: null,
};

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), 2200);
}

async function copyText(text, label = '已复制') {
  try {
    await navigator.clipboard.writeText(text);
    toast(label);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast(label);
  }
}

async function api(path, opts = {}) {
  const headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
  if (state.token) headers.Authorization = 'Bearer ' + state.token;
  const r = await fetch(path, Object.assign({}, opts, { headers }));
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

function platformIcon(p) {
  if (p === 'ios') return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10 18h4"/></svg>';
  if (p === 'linux') return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><circle cx="7" cy="7.5" r="1"/><circle cx="7" cy="16.5" r="1"/></svg>';
  return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/></svg>';
}

function setTab(tab) {
  state.activeTab = tab;
  $('viewDevices').hidden = tab !== 'devices';
  $('viewMcp').hidden = tab !== 'mcp';
  $('viewLab').hidden = tab !== 'lab';
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  if (tab === 'lab') populateLabDevices();
}

function deviceNameByHostId(hostId) {
  if (!hostId) return '全部设备';
  const d = state.devices.find((x) => x.hostId === hostId);
  return d ? d.name : hostId;
}

function isMcpReady(dev) {
  return Boolean(dev.isOnline && state.managedNodes[dev.hostId]);
}

function totalGrantCount() {
  let n = state.hubKeys.length;
  for (const list of Object.values(state.nodeGrants)) n += list.length;
  return n;
}

function renderTopStatus() {
  const online = state.devices.filter((d) => d.isOnline).length;
  const mcpReady = state.devices.filter(isMcpReady).length;
  $('liveRelayPill').hidden = !state.user;
  $('liveRelayDot').className = online > 0 ? 'pulse-dot' : 'pulse-dot off';
  $('liveRelayText').textContent = online > 0 ? online + ' 台在线' : '暂无在线';
  $('tabDevCount').textContent = online + '/' + state.devices.length;
  $('tabMcpCount').textContent = String(totalGrantCount());
  $('statOnline').textContent = String(online);
  $('statOnlineNote').textContent = online > 0 ? '实时连通' : '';
  $('statTotal').textContent = String(state.devices.length);
  $('statMcpReady').textContent = String(mcpReady);
  $('statMcp').textContent = String(totalGrantCount());
}

function renderDevices() {
  renderTopStatus();
  const grid = $('deviceGrid');
  grid.innerHTML = '';
  $('deviceEmpty').hidden = state.devices.length > 0;

  state.devices.forEach((dev) => {
    const node = state.managedNodes[dev.hostId];
    const ready = Boolean(dev.isOnline && node);
    const card = document.createElement('article');
    card.className = 'device-card';

    const rt = dev.runtime;
    const hwLine = rt && rt.cores && rt.memoryMB
      ? rt.cores + ' 核 · ' + Math.round(rt.memoryMB / 1024) + ' GB · ' + (rt.arch || '')
      : '';
    const toolsList = (rt && Array.isArray(rt.tools) && rt.tools.length) ? rt.tools : (dev.capabilities || []);
    const chipsHtml = toolsList.slice(0, 6).map((c) => '<span class="badge badge-chip">' + esc(c) + '</span>').join('') +
      (toolsList.length > 6 ? '<span class="badge badge-chip">+' + (toolsList.length - 6) + '</span>' : '');

    card.innerHTML =
      '<div class="device-top">' +
        '<div class="device-icon">' + platformIcon(dev.platform) + '</div>' +
        '<div class="device-main">' +
          '<div class="device-name-row">' +
            '<span class="device-name">' + esc(dev.name) + '</span>' +
            '<span class="badge ' + (dev.isOnline ? 'badge-online' : 'badge-offline') + '"><span class="dot"></span>' + (ready ? '在线 · MCP 就绪' : dev.isOnline ? '在线' : '离线') + '</span>' +
            (node?.version ? '<span class="badge badge-chip">v' + esc(node.version) + '</span>' : '') +
          '</div>' +
          '<div class="device-meta">' + esc(dev.platform.toUpperCase()) + ' · ' + esc(dev.hostId) + (hwLine ? ' · ' + esc(hwLine) : '') + '</div>' +
        '</div>' +
      '</div>' +
      (dev.workspacePath ? '<div class="device-workspace" title="' + esc(dev.workspacePath) + '">' + esc(dev.workspacePath) + '</div>' : '') +
      '<div class="caps-row">' + chipsHtml + '</div>' +
      '<div class="device-foot">' +
        '<div class="device-foot-left">' +
          '<button class="btn btn-primary btn-sm" data-act="issue">连接 AI</button>' +
          (ready ? '<button class="btn btn-sm" data-act="lab">在线试调</button>' : '') +
          '<button class="btn btn-ghost btn-sm" data-act="copy-url">复制地址</button>' +
        '</div>' +
        '<button class="btn btn-danger btn-sm" data-act="remove">移除</button>' +
      '</div>';

    card.querySelector('[data-act="issue"]').onclick = () => openMcpModal(dev.hostId, 'chatgpt');
    const labBtn = card.querySelector('[data-act="lab"]');
    if (labBtn) {
      labBtn.onclick = () => {
        setTab('lab');
        $('labDeviceSelect').value = dev.hostId;
        selectLabPreset(LAB_PRESETS[0]);
        runLabTest();
      };
    }
    card.querySelector('[data-act="copy-url"]').onclick = () => {
      const url = node?.mcpAdmin ? ORIGIN + '/mcp/' + dev.hostId : HUB_MCP_URL;
      copyText(url, 'MCP 地址已复制');
    };
    card.querySelector('[data-act="remove"]').onclick = async () => {
      if (!confirm('确认移除设备「' + dev.name + '」？')) return;
      const r = await api('/api/devices/' + encodeURIComponent(dev.id), { method: 'DELETE' });
      if (!r.ok) return toast('移除失败');
      toast('设备已移除');
      await refreshAll();
    };
    grid.appendChild(card);
  });
}

function renderMcpGrants() {
  renderTopStatus();
  $('hubEndpointText').textContent = HUB_MCP_URL;

  const listEl = $('grantsList');
  listEl.innerHTML = '';

  const rows = [];
  state.hubKeys.forEach((k) => {
    const isOAuth = k.name.endsWith(' OAuth');
    rows.push({
      kind: 'hub',
      id: k.id,
      name: k.name,
      deviceLabel: deviceNameByHostId(k.targetHostId),
      modeLabel: isOAuth ? 'OAuth 2.1' : (k.targetHostId ? '设备专属密钥' : '统一网关密钥'),
      isOAuth,
      scopeLabel: k.scope === 'observe' ? '只读查看' : '完整控制',
      endpoint: HUB_MCP_URL,
      prefix: k.tokenPrefix,
      lastUsed: k.lastUsedAt ? '最近使用 ' + k.lastUsedAt.slice(0, 16).replace('T', ' ') : '尚未调用',
    });
  });

  Object.entries(state.nodeGrants).forEach(([hostId, grants]) => {
    grants.forEach((g) => {
      rows.push({
        kind: 'node',
        hostId,
        id: g.id,
        name: g.name,
        deviceLabel: deviceNameByHostId(hostId),
        modeLabel: '节点直连',
        isOAuth: false,
        scopeLabel: g.tools?.length ? g.tools.length + ' 项工具' : '自定义工具',
        endpoint: ORIGIN + '/mcp/' + hostId,
        prefix: g.id,
        lastUsed: '',
      });
    });
  });

  $('grantsEmpty').hidden = rows.length > 0;
  rows.forEach((row) => {
    const el = document.createElement('div');
    el.className = 'grant-row';
    el.innerHTML =
      '<div class="grant-info">' +
        '<div class="grant-title-row">' +
          '<span class="grant-name">' + esc(row.name) + '</span>' +
          '<span class="badge ' + (row.isOAuth ? 'badge-oauth' : 'badge-chip') + '">' + esc(row.modeLabel) + '</span>' +
          '<span class="badge badge-chip">' + esc(row.deviceLabel) + '</span>' +
          '<span class="badge badge-chip">' + esc(row.scopeLabel) + '</span>' +
        '</div>' +
        '<div class="grant-meta">' +
          '<span>' + esc(row.endpoint) + '</span>' +
          '<span>' + esc(row.prefix) + '</span>' +
          (row.lastUsed ? '<span>' + esc(row.lastUsed) + '</span>' : '') +
        '</div>' +
      '</div>' +
      '<div class="grant-actions">' +
        '<button class="btn btn-ghost btn-sm" data-act="copy">复制地址</button>' +
        '<button class="btn btn-danger btn-sm" data-act="revoke">撤销</button>' +
      '</div>';

    el.querySelector('[data-act="copy"]').onclick = () => copyText(row.endpoint, 'MCP 地址已复制');
    el.querySelector('[data-act="revoke"]').onclick = async () => {
      if (!confirm('撤销「' + row.name + '」？撤销后该 AI 客户端将立即失去访问权限。')) return;
      if (row.kind === 'hub') {
        const r = await api('/api/mcp/keys/' + encodeURIComponent(row.id), { method: 'DELETE' });
        if (!r.ok) return toast('撤销失败');
      } else {
        const r = await api('/api/devices/' + encodeURIComponent(row.hostId) + '/mcp', {
          method: 'PUT',
          body: JSON.stringify({ action: 'revoke', id: row.id }),
        });
        if (!r.ok) return toast('撤销失败');
      }
      toast('已撤销');
      await refreshAll();
    };
    listEl.appendChild(el);
  });
}

function populateLabDevices() {
  const sel = $('labDeviceSelect');
  const prev = sel.value;
  sel.innerHTML = '';
  const readyDevices = state.devices.filter(isMcpReady);
  if (readyDevices.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = '暂无在线的 MCP 就绪设备';
    sel.appendChild(opt);
    $('labRunBtn').disabled = true;
    return;
  }
  $('labRunBtn').disabled = false;
  readyDevices.forEach((d) => {
    const opt = document.createElement('option');
    opt.value = d.hostId;
    opt.textContent = d.name + ' (' + d.platform.toUpperCase() + ' · 在线)';
    sel.appendChild(opt);
  });
  if (prev && readyDevices.some((d) => d.hostId === prev)) sel.value = prev;
}

function selectLabPreset(preset) {
  $('labToolName').value = preset.name;
  $('labArgsInput').value = JSON.stringify(preset.args, null, 2);
  document.querySelectorAll('#labToolPills .tool-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === preset.name);
  });
}

function initLabPresets() {
  const wrap = $('labToolPills');
  wrap.innerHTML = '';
  LAB_PRESETS.forEach((preset, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tool-pill' + (idx === 0 ? ' active' : '');
    btn.dataset.tool = preset.name;
    btn.textContent = preset.name;
    btn.onclick = () => selectLabPreset(preset);
    wrap.appendChild(btn);
  });
}

async function runLabTest() {
  const hostId = $('labDeviceSelect').value;
  const tool = $('labToolName').value.trim();
  if (!hostId || !tool) return toast('请先选择在线设备');
  let args = {};
  try {
    args = JSON.parse($('labArgsInput').value || '{}');
  } catch {
    return toast('参数 JSON 格式不正确');
  }
  $('labRunBtn').disabled = true;
  $('labStatusBadge').textContent = '执行中…';
  $('labStatusBadge').className = 'badge badge-oauth';
  $('labLatency').textContent = '';
  $('labOutput').textContent = '正在通过中继调用 ' + tool + ' …';

  const r = await api('/api/mcp/test', {
    method: 'POST',
    body: JSON.stringify({ hostId, tool, arguments: args }),
  });
  $('labRunBtn').disabled = false;
  if (!r.ok || !r.data.ok) {
    $('labStatusBadge').textContent = '失败 ' + r.status;
    $('labStatusBadge').className = 'badge badge-offline';
    $('labOutput').textContent = JSON.stringify(r.data, null, 2);
    return;
  }
  $('labStatusBadge').textContent = '200 OK';
  $('labStatusBadge').className = 'badge badge-online';
  $('labLatency').textContent = (r.data.durationMs || 0) + ' ms · ' + (r.data.device?.name || '');

  // Pretty-print nested JSON inside MCP text content if applicable
  const reply = r.data.reply;
  const firstText = reply?.result?.content?.[0]?.text;
  if (typeof firstText === 'string') {
    try {
      $('labOutput').textContent = JSON.stringify(JSON.parse(firstText), null, 2);
      return;
    } catch {}
    $('labOutput').textContent = firstText;
    return;
  }
  $('labOutput').textContent = JSON.stringify(reply, null, 2);
}

async function loadNodeMcpAdmin(hostId) {
  const r = await api('/api/devices/' + encodeURIComponent(hostId) + '/mcp');
  if (!r.ok || !r.data) return;
  state.nodeGrants[hostId] = Array.isArray(r.data.grants) ? r.data.grants : [];
  if (Array.isArray(r.data.tools)) state.nodeToolCatalog[hostId] = r.data.tools;
}

async function refreshAll() {
  const r = await api('/api/auth/me');
  if (!r.ok || !r.data.user) {
    state.user = null;
    showAuthView();
    return;
  }
  state.user = r.data.user;
  state.devices = Array.isArray(r.data.devices) ? r.data.devices : [];
  state.managedNodes = r.data.managedNodes || {};
  state.hubKeys = Array.isArray(r.data.mcpKeys) ? r.data.mcpKeys : [];
  if (r.data.accessToken) {
    state.token = r.data.accessToken;
    localStorage.setItem('pipibot_access_token', state.token);
  }
  state.nodeGrants = {};
  const adminHosts = Object.entries(state.managedNodes)
    .filter(([, meta]) => meta?.mcpAdmin)
    .map(([hid]) => hid);
  await Promise.all(adminHosts.map((hid) => loadNodeMcpAdmin(hid)));

  showAppView();
  renderDevices();
  renderMcpGrants();
  populateLabDevices();
}

function showAuthView() {
  $('viewAuth').hidden = false;
  $('viewDevices').hidden = true;
  $('viewMcp').hidden = true;
  $('viewLab').hidden = true;
  $('navTabs').hidden = true;
  $('liveRelayPill').hidden = true;
  $('userChip').hidden = true;
  $('logoutBtn').hidden = true;
  $('downloadLink').hidden = false;
}

function showAppView() {
  $('viewAuth').hidden = true;
  $('navTabs').hidden = false;
  $('userChip').hidden = false;
  $('logoutBtn').hidden = false;
  $('downloadLink').hidden = true;
  $('userChip').textContent = state.user.email || state.user.displayName || '已登录';
  setTab(state.activeTab);
}

// ─── MCP Issuance Modal ────────────────────────────────────────────
function renderNodeToolPicker(hostId) {
  const wrap = $('mcpNodeToolsWrap');
  const box = $('mcpNodeTools');
  const meta = hostId ? state.managedNodes[hostId] : null;
  const tools = hostId ? state.nodeToolCatalog[hostId] : null;
  if (!meta?.mcpAdmin || !Array.isArray(tools) || !tools.length) {
    wrap.hidden = true;
    box.innerHTML = '';
    return;
  }
  wrap.hidden = false;
  box.innerHTML = '';
  tools.slice(0, 36).forEach((t) => {
    const label = document.createElement('label');
    label.className = 'tool-item';
    const checked = state.mcpScope === 'control' ? true : Boolean(t.observe);
    label.innerHTML = '<input type="checkbox" value="' + esc(t.name) + '"' + (checked ? ' checked' : '') + '><span>' + esc(t.name) + '</span>';
    box.appendChild(label);
  });
}

function openMcpModal(preselectHostId = '', defaultPreset = 'chatgpt') {
  $('mcpFormErr').textContent = '';
  $('mcpIssueForm').hidden = false;
  $('mcpSecretView').hidden = true;
  $('mcpKeyName').value = '';
  state.mcpScope = 'control';
  state.defaultSecretPreset = defaultPreset;
  document.querySelectorAll('#mcpScopeSeg button').forEach((b) => b.classList.toggle('active', b.dataset.scope === 'control'));

  const sel = $('mcpTargetDevice');
  sel.innerHTML = '';
  const allOpt = document.createElement('option');
  allOpt.value = '';
  allOpt.textContent = '全部设备（统一网关自动路由）';
  sel.appendChild(allOpt);
  state.devices.forEach((d) => {
    const opt = document.createElement('option');
    opt.value = d.hostId;
    const ready = isMcpReady(d);
    opt.textContent = d.name + (ready ? ' · 在线 MCP 就绪' : d.isOnline ? ' · 在线' : ' · 离线');
    sel.appendChild(opt);
  });
  sel.value = preselectHostId || '';
  renderNodeToolPicker(sel.value);
  $('mcpModal').hidden = false;
  $('mcpKeyName').focus();
}

function showMcpSecret(endpoint, token, keyName) {
  state.lastSecret = { endpoint, token, keyName };
  $('secretUrl').textContent = endpoint;
  $('secretGeminiUrl').textContent = HUB_MCP_URL;
  $('secretToken').textContent = token;
  const serverKey = ('pipibot-' + keyName.toLowerCase().replace(/[^a-z0-9]+/g, '-')).replace(/-+$/g, '') || 'pipibot';
  $('secretJson').textContent = JSON.stringify({
    mcpServers: {
      [serverKey]: {
        url: endpoint,
        headers: { Authorization: 'Bearer ' + token },
      },
    },
  }, null, 2);
  $('secretCli').textContent = 'claude mcp add --transport http ' + serverKey + ' ' + endpoint + ' --header "Authorization: Bearer ' + token + '"';

  $('mcpIssueForm').hidden = true;
  $('mcpSecretView').hidden = false;
  switchSecretPreset(state.defaultSecretPreset || 'chatgpt');
}

function switchSecretPreset(preset) {
  document.querySelectorAll('#clientPresetSeg button').forEach((b) => b.classList.toggle('active', b.dataset.preset === preset));
  $('presetChatgpt').hidden = preset !== 'chatgpt';
  $('presetGemini').hidden = preset !== 'gemini';
  $('presetJson').hidden = preset !== 'json';
  $('presetCli').hidden = preset !== 'cli';
}

// ─── Event Wiring ──────────────────────────────────────────────────
$('themeBtn').onclick = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('pipibot_theme', next);
};

document.querySelectorAll('.nav-tab').forEach((btn) => {
  btn.onclick = () => setTab(btn.dataset.tab);
});

document.querySelectorAll('.info-btn').forEach((btn) => {
  btn.onclick = (e) => {
    e.stopPropagation();
    const pop = $(btn.dataset.tip);
    const willShow = pop.hidden;
    document.querySelectorAll('.info-pop').forEach((p) => (p.hidden = true));
    pop.hidden = !willShow;
  };
});
document.addEventListener('click', () => {
  document.querySelectorAll('.info-pop').forEach((p) => (p.hidden = true));
});

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.onclick = () => ($(btn.dataset.close).hidden = true);
});
document.querySelectorAll('.modal-backdrop').forEach((bg) => {
  bg.onclick = (e) => { if (e.target === bg) bg.hidden = true; };
});
document.querySelectorAll('[data-copy-el]').forEach((btn) => {
  btn.onclick = () => copyText($(btn.dataset.copyEl).textContent || '');
});

$('refreshBtn').onclick = async () => { await refreshAll(); toast('状态已更新'); };
$('labRefreshBtn').onclick = async () => { await refreshAll(); toast('设备已刷新'); };
$('openAddDeviceBtn').onclick = () => openAddDeviceModal();
$('emptyAddDeviceBtn').onclick = () => openAddDeviceModal();
$('openIssueMcpBtn').onclick = () => openMcpModal('', 'chatgpt');
$('issueHubKeyBtn').onclick = () => openMcpModal('', 'chatgpt');
$('emptyIssueMcpBtn').onclick = () => openMcpModal('', 'chatgpt');
$('openLabFromMcpBtn').onclick = () => setTab('lab');
$('copyHubEndpointBtn').onclick = () => copyText(HUB_MCP_URL, 'MCP 地址已复制');
$('labRunBtn').onclick = runLabTest;
$('labCopyOutBtn').onclick = () => copyText($('labOutput').textContent || '', '结果已复制');

document.querySelectorAll('[data-quick-client]').forEach((btn) => {
  btn.onclick = () => {
    const mode = btn.dataset.quickClient;
    if (mode === 'gemini' || mode === 'chatgpt-url') {
      copyText(HUB_MCP_URL, 'MCP 地址已复制');
    } else if (mode === 'chatgpt-key') {
      openMcpModal('', 'chatgpt');
    } else if (mode === 'claude') {
      openMcpModal('', 'cli');
    } else if (mode === 'cursor') {
      openMcpModal('', 'json');
    }
  };
});

function openAddDeviceModal() {
  $('cliInstallCmd').textContent = 'curl -fsSL ' + ORIGIN + '/install.sh | sh';
  $('addDeviceModal').hidden = false;
}
$('copyCliCmdBtn').onclick = () => copyText($('cliInstallCmd').textContent, '安装命令已复制');
document.querySelectorAll('#addModeSeg button').forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll('#addModeSeg button').forEach((b) => b.classList.toggle('active', b === btn));
    $('addModeMac').hidden = btn.dataset.mode !== 'mac';
    $('addModeCli').hidden = btn.dataset.mode !== 'cli';
  };
});

$('mcpTargetDevice').onchange = (e) => renderNodeToolPicker(e.target.value);
document.querySelectorAll('#mcpScopeSeg button').forEach((btn) => {
  btn.onclick = () => {
    state.mcpScope = btn.dataset.scope;
    document.querySelectorAll('#mcpScopeSeg button').forEach((b) => b.classList.toggle('active', b === btn));
    renderNodeToolPicker($('mcpTargetDevice').value);
  };
});
document.querySelectorAll('#clientPresetSeg button').forEach((btn) => {
  btn.onclick = () => switchSecretPreset(btn.dataset.preset);
});

$('mcpIssueForm').onsubmit = async (e) => {
  e.preventDefault();
  $('mcpFormErr').textContent = '';
  const name = $('mcpKeyName').value.trim();
  const hostId = $('mcpTargetDevice').value;
  if (!name) return;
  $('mcpSubmitBtn').disabled = true;
  try {
    const meta = hostId ? state.managedNodes[hostId] : null;
    if (hostId && meta?.mcpAdmin) {
      const checked = [...document.querySelectorAll('#mcpNodeTools input:checked')].map((i) => i.value);
      const r = await api('/api/devices/' + encodeURIComponent(hostId) + '/mcp', {
        method: 'PUT',
        body: JSON.stringify({ action: 'issue', name, tools: checked }),
      });
      if (!r.ok || !r.data.token) {
        $('mcpFormErr').textContent = r.data.error || '签发失败';
        return;
      }
      showMcpSecret(ORIGIN + '/mcp/' + hostId, r.data.token, name);
    } else {
      const r = await api('/api/mcp/keys', {
        method: 'POST',
        body: JSON.stringify({
          name,
          targetHostId: hostId || undefined,
          scope: state.mcpScope,
          clientPreset: state.defaultSecretPreset || 'chatgpt',
        }),
      });
      if (!r.ok || !r.data.token) {
        $('mcpFormErr').textContent = r.data.error || '签发失败';
        return;
      }
      showMcpSecret(r.data.endpoint || HUB_MCP_URL, r.data.token, name);
    }
    await refreshAll();
  } finally {
    $('mcpSubmitBtn').disabled = false;
  }
};

$('mcpDoneBtn').onclick = () => {
  $('mcpModal').hidden = true;
  setTab('mcp');
};

// ─── Auth Flows ────────────────────────────────────────────────────
async function initAuthProviders() {
  const r = await api('/api/auth/providers');
  if (!r.ok) return;
  const stack = $('oauthStack');
  stack.innerHTML = '';
  const items = [
    ['github', '使用 GitHub 登录'],
    ['google', '使用 Google 登录'],
    ['apple', '使用 Apple 登录'],
  ].filter(([k]) => r.data[k]);
  if (items.length) {
    stack.hidden = false;
    $('oauthDivider').hidden = false;
    items.forEach(([provider, label]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'oauth-btn';
      btn.textContent = label;
      btn.onclick = () => {
        const u = new URL('/api/auth/oauth/' + provider + '/start', ORIGIN);
        u.searchParams.set('redirect_to', '/devices');
        location.href = u.toString();
      };
      stack.appendChild(btn);
    });
  }
}

$('sendOtpBtn').onclick = async () => {
  const email = $('emailInput').value.trim();
  if (!email) { $('authStatus').textContent = '请输入邮箱地址'; $('authStatus').className = 'auth-status err'; return; }
  $('sendOtpBtn').disabled = true;
  $('authStatus').className = 'auth-status';
  $('authStatus').textContent = '正在发送验证码…';
  const r = await api('/api/auth/email/send-otp', { method: 'POST', body: JSON.stringify({ email }) });
  $('sendOtpBtn').disabled = false;
  if (!r.ok) {
    $('authStatus').className = 'auth-status err';
    $('authStatus').textContent = r.data.error || '发送失败';
    return;
  }
  $('otpGroup').hidden = false;
  $('authStatus').textContent = r.data.devCode ? '验证码：' + r.data.devCode : '验证码已发送至邮箱';
  $('otpInput').focus();
};

$('verifyOtpBtn').onclick = async () => {
  const email = $('emailInput').value.trim();
  const code = $('otpInput').value.trim();
  if (!code) return;
  $('verifyOtpBtn').disabled = true;
  const r = await api('/api/auth/email/verify-otp', { method: 'POST', body: JSON.stringify({ email, code }) });
  $('verifyOtpBtn').disabled = false;
  if (!r.ok || !r.data.accessToken) {
    $('authStatus').className = 'auth-status err';
    $('authStatus').textContent = r.data.error || '验证码不正确';
    return;
  }
  state.token = r.data.accessToken;
  localStorage.setItem('pipibot_access_token', state.token);
  await refreshAll();
};

$('otpInput').onkeydown = (e) => { if (e.key === 'Enter') $('verifyOtpBtn').click(); };
$('emailInput').onkeydown = (e) => { if (e.key === 'Enter') $('sendOtpBtn').click(); };

$('logoutBtn').onclick = async () => {
  await api('/api/auth/logout', { method: 'POST' });
  state.token = '';
  state.user = null;
  localStorage.removeItem('pipibot_access_token');
  showAuthView();
};

// ─── Boot ──────────────────────────────────────────────────────────
initLabPresets();
if (location.pathname === '/mcp-hub' || location.hash === '#mcp') state.activeTab = 'mcp';
initAuthProviders();
refreshAll();
</script>
</body>
</html>`;
}
