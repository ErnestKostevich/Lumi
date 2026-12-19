import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import handler from "../verify-payment";

const TRON_HASH = "a".repeat(64);
const ETH_HASH = "0x" + "b".repeat(64);

function post(body: unknown): Request {
  return new Request("https://lumi.test/api/verify-payment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function readJson(res: Response): Promise<{ ok: boolean; reason?: string }> {
  return (await res.json()) as { ok: boolean; reason?: string };
}

describe("POST /api/verify-payment", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    process.env.LICENSE_SIGNING_SECRET = "test-signing-secret";
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("rejects an invalid TRON tx hash with 400 before Redis or RPC", async () => {
    const res = await handler(
      post({ network: "trc20", plan: "pro", txHash: "not-a-hash" }),
    );
    expect(res.status).toBe(400);
    const body = await readJson(res);
    expect(body.ok).toBe(false);
    expect(body.reason).toMatch(/TRON tx hash/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a TRON hash that is not 64 hex chars with 400 before Redis or RPC", async () => {
    const res = await handler(
      post({ network: "trc20", plan: "pro", txHash: "0x" + TRON_HASH }),
    );
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an Ethereum tx hash without 0x + 64 hex chars with 400 before Redis or RPC", async () => {
    const res = await handler(
      post({ network: "erc20", plan: "pro", txHash: "b".repeat(64) }),
    );
    expect(res.status).toBe(400);
    const body = await readJson(res);
    expect(body.ok).toBe(false);
    expect(body.reason).toMatch(/Ethereum tx hash/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a short Ethereum tx hash with 400 before Redis or RPC", async () => {
    const res = await handler(
      post({ network: "erc20", plan: "pro", txHash: "0x1234" }),
    );
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails closed with 503 when Redis is not configured", async () => {
    const res = await handler(
      post({ network: "trc20", plan: "pro", txHash: TRON_HASH }),
    );
    expect(res.status).toBe(503);
    const body = await readJson(res);
    expect(body.ok).toBe(false);
    expect(body.reason).toMatch(/payment store unavailable/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails closed with 503 when Redis is unreachable", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://redis.test";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token";
    fetchMock.mockRejectedValue(new Error("ECONNREFUSED"));

    const res = await handler(
      post({ network: "erc20", plan: "pro", txHash: ETH_HASH }),
    );
    expect(res.status).toBe(503);
    const body = await readJson(res);
    expect(body.ok).toBe(false);
    expect(body.reason).toMatch(/payment store unavailable/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("https://redis.test/get/");
  });

  it("fails closed with 503 when Redis returns a non-OK status", async () => {
    process.env.KV_REST_API_URL = "https://kv.test";
    process.env.KV_REST_API_TOKEN = "token";
    fetchMock.mockResolvedValue(new Response("nope", { status: 500 }));

    const res = await handler(
      post({ network: "trc20", plan: "pro", txHash: TRON_HASH }),
    );
    expect(res.status).toBe(503);
    const body = await readJson(res);
    expect(body.reason).toMatch(/payment store unavailable/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
