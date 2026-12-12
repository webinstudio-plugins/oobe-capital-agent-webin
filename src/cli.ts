import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDefaultMandate, loadConfig } from "./config.js";
import { buildSteveCapitalManifest, runAutonomousCapitalCycle } from "./agents/orchestrator.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

async function main(): Promise<void> {
  const command = process.argv[2] ?? "simulate";
  const config = loadConfig();
  const outputDir = path.join(PROJECT_ROOT, "test_outputs");
  ensureDir(outputDir);

  if (command === "export-manifest") {
    const mandate = createDefaultMandate(config.initialCapitalUsd);
    const manifest = buildSteveCapitalManifest(mandate, config.agentWalletPubkey || undefined);
    const manifestPath = path.join(outputDir, "steve_capital_strategy.json");
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
    console.log(`[AEGIS] Exported Steve Capital Strategy Manifest -> ${manifestPath}`);
    return;
  }

  if (command === "simulate") {
    console.log("=======================================================================");
    console.log("  AEGIS CAPITAL AGENT — OOBE Protocol x Steve Capital x MultiHopper");
    console.log("  Mode: LIVE MAINNET TELEMETRY + DETERMINISTIC DRY-RUN EXECUTION");
    console.log("=======================================================================");

    const report = await runAutonomousCapitalCycle(config);
    const simPath = path.join(outputDir, "simulation_run.json");
    fs.writeFileSync(simPath, JSON.stringify(report, null, 2), "utf8");

    const manifest = buildSteveCapitalManifest(
      report.mandate,
      config.agentWalletPubkey || report.solana.walletAddress,
    );
    const manifestPath = path.join(outputDir, "steve_capital_strategy.json");
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

    console.log(`\n[1] SOLANA MAINNET RPC (${report.solana.cluster})`);
    console.log(
      `    Slot: ${report.solana.slot.toLocaleString()} | Epoch: ${report.solana.epoch} (${report.solana.epochProgressPct}%) | Est TPS: ${report.solana.estimatedTps.toLocaleString()} | Latency: ${report.solana.rpcLatencyMs}ms`,
    );
    console.log(
      `    SAP Program (${report.solana.sapProgramId}): executable=${report.solana.sapProgramExecutable}`,
    );

    console.log(`\n[2] OOBE PROTOCOL SAP v2 SDK & HOSTED SAP MCP GATEWAY`);
    console.log(
      `    On-Chain Registry (${report.oobeSap.onChainOverview.source}): totalAgents=${report.oobeSap.onChainOverview.totalAgents}, activeAgents=${report.oobeSap.onChainOverview.activeAgents}, totalTools=${report.oobeSap.onChainOverview.totalTools}, totalVaults=${report.oobeSap.onChainOverview.totalVaults}`,
    );
    console.log(
      `    SAP MCP Gateway (${report.oobeSap.mcpGateway.endpoint}): connected=${report.oobeSap.mcpGateway.connected}, server=${report.oobeSap.mcpGateway.serverName}@${report.oobeSap.mcpGateway.serverVersion}, tools=${report.oobeSap.mcpGateway.totalTools}, latency=${report.oobeSap.mcpGateway.latencyMs}ms`,
    );
    if (report.oobeSap.mcpGateway.x402SampleQuote) {
      const q = report.oobeSap.mcpGateway.x402SampleQuote;
      console.log(
        `    x402 Micropayment Quote (${q.toolName}): $${q.amountUsdc.toFixed(4)} USDC -> ${q.payTo}`,
      );
    }

    console.log(`\n[3] LIVE JUPITER SWAP v1 QUOTES`);
    for (const q of report.jupiterQuotes) {
      console.log(
        `    ${q.pair.padEnd(13)} | ${q.inAmountHuman} ${q.inputSymbol} -> ${q.outAmountHuman} ${q.outputSymbol} | Impact: ${q.priceImpactPct.toFixed(4)}% | Route: ${q.routeLabels.join(" -> ")}`,
      );
    }

    console.log(`\n[4] MANDATE-GUARDED PORTFOLIO ALLOCATION ($${report.portfolio.initialCapitalUsd.toLocaleString()} NAV)`);
    for (const p of report.portfolio.positions) {
      console.log(
        `    ${p.bucket.padEnd(32)} | $${p.allocationUsd.toFixed(2).padStart(7)} (${p.weightPct.toFixed(1).padStart(5)}%) | APY: ${p.expectedApyPct.toFixed(2)}%`,
      );
    }
    console.log(
      `    Blended APY: ${report.portfolio.weightedExpectedApyPct.toFixed(2)}% | Projected Annual Yield: $${report.portfolio.projectedAnnualYieldUsd.toFixed(2)} | Stable Reserve: ${report.portfolio.stableReservePct.toFixed(1)}% (Floor >= ${(report.mandate.minStableReserveRatio * 100).toFixed(0)}%)`,
    );

    console.log(`\n[5] ADVERSARIAL GUARDRAIL STRESS TESTS`);
    for (const st of report.stressTests) {
      console.log(
        `    [${st.passed ? "PASS" : "FAIL"}] ${st.scenarioName.padEnd(34)} -> ${st.actualVerdict} (${st.triggeredRules.join(", ")})`,
      );
    }

    console.log(`\n[6] MULTIHOPPER NON-CUSTODIAL TREASURY ROUTE (${report.multiHopperRoute.mode})`);
    console.log(
      `    Transfer ID: ${report.multiHopperRoute.transferId} | Principal: $${report.multiHopperRoute.principalUsd.toFixed(2)} ${report.multiHopperRoute.tokenSymbol} | Hops: ${report.multiHopperRoute.hopCount} | TRM Screened: ${report.multiHopperRoute.complianceScreened} | Fee (0.5%): $${report.multiHopperRoute.protocolFeeUsd.toFixed(4)} | Net: $${report.multiHopperRoute.netDeliveredUsd.toFixed(4)}`,
    );

    console.log(`\n[7] CRYPTOGRAPHIC AUDIT TRAIL (SAP MemoryLedger Target)`);
    console.log(`    Ledger PDA:  ${report.auditTrail.sapLedgerPdaTarget}`);
    console.log(`    Merkle Root: ${report.auditTrail.merkleRoot}`);
    console.log(`    Receipts:    ${report.auditTrail.entryCount} SHA-256 hash-chained entries`);

    console.log(`\n[OK] Saved full live simulation JSON -> ${simPath}`);
    console.log(`[OK] Saved Steve Capital manifest    -> ${manifestPath}`);
    return;
  }

  throw new Error(`Unknown command "${command}". Supported: simulate, export-manifest`);
}

main().catch((err) => {
  console.error("[AEGIS ERROR]", err);
  process.exit(1);
});
