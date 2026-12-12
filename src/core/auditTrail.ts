import crypto from "node:crypto";
import type { AuditReceipt, EvaluatedAction } from "../types.js";

const GENESIS_HASH = "0".repeat(64);

function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

/**
 * Computes a binary SHA-256 Merkle Root over an ordered list of leaf hex digests.
 * Mirrors OOBE Protocol's SAP MemoryLedger / ReceiptBatch Merkle verification pattern.
 */
export function computeMerkleRoot(leafHashes: string[]): string {
  if (leafHashes.length === 0) {
    return sha256Hex("AEGIS_EMPTY_LEDGER");
  }
  let level = [...leafHashes];
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const right = level[i + 1] ?? left;
      next.push(sha256Hex(`${left}:${right}`));
    }
    level = next;
  }
  return level[0];
}

/**
 * Builds a tamper-evident hash chain and Merkle root across all Risk Sentinel decisions.
 */
export function buildAuditTrail(
  evaluatedActions: EvaluatedAction[],
  runId: string,
  sapLedgerPdaTarget: string,
): {
  hashAlgorithm: "SHA-256";
  entryCount: number;
  merkleRoot: string;
  sapLedgerPdaTarget: string;
  receipts: AuditReceipt[];
} {
  const receipts: AuditReceipt[] = [];
  let prevHash = GENESIS_HASH;

  evaluatedActions.forEach((item, index) => {
    const timestamp = new Date().toISOString();
    const canonicalPayload = JSON.stringify({
      runId,
      seq: index + 1,
      actionId: item.proposal.id,
      subAgent: item.proposal.subAgent,
      protocol: item.proposal.protocol,
      verdict: item.verdict,
      approvedNotionalUsd: item.approvedNotionalUsd,
      prevHash,
    });
    const decisionHash = sha256Hex(canonicalPayload);
    receipts.push({
      sequence: index + 1,
      timestamp,
      actionId: item.proposal.id,
      subAgent: item.proposal.subAgent,
      verdict: item.verdict,
      notionalUsd: item.approvedNotionalUsd,
      prevHash,
      decisionHash,
    });
    prevHash = decisionHash;
  });

  return {
    hashAlgorithm: "SHA-256",
    entryCount: receipts.length,
    merkleRoot: computeMerkleRoot(receipts.map((r) => r.decisionHash)),
    sapLedgerPdaTarget,
    receipts,
  };
}
