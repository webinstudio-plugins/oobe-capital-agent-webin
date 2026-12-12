import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { runAutonomousCapitalCycle } from "../src/agents/orchestrator.js";

describe("Live Mainnet Integration (Solana RPC + OOBE SAP SDK + SAP MCP + Jupiter v1 + DefiLlama)", () => {
  it("executes a full end-to-end live dry-run capital cycle with real mainnet telemetry", async () => {
    const config = loadConfig({
      AGENT_MODE: "dry-run",
      DRY_RUN_INITIAL_CAPITAL_USD: "1000",
    });

    const report = await runAutonomousCapitalCycle(config);

    // 1. Live Solana Mainnet RPC verification
    expect(report.solana.slot).toBeGreaterThan(300_000_000);
    expect(report.solana.sapProgramExecutable).toBe(true);
    expect(report.solana.sapProgramId).toBe("SAPpUhsWLJG1FfkGRcXagEDMrMsWGjbky7AyhGpFETZ");

    // 2. Live OOBE Protocol Hosted SAP MCP Gateway verification
    expect(report.oobeSap.mcpGateway.connected).toBe(true);
    expect(report.oobeSap.mcpGateway.totalTools).toBeGreaterThan(300);
    expect(report.oobeSap.mcpGateway.agentStartReady).toBe(true);

    // 3. Live Jupiter Swap v1 quote verification
    expect(report.jupiterQuotes.length).toBeGreaterThanOrEqual(2);
    expect(report.marketPrices.solUsd).toBeGreaterThan(10);

    // 4. Mandate & Reserve Floor Enforcement verification
    expect(report.portfolio.stableReservePct).toBeGreaterThanOrEqual(
      report.mandate.minStableReserveRatio * 100 - 0.1,
    );
    expect(report.portfolio.weightedExpectedApyPct).toBeGreaterThan(1);
    expect(report.stressTests.every((s) => s.passed)).toBe(true);
    expect(report.auditTrail.entryCount).toBe(report.evaluatedActions.length);
    expect(report.auditTrail.merkleRoot).toMatch(/^[a-f0-9]{64}$/);
  });
});
