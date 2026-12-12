import { describe, expect, it } from "vitest";
import { createDefaultMandate } from "../src/config.js";
import { PolicyGuardrailEngine } from "../src/core/policyEngine.js";
import { runAdversarialGuardrailStressTests } from "../src/agents/orchestrator.js";
import type { ProposedAction } from "../src/types.js";

function makeProposal(overrides: Partial<ProposedAction> = {}): ProposedAction {
  return {
    id: "test-action",
    subAgent: "yield-scout",
    actionType: "YIELD_DEPOSIT",
    protocol: "kamino-lend",
    assetIn: "USDC",
    assetOut: "PYUSD",
    notionalUsd: 300,
    expectedApyPct: 8.1,
    slippageBps: 20,
    priceImpactPct: 0.02,
    poolTvlUsd: 90_000_000,
    hasImpermanentLoss: false,
    rationale: "Standard compliant yield deposit",
    targetAllocationRatio: 0.3,
    sapMcpToolRef: "sap_strategy_allocate",
    ...overrides,
  };
}

describe("PolicyGuardrailEngine", () => {
  it("approves compliant capital allocation and decrements deployable reserve", () => {
    const mandate = createDefaultMandate(1000);
    const engine = new PolicyGuardrailEngine(mandate, 1000);
    const res = engine.evaluate(makeProposal({ notionalUsd: 300 }));

    expect(res.verdict).toBe("APPROVED");
    expect(res.approvedNotionalUsd).toBe(300);
    expect(engine.getState().stableReserveUsd).toBe(700);
    expect(engine.getState().dailySpendUsedUsd).toBe(300);
  });

  it("vetoes swaps exceeding maxSlippageBps or maxPriceImpactPct", () => {
    const mandate = createDefaultMandate(1000);
    const engine = new PolicyGuardrailEngine(mandate, 1000);
    const res = engine.evaluate(
      makeProposal({
        actionType: "SWAP_ALLOCATE",
        protocol: "jupiter",
        slippageBps: 120,
        priceImpactPct: 0.85,
      }),
    );

    expect(res.verdict).toBe("VETOED");
    expect(res.approvedNotionalUsd).toBe(0);
    expect(res.checks.find((c) => c.rule === "MAX_SLIPPAGE_BPS")?.passed).toBe(false);
    expect(res.checks.find((c) => c.rule === "MAX_PRICE_IMPACT_PCT")?.passed).toBe(false);
  });

  it("vetoes unlisted protocols, low TVL pools, and IL risk under balanced mandate", () => {
    const mandate = createDefaultMandate(1000);
    const engine = new PolicyGuardrailEngine(mandate, 1000);
    const res = engine.evaluate(
      makeProposal({
        protocol: "unknown-meme-dex",
        poolTvlUsd: 500_000,
        hasImpermanentLoss: true,
      }),
    );

    expect(res.verdict).toBe("VETOED");
    expect(res.checks.find((c) => c.rule === "PROTOCOL_ALLOWLIST")?.passed).toBe(false);
    expect(res.checks.find((c) => c.rule === "MIN_POOL_TVL_USD")?.passed).toBe(false);
    expect(res.checks.find((c) => c.rule === "IMPERMANENT_LOSS_GATE")?.passed).toBe(false);
  });

  it("trims slight reserve/concentration overruns to preserve minimum USDC reserve floor", () => {
    const mandate = createDefaultMandate(1000);
    const engine = new PolicyGuardrailEngine(mandate, 1000);

    // Deploy 400 + 250 = 650 first, leaving 350 reserve (floor = 250, so 100 deployable)
    expect(engine.evaluate(makeProposal({ id: "a1", notionalUsd: 400 })).verdict).toBe("APPROVED");
    expect(engine.evaluate(makeProposal({ id: "a2", notionalUsd: 250 })).verdict).toBe("APPROVED");

    // Proposing 150 should auto-adjust down to 100 so reserve stays >= 250 (25%)
    const third = engine.evaluate(makeProposal({ id: "a3", notionalUsd: 150, targetAllocationRatio: 0.15 }));
    expect(third.verdict).toBe("ADJUSTED");
    expect(third.approvedNotionalUsd).toBe(100);
    expect(engine.getState().stableReserveUsd).toBe(250);
  });

  it("enforces daily x402 micropayment budget cap", () => {
    const mandate = createDefaultMandate(1000);
    mandate.maxDailyX402BudgetUsd = 0.01;
    const engine = new PolicyGuardrailEngine(mandate, 1000);

    const call1 = engine.evaluate(
      makeProposal({
        actionType: "X402_TOOL_CALL",
        protocol: "oobe-sap-mcp",
        notionalUsd: 0.005,
        slippageBps: 0,
        priceImpactPct: 0,
      }),
    );
    expect(call1.verdict).toBe("APPROVED");

    const call2 = engine.evaluate(
      makeProposal({
        actionType: "X402_TOOL_CALL",
        protocol: "oobe-sap-mcp",
        notionalUsd: 0.008,
        slippageBps: 0,
        priceImpactPct: 0,
      }),
    );
    expect(call2.verdict).toBe("VETOED");
    expect(call2.checks.find((c) => c.rule === "DAILY_X402_BUDGET")?.passed).toBe(false);
  });

  it("trips circuit breaker on drawdown breach or consecutive failures and halts all execution", () => {
    const mandate = createDefaultMandate(1000);
    const engine = new PolicyGuardrailEngine(mandate, 1000);

    engine.updateDrawdown(4.5);
    const halted = engine.evaluate(makeProposal({ notionalUsd: 100 }));
    expect(halted.verdict).toBe("CIRCUIT_BREAKER_TRIPPED");
    expect(halted.approvedNotionalUsd).toBe(0);

    engine.resetCircuitBreaker();
    engine.updateDrawdown(0.5);
    engine.recordExecutionFailure();
    engine.recordExecutionFailure();
    engine.recordExecutionFailure();
    const haltedByFailures = engine.evaluate(makeProposal({ notionalUsd: 100 }));
    expect(haltedByFailures.verdict).toBe("CIRCUIT_BREAKER_TRIPPED");
  });

  it("passes all 4 built-in adversarial guardrail stress scenarios", () => {
    const mandate = createDefaultMandate(1000);
    const stressResults = runAdversarialGuardrailStressTests(mandate, 1000);
    expect(stressResults).toHaveLength(4);
    expect(stressResults.every((r) => r.passed)).toBe(true);
  });
});
