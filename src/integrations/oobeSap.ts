import crypto from "node:crypto";
import { Keypair, PublicKey } from "@solana/web3.js";
import { SapConnection } from "@oobe-protocol-labs/synapse-sap-sdk";
import { MAINNET_SAP_PROGRAM_ID, TREASURY_WALLET } from "@oobe-protocol-labs/synapse-sap-sdk/constants";
import * as Pda from "@oobe-protocol-labs/synapse-sap-sdk/pda";
import type {
  SapMcpSnapshot,
  SapMcpToolFamilyCount,
  SapNetworkOverviewSnapshot,
  SapPdaManifest,
  SapX402Quote,
} from "../types.js";

/**
 * Derive all canonical OOBE Protocol Synapse Agent Protocol (SAP v2) PDAs
 * using the official @oobe-protocol-labs/synapse-sap-sdk pure PDA functions.
 */
export function deriveSapPdaManifest(
  ownerWallet: PublicKey,
  sessionSeedLabel = "aegis-capital-agent-v1",
  programId: PublicKey = MAINNET_SAP_PROGRAM_ID,
): SapPdaManifest {
  const [globalRegistryPda] = Pda.deriveGlobalRegistry(programId);
  const [agentPda] = Pda.deriveAgent(ownerWallet, programId);
  const [agentStatsPda] = Pda.deriveAgentStats(agentPda, programId);
  const [pricingMenuPda] = Pda.derivePricingMenu(agentPda, programId);
  const [memoryVaultPda] = Pda.deriveVault(agentPda, programId);

  const sessionHash = crypto.createHash("sha256").update(sessionSeedLabel).digest();
  const [sessionPda] = Pda.deriveSession(memoryVaultPda, sessionHash, programId);
  const [memoryLedgerPda] = Pda.deriveLedger(sessionPda, programId);
  const [escrowV2Pda] = Pda.deriveEscrowV2(agentPda, ownerWallet, 0n, programId);

  return {
    programId: programId.toBase58(),
    globalRegistryPda: globalRegistryPda.toBase58(),
    agentPda: agentPda.toBase58(),
    agentStatsPda: agentStatsPda.toBase58(),
    pricingMenuPda: pricingMenuPda.toBase58(),
    memoryVaultPda: memoryVaultPda.toBase58(),
    sessionPda: sessionPda.toBase58(),
    memoryLedgerPda: memoryLedgerPda.toBase58(),
    escrowV2Pda: escrowV2Pda.toBase58(),
    treasuryWallet: TREASURY_WALLET.toBase58(),
    sessionSeedLabel,
  };
}

/**
 * Query live on-chain SAP v2 GlobalRegistry & Agent registration state directly
 * from Solana mainnet using @oobe-protocol-labs/synapse-sap-sdk (zero x402 fee).
 */
export async function fetchOnChainSapOverview(
  rpcUrl: string,
  ownerWallet: PublicKey,
): Promise<SapNetworkOverviewSnapshot> {
  try {
    // Ephemeral read-only signer strictly for AnchorProvider instantiation; never holds funds or signs writes
    const readOnlyKeypair = Keypair.generate();
    const { client } = SapConnection.fromKeypair(rpcUrl, readOnlyKeypair, {
      commitment: "confirmed",
      cluster: "mainnet-beta",
    });

    const [overview, agentAccount] = await Promise.all([
      client.discovery.getNetworkOverview(),
      client.agent.fetchNullable(ownerWallet).catch(() => null),
    ]);

    return {
      source: "onchain-sap-sdk",
      totalAgents: String(overview.totalAgents),
      activeAgents: String(overview.activeAgents),
      totalFeedbacks: String(overview.totalFeedbacks),
      totalTools: Number(overview.totalTools),
      totalVaults: Number(overview.totalVaults),
      totalAttestations: Number(overview.totalAttestations),
      totalCapabilities: Number(overview.totalCapabilities),
      totalProtocols: Number(overview.totalProtocols),
      authority: overview.authority.toBase58(),
      agentRegisteredOnChain: agentAccount !== null,
    };
  } catch {
    return {
      source: "fallback",
      totalAgents: "0",
      activeAgents: "0",
      totalFeedbacks: "0",
      totalTools: 0,
      totalVaults: 0,
      totalAttestations: 0,
      totalCapabilities: 0,
      totalProtocols: 0,
      authority: TREASURY_WALLET.toBase58(),
      agentRegisteredOnChain: false,
    };
  }
}

interface McpJsonRpcResponse {
  jsonrpc: string;
  id?: number | string;
  result?: Record<string, unknown>;
  error?: {
    code: number;
    message: string;
    data?: Record<string, unknown>;
  };
}

function parseStreamableMcpBody(rawText: string): McpJsonRpcResponse {
  const trimmed = rawText.trim();
  if (trimmed.startsWith("{")) {
    return JSON.parse(trimmed) as McpJsonRpcResponse;
  }
  const dataLines = trimmed
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.replace(/^data:\s*/, "").trim())
    .filter(Boolean);

  if (dataLines.length === 0) {
    throw new Error(`Unexpected SAP MCP streamable response format: ${trimmed.slice(0, 140)}`);
  }
  return JSON.parse(dataLines[dataLines.length - 1]) as McpJsonRpcResponse;
}

function extractMcpTextPayload(resp: McpJsonRpcResponse): Record<string, unknown> | null {
  const content = resp.result?.content;
  if (!Array.isArray(content) || content.length === 0) return null;
  const first = content[0] as { text?: string };
  if (typeof first.text !== "string") return null;
  try {
    return JSON.parse(first.text) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Live Streamable HTTP MCP client for OOBE Protocol's Hosted SAP MCP Server
 * (https://mcp.sap.oobeprotocol.ai/mcp).
 *
 * Performs genuine MCP handshake, enumerates the live tool catalog, invokes
 * free protocol invariant tools, and probes x402 USDC pricing requirements
 * for budget accounting inside our Mandate Policy Engine.
 */
export async function probeLiveSapMcpGateway(
  endpoint: string,
  timeoutMs = 15_000,
): Promise<SapMcpSnapshot> {
  const startedAt = Date.now();

  const postMcp = async (
    body: Record<string, unknown>,
    sessionId?: string,
  ): Promise<{ status: number; sessionId: string | null; text: string }> => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };
    if (sessionId) {
      headers["mcp-session-id"] = sessionId;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await res.text();
      return {
        status: res.status,
        sessionId: res.headers.get("mcp-session-id"),
        text,
      };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    // 1. MCP initialize handshake
    const initRes = await postMcp({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "aegis-capital-agent-webin", version: "1.0.0" },
      },
    });
    const sessionId = initRes.sessionId;
    const initJson = parseStreamableMcpBody(initRes.text);
    const serverInfo = (initJson.result?.serverInfo ?? {}) as {
      name?: string;
      version?: string;
    };

    if (!sessionId) {
      throw new Error("SAP MCP server did not return mcp-session-id header");
    }

    // 2. Send notifications/initialized
    await postMcp({ jsonrpc: "2.0", method: "notifications/initialized" }, sessionId);

    // 3. Sequential MCP session requests with individual fault isolation
    // (Streamable HTTP MCP sessions handle sequential JSON-RPC calls far more reliably than concurrent bursts)
    const safeCall = async (body: Record<string, unknown>): Promise<string | null> => {
      try {
        const resp = await postMcp(body, sessionId);
        return resp.text;
      } catch {
        return null;
      }
    };

    const toolsText = await safeCall({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    const startText = await safeCall({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "sap_agent_start", arguments: {} },
    });
    const invText = await safeCall({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "sap_protocol_invariants", arguments: {} },
    });
    const x402Text = await safeCall({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "sap_get_global_state", arguments: {} },
    });

    const toolsJson = toolsText ? parseStreamableMcpBody(toolsText) : null;
    const toolsList = Array.isArray(toolsJson?.result?.tools)
      ? (toolsJson.result.tools as Array<{ name: string }>)
      : [];

    const familyMap = new Map<string, number>();
    for (const tool of toolsList) {
      const parts = tool.name.split("_");
      const prefix = parts.length >= 2 ? `${parts[0]}_${parts[1]}` : parts[0];
      familyMap.set(prefix, (familyMap.get(prefix) ?? 0) + 1);
    }
    const topToolFamilies: SapMcpToolFamilyCount[] = Array.from(familyMap.entries())
      .map(([prefix, count]) => ({ prefix, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);

    const startPayload = startText ? extractMcpTextPayload(parseStreamableMcpBody(startText)) : null;
    const invPayload = invText ? extractMcpTextPayload(parseStreamableMcpBody(invText)) : null;

    const protocolObj = (invPayload?.protocol ?? {}) as {
      programId?: string;
      custodyModel?: string;
    };
    const regFeeObj = (invPayload?.registrationFee ?? {}) as { sol?: number };

    // Parse x402 challenge quote if returned as -32001 payment_required
    let x402SampleQuote: SapX402Quote | null = null;
    if (x402Text) {
      try {
        const x402Json = parseStreamableMcpBody(x402Text);
        const reqs = x402Json.error?.data?.paymentRequirements;
        const instructions = x402Json.error?.data?.instructions as { header?: string } | undefined;
        if (Array.isArray(reqs) && reqs.length > 0) {
          const first = reqs[0] as {
            network?: string;
            amount?: string;
            asset?: string;
            payTo?: string;
          };
          const atomic = first.amount ?? "0";
          x402SampleQuote = {
            toolName: "sap_get_global_state",
            protocol: "x402",
            network: first.network ?? "solana:mainnet",
            asset: first.asset ?? "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
            amountAtomic: atomic,
            amountUsdc: Number(atomic) / 1_000_000,
            payTo: first.payTo ?? TREASURY_WALLET.toBase58(),
            headerName: instructions?.header ?? "Payment-Signature",
          };
        }
      } catch {
        // Ignore if endpoint made tool free
      }
    }

    return {
      endpoint,
      connected: true,
      sessionId,
      serverName: serverInfo.name ?? "sap-mcp-server",
      serverVersion: serverInfo.version ?? "unknown",
      custodyModel: protocolObj.custodyModel ?? "non-custodial",
      totalTools: toolsList.length,
      topToolFamilies,
      agentStartReady: Boolean(startPayload?.success),
      protocolProgramId: protocolObj.programId ?? MAINNET_SAP_PROGRAM_ID.toBase58(),
      registrationFeeSol: typeof regFeeObj.sol === "number" ? regFeeObj.sol : null,
      x402SampleQuote,
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    return {
      endpoint,
      connected: false,
      sessionId: null,
      serverName: "sap-mcp-server",
      serverVersion: "unreachable",
      custodyModel: "non-custodial",
      totalTools: 0,
      topToolFamilies: [],
      agentStartReady: false,
      protocolProgramId: MAINNET_SAP_PROGRAM_ID.toBase58(),
      registrationFeeSol: null,
      x402SampleQuote: null,
      latencyMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
