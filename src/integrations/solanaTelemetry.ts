import { Connection, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { MAINNET_SAP_PROGRAM_ID } from "@oobe-protocol-labs/synapse-sap-sdk/constants";
import { SOLANA_MINTS } from "../config.js";
import type { SolanaTelemetry } from "../types.js";

/**
 * Fetches live Solana RPC network health, slot/epoch telemetry, priority fees,
 * verifies OOBE SAP program deployment on-chain, and reads optional agent wallet balances.
 */
export async function fetchSolanaTelemetry(
  rpcUrl: string,
  agentWallet: PublicKey,
): Promise<SolanaTelemetry> {
  const startedAt = Date.now();
  const connection = new Connection(rpcUrl, "confirmed");

  const [
    epochInfo,
    perfSamples,
    priorityFees,
    sapProgramInfo,
    balanceLamports,
    usdcAccounts,
  ] = await Promise.all([
    connection.getEpochInfo("confirmed"),
    connection.getRecentPerformanceSamples(3).catch(() => []),
    connection.getRecentPrioritizationFees().catch(() => []),
    connection.getAccountInfo(MAINNET_SAP_PROGRAM_ID, "confirmed").catch(() => null),
    connection.getBalance(agentWallet, "confirmed").catch(() => null),
    connection
      .getParsedTokenAccountsByOwner(agentWallet, {
        mint: new PublicKey(SOLANA_MINTS.USDC),
      })
      .catch(() => null),
  ]);

  let estimatedTps = 0;
  if (perfSamples.length > 0) {
    const totalTx = perfSamples.reduce((acc, s) => acc + s.numTransactions, 0);
    const totalSec = perfSamples.reduce((acc, s) => acc + s.samplePeriodSecs, 0);
    estimatedTps = totalSec > 0 ? Math.round(totalTx / totalSec) : 0;
  }

  let medianPriorityFeeMicroLamports = 0;
  if (priorityFees.length > 0) {
    const sorted = priorityFees
      .map((f) => f.prioritizationFee)
      .sort((a, b) => a - b);
    medianPriorityFeeMicroLamports = sorted[Math.floor(sorted.length / 2)] ?? 0;
  }

  let walletBalanceUsdc: number | null = null;
  if (usdcAccounts) {
    walletBalanceUsdc = usdcAccounts.value.reduce((sum, acct) => {
      const uiAmount = acct.account.data.parsed?.info?.tokenAmount?.uiAmount;
      return sum + (typeof uiAmount === "number" ? uiAmount : 0);
    }, 0);
  }

  const cluster = rpcUrl.includes("devnet")
    ? "devnet"
    : rpcUrl.includes("localhost") || rpcUrl.includes("127.0.0.1")
      ? "localnet"
      : "mainnet-beta";

  return {
    rpcUrl,
    cluster,
    slot: epochInfo.absoluteSlot,
    blockHeight: epochInfo.blockHeight ?? epochInfo.absoluteSlot,
    epoch: epochInfo.epoch,
    epochProgressPct: Number(((epochInfo.slotIndex / epochInfo.slotsInEpoch) * 100).toFixed(2)),
    estimatedTps,
    medianPriorityFeeMicroLamports,
    rpcLatencyMs: Date.now() - startedAt,
    sapProgramExecutable: Boolean(sapProgramInfo?.executable),
    sapProgramId: MAINNET_SAP_PROGRAM_ID.toBase58(),
    walletAddress: agentWallet.toBase58(),
    walletBalanceSol:
      balanceLamports !== null ? Number((balanceLamports / LAMPORTS_PER_SOL).toFixed(6)) : null,
    walletBalanceUsdc: walletBalanceUsdc !== null ? Number(walletBalanceUsdc.toFixed(4)) : null,
    capturedAt: new Date().toISOString(),
  };
}
