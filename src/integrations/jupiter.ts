import { SOLANA_MINTS } from "../config.js";
import type { JupiterQuoteSnapshot } from "../types.js";

interface JupiterRawQuote {
  inputMint: string;
  inAmount: string;
  outputMint: string;
  outAmount: string;
  priceImpactPct: string;
  slippageBps: number;
  routePlan?: Array<{
    swapInfo?: {
      label?: string;
    };
  }>;
}

export interface QuoteRequestParams {
  pair: string;
  inputMint: string;
  outputMint: string;
  inputSymbol: string;
  outputSymbol: string;
  inputDecimals: number;
  outputDecimals: number;
  amountAtomic: string;
  slippageBps: number;
}

const FALLBACK_ENDPOINTS = [
  "https://lite-api.jup.ag/swap/v1/quote",
  "https://api.jup.ag/swap/v1/quote",
];

/**
 * Fetches a live read-only swap route quote from Jupiter Swap v1 API
 * with automatic failover between lite-api.jup.ag and api.jup.ag.
 */
export async function fetchJupiterQuote(
  params: QuoteRequestParams,
  primaryEndpoint: string,
  timeoutMs = 10_000,
): Promise<JupiterQuoteSnapshot> {
  const endpoints = Array.from(new Set([primaryEndpoint, ...FALLBACK_ENDPOINTS]));
  let lastError: Error | null = null;

  for (const baseUrl of endpoints) {
    const startedAt = Date.now();
    const url = new URL(baseUrl);
    url.searchParams.set("inputMint", params.inputMint);
    url.searchParams.set("outputMint", params.outputMint);
    url.searchParams.set("amount", params.amountAtomic);
    url.searchParams.set("slippageBps", String(params.slippageBps));

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url.toString(), {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} from ${baseUrl}`);
      }
      const raw = (await res.json()) as JupiterRawQuote;
      const inHuman = Number(raw.inAmount) / 10 ** params.inputDecimals;
      const outHuman = Number(raw.outAmount) / 10 ** params.outputDecimals;
      const impliedPrice = inHuman > 0 ? outHuman / inHuman : 0;

      const routeLabels = Array.from(
        new Set(
          (raw.routePlan ?? [])
            .map((leg) => leg.swapInfo?.label)
            .filter((label): label is string => Boolean(label)),
        ),
      );

      return {
        pair: params.pair,
        inputMint: raw.inputMint,
        outputMint: raw.outputMint,
        inputSymbol: params.inputSymbol,
        outputSymbol: params.outputSymbol,
        inAmountAtomic: raw.inAmount,
        outAmountAtomic: raw.outAmount,
        inAmountHuman: Number(inHuman.toFixed(6)),
        outAmountHuman: Number(outHuman.toFixed(6)),
        impliedPrice: Number(impliedPrice.toFixed(6)),
        slippageBps: raw.slippageBps ?? params.slippageBps,
        priceImpactPct: Number(Math.abs(Number(raw.priceImpactPct || "0")).toFixed(5)),
        routeLabels: routeLabels.length > 0 ? routeLabels : ["Jupiter Router"],
        routeHops: raw.routePlan?.length ?? 1,
        apiSource: baseUrl,
        latencyMs: Date.now() - startedAt,
      };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error(`All Jupiter quote endpoints failed for ${params.pair}: ${lastError?.message}`);
}

/**
 * Fetches live Solana capital routing quotes for core Steve Capital allocation legs:
 *  - SOL -> USDC (spot SOL price benchmark)
 *  - USDC -> JitoSOL (liquid staking allocation route)
 *  - USDC -> mSOL (Marinade liquid staking allocation route)
 *  - USDC -> PYUSD (Kamino stable yield entry route)
 */
export async function fetchCoreCapitalQuotes(
  primaryEndpoint: string,
  slippageBps: number,
  sampleAllocationUsdc = 250,
): Promise<JupiterQuoteSnapshot[]> {
  const usdcAtomic = String(Math.round(sampleAllocationUsdc * 1_000_000));

  const requests: QuoteRequestParams[] = [
    {
      pair: "SOL/USDC",
      inputMint: SOLANA_MINTS.WSOL,
      outputMint: SOLANA_MINTS.USDC,
      inputSymbol: "SOL",
      outputSymbol: "USDC",
      inputDecimals: 9,
      outputDecimals: 6,
      amountAtomic: "1000000000", // 1 SOL
      slippageBps,
    },
    {
      pair: "USDC/JitoSOL",
      inputMint: SOLANA_MINTS.USDC,
      outputMint: SOLANA_MINTS.JITOSOL,
      inputSymbol: "USDC",
      outputSymbol: "JitoSOL",
      inputDecimals: 6,
      outputDecimals: 9,
      amountAtomic: usdcAtomic,
      slippageBps,
    },
    {
      pair: "USDC/mSOL",
      inputMint: SOLANA_MINTS.USDC,
      outputMint: SOLANA_MINTS.MSOL,
      inputSymbol: "USDC",
      outputSymbol: "mSOL",
      inputDecimals: 6,
      outputDecimals: 9,
      amountAtomic: usdcAtomic,
      slippageBps,
    },
    {
      pair: "USDC/PYUSD",
      inputMint: SOLANA_MINTS.USDC,
      outputMint: SOLANA_MINTS.PYUSD,
      inputSymbol: "USDC",
      outputSymbol: "PYUSD",
      inputDecimals: 6,
      outputDecimals: 6,
      amountAtomic: usdcAtomic,
      slippageBps,
    },
  ];

  const settled = await Promise.allSettled(
    requests.map((req) => fetchJupiterQuote(req, primaryEndpoint)),
  );

  const quotes: JupiterQuoteSnapshot[] = [];
  for (const result of settled) {
    if (result.status === "fulfilled") {
      quotes.push(result.value);
    }
  }
  if (quotes.length === 0) {
    throw new Error("Unable to obtain any live Jupiter quotes");
  }
  return quotes;
}
