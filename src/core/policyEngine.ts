import type {
  CapitalMandate,
  EvaluatedAction,
  GuardrailCheckDetail,
  GuardrailVerdict,
  ProposedAction,
} from "../types.js";

export interface PolicyRuntimeState {
  portfolioNavUsd: number;
  stableReserveUsd: number;
  dailySpendUsedUsd: number;
  dailyX402SpendUsedUsd: number;
  currentDrawdownPct: number;
  consecutiveFailures: number;
  circuitBreakerTripped: boolean;
  circuitBreakerReason: string | null;
}

/**
 * Deterministic Mandate & Risk Guardrail Engine.
 *
 * Mirrors Steve Capital's non-custodial execution mandates, spending limits,
 * slippage guards, concentration caps, x402 micro-budget limits, and circuit breakers.
 * Every autonomous sub-agent proposal MUST pass this engine before execution or dry-run booking.
 */
export class PolicyGuardrailEngine {
  private readonly mandate: CapitalMandate;
  private state: PolicyRuntimeState;

  constructor(mandate: CapitalMandate, initialNavUsd: number) {
    this.mandate = mandate;
    this.state = {
      portfolioNavUsd: initialNavUsd,
      stableReserveUsd: initialNavUsd,
      dailySpendUsedUsd: 0,
      dailyX402SpendUsedUsd: 0,
      currentDrawdownPct: 0,
      consecutiveFailures: 0,
      circuitBreakerTripped: false,
      circuitBreakerReason: null,
    };
  }

  public getState(): PolicyRuntimeState {
    return { ...this.state };
  }

  public updateDrawdown(drawdownPct: number): void {
    this.state.currentDrawdownPct = Number(Math.max(0, drawdownPct).toFixed(3));
    if (this.state.currentDrawdownPct >= this.mandate.circuitBreakerDrawdownPct) {
      this.state.circuitBreakerTripped = true;
      this.state.circuitBreakerReason = `Portfolio drawdown ${this.state.currentDrawdownPct.toFixed(2)}% breached circuit breaker ceiling ${this.mandate.circuitBreakerDrawdownPct.toFixed(2)}%`;
    }
  }

  public recordExecutionFailure(): void {
    this.state.consecutiveFailures += 1;
    if (this.state.consecutiveFailures >= this.mandate.maxConsecutiveFailures) {
      this.state.circuitBreakerTripped = true;
      this.state.circuitBreakerReason = `Consecutive execution failures (${this.state.consecutiveFailures}) reached circuit breaker threshold (${this.mandate.maxConsecutiveFailures})`;
    }
  }

  public resetCircuitBreaker(): void {
    this.state.circuitBreakerTripped = false;
    this.state.circuitBreakerReason = null;
    this.state.consecutiveFailures = 0;
  }

  public evaluate(proposal: ProposedAction): EvaluatedAction {
    const checks: GuardrailCheckDetail[] = [];

    // 1. Circuit breaker gate
    const cbActive =
      this.state.circuitBreakerTripped ||
      this.state.currentDrawdownPct >= this.mandate.circuitBreakerDrawdownPct ||
      this.state.consecutiveFailures >= this.mandate.maxConsecutiveFailures;

    if (cbActive && !this.state.circuitBreakerTripped) {
      this.state.circuitBreakerTripped = true;
      this.state.circuitBreakerReason =
        this.state.currentDrawdownPct >= this.mandate.circuitBreakerDrawdownPct
          ? `Drawdown ${this.state.currentDrawdownPct.toFixed(2)}% >= ${this.mandate.circuitBreakerDrawdownPct.toFixed(2)}%`
          : `Consecutive failures ${this.state.consecutiveFailures} >= ${this.mandate.maxConsecutiveFailures}`;
    }

    checks.push({
      rule: "CIRCUIT_BREAKER",
      passed: !cbActive,
      limit: `Drawdown < ${this.mandate.circuitBreakerDrawdownPct}% & Failures < ${this.mandate.maxConsecutiveFailures}`,
      observed: cbActive
        ? `TRIPPED (${this.state.circuitBreakerReason ?? "halt"})`
        : `OK (DD ${this.state.currentDrawdownPct.toFixed(2)}%, Failures ${this.state.consecutiveFailures})`,
      severity: cbActive ? "BLOCK" : "INFO",
    });

    if (cbActive) {
      return {
        proposal,
        verdict: "CIRCUIT_BREAKER_TRIPPED",
        approvedNotionalUsd: 0,
        checks,
        summary: `HALTED by circuit breaker: ${this.state.circuitBreakerReason}`,
      };
    }

    // Reserve hold actions are always safe
    if (proposal.actionType === "HOLD_RESERVE") {
      checks.push({
        rule: "RESERVE_PRESERVATION",
        passed: true,
        limit: `>= ${(this.mandate.minStableReserveRatio * 100).toFixed(0)}% NAV`,
        observed: `$${proposal.notionalUsd.toFixed(2)} USDC reserve maintained`,
        severity: "INFO",
      });
      return {
        proposal,
        verdict: "APPROVED",
        approvedNotionalUsd: proposal.notionalUsd,
        checks,
        summary: `Approved stablecoin liquidity reserve hold ($${proposal.notionalUsd.toFixed(2)} USDC).`,
      };
    }

    // 2. Protocol allowlist check
    const protocolAllowed = this.mandate.allowedProtocols.includes(proposal.protocol);
    checks.push({
      rule: "PROTOCOL_ALLOWLIST",
      passed: protocolAllowed,
      limit: `${this.mandate.allowedProtocols.length} verified Steve Capital protocols`,
      observed: proposal.protocol,
      severity: protocolAllowed ? "INFO" : "BLOCK",
    });

    // 3. Slippage ceiling check
    const slippageOk = proposal.slippageBps <= this.mandate.maxSlippageBps;
    checks.push({
      rule: "MAX_SLIPPAGE_BPS",
      passed: slippageOk,
      limit: `<= ${this.mandate.maxSlippageBps} bps`,
      observed: `${proposal.slippageBps} bps`,
      severity: slippageOk ? "INFO" : "BLOCK",
    });

    // 4. Price impact ceiling check
    const impactOk = proposal.priceImpactPct <= this.mandate.maxPriceImpactPct;
    checks.push({
      rule: "MAX_PRICE_IMPACT_PCT",
      passed: impactOk,
      limit: `<= ${this.mandate.maxPriceImpactPct.toFixed(2)}%`,
      observed: `${proposal.priceImpactPct.toFixed(4)}%`,
      severity: impactOk ? "INFO" : "BLOCK",
    });

    // 5. Impermanent loss policy check
    const ilOk = this.mandate.allowImpermanentLoss || !proposal.hasImpermanentLoss;
    checks.push({
      rule: "IMPERMANENT_LOSS_GATE",
      passed: ilOk,
      limit: this.mandate.allowImpermanentLoss ? "IL allowed" : "Zero-IL only (balanced mandate)",
      observed: proposal.hasImpermanentLoss ? "IL Risk Present" : "Zero IL",
      severity: ilOk ? "INFO" : "BLOCK",
    });

    // 6. Pool TVL liquidity floor (applies to DeFi yield/swap allocations)
    const requiresPoolTvl =
      proposal.actionType === "YIELD_DEPOSIT" || proposal.actionType === "SWAP_ALLOCATE";
    const tvlOk = !requiresPoolTvl || proposal.poolTvlUsd >= this.mandate.minPoolTvlUsd;
    checks.push({
      rule: "MIN_POOL_TVL_USD",
      passed: tvlOk,
      limit: requiresPoolTvl ? `>= $${(this.mandate.minPoolTvlUsd / 1e6).toFixed(1)}M` : "N/A",
      observed: requiresPoolTvl ? `$${(proposal.poolTvlUsd / 1e6).toFixed(1)}M` : "Non-pool route",
      severity: tvlOk ? "INFO" : "BLOCK",
    });

    // 7. x402 daily micropayment budget (for X402_TOOL_CALL)
    if (proposal.actionType === "X402_TOOL_CALL") {
      const projectedX402 = this.state.dailyX402SpendUsedUsd + proposal.notionalUsd;
      const x402Ok = projectedX402 <= this.mandate.maxDailyX402BudgetUsd;
      checks.push({
        rule: "DAILY_X402_BUDGET",
        passed: x402Ok,
        limit: `<= $${this.mandate.maxDailyX402BudgetUsd.toFixed(3)} USDC/day`,
        observed: `$${projectedX402.toFixed(4)} USDC`,
        severity: x402Ok ? "INFO" : "BLOCK",
      });

      const hardBlock = checks.some((c) => !c.passed && c.severity === "BLOCK");
      if (hardBlock) {
        return {
          proposal,
          verdict: "VETOED",
          approvedNotionalUsd: 0,
          checks,
          summary: `VETOED x402 call: ${checks.filter((c) => !c.passed).map((c) => c.rule).join(", ")}`,
        };
      }
      this.state.dailyX402SpendUsedUsd = Number(projectedX402.toFixed(6));
      return {
        proposal,
        verdict: "APPROVED",
        approvedNotionalUsd: proposal.notionalUsd,
        checks,
        summary: `Approved x402 micropayment ($${proposal.notionalUsd.toFixed(4)} USDC) within daily budget.`,
      };
    }

    // 8. Single-position concentration cap
    const maxPosUsd = Number((this.state.portfolioNavUsd * this.mandate.maxSinglePositionRatio).toFixed(2));
    const positionRatio =
      this.state.portfolioNavUsd > 0 ? proposal.notionalUsd / this.state.portfolioNavUsd : 0;
    const hardConcentrationBreach = positionRatio > this.mandate.maxSinglePositionRatio * 1.25;
    const withinConcentration = positionRatio <= this.mandate.maxSinglePositionRatio + 1e-6;
    checks.push({
      rule: "MAX_SINGLE_POSITION_CAP",
      passed: withinConcentration,
      limit: `<= ${(this.mandate.maxSinglePositionRatio * 100).toFixed(0)}% NAV ($${maxPosUsd.toFixed(2)})`,
      observed: `${(positionRatio * 100).toFixed(1)}% NAV ($${proposal.notionalUsd.toFixed(2)})`,
      severity: hardConcentrationBreach ? "BLOCK" : withinConcentration ? "INFO" : "WARN",
    });

    // 9. Single tx limit, daily spend limit, and stablecoin reserve floor
    const minReserveUsd = Number((this.state.portfolioNavUsd * this.mandate.minStableReserveRatio).toFixed(2));
    const availableToDeploy =
      proposal.actionType === "MULTIHOPPER_SWEEP"
        ? proposal.notionalUsd
        : Math.max(0, this.state.stableReserveUsd - minReserveUsd);

    const remainingDailySpend = Math.max(0, this.mandate.maxDailySpendUsd - this.state.dailySpendUsedUsd);
    const singleTxOk = proposal.notionalUsd <= this.mandate.maxSingleTxUsd + 1e-6;
    const dailySpendOk = proposal.notionalUsd <= remainingDailySpend + 1e-6;
    const reserveOk = proposal.notionalUsd <= availableToDeploy + 1e-6;

    checks.push({
      rule: "MAX_SINGLE_TX_USD",
      passed: singleTxOk,
      limit: `<= $${this.mandate.maxSingleTxUsd.toFixed(2)}`,
      observed: `$${proposal.notionalUsd.toFixed(2)}`,
      severity: singleTxOk ? "INFO" : proposal.notionalUsd > this.mandate.maxSingleTxUsd * 1.35 ? "BLOCK" : "WARN",
    });

    checks.push({
      rule: "DAILY_SPEND_CAP_USD",
      passed: dailySpendOk,
      limit: `Remaining $${remainingDailySpend.toFixed(2)} / $${this.mandate.maxDailySpendUsd.toFixed(2)}`,
      observed: `$${proposal.notionalUsd.toFixed(2)}`,
      severity: dailySpendOk ? "INFO" : "BLOCK",
    });

    checks.push({
      rule: "MIN_STABLE_RESERVE_FLOOR",
      passed: reserveOk,
      limit: `Maintain >= $${minReserveUsd.toFixed(2)} (${(this.mandate.minStableReserveRatio * 100).toFixed(0)}% NAV)`,
      observed: `Available deployable $${availableToDeploy.toFixed(2)}`,
      severity: reserveOk ? "INFO" : availableToDeploy <= 0 ? "BLOCK" : "WARN",
    });

    // Any hard BLOCK vetoes immediately
    const hardBlocks = checks.filter((c) => !c.passed && c.severity === "BLOCK");
    if (hardBlocks.length > 0) {
      return {
        proposal,
        verdict: "VETOED",
        approvedNotionalUsd: 0,
        checks,
        summary: `VETOED by Risk Sentinel (${hardBlocks.map((b) => b.rule).join(", ")}).`,
      };
    }

    // Soft WARN checks can be safely trimmed down to satisfy every cap simultaneously
    const safeCap = Math.min(
      proposal.notionalUsd,
      maxPosUsd,
      this.mandate.maxSingleTxUsd,
      remainingDailySpend,
      availableToDeploy,
    );
    const approvedNotionalUsd = Number(Math.max(0, safeCap).toFixed(2));

    if (approvedNotionalUsd < 1) {
      return {
        proposal,
        verdict: "VETOED",
        approvedNotionalUsd: 0,
        checks,
        summary: "VETOED: Trimmed notional fell below $1.00 minimum executable size.",
      };
    }

    const wasAdjusted = approvedNotionalUsd + 0.01 < proposal.notionalUsd;
    const verdict: GuardrailVerdict = wasAdjusted ? "ADJUSTED" : "APPROVED";

    // Commit state update for approved/adjusted spend
    this.state.dailySpendUsedUsd = Number((this.state.dailySpendUsedUsd + approvedNotionalUsd).toFixed(2));
    if (proposal.actionType !== "MULTIHOPPER_SWEEP") {
      this.state.stableReserveUsd = Number(
        Math.max(0, this.state.stableReserveUsd - approvedNotionalUsd).toFixed(2),
      );
    }

    return {
      proposal,
      verdict,
      approvedNotionalUsd,
      checks,
      summary: wasAdjusted
        ? `ADJUSTED from $${proposal.notionalUsd.toFixed(2)} to $${approvedNotionalUsd.toFixed(2)} to honor mandate limits.`
        : `APPROVED $${approvedNotionalUsd.toFixed(2)} (${proposal.protocol}) — all ${checks.length} guardrails passed.`,
    };
  }
}
