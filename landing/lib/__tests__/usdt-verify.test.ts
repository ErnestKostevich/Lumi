import { describe, expect, it } from "vitest";
import { USDT_CONTRACTS, WALLETS, usdtAmountMicro } from "../payments";
import {
  TRANSFER_TOPIC,
  matchErc20TransferLog,
  matchTrc20TransferEvent,
  normalizeTronHex,
  tronAddressesEqual,
  tronBase58ToHex,
  tronHexToBase58,
} from "../usdt-verify";

const TRUNCATED_TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c26a04a1f869f94e494";

/** Official TRC-20 USDT contract hex (0x41 + 20-byte account). */
const USDT_TRC20_HEX = "41a614f803b6fd780986a42c78ec9c7f77e6ded13c";

function padTopicAddress(ethAddr: string): string {
  return "0x" + "0".repeat(24) + ethAddr.slice(2).toLowerCase();
}

describe("ERC-20 TRANSFER_TOPIC", () => {
  it("is the exact 66-char Keccak-256 Transfer signature", () => {
    expect(TRANSFER_TOPIC).toBe(
      "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
    );
    expect(TRANSFER_TOPIC).toHaveLength(66);
    expect(TRANSFER_TOPIC).toMatch(/^0x[0-9a-f]{64}$/);
    expect(TRANSFER_TOPIC).not.toBe(TRUNCATED_TRANSFER_TOPIC);
  });

  it("matches a USDT Transfer log with the full topic", () => {
    const amount = usdtAmountMicro(7);
    const log = {
      address: USDT_CONTRACTS.erc20,
      topics: [
        TRANSFER_TOPIC,
        padTopicAddress("0x1111111111111111111111111111111111111111"),
        padTopicAddress(WALLETS.erc20),
      ],
      data: "0x" + amount.toString(16),
    };
    expect(
      matchErc20TransferLog(log, USDT_CONTRACTS.erc20, WALLETS.erc20, amount),
    ).toBe(true);
  });

  it("rejects a log whose topic0 is the truncated signature", () => {
    const amount = usdtAmountMicro(7);
    const log = {
      address: USDT_CONTRACTS.erc20,
      topics: [
        TRUNCATED_TRANSFER_TOPIC,
        padTopicAddress("0x1111111111111111111111111111111111111111"),
        padTopicAddress(WALLETS.erc20),
      ],
      data: "0x" + amount.toString(16),
    };
    expect(
      matchErc20TransferLog(log, USDT_CONTRACTS.erc20, WALLETS.erc20, amount),
    ).toBe(false);
  });
});

describe("TRON Base58Check <-> hex", () => {
  it("converts the USDT TRC-20 contract Base58 address to 41-hex", async () => {
    await expect(tronBase58ToHex(USDT_CONTRACTS.trc20)).resolves.toBe(USDT_TRC20_HEX);
    await expect(normalizeTronHex(USDT_CONTRACTS.trc20)).resolves.toBe(USDT_TRC20_HEX);
  });

  it("round-trips the configured TRC-20 wallet through hex forms", async () => {
    const hex = await tronBase58ToHex(WALLETS.trc20);
    expect(hex).toMatch(/^41[0-9a-f]{40}$/);

    await expect(normalizeTronHex(hex!)).resolves.toBe(hex);
    await expect(normalizeTronHex(hex!.toUpperCase())).resolves.toBe(hex);
    await expect(normalizeTronHex("0x" + hex)).resolves.toBe(hex);
    await expect(normalizeTronHex("0x" + hex!.slice(2))).resolves.toBe(hex);
    await expect(tronHexToBase58(hex!)).resolves.toBe(WALLETS.trc20);
    await expect(tronHexToBase58("0x" + hex)).resolves.toBe(WALLETS.trc20);
  });

  it("treats Base58 and hex representations of the same wallet as equal", async () => {
    const hex = await normalizeTronHex(WALLETS.trc20);
    expect(hex).toBeTruthy();
    await expect(tronAddressesEqual(WALLETS.trc20, hex!)).resolves.toBe(true);
    await expect(tronAddressesEqual(WALLETS.trc20, "0x" + hex)).resolves.toBe(true);
    await expect(tronAddressesEqual(WALLETS.trc20, "0x" + hex!.slice(2))).resolves.toBe(true);
    await expect(
      tronAddressesEqual(WALLETS.trc20, "TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf"),
    ).resolves.toBe(false);
  });

  it("matches a TronGrid Transfer whose recipient is hex", async () => {
    const recipientHex = await normalizeTronHex(WALLETS.trc20);
    const amount = usdtAmountMicro(7);
    const matched = await matchTrc20TransferEvent(
      {
        event_name: "Transfer",
        contract_address: USDT_TRC20_HEX,
        result: { to: recipientHex!, value: amount.toString() },
      },
      USDT_CONTRACTS.trc20,
      WALLETS.trc20,
      amount,
    );
    expect(matched).toBe(true);
  });

  it("matches a TronGrid Transfer whose recipient is 0x-prefixed 20-byte hex", async () => {
    const recipientHex = await normalizeTronHex(WALLETS.trc20);
    const amount = usdtAmountMicro(7);
    const matched = await matchTrc20TransferEvent(
      {
        event_name: "Transfer",
        contract_address: "0x" + USDT_TRC20_HEX,
        result: { to: "0x" + recipientHex!.slice(2), value: amount.toString() },
      },
      USDT_CONTRACTS.trc20,
      WALLETS.trc20,
      amount,
    );
    expect(matched).toBe(true);
  });
});
