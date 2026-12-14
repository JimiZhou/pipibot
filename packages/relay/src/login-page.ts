/**
 * PiPiBot — Clean-room MIT implementation.
 * Copyright (c) 2026 JimiZhou & PipiBot Contributors. Licensed under the MIT License.
 *
 * @pipibot/relay - login-page.ts
 * Favonis-grade Sign-In, Device Authorization (`/login?code=...`),
 * and Focused 2-View Console: My Devices + MCP Management Hub (ChatGPT / Claude / Cursor ready).
 */

export function renderLoginAndDevicesHTML(): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <title>PiPiBot — 设备与 MCP 控制台</title>
  <link rel="icon" type="image/png" href="/assets/app-icon.png" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <style>
    :root {
      --bg: #FCFCFC;
      --bg-subtle: #F5F5F5;
      --surface: #FFFFFF;
      --surface-hover: #F7F7F8;
      --inset: #F3F3F4;
      --ink: #141414;
      --ink-2: #636366;
      --ink-3: #8E8E93;
      --accent: #141414;
      --accent-ink: #FCFCFC;
      --border: rgba(20, 20, 20, 0.08);
      --border-strong: rgba(20, 20, 20, 0.16);
      --specular: rgba(255, 255, 255, 0.90);
      --glass: rgba(252, 252, 252, 0.84);
      --ok: #059669;
      --ok-soft: rgba(5, 150, 105, 0.11);
      --warn: #B45309;
      --warn-soft: rgba(180, 83, 9, 0.10);
      --err: #DC2626;
      --err-soft: rgba(220, 38, 38, 0.10);
      --shadow-card: 0 1px 2px rgba(0, 0, 0, 0.04), 0 12px 32px -18px rgba(0, 0, 0, 0.10);
      --shadow-modal: 0 24px 64px -16px rgba(0, 0, 0, 0.22), 0 0 0 1px var(--border);
      --radius-lg: 18px;
      --radius-md: 12px;
      --radius-sm: 9px;
      --mono: "JetBrains Mono", "SF Mono", ui-monospace, Menlo, monospace;
    }
    [data-theme="dark"] {
      --bg: #1F1F1F;
      --bg-subtle: #1A1A1A;
      --surface: #262626;
      --surface-hover: #2E2E2E;
      --inset: #191919;
      --ink: #EDEDED;
      --ink-2: #A1A1AA;
      --ink-3: #71717A;
      --accent: #EDEDED;
      --accent-ink: #141414;
      --border: rgba(255, 255, 255, 0.09);
      --border-strong: rgba(255, 255, 255, 0.17);
      --specular: rgba(255, 255, 255, 0.07);
      --glass: rgba(31, 31, 31, 0.84);
      --ok: #10B981;
      --ok-soft: rgba(16, 185, 129, 0.15);
      --warn: #F59E0B;
      --warn-soft: rgba(245, 158, 11, 0.15);
      --err: #EF4444;
      --err-soft: rgba(239, 68, 68, 0.15);
      --shadow-card: 0 1px 2px rgba(0, 0, 0, 0.28), 0 14px 36px -18px rgba(0, 0, 0, 0.48);
      --shadow-modal: 0 28px 72px -12px rgba(0, 0, 0, 0.65), 0 0 0 1px var(--border-strong);
    }
    @media (prefers-color-scheme: dark) {
      :root:not([data-theme="light"]) {
        --bg: #1F1F1F;
        --bg-subtle: #1A1A1A;
        --surface: #262626;
        --surface-hover: #2E2E2E;
        --inset: #191919;
        --ink: #EDEDED;
        --ink-2: #A1A1AA;
        --ink-3: #71717A;
        --accent: #EDEDED;
        --accent-ink: #141414;
        --border: rgba(255, 255, 255, 0.09);
        --border-strong: rgba(255, 255, 255, 0.17);
        --specular: rgba(255, 255, 255, 0.07);
        --glass: rgba(31, 31, 31, 0.84);
        --ok: #10B981;
        --ok-soft: rgba(16, 185, 129, 0.15);
        --warn: #F59E0B;
        --warn-soft: rgba(245, 158, 11, 0.15);
        --err: #EF4444;
        --err-soft: rgba(239, 68, 68, 0.15);
        --shadow-card: 0 1px 2px rgba(0, 0, 0, 0.28), 0 14px 36px -18px rgba(0, 0, 0, 0.48);
        --shadow-modal: 0 28px 72px -12px rgba(0, 0, 0, 0.65), 0 0 0 1px var(--border-strong);
      }
    }

    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    html, body { margin: 0; padding: 0; min-height: 100%; }
    body {
      font-family: "Geist Variable", "Geist", "Noto Sans SC Variable", "PingFang SC", -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      background: var(--bg);
      color: var(--ink);
      display: flex;
      flex-direction: column;
      min-height: 100dvh;
      -webkit-font-smoothing: antialiased;
      font-feature-settings: "cv02", "cv03", "cv04", "cv11";
    }
    [hidden] { display: none !important; }

    /* Top Bar */
    .topbar {
      position: sticky; top: 0; z-index: 30;
      width: 100%;
      background: var(--glass);
      backdrop-filter: saturate(180%) blur(20px);
      -webkit-backdrop-filter: saturate(180%) blur(20px);
      border-bottom: 1px solid var(--border);
    }
    .topbar-inner {
      max-width: 1020px;
      height: 60px;
      margin: 0 auto;
      padding: 0 24px;
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      gap: 12px;
    }
    .brand {
      display: inline-flex; align-items: center; gap: 9px;
      text-decoration: none; color: var(--ink);
      font-weight: 600; font-size: 15px; letter-spacing: -0.02em;
      width: fit-content;
    }
    .brand img { width: 24px; height: 24px; border-radius: 6px; }

    /* Segmented Nav Pill (Favonis restraint) */
    .seg-nav {
      display: inline-flex; align-items: center; gap: 2px;
      padding: 3px; border-radius: 999px;
      background: var(--inset); border: 1px solid var(--border);
    }
    .seg-btn {
      border: 0; background: transparent; color: var(--ink-2);
      height: 30px; padding: 0 14px; border-radius: 999px;
      font: inherit; font-size: 13px; font-weight: 500;
      display: inline-flex; align-items: center; gap: 6px;
      cursor: pointer; transition: color 140ms ease, background 140ms ease;
    }
    .seg-btn:hover { color: var(--ink); }
    .seg-btn.active {
      background: var(--surface); color: var(--ink);
      box-shadow: 0 1px 2px rgba(0,0,0,0.08), inset 0 1px 0 var(--specular);
    }
    .seg-count {
      font-size: 11px; font-variant-numeric: tabular-nums;
      color: var(--ink-3);
    }
    .seg-btn.active .seg-count { color: var(--ink-2); }

    .nav-right {
      grid-column: 3;
      display: flex; align-items: center; justify-content: flex-end; gap: 8px;
      min-width: 0;
    }
    .user-email {
      font-size: 12.5px; color: var(--ink-2);
      max-width: 170px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }

    /* Buttons */
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      height: 36px; padding: 0 14px; border-radius: 999px;
      border: 1px solid var(--border-strong); background: var(--surface); color: var(--ink);
      font: inherit; font-size: 13px; font-weight: 500; text-decoration: none;
      cursor: pointer; white-space: nowrap;
      box-shadow: inset 0 1px 0 var(--specular);
      transition: background 130ms ease, border-color 130ms ease, transform 90ms ease, opacity 130ms ease;
    }
    .btn:hover:not(:disabled) { background: var(--surface-hover); }
    .btn:active:not(:disabled) { transform: scale(0.975); }
    .btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .btn.primary {
      background: var(--accent); color: var(--accent-ink); border-color: transparent;
      box-shadow: none;
    }
    .btn.primary:hover:not(:disabled) { opacity: 0.90; background: var(--accent); }
    .btn.ghost {
      background: transparent; border-color: transparent; box-shadow: none; color: var(--ink-2);
    }
    .btn.ghost:hover:not(:disabled) { background: var(--inset); color: var(--ink); }
    .btn.danger {
      background: transparent; border-color: var(--border); color: var(--err); box-shadow: none;
    }
    .btn.danger:hover:not(:disabled) { background: var(--err-soft); border-color: transparent; }
    .btn.sm { height: 31px; padding: 0 11px; font-size: 12.5px; }
    .btn.icon { width: 32px; height: 32px; padding: 0; }
    .btn.full { width: 100%; height: 42px; border-radius: 11px; }
    .btn svg { width: 15px; height: 15px; flex-shrink: 0; }

    /* Main Stage */
    .stage {
      flex: 1;
      width: 100%;
      max-width: 1020px;
      margin: 0 auto;
      padding: 32px 24px 48px;
      display: flex;
      flex-direction: column;
    }
    .stage.centered {
      justify-content: center;
      align-items: center;
    }

    /* Device Approval Banner */
    .code-banner {
      width: 100%; max-width: 440px; margin: 0 auto 20px;
      padding: 14px 16px; border-radius: 14px;
      background: var(--surface); border: 1px solid var(--border-strong);
      box-shadow: var(--shadow-card);
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
    }
    .code-val {
      font-family: var(--mono); font-size: 18px; font-weight: 600;
      letter-spacing: 0.08em; margin-top: 2px;
    }

    /* Login Card (Favonis minimal sign-in) */
    .login-card {
      width: 100%; max-width: 400px;
      padding: 36px 30px 30px;
      border-radius: 20px;
      background: var(--surface);
      border: 1px solid var(--border);
      box-shadow: var(--shadow-card), inset 0 1px 0 var(--specular);
    }
    .login-head { text-align: center; margin-bottom: 24px; }
    .login-head img { width: 44px; height: 44px; border-radius: 11px; margin-bottom: 14px; }
    .login-head h1 {
      margin: 0; font-size: 22px; font-weight: 600; letter-spacing: -0.03em;
    }
    .oauth-stack { display: flex; flex-direction: column; gap: 9px; }
    .divider {
      display: flex; align-items: center; gap: 12px;
      margin: 18px 0; font-size: 12px; color: var(--ink-3);
    }
    .divider::before, .divider::after { content: ""; flex: 1; height: 1px; background: var(--border); }

    /* Form Controls */
    .input, .select, .textarea {
      width: 100%; height: 40px; padding: 0 12px;
      border-radius: 10px; border: 1px solid var(--border-strong);
      background: var(--inset); color: var(--ink);
      font: inherit; font-size: 13.5px; outline: none;
      transition: border-color 130ms ease, background 130ms ease;
    }
    .input:focus, .select:focus, .textarea:focus {
      border-color: var(--ink); background: var(--surface);
    }
    .textarea { height: auto; padding: 11px 12px; font-family: var(--mono); font-size: 12px; line-height: 1.55; resize: vertical; }
    .field-row { display: flex; gap: 8px; }
    .field-group { display: flex; flex-direction: column; gap: 10px; }

    /* Feedback Banner */
    .msg {
      margin-top: 12px; padding: 10px 12px; border-radius: 10px;
      font-size: 12.5px; line-height: 1.5; display: none;
    }
    .msg.show { display: block; }
    .msg.ok { background: var(--ok-soft); color: var(--ok); }
    .msg.err { background: var(--err-soft); color: var(--err); }

    /* Console Header & KPI Strip */
    .section-head {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      margin-bottom: 20px; flex-wrap: wrap;
    }
    .section-title {
      display: inline-flex; align-items: center; gap: 8px;
      margin: 0; font-size: 22px; font-weight: 600; letter-spacing: -0.03em;
    }
    .section-actions { display: flex; align-items: center; gap: 8px; }

    /* Info Tooltip (hidden by default per UI spec) */
    .info-tip { position: relative; display: inline-flex; align-items: center; }
    .info-btn {
      width: 20px; height: 20px; border-radius: 50%; border: 1px solid var(--border-strong);
      background: transparent; color: var(--ink-3); font-size: 11px; font-weight: 600;
      display: inline-grid; place-items: center; cursor: pointer; padding: 0;
    }
    .info-btn:hover, .info-btn:focus-visible { color: var(--ink); border-color: var(--ink); outline: none; }
    .info-pop {
      position: absolute; left: 0; top: 28px; z-index: 20; width: 290px;
      padding: 10px 12px; border-radius: 11px;
      background: var(--surface); border: 1px solid var(--border-strong);
      box-shadow: var(--shadow-card); font-size: 12px; font-weight: 400;
      line-height: 1.55; color: var(--ink-2); letter-spacing: 0;
      opacity: 0; pointer-events: none; transform: translateY(-4px);
      transition: opacity 140ms ease, transform 140ms ease;
    }
    .info-tip:hover .info-pop, .info-tip:focus-within .info-pop {
      opacity: 1; pointer-events: auto; transform: translateY(0);
    }

    /* Hairline KPI Strip */
    .kpi-strip {
      display: grid; grid-template-columns: repeat(3, 1fr);
      border: 1px solid var(--border); border-radius: 14px;
      background: var(--surface); overflow: hidden;
      margin-bottom: 24px;
    }
    .kpi-cell {
      padding: 16px 20px; display: flex; flex-direction: column; gap: 4px;
    }
    .kpi-cell + .kpi-cell { border-left: 1px solid var(--border); }
    .kpi-label { font-size: 12px; color: var(--ink-3); }
    .kpi-val {
      font-size: 24px; font-weight: 600; letter-spacing: -0.03em;
      font-variant-numeric: tabular-nums;
    }

    /* Device Card Grid */
    .device-grid {
      display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px;
    }
    .device-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 18px;
      display: flex; flex-direction: column; gap: 14px;
      box-shadow: inset 0 1px 0 var(--specular);
      transition: border-color 140ms ease, box-shadow 140ms ease;
    }
    .device-card:hover {
      border-color: var(--border-strong);
      box-shadow: var(--shadow-card), inset 0 1px 0 var(--specular);
    }
    .device-top { display: flex; align-items: flex-start; gap: 12px; }
    .device-glyph {
      width: 38px; height: 38px; border-radius: 10px; flex-shrink: 0;
      background: var(--inset); border: 1px solid var(--border);
      display: grid; place-items: center; color: var(--ink);
    }
    .device-glyph svg { width: 18px; height: 18px; }
    .device-info { min-width: 0; flex: 1; }
    .device-name-row { display: flex; align-items: center; gap: 8px; }
    .device-name {
      font-size: 15px; font-weight: 600; letter-spacing: -0.015em;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .status-pill {
      display: inline-flex; align-items: center; gap: 5px;
      font-size: 11.5px; font-weight: 500; padding: 2px 8px; border-radius: 999px;
      background: var(--inset); color: var(--ink-3); flex-shrink: 0;
    }
    .status-pill.on { background: var(--ok-soft); color: var(--ok); }
    .dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
    .device-sub {
      margin-top: 3px; font-size: 12px; color: var(--ink-3);
      font-family: var(--mono); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .cap-row { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip {
      font-size: 11.5px; color: var(--ink-2);
      padding: 3px 9px; border-radius: 999px;
      background: var(--inset); border: 1px solid var(--border);
    }
    .chip.ok { background: var(--ok-soft); color: var(--ok); border-color: transparent; }
    .chip.warn { background: var(--warn-soft); color: var(--warn); border-color: transparent; }
    .device-actions {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding-top: 12px; border-top: 1px solid var(--border);
    }
    .device-actions-left { display: flex; align-items: center; gap: 8px; }

    /* MCP Hub View */
    .endpoint-bar {
      display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
      padding: 16px 18px; border-radius: 16px;
      background: var(--surface); border: 1px solid var(--border);
      margin-bottom: 20px;
      box-shadow: inset 0 1px 0 var(--specular);
    }
    .endpoint-left { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1; }
    .endpoint-label { font-size: 12px; color: var(--ink-3); }
    .endpoint-url {
      font-family: var(--mono); font-size: 13.5px; color: var(--ink);
      overflow-wrap: anywhere;
    }
    .grants-card {
      background: var(--surface); border: 1px solid var(--border); border-radius: 16px;
      overflow: hidden;
    }
    .grant-row {
      display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
      padding: 15px 18px;
    }
    .grant-row + .grant-row { border-top: 1px solid var(--border); }
    .grant-main { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 5px; }
    .grant-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 14px; font-weight: 550; }
    .grant-meta { font-size: 12px; color: var(--ink-3); font-family: var(--mono); display: flex; gap: 10px; flex-wrap: wrap; }
    .grant-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }

    /* Empty State (1 sentence + 1 CTA per UI spec) */
    .empty-state {
      padding: 44px 24px; text-align: center;
      border-radius: 16px; border: 1px dashed var(--border-strong);
      background: var(--surface);
      display: flex; flex-direction: column; align-items: center; gap: 14px;
    }
    .empty-state p { margin: 0; font-size: 14px; color: var(--ink-2); }

    /* Modal Dialogs (Favonis tactile elevation) */
    dialog.modal {
      width: min(560px, calc(100vw - 24px));
      max-height: 90dvh;
      margin: auto; padding: 0;
      border: 0; border-radius: 20px;
      background: var(--surface); color: var(--ink);
      box-shadow: var(--shadow-modal);
      overflow: hidden;
    }
    dialog.modal::backdrop {
      background: rgba(0, 0, 0, 0.42);
      backdrop-filter: blur(6px);
      -webkit-backdrop-filter: blur(6px);
    }
    .modal-head {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      padding: 18px 22px; border-bottom: 1px solid var(--border);
    }
    .modal-head h2 { margin: 0; font-size: 16px; font-weight: 600; letter-spacing: -0.02em; }
    .modal-body {
      padding: 20px 22px; overflow-y: auto; max-height: calc(90dvh - 64px);
      display: flex; flex-direction: column; gap: 16px;
    }
    .form-label {
      display: flex; flex-direction: column; gap: 6px;
      font-size: 12.5px; font-weight: 500; color: var(--ink-2);
    }
    .preset-row { display: flex; flex-wrap: wrap; gap: 6px; }
    .preset-pill {
      height: 32px; padding: 0 12px; border-radius: 999px;
      border: 1px solid var(--border-strong); background: var(--inset); color: var(--ink-2);
      font: inherit; font-size: 12.5px; font-weight: 500; cursor: pointer;
      transition: all 120ms ease;
    }
    .preset-pill.active {
      background: var(--accent); color: var(--accent-ink); border-color: transparent;
    }

    /* Tool Picker inside Node-Direct MCP */
    .tool-box {
      border: 1px solid var(--border); border-radius: 12px; background: var(--inset);
      padding: 12px; display: flex; flex-direction: column; gap: 10px;
    }
    .tool-list { max-height: 22dvh; overflow-y: auto; display: flex; flex-direction: column; }
    .tool-item {
      display: flex; align-items: center; gap: 10px; padding: 7px 4px;
      border-bottom: 1px solid var(--border); font-size: 13px; cursor: pointer;
    }
    .tool-item:last-child { border-bottom: 0; }
    .tool-item input { width: 15px; height: 15px; margin: 0; flex-shrink: 0; }
    .tool-item small { display: block; font-size: 11.5px; color: var(--ink-3); }

    /* One-Time Copy Secret Panel */
    .secret-notice {
      padding: 10px 12px; border-radius: 10px;
      background: var(--warn-soft); color: var(--warn);
      font-size: 12.5px; font-weight: 500;
    }
    .copy-field {
      display: flex; align-items: center; gap: 8px;
      padding: 8px 10px; border-radius: 10px;
      background: var(--inset); border: 1px solid var(--border);
    }
    .copy-field code {
      flex: 1; min-width: 0; font-family: var(--mono); font-size: 12px;
      color: var(--ink); overflow-wrap: anywhere; user-select: all;
    }
    .format-tabs {
      display: inline-flex; gap: 3px; padding: 3px; border-radius: 10px;
      background: var(--inset); border: 1px solid var(--border);
      width: fit-content;
    }
    .format-tab {
      border: 0; background: transparent; color: var(--ink-2);
      height: 28px; padding: 0 11px; border-radius: 7px;
      font: inherit; font-size: 12px; font-weight: 500; cursor: pointer;
    }
    .format-tab.active { background: var(--surface); color: var(--ink); box-shadow: 0 1px 2px rgba(0,0,0,0.08); }
    .steps-ol { margin: 0; padding-left: 18px; font-size: 13px; color: var(--ink-2); line-height: 1.75; }

    /* Toast */
    .toast {
      position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%) translateY(10px);
      z-index: 80; padding: 9px 16px; border-radius: 999px;
      background: var(--accent); color: var(--accent-ink);
      font-size: 12.5px; font-weight: 500; opacity: 0; pointer-events: none;
      transition: opacity 150ms ease, transform 150ms ease;
    }
    .toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }

    /* Single Calm Footer */
    .page-footer {
      max-width: 1020px; width: 100%; margin: 0 auto;
      padding: 18px 24px 28px;
      border-top: 1px solid var(--border);
      display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
      font-size: 12px; color: var(--ink-3);
    }
    .page-footer a { color: var(--ink-2); text-decoration: none; }
    .page-footer a:hover { color: var(--ink); }

    @media (max-width: 720px) {
      .topbar-inner { padding: 0 14px; grid-template-columns: auto 1fr auto; }
      .brand span { display: none; }
      .user-email { display: none; }
      .stage { padding: 20px 14px 36px; }
      .device-grid { grid-template-columns: 1fr; }
      .kpi-strip { grid-template-columns: 1fr; }
      .kpi-cell + .kpi-cell { border-left: 0; border-top: 1px solid var(--border); }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="/">
        <img src="/assets/app-icon.png" alt="PiPiBot" />
        <span>PiPiBot</span>
      </a>

      <nav id="consoleNav" class="seg-nav" hidden aria-label="主导航">
        <button class="seg-btn active" data-tab="devices" type="button">
          <span>设备</span>
          <span class="seg-count" id="navDeviceCount">0</span>
        </button>
        <button class="seg-btn" data-tab="mcp" type="button">
          <span>MCP</span>
          <span class="seg-count" id="navMcpCount">0</span>
        </button>
      </nav>

      <div class="nav-right">
        <button class="btn icon ghost" id="themeBtn" type="button" title="切换外观" aria-label="切换外观">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
        </button>
        <a id="downloadNavLink" class="btn sm ghost" href="/download">下载客户端</a>
        <div id="userChip" hidden style="display:flex;align-items:center;gap:6px;">
          <span id="userLabel" class="user-email"></span>
          <button class="btn sm ghost" id="logoutBtn" type="button">退出</button>
        </div>
      </div>
    </div>
  </header>

  <main id="stage" class="stage centered">
    <!-- CLI / Mac Device Code Approval Banner -->
    <div id="deviceCodeBanner" class="code-banner" hidden>
      <div>
        <div style="font-size:12px;color:var(--ink-2);">设备登录授权码</div>
        <div id="deviceCodeDisplay" class="code-val"></div>
      </div>
      <button id="approveDeviceBtn" class="btn primary sm" hidden type="button">确认授权</button>
    </div>

    <!-- Pre-Login Card -->
    <section id="loginCard" class="login-card">
      <div class="login-head">
        <img src="/assets/app-icon.png" alt="PiPiBot" />
        <h1>登录 PiPiBot</h1>
      </div>

      <div id="oauthStack" class="oauth-stack">
        <button class="btn full" id="btnGoogle" type="button">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
          <span>使用 Google 继续</span>
        </button>
        <button class="btn full" id="btnGithub" type="button">
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.1.78-.25.78-.55 0-.27-.01-1.16-.02-2.1-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.03 11.03 0 0 1 5.79 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.69 5.39-5.26 5.68.41.36.78 1.06.78 2.14 0 1.55-.01 2.79-.01 3.17 0 .31.21.66.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z"/></svg>
          <span>使用 GitHub 继续</span>
        </button>
        <button class="btn full" id="btnApple" hidden type="button">
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z"/></svg>
          <span>使用 Apple 继续</span>
        </button>
      </div>

      <div id="oauthDivider" class="divider">或使用邮箱</div>

      <div class="field-group">
        <div class="field-row">
          <input id="emailInput" class="input" type="email" placeholder="输入邮箱地址" autocomplete="email" />
          <button id="sendOtpBtn" class="btn" type="button" style="flex-shrink:0;">获取验证码</button>
        </div>
        <div id="otpRow" class="field-row" hidden>
          <input id="otpInput" class="input" type="text" inputmode="numeric" maxlength="6" placeholder="6 位验证码" />
          <button id="verifyOtpBtn" class="btn primary" type="button" style="flex-shrink:0;">登录</button>
        </div>
      </div>

      <div id="loginMsg" class="msg"></div>
    </section>

    <!-- Authenticated Console -->
    <div id="consoleView" hidden>
      <div id="globalMsg" class="msg" style="margin-top:0;margin-bottom:16px;"></div>

      <!-- View 1: My Devices -->
      <section id="viewDevices">
        <div class="section-head">
          <h1 class="section-title">我的设备</h1>
          <div class="section-actions">
            <button class="btn sm" id="refreshBtn" type="button">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>
              <span>刷新</span>
            </button>
            <button class="btn sm primary" id="openAddDeviceBtn" type="button">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
              <span>添加设备</span>
            </button>
          </div>
        </div>

        <div class="kpi-strip">
          <div class="kpi-cell">
            <span class="kpi-label">在线设备</span>
            <span class="kpi-val" id="kpiOnline">0</span>
          </div>
          <div class="kpi-cell">
            <span class="kpi-label">已绑设备</span>
            <span class="kpi-val" id="kpiTotal">0</span>
          </div>
          <div class="kpi-cell">
            <span class="kpi-label">已签发 MCP</span>
            <span class="kpi-val" id="kpiMcp">0</span>
          </div>
        </div>

        <div id="deviceGrid" class="device-grid"></div>

        <div id="emptyDevices" class="empty-state" hidden>
          <p>还没有绑定任何设备。</p>
          <button class="btn primary" id="emptyAddDeviceBtn" type="button">添加设备</button>
        </div>
      </section>

      <!-- View 2: MCP Connection Center -->
      <section id="viewMcp" hidden>
        <div class="section-head">
          <h1 class="section-title">
            <span>MCP 连接</span>
            <span class="info-tip">
              <button class="info-btn" type="button" aria-label="关于 MCP">i</button>
              <span class="info-pop">签发 MCP 密钥后，可将你的 Mac、Linux 或云端设备直接接入 ChatGPT、Claude 或 Cursor。在线 CLI 节点支持设备直连与工具级白名单。</span>
            </span>
          </h1>
          <div class="section-actions">
            <button class="btn sm primary" id="openIssueMcpBtn" type="button">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
              <span>签发 MCP 密钥</span>
            </button>
          </div>
        </div>

        <div class="endpoint-bar">
          <div class="endpoint-left">
            <span class="endpoint-label">统一 MCP 网关地址</span>
            <span class="endpoint-url" id="hubEndpointUrl"></span>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button class="btn sm" id="copyHubUrlBtn" type="button">复制地址</button>
            <button class="btn sm primary" id="issueHubKeyBtn" type="button">签发网关密钥</button>
          </div>
        </div>

        <div id="grantsCard" class="grants-card" hidden>
          <div id="grantsList"></div>
        </div>

        <div id="emptyMcp" class="empty-state" hidden>
          <p>尚未签发任何 MCP 密钥。</p>
          <button class="btn primary" id="emptyIssueMcpBtn" type="button">签发 MCP 密钥</button>
        </div>
      </section>
    </div>
  </main>

  <footer class="page-footer">
    <span>PiPiBot · 请仅向可信的 AI 客户端签发设备控制密钥，可随时一键撤销。</span>
    <div style="display:flex;gap:14px;">
      <a href="/download">客户端下载</a>
      <a href="/">官网首页</a>
    </div>
  </footer>

  <!-- Modal 1: Issue MCP Key (ChatGPT / Claude / Cursor) -->
  <dialog id="mcpModal" class="modal" aria-labelledby="mcpModalTitle">
    <div class="modal-head">
      <h2 id="mcpModalTitle">签发 MCP 密钥</h2>
      <button class="btn icon ghost" id="mcpCloseBtn" type="button" aria-label="关闭">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    </div>

    <div class="modal-body">
      <div id="mcpModalMsg" class="msg" style="margin-top:0;"></div>

      <!-- Step 1: Configuration Form -->
      <form id="mcpIssueForm" class="field-group">
        <div class="form-label">
          <span>目标客户端</span>
          <div class="preset-row" id="clientPresetRow">
            <button type="button" class="preset-pill active" data-preset="chatgpt">ChatGPT</button>
            <button type="button" class="preset-pill" data-preset="claude">Claude</button>
            <button type="button" class="preset-pill" data-preset="cursor">Cursor</button>
            <button type="button" class="preset-pill" data-preset="claude-code">Claude Code</button>
            <button type="button" class="preset-pill" data-preset="custom">自定义</button>
          </div>
        </div>

        <label class="form-label">
          <span>授权名称</span>
          <input id="mcpKeyName" class="input" type="text" required maxlength="64" placeholder="chatgpt-mac" autocomplete="off" />
        </label>

        <label class="form-label">
          <span>授权设备</span>
          <select id="mcpTargetDevice" class="select"></select>
        </label>

        <label class="form-label">
          <span>权限级别</span>
          <select id="mcpScopeSelect" class="select">
            <option value="control">完整控制（执行命令、读写文件与工具调用）</option>
            <option value="observe">只读查看（仅查看设备信息、文件与会话）</option>
            <option value="custom" id="mcpCustomOpt" hidden>自选工具（按设备工具白名单精确授权）</option>
          </select>
        </label>

        <div id="mcpToolPicker" class="tool-box" hidden>
          <div class="field-row">
            <input id="mcpToolSearch" class="input" type="text" placeholder="搜索工具" style="height:34px;" />
            <button type="button" class="btn sm" id="mcpSelectAllBtn">全选</button>
            <button type="button" class="btn sm ghost" id="mcpClearToolsBtn">清空</button>
          </div>
          <div id="mcpToolList" class="tool-list"></div>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:4px;">
          <button type="button" class="btn ghost" id="mcpCancelBtn">取消</button>
          <button type="submit" class="btn primary" id="mcpSubmitBtn">生成密钥</button>
        </div>
      </form>

      <!-- Step 2: One-Time Secret Copy Sheet -->
      <div id="mcpSecretView" class="field-group" hidden>
        <div class="secret-notice">密钥仅显示一次，请立即复制到你的客户端中。</div>

        <div class="format-tabs" id="secretFormatTabs">
          <button type="button" class="format-tab active" data-fmt="chatgpt">ChatGPT</button>
          <button type="button" class="format-tab" data-fmt="json">Claude / Cursor JSON</button>
          <button type="button" class="format-tab" data-fmt="cli">Claude Code CLI</button>
        </div>

        <div id="fmtChatgpt" class="field-group">
          <div class="form-label">
            <span>MCP 服务器 URL</span>
            <div class="copy-field">
              <code id="secretUrlCode"></code>
              <button type="button" class="btn sm" id="copySecretUrlBtn">复制</button>
            </div>
          </div>
          <div class="form-label">
            <span>Bearer Token</span>
            <div class="copy-field">
              <code id="secretTokenCode"></code>
              <button type="button" class="btn sm primary" id="copySecretTokenBtn">复制</button>
            </div>
          </div>
          <ol class="steps-ol">
            <li>打开 ChatGPT → 设置 → 连接器（Connectors）→ 创建自定义 MCP</li>
            <li>粘贴上方服务器 URL，鉴权方式选择 Bearer Token 并粘贴密钥</li>
          </ol>
        </div>

        <div id="fmtJson" class="field-group" hidden>
          <textarea id="secretJsonArea" class="textarea" rows="9" readonly></textarea>
          <div style="display:flex;justify-content:flex-end;">
            <button type="button" class="btn primary sm" id="copySecretJsonBtn">复制 JSON 配置</button>
          </div>
        </div>

        <div id="fmtCli" class="field-group" hidden>
          <textarea id="secretCliArea" class="textarea" rows="3" readonly></textarea>
          <div style="display:flex;justify-content:flex-end;">
            <button type="button" class="btn primary sm" id="copySecretCliBtn">复制 CLI 命令</button>
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;padding-top:4px;border-top:1px solid var(--border);">
          <button type="button" class="btn" id="mcpSecretDoneBtn">我已保存，完成</button>
        </div>
      </div>
    </div>
  </dialog>

  <!-- Modal 2: Add Device -->
  <dialog id="addDeviceModal" class="modal" aria-labelledby="addDeviceTitle">
    <div class="modal-head">
      <h2 id="addDeviceTitle">添加设备</h2>
      <button class="btn icon ghost" id="addDeviceCloseBtn" type="button" aria-label="关闭">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    </div>
    <div class="modal-body">
      <div class="format-tabs" id="addDeviceTabs">
        <button type="button" class="format-tab active" data-addtab="mac">Mac 客户端</button>
        <button type="button" class="format-tab" data-addtab="cli">命令行 / Linux / 服务器</button>
      </div>

      <div id="addTabMac" class="field-group">
        <ol class="steps-ol">
          <li>下载并安装 PiPiBot Mac 客户端</li>
          <li>打开 <b>设置 → 连接与设备</b>，登录当前账号即可自动上线</li>
        </ol>
        <div style="display:flex;justify-content:flex-end;">
          <a class="btn primary" href="/download">前往下载 Mac 客户端</a>
        </div>
      </div>

      <div id="addTabCli" class="field-group" hidden>
        <label class="form-label">
          <span>设备系统</span>
          <select id="installPlatform" class="select">
            <option value="unix">macOS / Linux（支持节点直连 MCP）</option>
            <option value="windows">Windows（Node.js 22.6+）</option>
            <option value="edge">路由器 / 树莓派 / 嵌入式设备</option>
          </select>
        </label>
        <textarea id="cliInstallCmd" class="textarea" rows="3" readonly></textarea>
        <div style="display:flex;justify-content:flex-end;">
          <button type="button" class="btn primary" id="copyCliCmdBtn">复制安装命令</button>
        </div>
      </div>
    </div>
  </dialog>

  <div id="toast" class="toast" role="status" aria-live="polite"></div>

  <script>
    const params = new URLSearchParams(location.search);
    const pendingUserCode = (params.get('code') || '').trim().toUpperCase();
    const justApproved = params.get('approved') === '1';
    const setupParam = params.get('setup') || '';
    const initialTabParam = params.get('tab') === 'mcp' || location.pathname === '/mcp-hub' ? 'mcp' : 'devices';

    const state = {
      user: null,
      devices: [],
      managedNodes: {},
      hubKeys: [],
      nodeGrantsByHost: {},
      activeTab: initialTabParam,
      selectedPreset: 'chatgpt',
      nodeTools: [],
      selectedTools: new Set(),
      activeSecret: null,
    };

    const $ = (id) => document.getElementById(id);

    // Theme persistence
    function applyTheme(theme) {
      if (theme === 'dark' || theme === 'light') {
        document.documentElement.setAttribute('data-theme', theme);
        localStorage.setItem('pipibot_theme', theme);
      } else {
        document.documentElement.removeAttribute('data-theme');
      }
    }
    const savedTheme = localStorage.getItem('pipibot_theme');
    if (savedTheme) applyTheme(savedTheme);
    $('themeBtn').onclick = () => {
      const cur = document.documentElement.getAttribute('data-theme') ||
        (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      applyTheme(cur === 'dark' ? 'light' : 'dark');
    };

    function toast(text) {
      const el = $('toast');
      el.textContent = text;
      el.classList.add('show');
      clearTimeout(toast._t);
      toast._t = setTimeout(() => el.classList.remove('show'), 2000);
    }

    function showMsg(id, text, kind) {
      const el = $(id);
      if (!el) return;
      if (!text) { el.className = 'msg'; el.textContent = ''; return; }
      el.textContent = text;
      el.className = 'msg show ' + (kind || '');
    }

    function escapeHtml(s) {
      return String(s || '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
    }

    async function copyText(text, label) {
      try {
        await navigator.clipboard.writeText(text);
        toast(label || '已复制');
      } catch {
        toast('请手动选择并复制');
      }
    }

    function authHeaders(extra) {
      const token = localStorage.getItem('pipibot_access_token') || '';
      return Object.assign({}, extra || {}, token ? { Authorization: 'Bearer ' + token } : {});
    }

    function platformSvg(p) {
      if (p === 'ios') {
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2" width="10" height="20" rx="2.5"/><path d="M11 18h2"/></svg>';
      }
      if (p === 'linux') {
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>';
      }
      return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/></svg>';
    }

    // Navigation Tabs
    function setTab(tab) {
      state.activeTab = tab === 'mcp' ? 'mcp' : 'devices';
      for (const btn of document.querySelectorAll('#consoleNav .seg-btn')) {
        btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
      }
      $('viewDevices').hidden = state.activeTab !== 'devices';
      $('viewMcp').hidden = state.activeTab !== 'mcp';
    }
    for (const btn of document.querySelectorAll('#consoleNav .seg-btn')) {
      btn.onclick = () => setTab(btn.dataset.tab);
    }

    // Device Flow Banner
    if (pendingUserCode) {
      $('deviceCodeBanner').hidden = false;
      $('deviceCodeDisplay').textContent = pendingUserCode;
    }

    // OAuth & Email OTP
    async function loadProviders() {
      try {
        const p = await (await fetch('/api/auth/providers')).json();
        $('btnApple').hidden = !p.apple;
        $('btnGithub').hidden = !p.github;
        $('btnGoogle').hidden = !p.google;
        const anyOAuth = Boolean(p.apple || p.github || p.google);
        $('oauthStack').hidden = !anyOAuth;
        $('oauthDivider').hidden = !anyOAuth;
      } catch {}
    }

    function startOAuth(provider) {
      const q = new URLSearchParams({ redirect: '/devices' });
      if (pendingUserCode) q.set('code', pendingUserCode);
      location.href = '/api/auth/oauth/' + provider + '/start?' + q.toString();
    }
    $('btnGoogle').onclick = () => startOAuth('google');
    $('btnGithub').onclick = () => startOAuth('github');
    $('btnApple').onclick = () => startOAuth('apple');

    let otpTimer = null;
    $('sendOtpBtn').onclick = async () => {
      const email = $('emailInput').value.trim();
      if (!email) return showMsg('loginMsg', '请输入有效的邮箱地址', 'err');
      const btn = $('sendOtpBtn');
      btn.disabled = true;
      btn.textContent = '发送中…';
      try {
        const data = await (await fetch('/api/auth/email/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        })).json();
        if (!data.ok) {
          btn.disabled = false;
          btn.textContent = '获取验证码';
          return showMsg('loginMsg', data.error || '发送失败', 'err');
        }
        $('otpRow').hidden = false;
        $('otpInput').focus();
        showMsg('loginMsg', '验证码已发送' + (data.devCode ? '（测试码：' + data.devCode + '）' : ''), 'ok');
        let sec = 60;
        btn.textContent = sec + 's';
        clearInterval(otpTimer);
        otpTimer = setInterval(() => {
          sec -= 1;
          if (sec <= 0) {
            clearInterval(otpTimer);
            btn.disabled = false;
            btn.textContent = '重新发送';
          } else {
            btn.textContent = sec + 's';
          }
        }, 1000);
      } catch {
        btn.disabled = false;
        btn.textContent = '获取验证码';
        showMsg('loginMsg', '网络异常，请重试', 'err');
      }
    };

    async function verifyOtp() {
      const email = $('emailInput').value.trim();
      const code = $('otpInput').value.trim();
      if (!code) return showMsg('loginMsg', '请输入 6 位验证码', 'err');
      $('verifyOtpBtn').disabled = true;
      try {
        const data = await (await fetch('/api/auth/email/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, code, clientLabel: 'Web Console' }),
        })).json();
        if (!data.ok) {
          showMsg('loginMsg', data.error || '验证码不正确', 'err');
        } else {
          localStorage.setItem('pipibot_access_token', data.accessToken);
          await refreshMe();
          if (pendingUserCode) await approveDeviceCode();
        }
      } catch {
        showMsg('loginMsg', '验证失败，请重试', 'err');
      } finally {
        $('verifyOtpBtn').disabled = false;
      }
    }
    $('verifyOtpBtn').onclick = verifyOtp;
    $('otpInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') verifyOtp(); });

    async function approveDeviceCode() {
      if (!pendingUserCode) return;
      const data = await (await fetch('/api/auth/device/approve', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ userCode: pendingUserCode }),
      })).json();
      if (data.ok) {
        $('approveDeviceBtn').hidden = true;
        showMsg('globalMsg', '设备授权码 ' + pendingUserCode + ' 已确认，可返回客户端继续使用。', 'ok');
      } else {
        showMsg('globalMsg', data.error || '授权失败', 'err');
      }
    }
    $('approveDeviceBtn').onclick = approveDeviceCode;

    // Fetch Account, Devices & All MCP Grants
    async function refreshMe() {
      let res = await fetch('/api/auth/me', { headers: authHeaders() });
      if (localStorage.getItem('pipibot_access_token') && res.status === 401) {
        localStorage.removeItem('pipibot_access_token');
        res = await fetch('/api/auth/me');
      }
      if (!res.ok) {
        state.user = null;
        $('stage').classList.add('centered');
        $('loginCard').hidden = false;
        $('consoleView').hidden = true;
        $('consoleNav').hidden = true;
        $('userChip').hidden = true;
        $('downloadNavLink').hidden = false;
        return;
      }
      const data = await res.json();
      if (data.accessToken) localStorage.setItem('pipibot_access_token', data.accessToken);
      state.user = data.user;
      state.devices = data.devices || [];
      state.managedNodes = data.managedNodes || {};
      state.hubKeys = data.mcpKeys || [];

      $('stage').classList.remove('centered');
      $('loginCard').hidden = true;
      $('consoleView').hidden = false;
      $('consoleNav').hidden = false;
      $('userChip').hidden = false;
      $('downloadNavLink').hidden = true;
      $('userLabel').textContent = data.user.email || data.user.displayName;
      $('hubEndpointUrl').textContent = location.origin + '/mcp';

      if (pendingUserCode && !justApproved) {
        $('approveDeviceBtn').hidden = false;
      } else if (justApproved && pendingUserCode) {
        showMsg('globalMsg', '设备 ' + pendingUserCode + ' 已完成授权。', 'ok');
      }

      setTab(state.activeTab);
      renderDevices();
      await fetchNodeGrants();
      renderMcpGrants();
      updateCounters();

      if (setupParam === 'add' || setupParam === 'home') {
        openAddDeviceModal('cli');
      }
    }

    async function fetchNodeGrants() {
      state.nodeGrantsByHost = {};
      const managedHosts = state.devices.filter((d) => state.managedNodes[d.hostId]?.mcpAdmin);
      await Promise.all(managedHosts.map(async (dev) => {
        try {
          const res = await fetch('/api/devices/' + encodeURIComponent(dev.hostId) + '/mcp', {
            headers: authHeaders(), cache: 'no-store',
          });
          if (!res.ok) return;
          const data = await res.json();
          state.nodeGrantsByHost[dev.hostId] = data.grants || [];
        } catch {}
      }));
    }

    function totalGrantCount() {
      let nodeCount = 0;
      for (const list of Object.values(state.nodeGrantsByHost)) nodeCount += list.length;
      return state.hubKeys.length + nodeCount;
    }

    function updateCounters() {
      const online = state.devices.filter((d) => d.isOnline).length;
      const grants = totalGrantCount();
      $('kpiOnline').textContent = String(online);
      $('kpiTotal').textContent = String(state.devices.length);
      $('kpiMcp').textContent = String(grants);
      $('navDeviceCount').textContent = online + '/' + state.devices.length;
      $('navMcpCount').textContent = String(grants);
    }

    function renderDevices() {
      const grid = $('deviceGrid');
      grid.innerHTML = '';
      $('emptyDevices').hidden = state.devices.length > 0;
      if (!state.devices.length) return;

      for (const dev of state.devices) {
        const managed = state.managedNodes[dev.hostId];
        const directMcp = Boolean(managed?.mcpAdmin);
        const endpoint = directMcp ? (location.origin + '/mcp/' + dev.hostId) : (location.origin + '/mcp');
        const caps = (dev.capabilities || []).slice(0, 4);

        const card = document.createElement('article');
        card.className = 'device-card';
        card.innerHTML =
          '<div class="device-top">' +
            '<div class="device-glyph">' + platformSvg(dev.platform) + '</div>' +
            '<div class="device-info">' +
              '<div class="device-name-row">' +
                '<span class="device-name">' + escapeHtml(dev.name) + '</span>' +
                '<span class="status-pill ' + (dev.isOnline ? 'on' : '') + '"><span class="dot"></span>' + (dev.isOnline ? '在线' : '离线') + '</span>' +
              '</div>' +
              '<div class="device-sub">' + escapeHtml(dev.platform.toUpperCase()) + ' · ' + escapeHtml(dev.hostId) + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="cap-row">' +
            '<span class="chip ' + (directMcp ? 'ok' : '') + '">' + (directMcp ? '节点直连 MCP' : '统一网关 MCP') + '</span>' +
            caps.map((c) => '<span class="chip">' + escapeHtml(c) + '</span>').join('') +
          '</div>' +
          '<div class="device-actions">' +
            '<div class="device-actions-left">' +
              '<button type="button" class="btn sm primary act-mcp">签发 MCP</button>' +
              '<button type="button" class="btn sm ghost act-copy">复制地址</button>' +
            '</div>' +
            '<button type="button" class="btn sm danger act-del">移除</button>' +
          '</div>';

        card.querySelector('.act-mcp').onclick = () => openMcpModal(dev.hostId);
        card.querySelector('.act-copy').onclick = () => copyText(endpoint, 'MCP 地址已复制');
        card.querySelector('.act-del').onclick = async () => {
          if (!confirm('移除设备「' + dev.name + '」？')) return;
          await fetch('/api/devices/' + encodeURIComponent(dev.id), { method: 'DELETE', headers: authHeaders() });
          toast('已移除设备');
          await refreshMe();
        };
        grid.appendChild(card);
      }
    }

    function deviceNameByHost(hostId) {
      if (!hostId) return '全部设备';
      const found = state.devices.find((d) => d.hostId === hostId);
      return found ? found.name : hostId;
    }

    function renderMcpGrants() {
      const list = $('grantsList');
      list.innerHTML = '';
      const rows = [];

      // 1. Node-direct MCP grants (zero-trust per-device)
      for (const [hostId, grants] of Object.entries(state.nodeGrantsByHost)) {
        for (const g of grants) {
          rows.push({
            kind: 'node',
            hostId,
            name: g.name,
            deviceLabel: deviceNameByHost(hostId),
            scopeLabel: g.scope === 'custom' ? ('自选 ' + (g.tools?.length || 0) + ' 项工具') : (g.scope === 'control' ? '完整控制' : '只读查看'),
            modeLabel: '节点直连',
            endpoint: location.origin + '/mcp/' + hostId,
            detail: g.tools ? g.tools.slice(0, 6).join(' · ') : '',
          });
        }
      }

      // 2. Account / Device-pinned Hub MCP Keys
      for (const k of state.hubKeys) {
        rows.push({
          kind: 'hub',
          id: k.id,
          name: k.name,
          preset: k.clientPreset,
          deviceLabel: deviceNameByHost(k.targetHostId),
          scopeLabel: k.scope === 'observe' ? '只读查看' : '完整控制',
          modeLabel: k.targetHostId ? '设备专属网关' : '统一网关',
          endpoint: location.origin + '/mcp',
          detail: k.tokenPrefix,
        });
      }

      $('grantsCard').hidden = rows.length === 0;
      $('emptyMcp').hidden = rows.length > 0;

      for (const item of rows) {
        const row = document.createElement('div');
        row.className = 'grant-row';
        row.innerHTML =
          '<div class="grant-main">' +
            '<div class="grant-title">' +
              '<span>' + escapeHtml(item.name) + '</span>' +
              '<span class="chip">' + escapeHtml(item.deviceLabel) + '</span>' +
              '<span class="chip ' + (item.modeLabel === '节点直连' ? 'ok' : '') + '">' + escapeHtml(item.modeLabel) + '</span>' +
              '<span class="chip">' + escapeHtml(item.scopeLabel) + '</span>' +
            '</div>' +
            '<div class="grant-meta">' +
              '<span>' + escapeHtml(item.endpoint) + '</span>' +
              (item.detail ? '<span>' + escapeHtml(item.detail) + '</span>' : '') +
            '</div>' +
          '</div>' +
          '<div class="grant-actions">' +
            '<button type="button" class="btn sm ghost act-copy">复制地址</button>' +
            '<button type="button" class="btn sm danger act-revoke">撤销</button>' +
          '</div>';

        row.querySelector('.act-copy').onclick = () => copyText(item.endpoint, 'MCP 地址已复制');
        row.querySelector('.act-revoke').onclick = async () => {
          if (!confirm('撤销「' + item.name + '」的访问权限？')) return;
          if (item.kind === 'hub') {
            await fetch('/api/mcp/keys/' + encodeURIComponent(item.id), { method: 'DELETE', headers: authHeaders() });
          } else {
            await fetch('/api/devices/' + encodeURIComponent(item.hostId) + '/mcp', {
              method: 'PUT',
              headers: authHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({ action: 'revoke', name: item.name }),
            });
          }
          toast('已撤销 ' + item.name);
          await refreshMe();
        };
        list.appendChild(row);
      }
    }

    // Issue MCP Modal
    function setPreset(preset) {
      state.selectedPreset = preset;
      for (const btn of document.querySelectorAll('#clientPresetRow .preset-pill')) {
        btn.classList.toggle('active', btn.dataset.preset === preset);
      }
      const target = $('mcpTargetDevice').value;
      const suffix = target ? '-' + target.slice(0, 6) : '';
      if (preset !== 'custom') {
        $('mcpKeyName').value = preset + suffix;
      }
    }
    for (const btn of document.querySelectorAll('#clientPresetRow .preset-pill')) {
      btn.onclick = () => setPreset(btn.dataset.preset);
    }

    async function loadToolsIfDirect() {
      const hostId = $('mcpTargetDevice').value;
      const isDirect = Boolean(hostId && state.managedNodes[hostId]?.mcpAdmin);
      $('mcpCustomOpt').hidden = !isDirect;
      if (!isDirect && $('mcpScopeSelect').value === 'custom') {
        $('mcpScopeSelect').value = 'control';
      }
      state.nodeTools = [];
      state.selectedTools.clear();
      $('mcpToolPicker').hidden = true;
      if (isDirect) {
        try {
          const res = await fetch('/api/devices/' + encodeURIComponent(hostId) + '/mcp', { headers: authHeaders(), cache: 'no-store' });
          if (res.ok) {
            const data = await res.json();
            state.nodeTools = data.tools || [];
          }
        } catch {}
      }
      renderToolPicker();
    }

    function renderToolPicker() {
      const show = $('mcpScopeSelect').value === 'custom' && state.nodeTools.length > 0;
      $('mcpToolPicker').hidden = !show;
      if (!show) return;
      const q = $('mcpToolSearch').value.trim().toLowerCase();
      const filtered = state.nodeTools.filter((t) => (t.name + ' ' + (t.description || '')).toLowerCase().includes(q));
      const box = $('mcpToolList');
      box.innerHTML = filtered.map((t) =>
        '<label class="tool-item"><input type="checkbox" value="' + escapeHtml(t.name) + '"' + (state.selectedTools.has(t.name) ? ' checked' : '') + '>' +
        '<span>' + escapeHtml(t.command || t.name) + '<small>' + escapeHtml(t.description || t.name) + '</small></span></label>'
      ).join('');
    }
    $('mcpToolList').onchange = (e) => {
      if (e.target.checked) state.selectedTools.add(e.target.value);
      else state.selectedTools.delete(e.target.value);
    };
    $('mcpToolSearch').oninput = renderToolPicker;
    $('mcpSelectAllBtn').onclick = () => { state.nodeTools.forEach((t) => state.selectedTools.add(t.name)); renderToolPicker(); };
    $('mcpClearToolsBtn').onclick = () => { state.selectedTools.clear(); renderToolPicker(); };
    $('mcpScopeSelect').onchange = renderToolPicker;
    $('mcpTargetDevice').onchange = () => {
      setPreset(state.selectedPreset);
      loadToolsIfDirect();
    };

    async function openMcpModal(preselectHostId) {
      showMsg('mcpModalMsg', '');
      $('mcpIssueForm').hidden = false;
      $('mcpSecretView').hidden = true;

      const sel = $('mcpTargetDevice');
      sel.innerHTML = '';
      sel.add(new Option('全部设备（统一网关 /mcp）', ''));
      for (const dev of state.devices) {
        const direct = Boolean(state.managedNodes[dev.hostId]?.mcpAdmin);
        const tag = direct ? '在线 · 节点直连' : (dev.isOnline ? '在线 · 网关路由' : '离线 · 网关锁定');
        sel.add(new Option(dev.name + '（' + tag + '）', dev.hostId));
      }
      sel.value = preselectHostId || '';
      $('mcpScopeSelect').value = 'control';
      setPreset('chatgpt');
      $('mcpModal').showModal();
      await loadToolsIfDirect();
    }

    function showSecretFormat(fmt) {
      for (const btn of document.querySelectorAll('#secretFormatTabs .format-tab')) {
        btn.classList.toggle('active', btn.dataset.fmt === fmt);
      }
      $('fmtChatgpt').hidden = fmt !== 'chatgpt';
      $('fmtJson').hidden = fmt !== 'json';
      $('fmtCli').hidden = fmt !== 'cli';
    }
    for (const btn of document.querySelectorAll('#secretFormatTabs .format-tab')) {
      btn.onclick = () => showSecretFormat(btn.dataset.fmt);
    }

    $('mcpIssueForm').onsubmit = async (e) => {
      e.preventDefault();
      showMsg('mcpModalMsg', '');
      const name = $('mcpKeyName').value.trim();
      const hostId = $('mcpTargetDevice').value;
      const scope = $('mcpScopeSelect').value;
      const isDirect = Boolean(hostId && state.managedNodes[hostId]?.mcpAdmin);

      $('mcpSubmitBtn').disabled = true;
      try {
        let endpointUrl = location.origin + '/mcp';
        let token = '';
        let serverKey = 'pipibot';

        if (isDirect) {
          if (!crypto.subtle) throw new Error('请使用 HTTPS 打开控制台');
          const cleanName = name.replace(/[^A-Za-z0-9_.-]/g, '-').replace(/^[^A-Za-z0-9]+/, 'c') || 'mcp-client';
          token = 'pipi_mcp_' + btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
            .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
          const hashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
          const digest = Array.from(new Uint8Array(hashBuf), (b) => b.toString(16).padStart(2, '0')).join('');
          const tools = scope === 'custom' ? [...state.selectedTools] : undefined;
          if (scope === 'custom' && (!tools || !tools.length)) throw new Error('请至少选择一项工具');
          const res = await fetch('/api/devices/' + encodeURIComponent(hostId) + '/mcp', {
            method: 'PUT',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ action: 'create', name: cleanName, scope, digest, tools }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error === 'mcp_name_taken' ? '该名称已存在，请换一个名称' : (data.error || '签发失败'));
          endpointUrl = location.origin + '/mcp/' + hostId;
          serverKey = 'pipibot-' + hostId.slice(0, 8);
        } else {
          const res = await fetch('/api/mcp/keys', {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              name,
              clientPreset: state.selectedPreset,
              targetHostId: hostId || undefined,
              scope: scope === 'observe' ? 'observe' : 'control',
            }),
          });
          const data = await res.json();
          if (!res.ok || !data.ok) throw new Error(data.error || '签发失败');
          endpointUrl = data.endpointUrl || (location.origin + '/mcp');
          token = data.token;
          serverKey = hostId ? ('pipibot-' + hostId.slice(0, 8)) : 'pipibot';
        }

        state.activeSecret = { endpointUrl, token, serverKey };
        $('secretUrlCode').textContent = endpointUrl;
        $('secretTokenCode').textContent = token;
        $('secretJsonArea').value = JSON.stringify({
          mcpServers: {
            [serverKey]: {
              type: 'http',
              url: endpointUrl,
              headers: { Authorization: 'Bearer ' + token },
            },
          },
        }, null, 2);
        $('secretCliArea').value =
          'claude mcp add --transport http ' + serverKey + ' ' + endpointUrl + ' --header "Authorization: Bearer ' + token + '"';

        const defaultFmt = state.selectedPreset === 'claude-code' ? 'cli' : (state.selectedPreset === 'chatgpt' ? 'chatgpt' : 'json');
        showSecretFormat(defaultFmt);
        $('mcpIssueForm').hidden = true;
        $('mcpSecretView').hidden = false;
        await refreshMe();
      } catch (err) {
        showMsg('mcpModalMsg', err.message || '签发失败，请重试', 'err');
      } finally {
        $('mcpSubmitBtn').disabled = false;
      }
    };

    $('copySecretUrlBtn').onclick = () => copyText($('secretUrlCode').textContent, '服务器 URL 已复制');
    $('copySecretTokenBtn').onclick = () => copyText($('secretTokenCode').textContent, 'Bearer Token 已复制');
    $('copySecretJsonBtn').onclick = () => copyText($('secretJsonArea').value, 'JSON 配置已复制');
    $('copySecretCliBtn').onclick = () => copyText($('secretCliArea').value, 'CLI 命令已复制');
    $('mcpCloseBtn').onclick = $('mcpCancelBtn').onclick = $('mcpSecretDoneBtn').onclick = () => {
      $('secretTokenCode').textContent = '';
      $('secretJsonArea').value = '';
      $('secretCliArea').value = '';
      $('mcpModal').close();
    };

    // Add Device Modal
    function setAddTab(tab) {
      for (const b of document.querySelectorAll('#addDeviceTabs .format-tab')) {
        b.classList.toggle('active', b.dataset.addtab === tab);
      }
      $('addTabMac').hidden = tab !== 'mac';
      $('addTabCli').hidden = tab !== 'cli';
    }
    for (const b of document.querySelectorAll('#addDeviceTabs .format-tab')) {
      b.onclick = () => setAddTab(b.dataset.addtab);
    }

    function updateCliCommand() {
      const p = $('installPlatform').value;
      if (p === 'windows') {
        const code = [
          "const fs=require('fs'),dir=require('os').homedir()+'/.pipibot/bin',file=dir+'/pipibot.ts'",
          "const origin='" + location.origin + "'",
          "const m=await (await fetch(origin+'/cli/version.json')).json()",
          "const data=Buffer.from(await (await fetch(origin+'/cli/pipibot.ts')).arrayBuffer())",
          "if(require('crypto').createHash('sha256').update(data).digest('hex')!==m.artifacts.node.sha256) throw Error('Checksum mismatch')",
          "fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(file,data)",
          "require('child_process').execFileSync(process.execPath,['--experimental-strip-types',file,'up','-d'],{stdio:'inherit',env:{...process.env,PIPIBOT_RELAY_ORIGIN:origin}})"
        ];
        $('cliInstallCmd').value = 'node -e "(async()=>{' + code.join(';') + '})()"';
      } else if (p === 'edge') {
        $('cliInstallCmd').value = 'wget -qO- ' + location.origin + '/install.sh | sh && export PATH="$HOME/.local/bin:$PATH" && pipibot login && pipibot up -d';
      } else {
        $('cliInstallCmd').value = 'curl -fsSL ' + location.origin + '/install.sh | sh && export PATH="$HOME/.local/bin:$PATH" && pipibot login && pipibot up -d';
      }
    }
    $('installPlatform').onchange = updateCliCommand;
    $('copyCliCmdBtn').onclick = () => copyText($('cliInstallCmd').value, '安装命令已复制');

    function openAddDeviceModal(tab) {
      setAddTab(tab || 'mac');
      updateCliCommand();
      $('addDeviceModal').showModal();
    }
    $('openAddDeviceBtn').onclick = () => openAddDeviceModal('mac');
    $('emptyAddDeviceBtn').onclick = () => openAddDeviceModal('mac');
    $('addDeviceCloseBtn').onclick = () => $('addDeviceModal').close();

    // Wire remaining console buttons
    $('refreshBtn').onclick = () => { refreshMe(); toast('状态已刷新'); };
    $('openIssueMcpBtn').onclick = () => openMcpModal('');
    $('emptyIssueMcpBtn').onclick = () => openMcpModal('');
    $('issueHubKeyBtn').onclick = () => openMcpModal('');
    $('copyHubUrlBtn').onclick = () => copyText($('hubEndpointUrl').textContent, '统一网关地址已复制');
    $('logoutBtn').onclick = async () => {
      await fetch('/api/auth/logout', { method: 'POST', headers: authHeaders() });
      localStorage.removeItem('pipibot_access_token');
      await refreshMe();
    };

    loadProviders();
    refreshMe();
  </script>
</body>
</html>`;
}
