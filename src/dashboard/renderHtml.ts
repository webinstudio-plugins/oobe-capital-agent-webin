import type { SimulationRunReport } from "../types.js";

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function shortAddr(addr: string, head = 6, tail = 5): string {
  if (addr.length <= head + tail + 3) return addr;
  return `${addr.slice(0, head)}…${addr.slice(-tail)}`;
}

/**
 * Renders the self-contained interactive Control Plane Dashboard for Aegis Capital Agent.
 * Zero external bundler required; hydrated directly from live SimulationRunReport JSON
 * and connected to /api/run-cycle & /api/manifest for real-time re-execution.
 */
export function renderDashboardHtml(report: SimulationRunReport): string {
  const safeJson = JSON.stringify(report).replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Aegis Capital Agent — OOBE Protocol × Steve Capital Control Plane</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet" />
  <style>
    :root {
      --bg-base: #070b14;
      --bg-surface: #0e1525;
      --bg-surface-2: #131d33;
      --border: rgba(148, 163, 184, 0.16);
      --border-strong: rgba(56, 189, 248, 0.35);
      --text-primary: #f1f5f9;
      --text-secondary: #94a3b8;
      --text-muted: #64748b;
      --emerald: #10b981;
      --emerald-dim: rgba(16, 185, 129, 0.14);
      --cyan: #06b6d4;
      --cyan-dim: rgba(6, 182, 212, 0.14);
      --violet: #8b5cf6;
      --violet-dim: rgba(139, 92, 246, 0.16);
      --amber: #f59e0b;
      --amber-dim: rgba(245, 158, 11, 0.15);
      --rose: #f43f5e;
      --rose-dim: rgba(244, 63, 94, 0.16);
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background:
        radial-gradient(ellipse 80% 50% at 15% -10%, rgba(16, 185, 129, 0.12), transparent),
        radial-gradient(ellipse 65% 45% at 88% -5%, rgba(6, 182, 212, 0.11), transparent),
        var(--bg-base);
      color: var(--text-primary);
      line-height: 1.45;
      min-height: 100vh;
      -webkit-font-smoothing: antialiased;
    }

    .mono { font-family: "JetBrains Mono", Consolas, monospace; }

    .shell {
      max-width: 1320px;
      margin: 0 auto;
      padding: 18px 24px 36px;
    }

    /* Top Header */
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 14px 18px;
      background: rgba(14, 21, 37, 0.92);
      border: 1px solid var(--border);
      border-radius: 14px;
      margin-bottom: 16px;
      backdrop-filter: blur(10px);
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .brand-icon {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: linear-gradient(135deg, #10b981 0%, #06b6d4 55%, #8b5cf6 100%);
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 800;
      font-size: 16px;
      color: #041019;
      box-shadow: 0 0 22px rgba(16, 185, 129, 0.35);
    }

    .brand h1 {
      font-size: 17px;
      font-weight: 700;
      letter-spacing: -0.02em;
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .brand-sub {
      font-size: 12px;
      color: var(--text-secondary);
      margin-top: 2px;
    }

    .status-strip {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    .pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 10px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      border: 1px solid var(--border);
      background: var(--bg-surface-2);
      color: var(--text-primary);
      white-space: nowrap;
    }

    .pill-emerald { background: var(--emerald-dim); border-color: rgba(16, 185, 129, 0.4); color: #34d399; }
    .pill-cyan { background: var(--cyan-dim); border-color: rgba(6, 182, 212, 0.4); color: #22d3ee; }
    .pill-violet { background: var(--violet-dim); border-color: rgba(139, 92, 246, 0.45); color: #c4b5fd; }
    .pill-amber { background: var(--amber-dim); border-color: rgba(245, 158, 11, 0.4); color: #fbbf24; }
    .pill-rose { background: var(--rose-dim); border-color: rgba(244, 63, 94, 0.45); color: #fb7185; }

    .dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: currentColor;
      box-shadow: 0 0 8px currentColor;
    }

    .actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    button.btn {
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      padding: 8px 13px;
      border-radius: 9px;
      cursor: pointer;
      border: 1px solid var(--border);
      background: var(--bg-surface-2);
      color: var(--text-primary);
      transition: all 0.15s ease;
    }
    button.btn:hover { border-color: var(--border-strong); background: #182540; }
    button.btn-primary {
      background: linear-gradient(135deg, #10b981, #06b6d4);
      color: #041019;
      border: none;
    }
    button.btn-primary:hover { filter: brightness(1.08); }
    button.btn:disabled { opacity: 0.55; cursor: wait; }

    /* Navigation Tabs */
    .tabs {
      display: flex;
      gap: 8px;
      margin-bottom: 16px;
    }

    .tab-btn {
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
      padding: 8px 14px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: rgba(14, 21, 37, 0.72);
      color: var(--text-secondary);
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .tab-btn.active {
      background: rgba(16, 185, 129, 0.14);
      border-color: rgba(16, 185, 129, 0.48);
      color: #34d399;
    }

    .tab-panel { display: none; }
    .tab-panel.active { display: block; }

    /* KPI Grid */
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 14px;
      margin-bottom: 16px;
    }

    .card {
      background: rgba(14, 21, 37, 0.92);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 15px 17px;
    }

    .kpi-label {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-secondary);
      font-weight: 600;
      margin-bottom: 6px;
    }

    .kpi-value {
      font-size: 24px;
      font-weight: 800;
      letter-spacing: -0.025em;
      color: var(--text-primary);
    }

    .kpi-sub {
      font-size: 11.5px;
      color: var(--text-secondary);
      margin-top: 4px;
    }

    /* Main Content Grids */
    .grid-2 {
      display: grid;
      grid-template-columns: 1.05fr 1.25fr;
      gap: 16px;
      margin-bottom: 16px;
    }

    .grid-equal {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
      margin-bottom: 16px;
    }

    .card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 12px;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--border);
    }

    .card-title {
      font-size: 13.5px;
      font-weight: 700;
      letter-spacing: -0.01em;
    }

    .card-meta {
      font-size: 11px;
      color: var(--text-secondary);
    }

    /* Donut & Legend */
    .alloc-wrap {
      display: grid;
      grid-template-columns: 170px 1fr;
      gap: 16px;
      align-items: center;
      margin-bottom: 10px;
    }

    .legend-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 7px 10px;
      border-radius: 9px;
      background: rgba(19, 29, 51, 0.72);
      border: 1px solid rgba(148, 163, 184, 0.1);
      margin-bottom: 7px;
      font-size: 12px;
    }

    .legend-left {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .swatch {
      width: 10px;
      height: 10px;
      border-radius: 3px;
      flex-shrink: 0;
    }

    /* Tables */
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }

    th {
      text-align: left;
      font-size: 10.5px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted);
      padding: 6px 8px;
      border-bottom: 1px solid var(--border);
      font-weight: 600;
    }

    td {
      padding: 7.5px 8px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.08);
      vertical-align: middle;
    }

    tr:last-child td { border-bottom: none; }

    .right { text-align: right; }

    .badge {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: 6px;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.03em;
    }

    .badge-ok { background: var(--emerald-dim); color: #34d399; }
    .badge-warn { background: var(--amber-dim); color: #fbbf24; }
    .badge-veto { background: var(--rose-dim); color: #fb7185; }
    .badge-info { background: var(--cyan-dim); color: #22d3ee; }
    .badge-violet { background: var(--violet-dim); color: #c4b5fd; }

    /* Mandate Rules Strip */
    .mandate-grid {
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: 10px;
      margin-bottom: 16px;
    }

    .mandate-tile {
      background: var(--bg-surface-2);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 10px 12px;
    }
    .mandate-tile .m-k { font-size: 10.5px; color: var(--text-secondary); text-transform: uppercase; }
    .mandate-tile .m-v { font-size: 15px; font-weight: 700; margin-top: 3px; color: #34d399; }

    /* Stress Tests */
    .stress-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }

    .stress-card {
      background: var(--bg-surface-2);
      border: 1px solid rgba(244, 63, 94, 0.25);
      border-radius: 10px;
      padding: 11px 13px;
    }

    .stress-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 4px;
    }

    .stress-title { font-size: 12.5px; font-weight: 700; }
    .stress-desc { font-size: 11.5px; color: var(--text-secondary); margin-bottom: 6px; }

    /* Bar Chart */
    .bar-row {
      display: grid;
      grid-template-columns: 120px 1fr 40px;
      gap: 10px;
      align-items: center;
      margin-bottom: 7px;
      font-size: 11.5px;
    }

    .bar-track {
      height: 8px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.14);
      overflow: hidden;
    }

    .bar-fill {
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, #10b981, #06b6d4);
    }

    /* MultiHopper Route Visual */
    .hop-flow {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 12px 0;
      flex-wrap: wrap;
    }

    .hop-box {
      flex: 1;
      min-width: 155px;
      background: var(--bg-surface-2);
      border: 1px solid rgba(139, 92, 246, 0.35);
      border-radius: 10px;
      padding: 10px 12px;
    }

    .hop-step { font-size: 10px; text-transform: uppercase; color: #c4b5fd; font-weight: 700; }
    .hop-name { font-size: 12px; font-weight: 600; margin: 3px 0; }
    .hop-meta { font-size: 11px; color: var(--text-secondary); }
    .hop-arrow { color: var(--cyan); font-weight: 800; font-size: 16px; }

    .footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11.5px;
      color: var(--text-muted);
      margin-top: 8px;
      padding-top: 10px;
      border-top: 1px solid var(--border);
    }

    @media (max-width: 1040px) {
      .kpi-grid, .mandate-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .grid-2, .grid-equal, .stress-grid { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <div class="brand">
        <div class="brand-icon">Æ</div>
        <div>
          <h1>
            Aegis Capital Agent
            <span class="badge badge-violet">OOBE Protocol × Steve Capital</span>
          </h1>
          <div class="brand-sub">
            Autonomous Mandate-Guarded Solana Capital Allocator &amp; MultiHopper TRM Treasury Router · Webin Studio
          </div>
        </div>
      </div>

      <div class="status-strip">
        <span class="pill pill-emerald" id="pill-slot"><span class="dot"></span> Mainnet Slot ${report.solana.slot.toLocaleString()}</span>
        <span class="pill pill-cyan" id="pill-mcp"><span class="dot"></span> SAP MCP: ${report.oobeSap.mcpGateway.totalTools} Tools</span>
        <span class="pill pill-violet" id="pill-mode">Mode: ${escapeHtml(report.mode.toUpperCase())}</span>
        <span class="pill ${report.circuitBreaker.tripped ? "pill-rose" : "pill-emerald"}" id="pill-cb">
          CB: ${report.circuitBreaker.tripped ? "TRIPPED" : "ARMED (0.0% DD)"}
        </span>
      </div>

      <div class="actions">
        <button class="btn" id="btn-export" type="button">Export Steve JSON</button>
        <button class="btn btn-primary" id="btn-rerun" type="button">Run Live Cycle</button>
      </div>
    </header>

    <nav class="tabs" role="tablist">
      <button class="tab-btn active" data-tab="overview" type="button">1. Live Capital &amp; Yield Overview</button>
      <button class="tab-btn" data-tab="guardrails" type="button">2. Mandate Guardrails, Stress Tests &amp; Audit Chain</button>
      <button class="tab-btn" data-tab="integrations" type="button">3. OOBE SAP v2 PDAs, MultiHopper Routing &amp; Ace Brief</button>
    </nav>

    <!-- TAB 1: OVERVIEW -->
    <section class="tab-panel active" id="panel-overview">
      <div class="kpi-grid" id="kpi-grid"></div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div class="card-title">Autonomous Capital Allocation (Mandate-Guarded)</div>
            <div class="card-meta mono" id="meta-run-id">${escapeHtml(report.runId)}</div>
          </div>
          <div class="alloc-wrap">
            <div id="donut-container"></div>
            <div id="alloc-legend"></div>
          </div>
          <div style="font-size:11.5px; color:var(--text-secondary); padding-top:6px; border-top:1px solid var(--border);">
            Zero impermanent loss enforced · Reserve floor ≥ ${(report.mandate.minStableReserveRatio * 100).toFixed(0)}% USDC · Single-vault cap ≤ ${(report.mandate.maxSinglePositionRatio * 100).toFixed(0)}% NAV
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div class="card-title">Live Jupiter Swap v1 Route Telemetry</div>
            <div class="card-meta">lite-api.jup.ag · Slippage ≤ ${report.mandate.maxSlippageBps} bps</div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Pair</th>
                <th>Route AMMs</th>
                <th class="right">Quoted Output</th>
                <th class="right">Impact</th>
                <th class="right">Guard</th>
              </tr>
            </thead>
            <tbody id="jupiter-tbody"></tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Live Solana DeFi Yield &amp; Risk Scanner (Steve Capital Ecosystem Protocols)</div>
          <div class="card-meta">Kamino · Jito · Marinade · Orca · Raydium · Meteora (DefiLlama Live Feed)</div>
        </div>
        <table>
          <thead>
            <tr>
              <th>Protocol</th>
              <th>Asset</th>
              <th class="right">TVL (USD)</th>
              <th class="right">Total APY</th>
              <th class="right">Base / Reward</th>
              <th>IL Risk</th>
              <th class="right">Risk Score</th>
              <th class="right">Mandate Status</th>
            </tr>
          </thead>
          <tbody id="yields-tbody"></tbody>
        </table>
      </div>
    </section>

    <!-- TAB 2: GUARDRAILS & AUDIT -->
    <section class="tab-panel" id="panel-guardrails">
      <div class="mandate-grid" id="mandate-grid"></div>

      <div class="grid-equal">
        <div class="card">
          <div class="card-header">
            <div class="card-title">Multi-Specialist Sub-Agent Execution Decisions</div>
            <div class="card-meta">Yield Scout · Execution Swap · Risk Sentinel · Treasury Router</div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Sub-Agent</th>
                <th>Action &amp; Protocol</th>
                <th class="right">Approved USD</th>
                <th class="right">Verdict</th>
              </tr>
            </thead>
            <tbody id="decisions-tbody"></tbody>
          </table>
        </div>

        <div class="card">
          <div class="card-header">
            <div class="card-title">Adversarial Guardrail Stress Tests (Automated Proof)</div>
            <div class="card-meta" id="stress-pass-pill">4/4 PASSED</div>
          </div>
          <div class="stress-grid" id="stress-grid"></div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">SHA-256 Hash-Chained Audit Trail (OOBE SAP MemoryLedger Ready)</div>
          <div class="card-meta mono" id="merkle-meta">Merkle Root: ${shortAddr(report.auditTrail.merkleRoot, 14, 10)}</div>
        </div>
        <table>
          <thead>
            <tr>
              <th>Seq</th>
              <th>Action ID</th>
              <th>Sub-Agent</th>
              <th class="right">Notional</th>
              <th>Verdict</th>
              <th>SHA-256 Decision Hash</th>
            </tr>
          </thead>
          <tbody id="audit-tbody"></tbody>
        </table>
      </div>
    </section>

    <!-- TAB 3: OOBE SAP PDAs, MULTIHOPPER & ACE -->
    <section class="tab-panel" id="panel-integrations">
      <div class="grid-equal">
        <div class="card">
          <div class="card-header">
            <div class="card-title">OOBE Protocol SAP v2 Deterministic PDA Manifest</div>
            <div class="card-meta mono">@oobe-protocol-labs/synapse-sap-sdk</div>
          </div>
          <table>
            <thead>
              <tr>
                <th>SAP v2 Account</th>
                <th>Derived Solana Mainnet Address</th>
              </tr>
            </thead>
            <tbody id="pda-tbody"></tbody>
          </table>
        </div>

        <div class="card">
          <div class="card-header">
            <div class="card-title">Live Hosted SAP MCP Gateway (${report.oobeSap.mcpGateway.totalTools} Tools)</div>
            <div class="card-meta mono">${escapeHtml(report.oobeSap.mcpGateway.endpoint)}</div>
          </div>
          <div id="mcp-families"></div>
          <div id="x402-box" style="margin-top:12px; padding:10px 12px; border-radius:10px; background:var(--bg-surface-2); border:1px solid var(--border); font-size:11.5px;"></div>
        </div>
      </div>

      <div class="grid-equal">
        <div class="card">
          <div class="card-header">
            <div class="card-title">MultiHopper Non-Custodial Treasury Profit Sweep</div>
            <div class="card-meta">TRM Labs Compliance Screened · 0.50% Fee (0.25% Builder Rev-Share)</div>
          </div>
          <div id="multihopper-summary"></div>
          <div class="hop-flow" id="multihopper-hops"></div>
          <div id="multihopper-mcp-seq" class="mono" style="font-size:11px; color:var(--text-secondary);"></div>
        </div>

        <div class="card">
          <div class="card-header">
            <div class="card-title">Ace Data Cloud Market Intelligence Brief</div>
            <div class="card-meta" id="ace-meta">platform.acedata.cloud</div>
          </div>
          <div id="ace-content"></div>
        </div>
      </div>
    </section>

    <footer class="footer">
      <div>Built by <strong>Webin Studio</strong> (support@webinstudio.co.kr) · OOBE Protocol SAP Program <span class="mono">${escapeHtml(report.solana.sapProgramId)}</span></div>
      <div class="mono">Generated: <span id="footer-ts">${escapeHtml(report.generatedAt)}</span></div>
    </footer>
  </div>

  <script>
    let STATE = ${safeJson};

    const PALETTE = ["#10b981", "#06b6d4", "#8b5cf6", "#38bdf8", "#f59e0b"];

    function esc(s) {
      return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
    }

    function fmtUsd(v, digits = 2) {
      return "$" + Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    }

    function fmtM(v) {
      return "$" + (Number(v || 0) / 1e6).toFixed(1) + "M";
    }

    function verdictBadge(v) {
      if (v === "APPROVED") return '<span class="badge badge-ok">APPROVED</span>';
      if (v === "ADJUSTED") return '<span class="badge badge-warn">ADJUSTED</span>';
      return '<span class="badge badge-veto">' + esc(v) + '</span>';
    }

    function renderDonut(positions) {
      const r = 64, cx = 82, cy = 82, circ = 2 * Math.PI * r;
      let offset = 0;
      const segs = positions.map((p, i) => {
        const frac = Math.max(0, p.weightPct / 100);
        const len = frac * circ;
        const dash = len.toFixed(2) + " " + (circ - len).toFixed(2);
        const strokeOffset = (-offset).toFixed(2);
        offset += len;
        return '<circle cx="'+cx+'" cy="'+cy+'" r="'+r+'" fill="none" stroke="'+PALETTE[i % PALETTE.length]+'" stroke-width="18" stroke-dasharray="'+dash+'" stroke-dashoffset="'+strokeOffset+'" transform="rotate(-90 '+cx+' '+cy+')" />';
      }).join("");

      return '<svg width="164" height="164" viewBox="0 0 164 164">' +
        '<circle cx="'+cx+'" cy="'+cy+'" r="'+r+'" fill="none" stroke="rgba(148,163,184,0.12)" stroke-width="18" />' +
        segs +
        '<text x="'+cx+'" y="'+(cy-4)+'" text-anchor="middle" fill="#f1f5f9" font-size="18" font-weight="800">' + STATE.portfolio.weightedExpectedApyPct.toFixed(2) + '%</text>' +
        '<text x="'+cx+'" y="'+(cy+14)+'" text-anchor="middle" fill="#94a3b8" font-size="10.5">BLENDED APY</text>' +
      '</svg>';
    }

    function renderAll() {
      const r = STATE;

      // Top pills
      document.getElementById("pill-slot").innerHTML = '<span class="dot"></span> Mainnet Slot ' + r.solana.slot.toLocaleString();
      document.getElementById("pill-mcp").innerHTML = '<span class="dot"></span> SAP MCP: ' + r.oobeSap.mcpGateway.totalTools + ' Tools';
      document.getElementById("meta-run-id").textContent = r.runId;
      document.getElementById("footer-ts").textContent = r.generatedAt;

      // KPIs
      document.getElementById("kpi-grid").innerHTML = [
        {
          label: "Managed Capital NAV",
          value: fmtUsd(r.portfolio.initialCapitalUsd, 0),
          sub: "Deployed " + fmtUsd(r.portfolio.deployedUsd, 0) + " · Reserve " + r.portfolio.stableReservePct.toFixed(1) + "% USDC"
        },
        {
          label: "Risk-Adjusted Blended APY",
          value: r.portfolio.weightedExpectedApyPct.toFixed(2) + "%",
          sub: "Projected +" + fmtUsd(r.portfolio.projectedAnnualYieldUsd) + "/yr (" + fmtUsd(r.portfolio.projectedMonthlyYieldUsd) + "/mo)"
        },
        {
          label: "Live SOL Spot (Jupiter v1)",
          value: fmtUsd(r.marketPrices.solUsd),
          sub: "JitoSOL " + fmtUsd(r.marketPrices.jitoSolUsd) + " · mSOL " + fmtUsd(r.marketPrices.mSolUsd)
        },
        {
          label: "OOBE SAP v2 Mainnet Network",
          value: Number(r.oobeSap.onChainOverview.totalAgents).toLocaleString() + " Agents",
          sub: r.oobeSap.mcpGateway.totalTools + " SAP MCP Tools · " + r.solana.estimatedTps.toLocaleString() + " Solana TPS"
        }
      ].map(k => '<div class="card"><div class="kpi-label">'+esc(k.label)+'</div><div class="kpi-value">'+esc(k.value)+'</div><div class="kpi-sub">'+esc(k.sub)+'</div></div>').join("");

      // Allocation Donut + Legend
      document.getElementById("donut-container").innerHTML = renderDonut(r.portfolio.positions);
      document.getElementById("alloc-legend").innerHTML = r.portfolio.positions.map((p, i) =>
        '<div class="legend-item">' +
          '<div class="legend-left"><span class="swatch" style="background:'+PALETTE[i % PALETTE.length]+'"></span><div><strong>'+esc(p.bucket)+'</strong><div style="font-size:11px;color:var(--text-secondary);">'+esc(p.protocol)+' · APY '+p.expectedApyPct.toFixed(2)+'%</div></div></div>' +
          '<div class="right"><strong class="mono">'+fmtUsd(p.allocationUsd)+'</strong><div style="font-size:11px;color:#34d399;">'+p.weightPct.toFixed(1)+'%</div></div>' +
        '</div>'
      ).join("");

      // Jupiter Table
      document.getElementById("jupiter-tbody").innerHTML = r.jupiterQuotes.map(q => {
        const ok = q.priceImpactPct <= r.mandate.maxPriceImpactPct;
        return '<tr>' +
          '<td><strong>'+esc(q.pair)+'</strong></td>' +
          '<td style="color:var(--text-secondary);">'+esc(q.routeLabels.slice(0, 2).join(" → "))+'</td>' +
          '<td class="right mono">'+q.outAmountHuman.toFixed(4)+' '+esc(q.outputSymbol)+'</td>' +
          '<td class="right mono">'+(q.priceImpactPct.toFixed(4))+'%</td>' +
          '<td class="right">'+(ok ? '<span class="badge badge-ok">PASS</span>' : '<span class="badge badge-veto">VETO</span>')+'</td>' +
        '</tr>';
      }).join("");

      // Yields Table
      document.getElementById("yields-tbody").innerHTML = r.yieldOpportunities.slice(0, 8).map(y =>
        '<tr>' +
          '<td><strong>'+esc(y.protocolDisplayName)+'</strong></td>' +
          '<td class="mono">'+esc(y.symbol)+'</td>' +
          '<td class="right mono">'+fmtM(y.tvlUsd)+'</td>' +
          '<td class="right mono" style="color:#34d399;font-weight:700;">'+y.apy.toFixed(2)+'%</td>' +
          '<td class="right mono" style="color:var(--text-secondary);">'+y.apyBase.toFixed(2)+'% / '+y.apyReward.toFixed(2)+'%</td>' +
          '<td>'+(y.ilRisk === "no" ? '<span class="badge badge-info">Zero IL</span>' : '<span class="badge badge-warn">IL Risk</span>')+'</td>' +
          '<td class="right mono">'+y.riskAdjustedScore.toFixed(1)+'</td>' +
          '<td class="right">'+(y.mandateEligible ? '<span class="badge badge-ok">ELIGIBLE</span>' : '<span class="badge badge-veto">FILTERED</span>')+'</td>' +
        '</tr>'
      ).join("");

      // Mandate Grid (Tab 2)
      document.getElementById("mandate-grid").innerHTML = [
        ["Max Slippage", r.mandate.maxSlippageBps + " bps"],
        ["Max Price Impact", r.mandate.maxPriceImpactPct.toFixed(2) + "%"],
        ["Position Cap", Math.round(r.mandate.maxSinglePositionRatio * 100) + "% NAV"],
        ["Reserve Floor", Math.round(r.mandate.minStableReserveRatio * 100) + "% USDC"],
        ["Daily Spend Cap", fmtUsd(r.mandate.maxDailySpendUsd, 0)],
        ["Drawdown CB", r.mandate.circuitBreakerDrawdownPct.toFixed(1) + "% HALT"]
      ].map(([k, v]) => '<div class="mandate-tile"><div class="m-k">'+esc(k)+'</div><div class="m-v mono">'+esc(v)+'</div></div>').join("");

      // Sub-Agent Decisions
      document.getElementById("decisions-tbody").innerHTML = r.evaluatedActions.map(e =>
        '<tr>' +
          '<td><span class="badge badge-violet">'+esc(e.proposal.subAgent)+'</span></td>' +
          '<td><strong>'+esc(e.proposal.actionType)+'</strong><div style="font-size:11px;color:var(--text-secondary);">'+esc(e.proposal.protocol)+' ('+esc(e.proposal.assetIn)+' → '+esc(e.proposal.assetOut)+')</div></td>' +
          '<td class="right mono">'+fmtUsd(e.approvedNotionalUsd, e.approvedNotionalUsd < 1 ? 4 : 2)+'</td>' +
          '<td class="right">'+verdictBadge(e.verdict)+'</td>' +
        '</tr>'
      ).join("");

      // Stress Tests
      const passCount = r.stressTests.filter(s => s.passed).length;
      document.getElementById("stress-pass-pill").innerHTML = '<span class="badge badge-ok">' + passCount + '/' + r.stressTests.length + ' VERIFIED</span>';
      document.getElementById("stress-grid").innerHTML = r.stressTests.map(s =>
        '<div class="stress-card">' +
          '<div class="stress-top"><div class="stress-title">'+esc(s.scenarioName)+'</div><span class="badge badge-veto">'+esc(s.actualVerdict)+'</span></div>' +
          '<div class="stress-desc">'+esc(s.description)+'</div>' +
          '<div class="mono" style="font-size:10.5px;color:#fbbf24;">Rules: '+esc(s.triggeredRules.join(", "))+'</div>' +
        '</div>'
      ).join("");

      // Audit Trail
      document.getElementById("merkle-meta").textContent = "Merkle Root: " + r.auditTrail.merkleRoot.slice(0, 18) + "…";
      document.getElementById("audit-tbody").innerHTML = r.auditTrail.receipts.map(rc =>
        '<tr>' +
          '<td class="mono">#'+rc.sequence+'</td>' +
          '<td class="mono">'+esc(rc.actionId)+'</td>' +
          '<td>'+esc(rc.subAgent)+'</td>' +
          '<td class="right mono">'+fmtUsd(rc.notionalUsd, rc.notionalUsd < 1 ? 4 : 2)+'</td>' +
          '<td>'+verdictBadge(rc.verdict)+'</td>' +
          '<td class="mono" style="color:var(--cyan);">'+esc(rc.decisionHash.slice(0, 28))+'…</td>' +
        '</tr>'
      ).join("");

      // Tab 3: SAP PDAs
      const pm = r.oobeSap.pdaManifest;
      const pdaRows = [
        ["SAP v2 Program ID", pm.programId],
        ["GlobalRegistry PDA", pm.globalRegistryPda],
        ["AgentAccount PDA", pm.agentPda],
        ["AgentStats PDA", pm.agentStatsPda],
        ["AgentPricingMenu PDA", pm.pricingMenuPda],
        ["MemoryVault PDA", pm.memoryVaultPda],
        ["Session PDA", pm.sessionPda],
        ["MemoryLedger PDA", pm.memoryLedgerPda],
        ["EscrowV2 PDA (nonce 0)", pm.escrowV2Pda],
        ["OOBE Treasury Wallet", pm.treasuryWallet]
      ];
      document.getElementById("pda-tbody").innerHTML = pdaRows.map(([k, v]) =>
        '<tr><td><strong>'+esc(k)+'</strong></td><td class="mono" style="font-size:11px;color:#34d399;">'+esc(v)+'</td></tr>'
      ).join("");

      // SAP MCP Families Bar Chart
      const maxCount = Math.max(1, ...r.oobeSap.mcpGateway.topToolFamilies.map(f => f.count));
      document.getElementById("mcp-families").innerHTML = r.oobeSap.mcpGateway.topToolFamilies.slice(0, 8).map(f =>
        '<div class="bar-row">' +
          '<div class="mono">'+esc(f.prefix)+'</div>' +
          '<div class="bar-track"><div class="bar-fill" style="width:'+((f.count / maxCount) * 100).toFixed(1)+'%"></div></div>' +
          '<div class="right mono">'+f.count+'</div>' +
        '</div>'
      ).join("");

      const xq = r.oobeSap.mcpGateway.x402SampleQuote;
      document.getElementById("x402-box").innerHTML = xq
        ? '<strong>Live x402 Micropayment Quote ('+esc(xq.toolName)+'):</strong> <span class="mono" style="color:#34d399;">$' + xq.amountUsdc.toFixed(4) + ' USDC</span> per hosted call via <span class="mono">' + esc(xq.headerName) + '</span> header · Daily x402 cap: ' + fmtUsd(r.mandate.maxDailyX402BudgetUsd)
        : '<strong>SAP MCP Custody Model:</strong> Non-custodial hosted gateway · Zero server keypairs.';

      // MultiHopper
      const mh = r.multiHopperRoute;
      document.getElementById("multihopper-summary").innerHTML =
        '<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12px;margin-bottom:6px;">' +
          '<div><strong>Principal:</strong> <span class="mono">'+fmtUsd(mh.principalUsd)+' '+esc(mh.tokenSymbol)+'</span></div>' +
          '<div><strong>Route Fee (0.50%):</strong> <span class="mono">'+fmtUsd(mh.protocolFeeUsd, 4)+'</span></div>' +
          '<div><strong>Builder Rev-Share (0.25%):</strong> <span class="mono" style="color:#34d399;">'+fmtUsd(mh.builderRevShareUsd, 4)+'</span></div>' +
          '<div><strong>Net Delivered:</strong> <span class="mono">'+fmtUsd(mh.netDeliveredUsd, 4)+'</span></div>' +
          '<div><span class="badge badge-ok">TRM Labs Screened</span></div>' +
        '</div>';

      document.getElementById("multihopper-hops").innerHTML = mh.hops.map((h, idx) =>
        '<div class="hop-box"><div class="hop-step">Hop '+h.step+' · +'+h.delaySeconds+'s</div><div class="hop-name">'+esc(h.hopLabel)+'</div><div class="hop-meta">Non-custodial relay</div></div>' +
        (idx < mh.hops.length - 1 ? '<div class="hop-arrow">→</div>' : '')
      ).join("");

      document.getElementById("multihopper-mcp-seq").innerHTML =
        '<strong>MCP Flow (' + esc(mh.mcpEndpoint) + '):</strong> ' + esc(mh.mcpCallSequence.join("  →  "));

      // Ace Data Cloud
      const ace = r.aceResearch;
      document.getElementById("ace-meta").textContent = "Regime: " + ace.marketRegime + " · Paid Calls: " + ace.paidRequestsCompleted + "/" + ace.paidRequestsRequiredForSideTrack;
      document.getElementById("ace-content").innerHTML =
        '<div style="font-size:13px;font-weight:700;margin-bottom:10px;color:#22d3ee;">'+esc(ace.headline)+'</div>' +
        '<ul style="padding-left:18px;font-size:12px;color:var(--text-secondary);display:flex;flex-direction:column;gap:8px;">' +
          ace.bulletInsights.map(b => '<li>'+esc(b)+'</li>').join("") +
        '</ul>';
    }

    // Tab switching
    document.querySelectorAll(".tab-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-tab");
        document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
        document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
        btn.classList.add("active");
        document.getElementById("panel-" + target).classList.add("active");
      });
    });

    // Live Re-run Cycle
    document.getElementById("btn-rerun").addEventListener("click", async () => {
      const btn = document.getElementById("btn-rerun");
      btn.disabled = true;
      btn.textContent = "Running Mainnet Telemetry…";
      try {
        const res = await fetch("/api/run-cycle", { method: "POST" });
        if (!res.ok) throw new Error("Cycle failed: " + res.status);
        STATE = await res.json();
        renderAll();
      } catch (err) {
        alert("Failed to run live cycle: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Run Live Cycle";
      }
    });

    // Export Steve Capital Manifest JSON
    document.getElementById("btn-export").addEventListener("click", () => {
      window.open("/api/manifest", "_blank");
    });

    renderAll();
  </script>
</body>
</html>`;
}
