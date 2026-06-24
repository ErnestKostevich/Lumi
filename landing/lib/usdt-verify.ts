/**
 * On-chain USDT transfer verification for TRC-20 (TRON) and ERC-20 (Ethereum).
 */

import {
  PAYMENT_WINDOW_MS,
  USDT_CONTRACTS,
  WALLETS,
  usdtAmountMicro,
  type PaymentNetwork,
} from "./payments.js";

export interface VerifyResult {
  ok: boolean;
  reason?: string;
  timestamp?: number;
}

const TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c26a04a1f869f94e494";

function normalizeEth(addr: string): string {
  return addr.trim().toLowerCase();
}

function normalizeTron(addr: string): string {
  return addr.trim();
}

function isWithinWindow(timestampMs: number, now = Date.now()): boolean {
  return now - timestampMs <= PAYMENT_WINDOW_MS && timestampMs <= now + 60_000;
}

export async function verifyUsdtPayment(
  network: PaymentNetwork,
  txHash: string,
  expectedUsd: number,
): Promise<VerifyResult> {
  const hash = txHash.trim();
  if (!hash) return { ok: false, reason: "missing tx hash" };

  if (network === "trc20") {
    if (!/^[0-9a-fA-F]{64}$/.test(hash)) {
      return { ok: false, reason: "invalid TRON tx hash (expect 64 hex chars)" };
    }
    return verifyTrc20(hash, expectedUsd);
  }

  const ethHash = hash.startsWith("0x") ? hash : `0x${hash}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(ethHash)) {
    return { ok: false, reason: "invalid Ethereum tx hash (expect 0x + 64 hex chars)" };
  }
  return verifyErc20(ethHash, expectedUsd);
}

async function verifyTrc20(txHash: string, expectedUsd: number): Promise<VerifyResult> {
  const expectedMicro = usdtAmountMicro(expectedUsd);
  const recipient = normalizeTron(WALLETS.trc20);
  const contract = normalizeTron(USDT_CONTRACTS.trc20);

  const infoRes = await fetch("https://api.trongrid.io/wallet/gettransactioninfobyid", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ value: txHash }),
  });
  if (!infoRes.ok) {
    return { ok: false, reason: "could not reach TRON network" };
  }
  const info = (await infoRes.json()) as {
    id?: string;
    blockTimeStamp?: number;
    receipt?: { result?: string };
  };
  if (!info?.id) return { ok: false, reason: "transaction not found on TRON" };
  if (info.receipt?.result && info.receipt.result !== "SUCCESS") {
    return { ok: false, reason: "transaction failed on-chain" };
  }

  const timestamp = info.blockTimeStamp ?? 0;
  if (!timestamp || !isWithinWindow(timestamp)) {
    return { ok: false, reason: "payment must be within the last 24 hours" };
  }

  const eventsRes = await fetch(
    `https://api.trongrid.io/v1/transactions/${txHash}/events`,
    { headers: { Accept: "application/json" } },
  );
  if (!eventsRes.ok) {
    return { ok: false, reason: "could not read TRON transfer events" };
  }
  const eventsBody = (await eventsRes.json()) as {
    data?: Array<{
      event_name?: string;
      contract_address?: string;
      result?: Record<string, string>;
    }>;
  };

  const transfer = (eventsBody.data ?? []).find((e) => {
    if (e.event_name !== "Transfer") return false;
    if (normalizeTron(e.contract_address ?? "") !== contract) return false;
    const to = normalizeTron(e.result?.to ?? e.result?.["1"] ?? "");
    const value = BigInt(e.result?.value ?? e.result?.["2"] ?? "0");
    return to === recipient && value === expectedMicro;
  });

  if (!transfer) {
    return {
      ok: false,
      reason: `no matching USDT transfer of exactly $${expectedUsd} to the TRC-20 address`,
    };
  }

  return { ok: true, timestamp };
}

async function verifyErc20(txHash: string, expectedUsd: number): Promise<VerifyResult> {
  const expectedMicro = usdtAmountMicro(expectedUsd);
  const recipient = normalizeEth(WALLETS.erc20);
  const contract = normalizeEth(USDT_CONTRACTS.erc20);
  const rpc = process.env.ETH_RPC_URL || "https://eth.llamarpc.com";

  const receipt = await ethRpc<{
    status?: string;
    blockNumber?: string;
    logs?: Array<{
      address?: string;
      topics?: string[];
      data?: string;
    }>;
  }>(rpc, "eth_getTransactionReceipt", [txHash]);

  if (!receipt) return { ok: false, reason: "transaction not found on Ethereum" };
  if (receipt.status !== "0x1") {
    return { ok: false, reason: "transaction failed on-chain" };
  }

  const block = await ethRpc<{ timestamp?: string }>(
    rpc,
    "eth_getBlockByNumber",
    [receipt.blockNumber, false],
  );
  const timestamp = block?.timestamp ? Number.parseInt(block.timestamp, 16) * 1000 : 0;
  if (!timestamp || !isWithinWindow(timestamp)) {
    return { ok: false, reason: "payment must be within the last 24 hours" };
  }

  const matched = (receipt.logs ?? []).some((log) => {
    if (normalizeEth(log.address ?? "") !== contract) return false;
    const topics = log.topics ?? [];
    if (topics[0]?.toLowerCase() !== TRANSFER_TOPIC) return false;
    if (topics.length < 3) return false;
    const to = "0x" + topics[2].slice(-40).toLowerCase();
    if (to !== recipient) return false;
    const amount = BigInt(log.data ?? "0x0");
    return amount === expectedMicro;
  });

  if (!matched) {
    return {
      ok: false,
      reason: `no matching USDT transfer of exactly $${expectedUsd} to the ERC-20 address`,
    };
  }

  return { ok: true, timestamp };
}

async function ethRpc<T>(rpc: string, method: string, params: unknown[]): Promise<T | null> {
  const r = await fetch(rpc, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!r.ok) return null;
  const j = (await r.json()) as { result?: T };
  return j.result ?? null;
}