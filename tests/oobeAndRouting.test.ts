import { Keypair, PublicKey } from "@solana/web3.js";
import { MAINNET_SAP_PROGRAM_ID } from "@oobe-protocol-labs/synapse-sap-sdk/constants";
import { describe, expect, it } from "vitest";
import { createDefaultMandate } from "../src/config.js";
import { buildAuditTrail, computeMerkleRoot } from "../src/core/auditTrail.js";
import { PolicyGuardrailEngine } from "../src/core/policyEngine.js";
import { deriveSapPdaManifest } from "../src/integrations/oobeSap.js";
import { planMultiHopperTreasurySweep } from "../src/integrations/multihopper.js";
import { evaluatePoolEligibility, scoreYieldPool } from "../src/integrations/yieldMonitor.js";
import { buildSteveCapitalManifest } from "../src/agents/orchestrator.js";

describe("OOBE SAP v2 SDK PDA Derivation, Audit Trail & MultiHopper Routing", () => {
  it("derives valid, deterministic SAP v2 PDAs via official @oobe-protocol-labs/synapse-sap-sdk", () => {
    const owner = Keypair.fromSeed(new Uint8Array(32).fill(7)).publicKey;
    const m1 = deriveSapPdaManifest(owner, "aegis-unit-test");
    const m2 = deriveSapPdaManifest(owner, "aegis-unit-test");

    expect(m1).toEqual(m2);
    expect(m1.programId).toBe(MAINNET_SAP_PROGRAM_ID.toBase58());
    // Every derived address must parse as a valid Solana PublicKey
    for (const addr of [
      m1.globalRegistryPda,
      m1.agentPda,
      m1.agentStatsPda,
      m1.pricingMenuPda,
      m1.memoryVaultPda,
      m1.sessionPda,
      m1.memoryLedgerPda,
      m1.escrowV2Pda,
    ]) {
      expect(() => new PublicKey(addr)).not.toThrow();
    }
  });

  it("builds tamper-evident SHA-256 hash chain and deterministic Merkle root", () => {
    const mandate = createDefaultMandate(1000);
    const engine = new PolicyGuardrailEngine(mandate, 1000);
    const ev = engine.evaluate({
      id: "act-audit-1",
      subAgent: "yield-scout",
      actionType: "YIELD_DEPOSIT",
      protocol: "kamino-lend",
      assetIn: "USDC",
      assetOut: "PYUSD",
      notionalUsd: 250,
      expectedApyPct: 8.0,
      slippageBps: 20,
      priceImpactPct: 0.01,
      poolTvlUsd: 100_000_000,
      hasImpermanentLoss: false,
      rationale: "Audit test",
      targetAllocationRatio: 0.25,
      sapMcpToolRef: "sap_strategy_allocate",
    });

    const trail = buildAuditTrail([ev], "run-123", "LedgerPdaMock11111111111111111111111111111");
    expect(trail.entryCount).toBe(1);
    expect(trail.receipts[0].decisionHash).toMatch(/^[a-f0-9]{64}$/);
    expect(trail.merkleRoot).toBe(computeMerkleRoot([trail.receipts[0].decisionHash]));
  });

  it("scores zero-IL organic stablecoin yields higher than risky reward-heavy pools", () => {
    const safeScore = scoreYieldPool({
      tvlUsd: 100_000_000,
      apyBase: 6.5,
      apyReward: 1.5,
      ilRisk: "no",
      stablecoin: true,
    });
    const riskyScore = scoreYieldPool({
      tvlUsd: 6_000_000,
      apyBase: 1.0,
      apyReward: 6.0,
      ilRisk: "yes",
      stablecoin: false,
    });
    expect(safeScore).toBeGreaterThan(riskyScore);

    const mandate = createDefaultMandate(1000);
    const check = evaluatePoolEligibility(
      {
        poolId: "p1",
        project: "kamino-lend",
        protocolDisplayName: "Kamino Lend",
        symbol: "PYUSD",
        chain: "Solana",
        tvlUsd: 100_000_000,
        apy: 8.0,
        apyBase: 4.0,
        apyReward: 4.0,
        ilRisk: "no",
        stablecoin: true,
        riskAdjustedScore: safeScore,
      },
      mandate,
    );
    expect(check.eligible).toBe(true);
  });

  it("computes exact MultiHopper 0.50% route fee and 0.25% builder revenue share in dry-run", async () => {
    const plan = await planMultiHopperTreasurySweep({
      apiBase: "https://multihopper.com",
      mcpUrl: "https://multihopper.com/api/mcp",
      apiKey: "",
      principalUsd: 100,
      tokenSymbol: "USDC",
      destinationWallet: Keypair.generate().publicKey.toBase58(),
      hopCount: 3,
    });

    expect(plan.mode).toBe("deterministic-dry-run");
    expect(plan.complianceProvider).toBe("TRM Labs");
    expect(plan.complianceScreened).toBe(true);
    expect(plan.hopCount).toBe(3);
    expect(plan.hops).toHaveLength(3);
    expect(plan.protocolFeeUsd).toBe(0.5);
    expect(plan.builderRevShareUsd).toBe(0.25);
    expect(plan.netDeliveredUsd).toBe(99.5);
  });

  it("exports valid Steve Capital strategy manifest with SAP and MultiHopper MCP configs", () => {
    const mandate = createDefaultMandate(1000);
    const manifest = buildSteveCapitalManifest(mandate, "DemoWallet11111111111111111111111111111111");
    expect(manifest.sapProgramId).toBe(MAINNET_SAP_PROGRAM_ID.toBase58());
    expect(manifest.mcpServers.sap.url).toBe("https://mcp.sap.oobeprotocol.ai/mcp");
    expect(manifest.mcpServers.multihopper.url).toBe("https://multihopper.com/api/mcp");
    expect(manifest.subAgents).toHaveLength(4);
  });
});
