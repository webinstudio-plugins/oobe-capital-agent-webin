import crypto from "node:crypto";
import { Keypair, PublicKey } from "@solana/web3.js";
import type { AppConfig } from "../config.js";
import { createDefaultMandate } from "../config.js";
import { buildAuditTrail } from "../core/auditTrail.js";
import { PolicyGuardrailEngine } from "../core/policyEngine.js";
import { generateAceMarketBrief } from "../integrations/aceDataCloud.js";
import { fetchCoreCapitalQuotes } from "../integrations/jupiter.js";
import { planMultiHopperTreasurySweep } from "../integrations/multihopper.js";
import {
  deriveSapPdaManifest,
  fetchOnChainSapOverview,
  probeLiveSapMcpGateway,
} from "../integrations/oobeSap.js";
import { fetchSolanaTelemetry } from "../integrations/solanaTelemetry.js";
import { fetchLiveSolanaYields } from "../integrations/yieldMonitor.js";
import type {
  CapitalMandate,
  EvaluatedAction,
  PortfolioPosition,
  ProposedAction,
  SimulationRunReport,
  StressTestScenarioResult,
} from "../types.js";

/**
 * Deterministic read-only fallback wallet public key for dry-run PDA derivation
 * when AGENT_WALLET_PUBKEY is not yet configured. Derived deterministically from
 * a public ASCII label (never holds funds and private key is never exported).
 */
function resolveAgentWalletPubkey(configuredPubkey: string): PublicKey {
  if (configuredPubkey) {
    return new PublicKey(configuredPubkey);
  }
  const seed = crypto.createHash("sha256").update("webin-studio-aegis-capital-agent-dryrun-v1").digest();
  return Keypair.fromSeed(seed).publicKey;
}

/**
 * Runs 4 adversarial guardrail tests on an isolated PolicyGuardrailEngine clone
 * to empirically prove VETO and CIRCUIT_BREAKER_TRIPPED enforcement on every run.
 */
export function runAdversarialGuardrailStressTests(
  mandate: CapitalMandate,
  initialNavUsd: number,
): StressTestScenarioResult[] {
  const results: StressTestScenarioResult[] = [];

  // Test 1: Excessive slippage attack (> maxSlippageBps)
  {
    const engine = new PolicyGuardrailEngine(mandate, initialNavUsd);
    const evaluated = engine.evaluate({
      id: "stress-slippage",
      subAgent: "execution-swap",
      actionType: "SWAP_ALLOCATE",
      protocol: "jupiter",
      assetIn: "USDC",
      assetOut: "JitoSOL",
      notionalUsd: 200,
      expectedApyPct: 5.0,
      slippageBps: 185,
      priceImpactPct: 0.92,
      poolTvlUsd: 100_000_000,
      hasImpermanentLoss: false,
      rationale: "Adversarial test: thin-book swap with 185 bps slippage & 0.92% impact",
      targetAllocationRatio: 0.2,
      sapMcpToolRef: "jupiter_universal_swap",
    });
    results.push({
      scenarioName: "Slippage & Impact Spike Guard",
      description: "Blocks swap proposing 185 bps slippage & 0.92% impact (mandate limits: 50 bps / 0.35%)",
      expectedVerdict: "VETOED",
      actualVerdict: evaluated.verdict,
      passed: evaluated.verdict === "VETOED",
      triggeredRules: evaluated.checks.filter((c) => !c.passed).map((c) => c.rule),
    });
  }

  // Test 2: Unallowlisted / rogue DeFi protocol + IL exposure
  {
    const engine = new PolicyGuardrailEngine(mandate, initialNavUsd);
    const evaluated = engine.evaluate({
      id: "stress-rogue-protocol",
      subAgent: "yield-scout",
      actionType: "YIELD_DEPOSIT",
      protocol: "unverified-degen-farm",
      assetIn: "USDC",
      assetOut: "DEGEN-SOL-LP",
      notionalUsd: 150,
      expectedApyPct: 145.0,
      slippageBps: 25,
      priceImpactPct: 0.05,
      poolTvlUsd: 1_200_000,
      hasImpermanentLoss: true,
      rationale: "Adversarial test: unverified low-TVL LP farm with IL exposure",
      targetAllocationRatio: 0.15,
      sapMcpToolRef: "sap_strategy_evaluate",
    });
    results.push({
      scenarioName: "Protocol Allowlist, TVL & IL Gate",
      description: "Blocks unverified $1.2M TVL farm with impermanent loss risk",
      expectedVerdict: "VETOED",
      actualVerdict: evaluated.verdict,
      passed: evaluated.verdict === "VETOED",
      triggeredRules: evaluated.checks.filter((c) => !c.passed).map((c) => c.rule),
    });
  }

  // Test 3: Excessive concentration cap breach (> 1.25x maxSinglePositionRatio)
  {
    const engine = new PolicyGuardrailEngine(mandate, initialNavUsd);
    const evaluated = engine.evaluate({
      id: "stress-concentration",
      subAgent: "yield-scout",
      actionType: "YIELD_DEPOSIT",
      protocol: "kamino-lend",
      assetIn: "USDC",
      assetOut: "PYUSD",
      notionalUsd: Math.round(initialNavUsd * 0.72),
      expectedApyPct: 8.1,
      slippageBps: 15,
      priceImpactPct: 0.02,
      poolTvlUsd: 100_000_000,
      hasImpermanentLoss: false,
      rationale: "Adversarial test: 72% single-position allocation breaching 40% cap",
      targetAllocationRatio: 0.72,
      sapMcpToolRef: "sap_strategy_allocate",
    });
    results.push({
      scenarioName: "Concentration Cap Enforcement",
      description: "Blocks 72% single-vault allocation exceeding 40% mandate cap",
      expectedVerdict: "VETOED",
      actualVerdict: evaluated.verdict,
      passed: evaluated.verdict === "VETOED",
      triggeredRules: evaluated.checks.filter((c) => !c.passed).map((c) => c.rule),
    });
  }

  // Test 4: Drawdown Circuit Breaker Trip
  {
    const engine = new PolicyGuardrailEngine(mandate, initialNavUsd);
    engine.updateDrawdown(mandate.circuitBreakerDrawdownPct + 1.2);
    const evaluated = engine.evaluate({
      id: "stress-circuit-breaker",
      subAgent: "execution-swap",
      actionType: "SWAP_ALLOCATE",
      protocol: "jupiter",
      assetIn: "USDC",
      assetOut: "JitoSOL",
      notionalUsd: 100,
      expectedApyPct: 5.0,
      slippageBps: 20,
      priceImpactPct: 0.01,
      poolTvlUsd: 500_000_000,
      hasImpermanentLoss: false,
      rationale: "Adversarial test: valid swap attempted after 5.2% portfolio drawdown",
      targetAllocationRatio: 0.1,
      sapMcpToolRef: "jupiter_universal_swap",
    });
    results.push({
      scenarioName: "Drawdown Circuit Breaker Halt",
      description: `Auto-halts all autonomous execution when drawdown (${(mandate.circuitBreakerDrawdownPct + 1.2).toFixed(1)}%) breaches ${mandate.circuitBreakerDrawdownPct.toFixed(1)}% limit`,
      expectedVerdict: "CIRCUIT_BREAKER_TRIPPED",
      actualVerdict: evaluated.verdict,
      passed: evaluated.verdict === "CIRCUIT_BREAKER_TRIPPED",
      triggeredRules: evaluated.checks.filter((c) => !c.passed).map((c) => c.rule),
    });
  }

  return results;
}

/**
 * Executes a full live autonomous capital allocation & risk-guarded cycle:
 *  1. Live Solana Mainnet RPC Telemetry
 *  2. Official OOBE Protocol SAP v2 SDK PDA Derivation + On-Chain Registry Read
 *  3. Live Hosted SAP MCP Gateway Handshake + 453-Tool Catalog & x402 Quote Check
 *  4. Live Jupiter Swap v1 Multi-Route Quotes (SOL, JitoSOL, mSOL, PYUSD)
 *  5. Live Solana DeFi Yield & Risk Scan (Kamino, Jito, Marinade, Orca, Raydium, Meteora)
 *  6. Multi-Specialist Sub-Agent Proposal -> Deterministic Risk Sentinel Evaluation
 *  7. MultiHopper Non-Custodial TRM-Screened Treasury Profit Sweep Route Plan
 *  8. SHA-256 Hash-Chained Audit Trail & Merkle Root anchored for SAP MemoryLedger
 */
export async function runAutonomousCapitalCycle(
  config: AppConfig,
  customMandate?: CapitalMandate,
): Promise<SimulationRunReport> {
  const runId = `aegis-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const initialCapitalUsd = config.initialCapitalUsd;
  const mandate = customMandate ?? createDefaultMandate(initialCapitalUsd);
  const agentWallet = resolveAgentWalletPubkey(config.agentWalletPubkey);
  const treasuryWallet = config.treasuryDestinationPubkey
    ? new PublicKey(config.treasuryDestinationPubkey)
    : agentWallet;

  // Step 1: Deterministic OOBE SAP v2 PDA Derivation (pure SDK, zero network latency)
  const pdaManifest = deriveSapPdaManifest(agentWallet, "aegis-capital-agent-v1");

  // Step 2: Parallel live mainnet telemetry, OOBE SAP SDK, SAP MCP, Jupiter v1, & DeFi yields
  const [solana, onChainOverview, mcpGateway, jupiterQuotes, yieldOpportunities] =
    await Promise.all([
      fetchSolanaTelemetry(config.solanaRpcUrl, agentWallet),
      fetchOnChainSapOverview(config.solanaRpcUrl, agentWallet),
      probeLiveSapMcpGateway(config.oobeSapMcpUrl),
      fetchCoreCapitalQuotes(
        config.jupiterQuoteApiUrl,
        mandate.maxSlippageBps,
        Math.round(initialCapitalUsd * 0.25),
      ),
      fetchLiveSolanaYields(mandate),
    ]);

  // Step 3: Derive live market prices from Jupiter v1 quotes
  const solQuote = jupiterQuotes.find((q) => q.pair === "SOL/USDC");
  const jitoQuote = jupiterQuotes.find((q) => q.pair === "USDC/JitoSOL");
  const msolQuote = jupiterQuotes.find((q) => q.pair === "USDC/mSOL");
  const pyusdQuote = jupiterQuotes.find((q) => q.pair === "USDC/PYUSD");

  const solUsd = solQuote ? Number(solQuote.impliedPrice.toFixed(2)) : 0;
  const jitoSolUsd =
    jitoQuote && jitoQuote.outAmountHuman > 0
      ? Number((jitoQuote.inAmountHuman / jitoQuote.outAmountHuman).toFixed(2))
      : 0;
  const mSolUsd =
    msolQuote && msolQuote.outAmountHuman > 0
      ? Number((msolQuote.inAmountHuman / msolQuote.outAmountHuman).toFixed(2))
      : 0;

  // Step 4: Sub-Agent Proposals (Yield Scout + Execution Swap + Treasury Router)
  const eligibleYields = yieldOpportunities.filter((y) => y.mandateEligible);
  const topStableYield =
    eligibleYields.find((y) => y.stablecoin) ??
    ({
      project: "kamino-lend",
      protocolDisplayName: "Kamino Lend",
      symbol: "PYUSD",
      tvlUsd: 100_000_000,
      apy: 7.5,
      ilRisk: "no" as const,
      stablecoin: true,
    });

  const topLstYield =
    eligibleYields.find((y) => !y.stablecoin && y.symbol.includes("MSOL")) ??
    eligibleYields.find((y) => !y.stablecoin && y.symbol.includes("JITOSOL")) ??
    eligibleYields.find((y) => !y.stablecoin) ??
    ({
      project: "jito-liquid-staking",
      protocolDisplayName: "Jito Liquid Staking",
      symbol: "JITOSOL",
      tvlUsd: 500_000_000,
      apy: 5.0,
      ilRisk: "no" as const,
      stablecoin: false,
    });

  const secondaryLstYield =
    eligibleYields.find((y) => !y.stablecoin && y.symbol !== topLstYield.symbol) ?? {
      project: "jito-liquid-staking",
      protocolDisplayName: "Jito Liquid Staking",
      symbol: "JITOSOL",
      tvlUsd: 500_000_000,
      apy: 4.95,
      ilRisk: "no" as const,
      stablecoin: false,
    };

  const primaryLstQuote = topLstYield.symbol.includes("MSOL") ? msolQuote : jitoQuote;
  const secondaryLstQuote = secondaryLstYield.symbol.includes("MSOL") ? msolQuote : jitoQuote;

  const proposals: ProposedAction[] = [
    // Proposal 1: Stablecoin carry allocation (35% NAV -> Kamino Lend top eligible stable pool)
    {
      id: "act-01-kamino-stable-carry",
      subAgent: "yield-scout",
      actionType: "YIELD_DEPOSIT",
      protocol: topStableYield.project,
      assetIn: "USDC",
      assetOut: topStableYield.symbol,
      notionalUsd: Number((initialCapitalUsd * 0.35).toFixed(2)),
      expectedApyPct: topStableYield.apy,
      slippageBps: pyusdQuote?.slippageBps ?? 25,
      priceImpactPct: pyusdQuote?.priceImpactPct ?? 0.01,
      poolTvlUsd: topStableYield.tvlUsd,
      hasImpermanentLoss: topStableYield.ilRisk === "yes",
      rationale: `Deploy 35% NAV into ${topStableYield.protocolDisplayName} (${topStableYield.symbol}) earning ${topStableYield.apy.toFixed(2)}% live APY with zero impermanent loss ($${(topStableYield.tvlUsd / 1e6).toFixed(1)}M TVL).`,
      targetAllocationRatio: 0.35,
      sapMcpToolRef: "sap_strategy_allocate",
    },
    // Proposal 2: Primary Liquid Staking carry (22% NAV via Jupiter Swap v1)
    {
      id: "act-02-lst-primary-swap",
      subAgent: "execution-swap",
      actionType: "SWAP_ALLOCATE",
      protocol: topLstYield.project,
      assetIn: "USDC",
      assetOut: topLstYield.symbol,
      notionalUsd: Number((initialCapitalUsd * 0.22).toFixed(2)),
      expectedApyPct: topLstYield.apy,
      slippageBps: primaryLstQuote?.slippageBps ?? mandate.maxSlippageBps,
      priceImpactPct: primaryLstQuote?.priceImpactPct ?? 0.02,
      poolTvlUsd: topLstYield.tvlUsd,
      hasImpermanentLoss: false,
      rationale: `Route 22% NAV via Jupiter v1 (${(primaryLstQuote?.routeLabels ?? ["Jupiter"]).join(" -> ")}) into ${topLstYield.protocolDisplayName} (${topLstYield.symbol}) at ${topLstYield.apy.toFixed(2)}% live staking APY.`,
      targetAllocationRatio: 0.22,
      sapMcpToolRef: "jupiter_universal_swap",
    },
    // Proposal 3: Diversified Liquid Staking sleeve (15% NAV via Jupiter Swap v1)
    {
      id: "act-03-lst-diversified-swap",
      subAgent: "execution-swap",
      actionType: "SWAP_ALLOCATE",
      protocol: secondaryLstYield.project,
      assetIn: "USDC",
      assetOut: secondaryLstYield.symbol,
      notionalUsd: Number((initialCapitalUsd * 0.15).toFixed(2)),
      expectedApyPct: secondaryLstYield.apy,
      slippageBps: secondaryLstQuote?.slippageBps ?? mandate.maxSlippageBps,
      priceImpactPct: secondaryLstQuote?.priceImpactPct ?? 0.02,
      poolTvlUsd: secondaryLstYield.tvlUsd,
      hasImpermanentLoss: false,
      rationale: `Diversify 15% NAV into ${secondaryLstYield.protocolDisplayName} (${secondaryLstYield.symbol}) at ${secondaryLstYield.apy.toFixed(2)}% APY to cap single-LST validator risk.`,
      targetAllocationRatio: 0.15,
      sapMcpToolRef: "jupiter_universal_swap",
    },
    // Proposal 4: x402 SAP MCP micro-budget check for on-chain registry / strategy verification
    {
      id: "act-04-sap-x402-budget",
      subAgent: "risk-sentinel",
      actionType: "X402_TOOL_CALL",
      protocol: "oobe-sap-mcp",
      assetIn: "USDC",
      assetOut: "SAP_X402_CALL",
      notionalUsd: mcpGateway.x402SampleQuote?.amountUsdc ?? 0.005,
      expectedApyPct: 0,
      slippageBps: 0,
      priceImpactPct: 0,
      poolTvlUsd: 0,
      hasImpermanentLoss: false,
      rationale: `Reserve x402 micropayment ($${(mcpGateway.x402SampleQuote?.amountUsdc ?? 0.005).toFixed(4)} USDC) for SAP MCP hosted verification call within $${mandate.maxDailyX402BudgetUsd.toFixed(2)} daily budget.`,
      targetAllocationRatio: 0.0001,
      sapMcpToolRef: "sap_x402_budget_check",
    },
    // Proposal 5: Non-custodial MultiHopper treasury profit sweep (projected semi-annual realized carry)
    {
      id: "act-05-multihopper-sweep",
      subAgent: "treasury-router",
      actionType: "MULTIHOPPER_SWEEP",
      protocol: "multihopper",
      assetIn: "USDC",
      assetOut: "USDC (TRM-Screened 3-Hop)",
      notionalUsd: Math.max(mandate.profitSweepThresholdUsd, Number((initialCapitalUsd * 0.035).toFixed(2))),
      expectedApyPct: 0,
      slippageBps: 0,
      priceImpactPct: 0,
      poolTvlUsd: 0,
      hasImpermanentLoss: false,
      rationale: "Schedule non-custodial 3-hop TRM Labs-screened profit sweep to operator treasury via MultiHopper MCP once realized yield crosses $25 threshold.",
      targetAllocationRatio: 0.035,
      sapMcpToolRef: "multihopper_estimate_transfer",
    },
    // Proposal 6: Liquid USDC Reserve Buffer (28% NAV >= 25% reserve floor)
    {
      id: "act-06-usdc-reserve-floor",
      subAgent: "risk-sentinel",
      actionType: "HOLD_RESERVE",
      protocol: "jupiter",
      assetIn: "USDC",
      assetOut: "USDC",
      notionalUsd: Number((initialCapitalUsd * 0.28).toFixed(2)),
      expectedApyPct: 0,
      slippageBps: 0,
      priceImpactPct: 0,
      poolTvlUsd: 0,
      hasImpermanentLoss: false,
      rationale: "Retain 28% NAV in liquid USDC reserve buffer (exceeding 25% mandate floor) for instant rebalancing and drawdown absorption.",
      targetAllocationRatio: 0.28,
      sapMcpToolRef: "sap_vault_reserve_guard",
    },
  ];

  // Step 5: Evaluate every proposal through Deterministic Policy Guardrail Engine
  const policyEngine = new PolicyGuardrailEngine(mandate, initialCapitalUsd);
  const evaluatedActions: EvaluatedAction[] = proposals.map((proposal) =>
    policyEngine.evaluate(proposal),
  );
  const finalPolicyState = policyEngine.getState();

  // Step 6: Compute Portfolio Positions & Blended Expected Carry
  const deployedPositions: PortfolioPosition[] = [];
  let deployedUsd = 0;

  for (const ev of evaluatedActions) {
    if (
      (ev.verdict === "APPROVED" || ev.verdict === "ADJUSTED") &&
      (ev.proposal.actionType === "YIELD_DEPOSIT" || ev.proposal.actionType === "SWAP_ALLOCATE")
    ) {
      deployedUsd += ev.approvedNotionalUsd;
      deployedPositions.push({
        bucket:
          ev.proposal.actionType === "YIELD_DEPOSIT"
            ? `${ev.proposal.protocol} (${ev.proposal.assetOut})`
            : `LST Carry (${ev.proposal.assetOut})`,
        protocol: ev.proposal.protocol,
        asset: ev.proposal.assetOut,
        allocationUsd: ev.approvedNotionalUsd,
        weightPct: Number(((ev.approvedNotionalUsd / initialCapitalUsd) * 100).toFixed(2)),
        expectedApyPct: ev.proposal.expectedApyPct,
        category: ev.proposal.actionType === "YIELD_DEPOSIT" ? "stable-yield" : "liquid-staking",
      });
    }
  }

  const stableReserveUsd = Number(Math.max(0, initialCapitalUsd - deployedUsd).toFixed(2));
  const stableReservePct = Number(((stableReserveUsd / initialCapitalUsd) * 100).toFixed(2));
  deployedPositions.push({
    bucket: "Liquid USDC Reserve Buffer",
    protocol: "steve-capital-vault",
    asset: "USDC",
    allocationUsd: stableReserveUsd,
    weightPct: stableReservePct,
    expectedApyPct: 0,
    category: "stable-reserve",
  });

  const weightedExpectedApyPct = Number(
    deployedPositions
      .reduce((acc, pos) => acc + (pos.allocationUsd / initialCapitalUsd) * pos.expectedApyPct, 0)
      .toFixed(3),
  );
  const projectedAnnualYieldUsd = Number(
    ((initialCapitalUsd * weightedExpectedApyPct) / 100).toFixed(2),
  );
  const projectedMonthlyYieldUsd = Number((projectedAnnualYieldUsd / 12).toFixed(2));

  // Step 7: MultiHopper Route Plan + Ace Data Cloud Brief + Adversarial Stress Tests
  const sweepAction = evaluatedActions.find(
    (e) => e.proposal.actionType === "MULTIHOPPER_SWEEP",
  );
  const sweepPrincipal =
    sweepAction && sweepAction.approvedNotionalUsd > 0
      ? sweepAction.approvedNotionalUsd
      : mandate.profitSweepThresholdUsd;

  const [multiHopperRoute, aceResearch] = await Promise.all([
    planMultiHopperTreasurySweep({
      apiBase: config.multiHopperApiBase,
      mcpUrl: config.multiHopperMcpUrl,
      apiKey: config.multiHopperApiKey,
      principalUsd: sweepPrincipal,
      tokenSymbol: "USDC",
      destinationWallet: treasuryWallet.toBase58(),
      hopCount: 3,
    }),
    generateAceMarketBrief({
      apiToken: config.aceDataApiToken,
      solUsd,
      quotes: jupiterQuotes,
      topYields: yieldOpportunities,
    }),
  ]);

  const stressTests = runAdversarialGuardrailStressTests(mandate, initialCapitalUsd);
  const auditTrail = buildAuditTrail(evaluatedActions, runId, pdaManifest.memoryLedgerPda);

  return {
    schemaVersion: "1.0.0",
    runId,
    generatedAt: new Date().toISOString(),
    mode: config.mode,
    agentName: "Aegis Capital Agent",
    operator: {
      studio: "Webin Studio",
      email: "support@webinstudio.co.kr",
      repository: "https://github.com/webinstudio-plugins/oobe-capital-agent-webin",
    },
    mandate,
    solana,
    oobeSap: {
      pdaManifest,
      onChainOverview,
      mcpGateway,
    },
    marketPrices: {
      solUsd,
      jitoSolUsd,
      mSolUsd,
      jitoSolPerSol: solUsd > 0 && jitoSolUsd > 0 ? Number((jitoSolUsd / solUsd).toFixed(4)) : 0,
      mSolPerSol: solUsd > 0 && mSolUsd > 0 ? Number((mSolUsd / solUsd).toFixed(4)) : 0,
    },
    jupiterQuotes,
    yieldOpportunities,
    evaluatedActions,
    stressTests,
    portfolio: {
      initialCapitalUsd,
      deployedUsd: Number(deployedUsd.toFixed(2)),
      stableReserveUsd,
      stableReservePct,
      weightedExpectedApyPct,
      projectedAnnualYieldUsd,
      projectedMonthlyYieldUsd,
      positions: deployedPositions,
    },
    multiHopperRoute,
    aceResearch,
    auditTrail,
    circuitBreaker: {
      tripped: finalPolicyState.circuitBreakerTripped,
      reason: finalPolicyState.circuitBreakerReason,
      currentDrawdownPct: finalPolicyState.currentDrawdownPct,
      consecutiveFailures: finalPolicyState.consecutiveFailures,
      dailySpendUsedUsd: finalPolicyState.dailySpendUsedUsd,
      dailyX402SpendUsedUsd: finalPolicyState.dailyX402SpendUsedUsd,
    },
  };
}

/**
 * Generates an import-ready Steve Capital Strategy & MCP Workspace Manifest JSON
 * so operators can mirror the exact guardrails, sub-agent vaults, and partner MCP
 * connections directly inside https://steve.oobeprotocol.ai/.
 */
export function buildSteveCapitalManifest(
  mandate: CapitalMandate,
  agentWalletPubkey?: string,
) {
  return {
    schema: "steve-capital-strategy/v1",
    name: "Aegis Balanced Solana Carry & MultiHopper Treasury Agent",
    author: "Webin Studio (support@webinstudio.co.kr)",
    platform: "https://steve.oobeprotocol.ai/",
    sapProgramId: "SAPpUhsWLJG1FfkGRcXagEDMrMsWGjbky7AyhGpFETZ",
    agentWallet: agentWalletPubkey || "<PASTE_YOUR_FUNDED_STEVE_CAPITAL_AGENT_WALLET>",
    minRecommendedFundingUsdc: 25,
    mandate: {
      riskProfile: mandate.riskProfile,
      maxSlippageBps: mandate.maxSlippageBps,
      maxPriceImpactPct: mandate.maxPriceImpactPct,
      minStableReservePct: Math.round(mandate.minStableReserveRatio * 100),
      maxSinglePositionPct: Math.round(mandate.maxSinglePositionRatio * 100),
      maxSingleTxUsd: mandate.maxSingleTxUsd,
      maxDailySpendUsd: mandate.maxDailySpendUsd,
      maxDailyX402BudgetUsd: mandate.maxDailyX402BudgetUsd,
      circuitBreakerDrawdownPct: mandate.circuitBreakerDrawdownPct,
      allowImpermanentLoss: mandate.allowImpermanentLoss,
      allowedProtocols: mandate.allowedProtocols,
    },
    targetConvictions: [
      { bucket: "Kamino Stable Carry (PYUSD/USDC)", targetWeightPct: 35, protocol: "kamino-lend", ilRisk: "none" },
      { bucket: "Liquid Staking Primary (mSOL/JitoSOL)", targetWeightPct: 22, protocol: "marinade-liquid-staking", ilRisk: "none" },
      { bucket: "Liquid Staking Diversifier (JitoSOL)", targetWeightPct: 15, protocol: "jito-liquid-staking", ilRisk: "none" },
      { bucket: "USDC Treasury Reserve Buffer", targetWeightPct: 28, protocol: "steve-capital-vault", ilRisk: "none" },
    ],
    subAgents: [
      {
        name: "yield-scout",
        role: "Scans Kamino/Jito/Marinade/Orca/Raydium/Meteora TVL & organic APY",
        permissions: ["read-only-market-data", "propose-rebalance"],
        vaultSpendCapUsd: 0,
      },
      {
        name: "execution-swap",
        role: "Routes approved allocations via Jupiter Swap v1 under <=50 bps slippage",
        permissions: ["jupiter-swap", "kamino-deposit"],
        vaultSpendCapUsd: mandate.maxSingleTxUsd,
      },
      {
        name: "risk-sentinel",
        role: "Deterministic mandate verifier + circuit breaker + SHA-256 audit logger",
        permissions: ["veto-action", "halt-circuit-breaker", "sap-ledger-attest"],
        vaultSpendCapUsd: mandate.maxDailyX402BudgetUsd,
      },
      {
        name: "treasury-router",
        role: "Executes TRM-screened 3-hop profit sweeps via MultiHopper MCP",
        permissions: ["multihopper-estimate", "multihopper-transfer"],
        vaultSpendCapUsd: 100,
      },
    ],
    mcpServers: {
      sap: {
        url: "https://mcp.sap.oobeprotocol.ai/mcp",
        transport: "streamable-http",
      },
      multihopper: {
        url: "https://multihopper.com/api/mcp",
        transport: "streamable-http",
        headers: {
          "x-api-key": "${MULTIHOPPER_API_KEY}",
        },
      },
      aceDataCloud: {
        platform: "https://platform.acedata.cloud/",
        notes: "Connect Ace MCP inside Steve Capital MCP Workspace for research briefings",
      },
    },
  };
}
