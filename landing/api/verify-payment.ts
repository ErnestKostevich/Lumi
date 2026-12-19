import { issueLicense } from "../lib/license.js";
import { sendEmail, licenseEmailHtml } from "../lib/email.js";
import { kvGetStrict, kvSetStrict } from "../lib/kv.js";
import { PLAN_PRICES, type PaymentNetwork, type PaymentPlan } from "../lib/payments.js";
import { verifyUsdtPayment } from "../lib/usdt-verify.js";

export const config = { runtime: "edge" };

interface VerifyPaymentBody {
  network?: PaymentNetwork;
  txHash?: string;
  plan?: PaymentPlan;
  email?: string;
  product?: string;
}

const TRON_TX_HASH = /^[0-9a-fA-F]{64}$/;
const ETH_TX_HASH = /^0x[0-9a-fA-F]{64}$/;

/**
 * POST /api/verify-payment
 * Verifies a USDT transfer on-chain (TRC-20 or ERC-20), issues a signed license,
 * and optionally emails it via Resend.
 */
export default async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }
  if (req.method !== "POST") {
    return json({ ok: false, reason: "method not allowed" }, 405);
  }

  const signingSecret = process.env.LICENSE_SIGNING_SECRET;
  if (!signingSecret) {
    return json({ ok: false, reason: "server not configured" }, 500);
  }

  let body: VerifyPaymentBody;
  try {
    body = (await req.json()) as VerifyPaymentBody;
  } catch {
    return json({ ok: false, reason: "invalid JSON body" }, 400);
  }

  const network = body.network;
  const txHash = (body.txHash ?? "").trim();
  const plan = body.plan === "dlc" ? "dlc" : body.plan === "pro" ? "pro" : null;
  const email = (body.email ?? "").trim().toLowerCase();
  const product = (body.product ?? "").trim();

  if (!network || (network !== "trc20" && network !== "erc20")) {
    return json({ ok: false, reason: "network must be trc20 or erc20" }, 400);
  }
  if (!plan) return json({ ok: false, reason: "plan must be pro or dlc" }, 400);
  if (!txHash) return json({ ok: false, reason: "tx hash required" }, 400);
  if (network === "trc20" && !TRON_TX_HASH.test(txHash)) {
    return json({ ok: false, reason: "invalid TRON tx hash (expect 64 hex chars)" }, 400);
  }
  if (network === "erc20" && !ETH_TX_HASH.test(txHash)) {
    return json(
      { ok: false, reason: "invalid Ethereum tx hash (expect 0x + 64 hex chars)" },
      400,
    );
  }
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return json({ ok: false, reason: "invalid email" }, 400);
  }

  const normalizedHash = txHash.toLowerCase();

  const usedKey = `tx:${network}:${normalizedHash}`;
  let alreadyUsed: string | null;
  try {
    alreadyUsed = await kvGetStrict(usedKey);
  } catch (e) {
    console.error("[/api/verify-payment] redis unavailable:", e);
    return json({ ok: false, reason: "payment store unavailable" }, 503);
  }
  if (alreadyUsed) {
    return json({ ok: false, reason: "this transaction was already used" }, 409);
  }

  const amountUsd = PLAN_PRICES[plan];
  const verification = await verifyUsdtPayment(network, txHash, amountUsd);
  if (!verification.ok) {
    return json({ ok: false, reason: verification.reason ?? "verification failed" }, 422);
  }

  const orderId =
    plan === "pro"
      ? `pro:${normalizedHash}:${email || "anon"}`
      : `dlc:${product || "default"}:${normalizedHash}:${email || "anon"}`;

  const expiresAt =
    plan === "pro"
      ? Date.now() + 31 * 24 * 60 * 60 * 1000
      : Date.now() + 100 * 365 * 24 * 60 * 60 * 1000;

  const licenseKey = await issueLicense(
    {
      email: email || "anon",
      plan,
      orderId,
      productId: plan === "dlc" ? product || "default" : undefined,
      issuedAt: Date.now(),
      expiresAt,
    },
    signingSecret,
  );

  try {
    await kvSetStrict(usedKey, licenseKey);
    await kvSetStrict(
      `license:${licenseKey}`,
      JSON.stringify({ email: email || "anon", plan, productId: product || undefined, expiresAt }),
    );
    if (email) await kvSetStrict(`email:${email}`, licenseKey);
  } catch (e) {
    console.error("[/api/verify-payment] redis write failed:", e);
    return json({ ok: false, reason: "payment store unavailable" }, 503);
  }

  const resendKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.LICENSE_FROM_EMAIL || "ernestkostevich@gmail.com";
  if (resendKey && fromEmail && email) {
    try {
      await sendEmail({
        apiKey: resendKey,
        from: fromEmail,
        to: email,
        subject: `Your Lumi ${plan === "pro" ? "Pro" : "character"} license`,
        html: licenseEmailHtml({
          brand: "Lumi",
          licenseKey,
          plan,
          productId: plan === "dlc" ? product : undefined,
        }),
      });
    } catch (e) {
      console.error("[/api/verify-payment] email failed:", e);
    }
  }

  return json({
    ok: true,
    licenseKey,
    plan,
    expiresAt,
    emailed: !!(resendKey && fromEmail && email),
  });
}

function corsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders() },
  });
}
