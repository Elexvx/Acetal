import test from "node:test";
import assert from "node:assert/strict";
import { ApiError, mutate, resetMutationIdempotencyCacheForTest, setAuthorizationContext } from "./client.ts";
import { messageKeyFor } from "./errors.ts";

test("mutate attaches burst-deduplicated Idempotency-Key for POST/PATCH and skips PUT/DELETE/auth", async () => {
  const originalFetch = globalThis.fetch;
  const captured: Array<{ url: string; method: string; key: string | null }> = [];
  resetMutationIdempotencyCacheForTest();
  setAuthorizationContext({ rolePreviewSupported: false, revision: "1", preview: null });

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    if (url === "/api/auth/csrf") {
      return new Response(JSON.stringify({ headerName: "X-CSRF-TOKEN", token: "tok" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    const headers = new Headers(init?.headers);
    captured.push({ url, method, key: headers.get("Idempotency-Key") });
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;

  try {
    await Promise.all([
      mutate("/items", "POST", { name: "alpha" }),
      mutate("/items", "POST", { name: "alpha" }),
    ]);
    await mutate("/items", "POST", { name: "beta" });
    await mutate("/items/1", "PATCH", { enabled: true });
    await mutate("/items/1", "DELETE");
    await mutate("/auth/reauthenticate", "POST", { password: "x" });

    assert.equal(captured.length, 6);
    assert.ok(captured[0].key && captured[0].key.length > 0);
    assert.equal(captured[0].key, captured[1].key, "identical concurrent POSTs share Idempotency-Key");
    assert.notEqual(captured[0].key, captured[2].key, "different payload gets fresh Idempotency-Key");
    assert.ok(captured[3].key && captured[3].key.length > 0, "PATCH attaches Idempotency-Key");
    assert.equal(captured[4].key, null, "DELETE does not attach Idempotency-Key");
    assert.equal(captured[5].key, null, "/auth/* does not attach Idempotency-Key");
  } finally {
    globalThis.fetch = originalFetch;
    resetMutationIdempotencyCacheForTest();
  }
});

test("messageKeyFor maps idempotency error codes globally", () => {
  assert.equal(messageKeyFor(new ApiError(409, "idempotencyInProgress"), []), "idempotencyInProgress");
  assert.equal(messageKeyFor(new ApiError(422, "idempotencyKeyConflict"), []), "idempotencyKeyConflict");
  assert.equal(messageKeyFor(new ApiError(400, "invalidIdempotencyKey"), []), "invalidIdempotencyKey");
});
