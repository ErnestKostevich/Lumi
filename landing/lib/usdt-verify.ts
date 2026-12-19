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

/** Keccak-256("Transfer(address,address,uint256)") — 0x + 64 hex chars. */
export const TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_MAP: Record<string, number> = {};
for (let i = 0; i < BASE58_ALPHABET.length; i++) {
  BASE58_MAP[BASE58_ALPHABET[i]] = i;
}

function normalizeEth(addr: string): string {
  return addr.trim().toLowerCase();
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return hex;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function sha256(data: Uint8Array): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return new Uint8Array(digest);
}

async function sha256d(data: Uint8Array): Promise<Uint8Array> {
  return sha256(await sha256(data));
}

/** Decode a Base58 string into raw bytes. Returns null on invalid characters. */
export function decodeBase58(input: string): Uint8Array | null {
  if (!input) return null;
  const bytes: number[] = [0];
  for (const ch of input) {
    const value = BASE58_MAP[ch];
    if (value === undefined) return null;
    let carry = value;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }

  let leadingZeros = 0;
  for (const ch of input) {
    if (ch === "1") leadingZeros++;
    else break;
  }

  // The accumulator starts at [0]; drop that placeholder when the value is non-zero.
  if (bytes.length > 1 && bytes[bytes.length - 1] === 0) bytes.pop();

  const out = new Uint8Array(leadingZeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[leadingZeros + bytes.length - 1 - i] = bytes[i];
  }
  return out;
}

/** Encode raw bytes as Base58 (Bitcoin/TRON alphabet). */
export function encodeBase58(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";

  let leadingZeros = 0;
  while (leadingZeros < bytes.length && bytes[leadingZeros] === 0) leadingZeros++;

  const digits: number[] = [0];
  for (let i = leadingZeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }

  let out = "1".repeat(leadingZeros);
  if (!(bytes.length === leadingZeros)) {
    for (let i = digits.length - 1; i >= 0; i--) {
      out += BASE58_ALPHABET[digits[i]];
    }
  }
  return out;
}

/**
 * Decode a TRON Base58Check address into a 21-byte payload (0x41 + 20-byte account).
 * Returns null if the string is not valid Base58Check or is not a TRON address.
 */
export async function decodeTronBase58Check(addr: string): Promise<Uint8Array | null> {
  const decoded = decodeBase58(addr.trim());
  if (!decoded || decoded.length !== 25) return null;
  const payload = decoded.slice(0, 21);
  const checksum = decoded.slice(21);
  const expected = (await sha256d(payload)).slice(0, 4);
  if (!timingSafeEqual(checksum, expected)) return null;
  if (payload[0] !== 0x41) return null;
  return payload;
}

/** Encode a 21-byte TRON payload (0x41 + 20-byte account) as Base58Check. */
export async function encodeTronBase58Check(payload: Uint8Array): Promise<string | null> {
  if (payload.length !== 21 || payload[0] !== 0x41) return null;
  const checksum = (await sha256d(payload)).slice(0, 4);
  const full = new Uint8Array(25);
  full.set(payload, 0);
  full.set(checksum, 21);
  return encodeBase58(full);
}

/**
 * Normalize a TRON address to lowercase 21-byte hex with the 0x41 prefix
 * (42 hex chars, no 0x). Accepts Base58Check (`T…`), `41…`, `0x41…`, or
 * 20-byte `0x…` account hex. Returns null when the input cannot be parsed.
 */
export async function normalizeTronHex(addr: string): Promise<string | null> {
  const trimmed = addr.trim();
  if (!trimmed) return null;

  let hex = trimmed.toLowerCase();
  if (hex.startsWith("0x")) hex = hex.slice(2);

  if (/^[0-9a-f]{40}$/.test(hex)) return `41${hex}`;
  if (/^[0-9a-f]{42}$/.test(hex) && hex.startsWith("41")) return hex;

  const payload = await decodeTronBase58Check(trimmed);
  if (!payload) return null;
  return bytesToHex(payload);
}

/** Convert a TRON hex address (`41…` / `0x41…` / 20-byte hex) to Base58Check. */
export async function tronHexToBase58(addr: string): Promise<string | null> {
  const hex = await normalizeTronHex(addr);
  if (!hex) return null;
  const payload = hexToBytes(hex);
  if (!payload) return null;
  return encodeTronBase58Check(payload);
}

/** Convert a TRON Base58Check address (`T…`) to 21-byte hex with 0x41 prefix. */
export async function tronBase58ToHex(addr: string): Promise<string | null> {
  const payload = await decodeTronBase58Check(addr);
  if (!payload) return null;
  return bytesToHex(payload);
}

export async function tronAddressesEqual(a: string, b: string): Promise<boolean> {
  const ha = await normalizeTronHex(a);
  const hb = await normalizeTronHex(b);
  return !!ha && !!hb && ha === hb;
}

export interface Erc20Log {
  address?: string;
  topics?: string[];
  data?: string;
}

/** True when an Ethereum receipt log is a USDT Transfer of `expectedMicro` to `recipient`. */
export function matchErc20TransferLog(
  log: Erc20Log,
  contract: string,
  recipient: string,
  expectedMicro: bigint,
): boolean {
  if (normalizeEth(log.address ?? "") !== normalizeEth(contract)) return false;
  const topics = log.topics ?? [];
  if (topics[0]?.toLowerCase() !== TRANSFER_TOPIC) return false;
  if (topics.length < 3) return false;
  const to = "0x" + topics[2].slice(-40).toLowerCase();
  if (to !== normalizeEth(recipient)) return false;
  const amount = BigInt(log.data ?? "0x0");
  return amount === expectedMicro;
}

export interface Trc20Event {
  event_name?: string;
  contract_address?: string;
  result?: Record<string, string>;
}

/** True when a TronGrid event is a USDT Transfer of `expectedMicro` to `recipient`. */
export async function matchTrc20TransferEvent(
  event: Trc20Event,
  contract: string,
  recipient: string,
  expectedMicro: bigint,
): Promise<boolean> {
  if (event.event_name !== "Transfer") return false;
  if (!(await tronAddressesEqual(event.contract_address ?? "", contract))) return false;
  const to = event.result?.to ?? event.result?.["1"] ?? "";
  if (!(await tronAddressesEqual(to, recipient))) return false;
  try {
    const value = BigInt(event.result?.value ?? event.result?.["2"] ?? "0");
    return value === expectedMicro;
  } catch {
    return false;
  }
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
  const recipient = WALLETS.trc20;
  const contract = USDT_CONTRACTS.trc20;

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
  const eventsBody = (await eventsRes.json()) as { data?: Trc20Event[] };

  let matched = false;
  for (const event of eventsBody.data ?? []) {
    if (await matchTrc20TransferEvent(event, contract, recipient, expectedMicro)) {
      matched = true;
      break;
    }
  }

  if (!matched) {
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
    logs?: Erc20Log[];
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

  const matched = (receipt.logs ?? []).some((log) =>
    matchErc20TransferLog(log, contract, recipient, expectedMicro),
  );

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
