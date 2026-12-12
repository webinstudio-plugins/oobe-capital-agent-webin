# Aegis Capital Agent — Autonomous Mandate-Guarded Capital Agent on OOBE Protocol

[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Solana Mainnet](https://img.shields.io/badge/Solana-Mainnet--Beta-14F195?logo=solana&logoColor=black)](https://solana.com/)
[![OOBE Protocol SAP v2](https://img.shields.io/badge/OOBE_Protocol-SAP_v2_SDK_%2B_MCP-8B5CF6)](https://www.oobeprotocol.ai/)
[![MultiHopper TRM](https://img.shields.io/badge/MultiHopper-TRM_Screened_Routing-06B6D4)](https://multihopper.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981.svg)](LICENSE)

> **Built by [Webin Studio](mailto:support@webinstudio.co.kr)** for the **OOBE Protocol — Steve Capital Agent Challenge** (`Main Track` + `MultiHopper Best Agent Integration Side-Track` + `Ace Data Cloud Research Bridge`) on **Superteam Earn**.

**Aegis Capital Agent** is a production-grade, non-custodial autonomous Solana capital allocation, risk-guardrail, and MultiHopper treasury-routing agent built natively on **OOBE Protocol's official `@oobe-protocol-labs/synapse-sap-sdk` v1.0.4** and **Hosted SAP MCP Gateway (`https://mcp.sap.oobeprotocol.ai/mcp`)**.

Zero mocked OOBE responses. Every run connects live to Solana Mainnet RPC, reads real on-chain Synapse Agent Protocol (SAP v2) program state (`SAPpUhsWLJG1FfkGRcXagEDMrMsWGjbky7AyhGpFETZ`), handshakes with OOBE's live **453-tool SAP MCP gateway**, quotes live **Jupiter Swap v1** liquidity routes, scans live **Kamino / Jito / Marinade / Orca / Raydium / Meteora** yields, enforces **9 deterministic mandate guardrails** (including a drawdown & failure circuit breaker), plans **MultiHopper TRM-screened 3-hop profit sweeps**, and anchors every decision into a **SHA-256 hash-chained Merkle audit trail** targeting the agent's SAP `MemoryLedger` PDA.

---

## Visual Control Plane

### 1. Executive Capital Overview — Live Mainnet Allocation, Jupiter v1 Quotes & Solana Yield Scanner
![Aegis Capital Agent Executive Overview](assets/01_dashboard_overview.png)

### 2. Mandate Guardrails, 4/4 Adversarial Stress Tests & SHA-256 Audit Trail
![Mandate Guardrails and Adversarial Stress Tests](assets/02_guardrails_stress_audit.png)

### 3. OOBE SAP v2 Deterministic PDAs, 453-Tool Live SAP MCP & MultiHopper 3-Hop Treasury Router
![OOBE SAP v2 PDAs and MultiHopper Routing](assets/03_oobe_sap_multihopper.png)

---

## Architecture

```mermaid
flowchart TD
    Operator["Steve Capital Operator / Mandate Policy"] --> Orch["Aegis Sub-Agent Orchestrator"]

    subgraph LiveTelemetry["Live Solana Mainnet & OOBE Telemetry (Zero Mocks)"]
        RPC["Solana Mainnet RPC (@solana/web3.js)"]
        SAPSDK["@oobe-protocol-labs/synapse-sap-sdk (SAP v2 On-Chain PDAs)"]
        SAPMCP["OOBE Hosted SAP MCP (mcp.sap.oobeprotocol.ai/mcp · 453 Tools)"]
        JUP["Jupiter Swap v1 Quote API (lite-api.jup.ag)"]
        YLD["Solana DeFi Yield Feed (Kamino, Jito, Marinade, Orca, Raydium, Meteora)"]
    end

    LiveTelemetry --> Orch

    subgraph SubAgents["Multi-Specialist Sub-Agents"]
        Scout["Yield Scout Sub-Agent"]
        Exec["Execution & Swap Sub-Agent"]
        Sentinel["Risk Sentinel Sub-Agent (9 Guardrails + Circuit Breaker)"]
        Router["Treasury Router Sub-Agent (MultiHopper MCP)"]
    end

    Orch --> Scout --> Sentinel
    Orch --> Exec --> Sentinel
    Orch --> Router --> Sentinel

    Sentinel -->|"APPROVED / ADJUSTED"| DryRun["Dry-Run Portfolio & Steve Capital Strategy Manifest"]
    Sentinel -->|"VETOED / CB TRIPPED"| Audit["SHA-256 Hash Chain + Merkle Root (SAP MemoryLedger PDA)"]
    DryRun --> Audit
    DryRun --> MH["MultiHopper 3-Hop TRM-Screened Treasury Sweep"]
    Audit --> UI["Live Control Plane Dashboard (http://127.0.0.1:4173)"]
```

---

## Verified Live Mainnet Capabilities

### 1. Real OOBE Protocol SAP v2 SDK & Hosted SAP MCP Integration (`src/integrations/oobeSap.ts`)
- **Official SDK**: Uses `@oobe-protocol-labs/synapse-sap-sdk` (`SapConnection`, `Pda`, `MAINNET_SAP_PROGRAM_ID`, `TREASURY_WALLET`) to derive all 8 canonical SAP v2 PDAs (`GlobalRegistry`, `AgentAccount`, `AgentStats`, `AgentPricingMenu`, `MemoryVault`, `Session`, `MemoryLedger`, `EscrowV2`) and read live on-chain mainnet network counters (`113 active agents`, `190 registered tools`, `9 memory vaults`).
- **Live SAP MCP Gateway**: Establishes a real `streamable-http` MCP session (`mcp-session-id`) against `https://mcp.sap.oobeprotocol.ai/mcp`, discovers all **453 live tools** (`sap_adrena`, `sap_phoenix`, `sap_strategy`, `sap_escrow`, `sap_memory`, `sap_x402`, `sap_sns`, `sap_meteora`, `jupiter_universal`, etc.), invokes `sap_agent_start` + `sap_protocol_invariants`, and parses live `x402` `-32001 payment_required` USDC fee quotes (`$0.0050 USDC` per hosted call) directly into our Policy Engine's daily x402 budget guardrail.

### 2. Deterministic Mandate & Risk Guardrail Engine (`src/core/policyEngine.ts`)
Every single sub-agent action is evaluated against 9 deterministic guardrails mirroring Steve Capital execution mandates:
1. **Circuit Breaker**: Auto-halts all autonomous execution if portfolio drawdown `>= 4.0%` OR consecutive failures `>= 3`.
2. **Protocol Allowlist**: Strictly restricts allocations to verified Steve Capital / SAP MCP protocols.
3. **Max Slippage Cap**: Rejects swaps exceeding `50 bps`.
4. **Max Price Impact Cap**: Rejects thin-liquidity routes exceeding `0.35%` impact.
5. **Impermanent Loss Gate**: Enforces zero-IL pools under the `balanced` carry mandate.
6. **Institutional TVL Liquidity Floor**: Filters out pools below `$25M` TVL.
7. **Single-Position Concentration Cap**: Caps any single vault at `<= 40%` NAV (auto-trims soft overruns, vetoes hard breaches).
8. **Stablecoin Reserve Floor**: Preserves `>= 25%` NAV in liquid USDC reserve buffer.
9. **Spending & x402 Micro-Budget Caps**: Enforces per-tx USD limit, rolling 24h spend cap, and daily x402 USDC budget ceiling.

Every simulation run also executes **4 automated adversarial stress tests** proving `VETOED` and `CIRCUIT_BREAKER_TRIPPED` enforcement empirically (`4/4 VERIFIED`).

### 3. MultiHopper Non-Custodial Treasury Router (`src/integrations/multihopper.ts`)
- Implements MultiHopper's exact REST v1 & Hosted MCP (`https://multihopper.com/api/mcp`) 6-step non-custodial flow (`list_hop_library` → `estimate_transfer` → `create_transfer` → `prepare_transfer` → local `sign_and_broadcast` → `confirm_broadcast`).
- Computes exact MultiHopper fee economics (`0.50%` route fee, `0.25%` builder integration revenue share, TRM Labs smart-contract compliance screening, 3-hop staggered delay schedule).
- Runs safely in deterministic dry-run mode by default and switches automatically to live `/api/v1/transfers/estimate` once `MULTIHOPPER_API_KEY` (`mh_test_...` or `mh_live_...`) is set.

### 4. Ace Data Cloud Research Bridge (`src/integrations/aceDataCloud.ts`)
- Connects to `platform.acedata.cloud` when `ACEDATA_API_TOKEN` is configured, tracking paid credit calls toward the Ace Data Cloud side-track requirement (`>= 5` paid credit requests), with deterministic on-chain market regime synthesis when offline.

---

## Quickstart & Verification

### Prerequisites
- Node.js `>= 20.0.0`
- npm `>= 10.0.0`

### 1. Install & Verify Build + Tests
```bash
npm install
npm run typecheck    # Strict TypeScript (tsc --noEmit) — 0 errors
npm run build        # Compile dist/
npm test             # 13/13 unit + live Solana mainnet / OOBE SAP MCP integration tests
```

### 2. Run Live Mainnet Dry-Run Simulation
```bash
npm run simulate
```
Outputs:
- [`test_outputs/simulation_run.json`](test_outputs/simulation_run.json) — Complete verified mainnet telemetry, OOBE SAP v2 state, live Jupiter quotes, mandate verdicts, 4/4 adversarial stress tests, MultiHopper 3-hop route plan, and SHA-256 Merkle audit trail.
- [`test_outputs/steve_capital_strategy.json`](test_outputs/steve_capital_strategy.json) — Ready-to-import Steve Capital Strategy, Sub-Agent Vault Policy, and MCP Workspace manifest for [`https://steve.oobeprotocol.ai/`](https://steve.oobeprotocol.ai/).

### 3. Launch Interactive Control Plane Dashboard
```bash
npm run dashboard
# Open http://127.0.0.1:4173/
# Click "Run Live Cycle" to refresh live Solana mainnet / OOBE / Jupiter telemetry on demand
```

---

## Deploying to Steve Capital (Live Mainnet Mode)

1. Open **[Steve Capital](https://steve.oobeprotocol.ai/)** and create your autonomous capital agent.
2. Fund the agent wallet with at least **20 USDC** (or equivalent SOL).
3. Apply the mandate limits, convictions, and sub-agent policies exported in [`test_outputs/steve_capital_strategy.json`](test_outputs/steve_capital_strategy.json).
4. Inside the Steve Capital **MCP Workspace**, connect:
   - **OOBE SAP MCP**: `https://mcp.sap.oobeprotocol.ai/mcp` (`streamable-http`)
   - **MultiHopper MCP**: `https://multihopper.com/api/mcp` (`streamable-http` + `x-api-key`)
   - **Ace Data Cloud MCP**: via `https://platform.acedata.cloud/`
5. Copy `.env.example` to `.env`, set `AGENT_WALLET_PUBKEY=<your_steve_agent_pubkey>`, and run `npm run simulate` to monitor live balances, SAP PDA registration state, and real-time risk guardrails.

---

## Security & Non-Custodial Design

- **Zero Private Keys in Repository**: This codebase NEVER stores, requests, or transmits private keys. All hosted SAP MCP and MultiHopper MCP endpoints are strictly non-custodial.
- **Dry-Run by Default**: `AGENT_MODE=dry-run` ensures zero capital movement until explicitly deployed through Steve Capital or a user-controlled local signer bridge (`sap_payments`).

---

## License

MIT © 2026 **Webin Studio** (`support@webinstudio.co.kr`)
