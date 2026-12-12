import { z } from "zod";
import type { AgentMode, CapitalMandate } from "./types.js";

const EnvSchema = z.object({
  AGENT_MODE: z.enum(["dry-run", "live"]).default("dry-run"),
  SOLANA_RPC_URL: z.string().url().default("https://api.mainnet-beta.solana.com"),
  AGENT_WALLET_PUBKEY: z.string().trim().optional().default(""),
  DRY_RUN_INITIAL_CAPITAL_USD: z.coerce.number().positive().default(1000),
  OOBE_SAP_MCP_URL: z.string().url().default("https://mcp.sap.oobeprotocol.ai/mcp"),
  JUPITER_QUOTE_API_URL: z.string().url().default("https://lite-api.jup.ag/swap/v1/quote"),
  MULTIHOPPER_API_KEY: z.string().trim().optional().default(""),
  MULTIHOPPER_API_BASE: z.string().url().default("https://multihopper.com"),
  MULTIHOPPER_MCP_URL: z.string().url().default("https://multihopper.com/api/mcp"),
  TREASURY_DESTINATION_PUBKEY: z.string().trim().optional().default(""),
  ACEDATA_API_TOKEN: z.string().trim().optional().default(""),
  DASHBOARD_PORT: z.coerce.number().int().min(1024).max(65535).default(4173),
});

export interface AppConfig {
  mode: AgentMode;
  solanaRpcUrl: string;
  agentWalletPubkey: string;
  initialCapitalUsd: number;
  oobeSapMcpUrl: string;
  jupiterQuoteApiUrl: string;
  multiHopperApiKey: string;
  multiHopperApiBase: string;
  multiHopperMcpUrl: string;
  treasuryDestinationPubkey: string;
  aceDataApiToken: string;
  dashboardPort: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.parse({
    AGENT_MODE: env.AGENT_MODE || undefined,
    SOLANA_RPC_URL: env.SOLANA_RPC_URL || undefined,
    AGENT_WALLET_PUBKEY: env.AGENT_WALLET_PUBKEY || undefined,
    DRY_RUN_INITIAL_CAPITAL_USD: env.DRY_RUN_INITIAL_CAPITAL_USD || undefined,
    OOBE_SAP_MCP_URL: env.OOBE_SAP_MCP_URL || undefined,
    JUPITER_QUOTE_API_URL: env.JUPITER_QUOTE_API_URL || undefined,
    MULTIHOPPER_API_KEY: env.MULTIHOPPER_API_KEY || undefined,
    MULTIHOPPER_API_BASE: env.MULTIHOPPER_API_BASE || undefined,
    MULTIHOPPER_MCP_URL: env.MULTIHOPPER_MCP_URL || undefined,
    TREASURY_DESTINATION_PUBKEY: env.TREASURY_DESTINATION_PUBKEY || undefined,
    ACEDATA_API_TOKEN: env.ACEDATA_API_TOKEN || undefined,
    DASHBOARD_PORT: env.DASHBOARD_PORT || undefined,
  });

  return {
    mode: parsed.AGENT_MODE,
    solanaRpcUrl: parsed.SOLANA_RPC_URL,
    agentWalletPubkey: parsed.AGENT_WALLET_PUBKEY,
    initialCapitalUsd: parsed.DRY_RUN_INITIAL_CAPITAL_USD,
    oobeSapMcpUrl: parsed.OOBE_SAP_MCP_URL,
    jupiterQuoteApiUrl: parsed.JUPITER_QUOTE_API_URL,
    multiHopperApiKey: parsed.MULTIHOPPER_API_KEY,
    multiHopperApiBase: parsed.MULTIHOPPER_API_BASE,
    multiHopperMcpUrl: parsed.MULTIHOPPER_MCP_URL,
    treasuryDestinationPubkey: parsed.TREASURY_DESTINATION_PUBKEY,
    aceDataApiToken: parsed.ACEDATA_API_TOKEN,
    dashboardPort: parsed.DASHBOARD_PORT,
  };
}

export function createDefaultMandate(initialCapitalUsd = 1000): CapitalMandate {
  return {
    id: "aegis-balanced-carry-v1",
    name: "Aegis Balanced Solana Carry & Treasury Routing Mandate",
    ownerBusiness: "Webin Studio",
    riskProfile: "balanced",
    minStableReserveRatio: 0.25,
    maxSinglePositionRatio: 0.40,
    maxSlippageBps: 50,
    maxPriceImpactPct: 0.35,
    maxSingleTxUsd: Math.max(250, Math.round(initialCapitalUsd * 0.45)),
    maxDailySpendUsd: Math.max(500, Math.round(initialCapitalUsd * 0.85)),
    maxDailyX402BudgetUsd: 1.0,
    minPoolTvlUsd: 25_000_000,
    allowImpermanentLoss: false,
    circuitBreakerDrawdownPct: 4.0,
    maxConsecutiveFailures: 3,
    profitSweepThresholdUsd: 25,
    allowedProtocols: [
      "kamino-lend",
      "jito-liquid-staking",
      "marinade-liquid-staking",
      "jupiter",
      "orca-dex",
      "raydium-amm",
      "meteora-dlmm",
      "multihopper",
      "oobe-sap-mcp",
    ],
  };
}

/** Well-known Solana Mainnet SPL mint addresses */
export const SOLANA_MINTS = {
  WSOL: "So11111111111111111111111111111111111111112",
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  JITOSOL: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",
  MSOL: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So",
  PYUSD: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
} as const;
