export type AgentMode = "dry-run" | "live";

export type RiskProfile = "conservative" | "balanced" | "growth";

export type GuardrailVerdict = "APPROVED" | "ADJUSTED" | "VETOED" | "CIRCUIT_BREAKER_TRIPPED";

export interface CapitalMandate {
  id: string;
  name: string;
  ownerBusiness: string;
  riskProfile: RiskProfile;
  /** Minimum stablecoin liquidity reserve as a fraction of NAV (0..1) */
  minStableReserveRatio: number;
  /** Maximum allocation to any single non-stable protocol/asset (0..1) */
  maxSinglePositionRatio: number;
  /** Maximum swap slippage tolerance in basis points (e.g. 50 = 0.50%) */
  maxSlippageBps: number;
  /** Maximum Jupiter price impact allowed per swap (percentage, e.g. 0.35 = 0.35%) */
  maxPriceImpactPct: number;
  /** Maximum single transaction notional value in USD */
  maxSingleTxUsd: number;
  /** Rolling 24-hour cumulative spend / rebalance ceiling in USD */
  maxDailySpendUsd: number;
  /** Rolling 24-hour x402 SAP MCP micropayment ceiling in USD */
  maxDailyX402BudgetUsd: number;
  /** Minimum pool TVL in USD to pass institutional liquidity gate */
  minPoolTvlUsd: number;
  /** Whether pools with impermanent loss risk are allowed */
  allowImpermanentLoss: boolean;
  /** Drawdown percentage that trips the autonomous circuit breaker */
  circuitBreakerDrawdownPct: number;
  /** Maximum consecutive failed execution attempts before circuit breaker halts */
  maxConsecutiveFailures: number;
  /** Profit sweep threshold (USD) triggering MultiHopper non-custodial treasury routing */
  profitSweepThresholdUsd: number;
  /** Allowlisted Solana DeFi protocols supported by Steve Capital & SAP MCP */
  allowedProtocols: string[];
}

export interface SolanaTelemetry {
  rpcUrl: string;
  cluster: "mainnet-beta" | "devnet" | "localnet";
  slot: number;
  blockHeight: number;
  epoch: number;
  epochProgressPct: number;
  estimatedTps: number;
  medianPriorityFeeMicroLamports: number;
  rpcLatencyMs: number;
  sapProgramExecutable: boolean;
  sapProgramId: string;
  walletAddress: string;
  walletBalanceSol: number | null;
  walletBalanceUsdc: number | null;
  capturedAt: string;
}

export interface SapPdaManifest {
  programId: string;
  globalRegistryPda: string;
  agentPda: string;
  agentStatsPda: string;
  pricingMenuPda: string;
  memoryVaultPda: string;
  sessionPda: string;
  memoryLedgerPda: string;
  escrowV2Pda: string;
  treasuryWallet: string;
  sessionSeedLabel: string;
}

export interface SapNetworkOverviewSnapshot {
  source: "onchain-sap-sdk" | "fallback";
  totalAgents: string;
  activeAgents: string;
  totalFeedbacks: string;
  totalTools: number;
  totalVaults: number;
  totalAttestations: number;
  totalCapabilities: number;
  totalProtocols: number;
  authority: string;
  agentRegisteredOnChain: boolean;
}

export interface SapMcpToolFamilyCount {
  prefix: string;
  count: number;
}

export interface SapX402Quote {
  toolName: string;
  protocol: string;
  network: string;
  asset: string;
  amountAtomic: string;
  amountUsdc: number;
  payTo: string;
  headerName: string;
}

export interface SapMcpSnapshot {
  endpoint: string;
  connected: boolean;
  sessionId: string | null;
  serverName: string;
  serverVersion: string;
  custodyModel: string;
  totalTools: number;
  topToolFamilies: SapMcpToolFamilyCount[];
  agentStartReady: boolean;
  protocolProgramId: string | null;
  registrationFeeSol: number | null;
  x402SampleQuote: SapX402Quote | null;
  latencyMs: number;
  error?: string;
}

export interface JupiterQuoteSnapshot {
  pair: string;
  inputMint: string;
  outputMint: string;
  inputSymbol: string;
  outputSymbol: string;
  inAmountAtomic: string;
  outAmountAtomic: string;
  inAmountHuman: number;
  outAmountHuman: number;
  impliedPrice: number;
  slippageBps: number;
  priceImpactPct: number;
  routeLabels: string[];
  routeHops: number;
  apiSource: string;
  latencyMs: number;
}

export interface YieldOpportunity {
  poolId: string;
  project: string;
  protocolDisplayName: string;
  symbol: string;
  chain: string;
  tvlUsd: number;
  apy: number;
  apyBase: number;
  apyReward: number;
  ilRisk: "no" | "yes";
  stablecoin: boolean;
  riskAdjustedScore: number;
  mandateEligible: boolean;
  rejectionReasons: string[];
}

export interface ProposedAction {
  id: string;
  subAgent: "yield-scout" | "execution-swap" | "treasury-router" | "risk-sentinel";
  actionType: "SWAP_ALLOCATE" | "YIELD_DEPOSIT" | "MULTIHOPPER_SWEEP" | "X402_TOOL_CALL" | "HOLD_RESERVE";
  protocol: string;
  assetIn: string;
  assetOut: string;
  notionalUsd: number;
  expectedApyPct: number;
  slippageBps: number;
  priceImpactPct: number;
  poolTvlUsd: number;
  hasImpermanentLoss: boolean;
  rationale: string;
  targetAllocationRatio: number;
  sapMcpToolRef: string;
}

export interface GuardrailCheckDetail {
  rule: string;
  passed: boolean;
  limit: string;
  observed: string;
  severity: "INFO" | "WARN" | "BLOCK";
}

export interface EvaluatedAction {
  proposal: ProposedAction;
  verdict: GuardrailVerdict;
  approvedNotionalUsd: number;
  checks: GuardrailCheckDetail[];
  summary: string;
}

export interface PortfolioPosition {
  bucket: string;
  protocol: string;
  asset: string;
  allocationUsd: number;
  weightPct: number;
  expectedApyPct: number;
  category: "stable-reserve" | "liquid-staking" | "stable-yield" | "treasury-sweep";
}

export interface MultiHopperRoutePlan {
  mode: "live-api" | "deterministic-dry-run";
  mcpEndpoint: string;
  apiBase: string;
  transferId: string;
  complianceProvider: "TRM Labs";
  complianceScreened: boolean;
  tokenSymbol: string;
  principalUsd: number;
  hopCount: number;
  hops: Array<{
    step: number;
    hopLabel: string;
    delaySeconds: number;
    splitPct: number;
  }>;
  protocolFeePct: number;
  protocolFeeUsd: number;
  builderRevSharePct: number;
  builderRevShareUsd: number;
  netDeliveredUsd: number;
  destinationWallet: string;
  mcpCallSequence: string[];
  status: "ESTIMATED_DRY_RUN" | "PREPARED_UNSIGNED" | "CONFIRMED_MAINNET";
}

export interface AceResearchBrief {
  mode: "live-api" | "offline-brief";
  platformUrl: string;
  paidRequestsCompleted: number;
  paidRequestsRequiredForSideTrack: number;
  headline: string;
  marketRegime: "RISK_ON" | "NEUTRAL_CARRY" | "DEFENSIVE";
  bulletInsights: string[];
}

export interface AuditReceipt {
  sequence: number;
  timestamp: string;
  actionId: string;
  subAgent: string;
  verdict: GuardrailVerdict;
  notionalUsd: number;
  prevHash: string;
  decisionHash: string;
}

export interface StressTestScenarioResult {
  scenarioName: string;
  description: string;
  expectedVerdict: GuardrailVerdict;
  actualVerdict: GuardrailVerdict;
  passed: boolean;
  triggeredRules: string[];
}

export interface SimulationRunReport {
  schemaVersion: "1.0.0";
  runId: string;
  generatedAt: string;
  mode: AgentMode;
  agentName: string;
  operator: {
    studio: string;
    email: string;
    repository: string;
  };
  mandate: CapitalMandate;
  solana: SolanaTelemetry;
  oobeSap: {
    pdaManifest: SapPdaManifest;
    onChainOverview: SapNetworkOverviewSnapshot;
    mcpGateway: SapMcpSnapshot;
  };
  marketPrices: {
    solUsd: number;
    jitoSolUsd: number;
    mSolUsd: number;
    jitoSolPerSol: number;
    mSolPerSol: number;
  };
  jupiterQuotes: JupiterQuoteSnapshot[];
  yieldOpportunities: YieldOpportunity[];
  evaluatedActions: EvaluatedAction[];
  stressTests: StressTestScenarioResult[];
  portfolio: {
    initialCapitalUsd: number;
    deployedUsd: number;
    stableReserveUsd: number;
    stableReservePct: number;
    weightedExpectedApyPct: number;
    projectedAnnualYieldUsd: number;
    projectedMonthlyYieldUsd: number;
    positions: PortfolioPosition[];
  };
  multiHopperRoute: MultiHopperRoutePlan;
  aceResearch: AceResearchBrief;
  auditTrail: {
    hashAlgorithm: "SHA-256";
    entryCount: number;
    merkleRoot: string;
    sapLedgerPdaTarget: string;
    receipts: AuditReceipt[];
  };
  circuitBreaker: {
    tripped: boolean;
    reason: string | null;
    currentDrawdownPct: number;
    consecutiveFailures: number;
    dailySpendUsedUsd: number;
    dailyX402SpendUsedUsd: number;
  };
}
