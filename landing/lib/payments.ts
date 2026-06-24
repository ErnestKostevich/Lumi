/**
 * USDT payment configuration — TRC-20 (TRON) and ERC-20 (Ethereum).
 * Amounts are in USD; on-chain USDT uses 6 decimals on both networks.
 */

export type PaymentNetwork = "trc20" | "erc20";
export type PaymentPlan = "pro" | "dlc";

export const USDT_DECIMALS = 6;
export const PAYMENT_WINDOW_MS = 24 * 60 * 60 * 1000;

export const WALLETS = {
  trc20: "TV1EBHTyvpP98jZGerz6sRmZvipn15LqDA",
  erc20: "0x9339686861079c781e0249ee64a509F893E2367c",
} as const;

export const USDT_CONTRACTS = {
  trc20: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
  erc20: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
} as const;

export const PLAN_PRICES: Record<PaymentPlan, number> = {
  pro: 7,
  dlc: 9,
};

export function usdtAmountMicro(usd: number): bigint {
  return BigInt(Math.round(usd * 10 ** USDT_DECIMALS));
}

export function formatUsdtAmount(usd: number): string {
  return usd.toFixed(2);
}