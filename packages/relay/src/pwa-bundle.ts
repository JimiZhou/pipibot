/**
 * PiPiBot — Clean-room MIT implementation.
 * Copyright (c) 2026 JimiZhou & PipiBot Contributors. Licensed under the MIT License.
 *
 * @pipibot/relay - pwa-bundle.ts
 * Slimmed-down Web Companion & Manifest:
 * Routes relay web traffic directly to the Favonis-grade Device & MCP Hub Console
 * without bloated browser terminal/chat duplication, while keeping local daemon info clean.
 */

import { renderLoginAndDevicesHTML } from './login-page.ts';

export function renderUniversalManifest(): string {
  return JSON.stringify(
    {
      name: 'PiPiBot Console',
      short_name: 'PiPiBot',
      description: '管理你的多端设备与 MCP 连接密钥',
      start_url: '/devices',
      scope: '/',
      display: 'standalone',
      background_color: '#FCFCFC',
      theme_color: '#141414',
      orientation: 'portrait',
      icons: [
        {
          src: '/icon.svg?v=2',
          sizes: 'any',
          type: 'image/svg+xml',
          purpose: 'any maskable',
        },
      ],
    },
    null,
    2,
  );
}

/**
 * Official "PiPi Halo" Hardware-Robot SVG Icon — 1:1 vector match with `scripts/generate-app-icons.swift`
 * & `PipiBotMarkView.swift`.
 */
export function renderOfficialBrandMarkSVG(size = 28): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024" aria-hidden="true">
  <defs>
    <linearGradient id="pipiField" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#FDFCF9"/>
      <stop offset="55%" stop-color="#F5F2EC"/>
      <stop offset="100%" stop-color="#E8E3D9"/>
    </linearGradient>
    <radialGradient id="pipiHalo" cx="50%" cy="49%" r="44%">
      <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.16"/>
      <stop offset="52%" stop-color="#63F5E6" stop-opacity="0.07"/>
      <stop offset="100%" stop-color="#F5F2EC" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="pipiChassis" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#FFFFFF"/>
      <stop offset="56%" stop-color="#F4F1EA"/>
      <stop offset="100%" stop-color="#DCD6C9"/>
    </linearGradient>
    <linearGradient id="pipiRim" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.95"/>
      <stop offset="50%" stop-color="#C5BEB2" stop-opacity="0.88"/>
      <stop offset="100%" stop-color="#A79F93" stop-opacity="0.82"/>
    </linearGradient>
    <linearGradient id="pipiVisor" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1E3A8A"/>
      <stop offset="55%" stop-color="#172554"/>
      <stop offset="100%" stop-color="#0F172A"/>
    </linearGradient>
    <radialGradient id="pipiLensAura" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#67E8F9" stop-opacity="0.52"/>
      <stop offset="55%" stop-color="#38BDF8" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="#172554" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="pipiLensCore" cx="46%" cy="40%" r="58%">
      <stop offset="0%" stop-color="#F7FDFF"/>
      <stop offset="52%" stop-color="#67E8F9"/>
      <stop offset="100%" stop-color="#06B6D4"/>
    </radialGradient>
  </defs>
  <rect x="44" y="44" width="936" height="936" rx="212" fill="url(#pipiField)" stroke="#171717" stroke-opacity="0.10" stroke-width="8"/>
  <circle cx="512" cy="504" r="430" fill="url(#pipiHalo)"/>
  <path d="M365.04 160 L396.5 160 C448.48 160 468.11 185.34 512 185.34 C555.89 185.34 575.52 160 627.5 160 L658.96 160 C751.96 160 842 250.04 842 343.04 L842 680.96 C842 773.96 751.96 864 658.96 864 L365.04 864 C272.04 864 182 773.96 182 680.96 L182 343.04 C182 250.04 272.04 160 365.04 160 Z" fill="url(#pipiChassis)" stroke="url(#pipiRim)" stroke-width="14"/>
  <rect x="484" y="292" width="56" height="11" rx="5.5" fill="#B9B2A6" fill-opacity="0.82"/>
  <rect x="498" y="293.5" width="28" height="8" rx="4" fill="#0284C7"/>
  <rect x="244.7" y="394.8" width="534.6" height="260.5" rx="130.25" fill="url(#pipiVisor)" stroke="#3B4A7A" stroke-width="10"/>
  <line x1="369" y1="410" x2="655" y2="410" stroke="#FFFFFF" stroke-opacity="0.28" stroke-width="7" stroke-linecap="round"/>
  <ellipse cx="376.7" cy="525" rx="108" ry="116" fill="url(#pipiLensAura)"/>
  <ellipse cx="647.3" cy="525" rx="108" ry="116" fill="url(#pipiLensAura)"/>
  <ellipse cx="376.7" cy="525" rx="70.95" ry="84.15" fill="url(#pipiLensCore)"/>
  <ellipse cx="647.3" cy="525" rx="70.95" ry="84.15" fill="url(#pipiLensCore)"/>
  <ellipse cx="352" cy="488" rx="18" ry="12" fill="#FFFFFF" fill-opacity="0.88"/>
  <ellipse cx="622.6" cy="488" rx="18" ry="12" fill="#FFFFFF" fill-opacity="0.88"/>
</svg>`;
}

export function renderUniversalIconSVG(): string {
  return renderOfficialBrandMarkSVG(192);
}

export function renderUniversalPWAHTML(options?: {
  relayMode?: boolean;
  defaultHostTitle?: string;
  stunUrls?: string[];
}): string {
  if (options?.relayMode !== false) {
    return renderLoginAndDevicesHTML();
  }
  const title = options?.defaultHostTitle ?? 'PiPiBot Local Node';
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${title}</title>
  <link rel="icon" type="image/svg+xml" href="/icon.svg?v=2" />
  <style>
    :root { --bg:#FCFCFC; --surface:#FFFFFF; --ink:#141414; --ink2:#636366; --border:rgba(20,20,20,0.08); --ok:#059669; }
    @media (prefers-color-scheme: dark) {
      :root { --bg:#1F1F1F; --surface:#262626; --ink:#EDEDED; --ink2:#A1A1AA; --border:rgba(255,255,255,0.09); --ok:#10B981; }
    }
    * { box-sizing:border-box; }
    body { margin:0; min-height:100dvh; display:grid; place-items:center; padding:24px; background:var(--bg); color:var(--ink);
      font-family:"Geist Variable","PingFang SC",-apple-system,sans-serif; -webkit-font-smoothing:antialiased; }
    .card { width:min(420px,100%); padding:28px; border-radius:18px; background:var(--surface); border:1px solid var(--border);
      display:flex; flex-direction:column; gap:14px; }
    .row { display:flex; align-items:center; gap:10px; }
    .dot { width:8px; height:8px; border-radius:50%; background:var(--ok); }
    h1 { margin:0; font-size:18px; font-weight:600; letter-spacing:-0.02em; }
    p { margin:0; font-size:13.5px; color:var(--ink2); line-height:1.6; }
    a { align-self:flex-start; display:inline-flex; align-items:center; height:36px; padding:0 16px; border-radius:999px;
      background:var(--ink); color:var(--bg); text-decoration:none; font-size:13px; font-weight:500; }
  </style>
</head>
<body>
  <section class="card">
    <div class="row"><span class="dot"></span><h1>${title}</h1></div>
    <p>本地守护进程运行正常。前往云端控制台管理多端设备与 MCP 密钥，或在 Mac / iOS 客户端中使用完整体验。</p>
    <a href="https://pipibot.jimizhou.com/devices" target="_blank" rel="noopener">打开设备与 MCP 控制台</a>
  </section>
</body>
</html>`;
}
