export const config = { runtime: "edge" };

/**
 * GET /api/checkout?plan=pro|dlc
 * Legacy redirect — forwards to the USDT payment modal on the landing page.
 */
export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const plan = url.searchParams.get("plan") === "dlc" ? "dlc" : "pro";
  const target = new URL(`/#pay-${plan}`, `${url.protocol}//${url.host}`);
  return new Response(null, {
    status: 302,
    headers: { Location: target.toString() },
  });
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
