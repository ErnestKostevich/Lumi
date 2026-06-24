/**
 * Build-time configuration constants. Read from Vite env (only VITE_* is
 * exposed to the browser — everything else lives server-side on Vercel Edge).
 *
 * Payments: USDT on TRON (TRC-20) or Ethereum (ERC-20) with on-chain tx
 * verification via /api/verify-payment on the landing site.
 */

export const BRAND = {
  name: "Lumi",
  tagline: "Anime Study Buddy",
  siteUrl: "https://lumi-gold-eta.vercel.app",
  supportEmail: "ernestkostevich@gmail.com",
};

const SITE_URL = (import.meta.env.VITE_PAY_WORKER_URL || BRAND.siteUrl).replace(/\/$/, "");

export const PAYMENTS = {
  /** Landing / API base (Vercel deployment). */
  siteUrl: SITE_URL,
};

/** Opens the USDT payment modal on the landing page. */
export function checkoutUrl(plan: "pro" | "dlc", _opts: { email?: string; product?: string } = {}): string {
  return `${SITE_URL}/#pay-${plan}`;
}

/** Base URL for the Vercel API. */
const API_BASE = SITE_URL;

/** Calls the /api/verify-license endpoint (Vercel Edge Function). */
export async function verifyLicenseRemote(key: string): Promise<{
  valid: boolean;
  plan?: "pro" | "dlc";
  expiresAt?: number;
  email?: string;
}> {
  if (!key) return { valid: false };
  try {
    const r = await fetch(
      `${API_BASE}/api/verify-license?key=${encodeURIComponent(key)}`,
    );
    if (!r.ok) return { valid: false };
    return await r.json();
  } catch {
    return { valid: false };
  }
}

/** Calls /api/recover-license to re-send the license email to a buyer. */
export async function recoverLicenseByEmail(email: string): Promise<{
  ok: boolean;
  sent?: boolean;
  reason?: string;
}> {
  if (!email) return { ok: false, reason: "no email" };
  try {
    const r = await fetch(
      `${API_BASE}/api/recover-license?email=${encodeURIComponent(email)}`,
    );
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, reason: data?.reason || `HTTP ${r.status}` };
    return { ok: true, sent: !!data?.sent };
  } catch {
    return { ok: false, reason: "network" };
  }
}