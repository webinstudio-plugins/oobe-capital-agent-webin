import type { CapitalMandate, YieldOpportunity } from "../types.js";

interface DefiLlamaPool {
  pool: string;
  chain: string;
  project: string;
  symbol: string;
  tvlUsd: number;
  apy: number | null;
  apyBase: number | null;
  apyReward: number | null;
  ilRisk: string | null;
  stablecoin: boolean;
}

const PROTOCOL_DISPLAY: Record<string, string> = {
  "kamino-lend": "Kamino Lend",
  "kamino-liquidity": "Kamino Liquidity",
  "jito-liquid-staking": "Jito Liquid Staking",
  "marinade-liquid-staking": "Marinade Finance",
  "orca-dex": "Orca Whirlpools",
  "raydium-amm": "Raydium AMM/CLMM",
  "meteora-dlmm": "Meteora DLMM",
};

const TARGET_PROJECTS = new Set(Object.keys(PROTOCOL_DISPLAY));
const CORE_SYMBOLS = new Set([
  "USDC",
  "PYUSD",
  "USDT",
  "JITOSOL",
  "MSOL",
  "SOL",
  "SOL-USDC",
  "JITOSOL-SOL",
  "USDC-USDT",
  "USDS",
]);

/**
 * Computes a deterministic risk-adjusted yield score (0..100) rewarding:
 *  - Organic base APY over mercenary reward emissions (1.0x base + 0.55x reward)
 *  - Deep TVL liquidity (log-scaled liquidity factor)
 *  - Zero impermanent loss & stablecoin capital preservation bonus
 */
export function scoreYieldPool(pool: {
  tvlUsd: number;
  apyBase: number;
  apyReward: number;
  ilRisk: "no" | "yes";
  stablecoin: boolean;
}): number {
  const effectiveApy = pool.apyBase + pool.apyReward * 0.55;
  const tvlFactor = Math.min(1.25, Math.max(0.4, Math.log10(Math.max(pool.tvlUsd, 1_000_000)) - 5.5) / 2.2);
  const ilPenalty = pool.ilRisk === "yes" ? 0.65 : 1.0;
  const stableBonus = pool.stablecoin ? 1.15 : 1.0;
  const rawScore = effectiveApy * 7.5 * tvlFactor * ilPenalty * stableBonus;
  return Number(Math.min(100, Math.max(0, rawScore)).toFixed(2));
}

export function evaluatePoolEligibility(
  pool: Omit<YieldOpportunity, "mandateEligible" | "rejectionReasons">,
  mandate: CapitalMandate,
): { eligible: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!mandate.allowedProtocols.includes(pool.project)) {
    reasons.push(`Protocol ${pool.project} not in mandate allowlist`);
  }
  if (pool.tvlUsd < mandate.minPoolTvlUsd) {
    reasons.push(
      `TVL $${Math.round(pool.tvlUsd).toLocaleString()} below mandate floor $${mandate.minPoolTvlUsd.toLocaleString()}`,
    );
  }
  if (!mandate.allowImpermanentLoss && pool.ilRisk === "yes") {
    reasons.push("Impermanent loss risk disallowed by balanced mandate");
  }
  if (pool.apy <= 0.1) {
    reasons.push(`APY ${pool.apy.toFixed(2)}% below minimum carry hurdle (0.10%)`);
  }
  return { eligible: reasons.length === 0, reasons };
}

/**
 * Fetches live Solana DeFi yield telemetry from DefiLlama Yields API
 * across OOBE / Steve Capital supported protocols (Kamino, Jito, Marinade, Orca, Raydium, Meteora).
 */
export async function fetchLiveSolanaYields(
  mandate: CapitalMandate,
  timeoutMs = 18_000,
): Promise<YieldOpportunity[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch("https://yields.llama.fi/pools", {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`DefiLlama yields API HTTP ${res.status}`);
    }
    const payload = (await res.json()) as { data?: DefiLlamaPool[] };
    const pools = payload.data ?? [];

    const filtered = pools
      .filter((p) => {
        if (p.chain !== "Solana") return false;
        if (!TARGET_PROJECTS.has(p.project)) return false;
        if (!p.tvlUsd || p.tvlUsd < 5_000_000) return false;
        const apy = Number(p.apy ?? 0);
        if (!Number.isFinite(apy) || apy <= 0 || apy > 80) return false;
        const upperSym = p.symbol.toUpperCase();
        return CORE_SYMBOLS.has(upperSym) || p.stablecoin || p.project.includes("liquid-staking");
      })
      .map((p): YieldOpportunity => {
        const apy = Number((p.apy ?? 0).toFixed(3));
        const apyBase = Number((p.apyBase ?? apy).toFixed(3));
        const apyReward = Number((p.apyReward ?? 0).toFixed(3));
        const ilRisk: "no" | "yes" = String(p.ilRisk ?? "no").toLowerCase() === "yes" ? "yes" : "no";

        const baseObj = {
          poolId: p.pool,
          project: p.project,
          protocolDisplayName: PROTOCOL_DISPLAY[p.project] ?? p.project,
          symbol: p.symbol.toUpperCase(),
          chain: "Solana",
          tvlUsd: Math.round(p.tvlUsd),
          apy,
          apyBase,
          apyReward,
          ilRisk,
          stablecoin: Boolean(p.stablecoin),
          riskAdjustedScore: scoreYieldPool({
            tvlUsd: p.tvlUsd,
            apyBase,
            apyReward,
            ilRisk,
            stablecoin: Boolean(p.stablecoin),
          }),
        };

        const check = evaluatePoolEligibility(baseObj, mandate);
        return {
          ...baseObj,
          mandateEligible: check.eligible,
          rejectionReasons: check.reasons,
        };
      });

    // Deduplicate by project+symbol keeping highest TVL pool
    const deduped = new Map<string, YieldOpportunity>();
    for (const opp of filtered) {
      const key = `${opp.project}:${opp.symbol}`;
      const existing = deduped.get(key);
      if (!existing || opp.tvlUsd > existing.tvlUsd) {
        deduped.set(key, opp);
      }
    }

    return Array.from(deduped.values())
      .sort((a, b) => {
        if (a.mandateEligible !== b.mandateEligible) {
          return a.mandateEligible ? -1 : 1;
        }
        return b.riskAdjustedScore - a.riskAdjustedScore;
      })
      .slice(0, 12);
  } finally {
    clearTimeout(timer);
  }
}
