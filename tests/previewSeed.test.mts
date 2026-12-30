import test from "node:test";
import assert from "node:assert/strict";
import { CasMemStore, env as envelope } from "./helpers/testkit.mts";
import { seedPreviewCatalogue } from "../netlify/lib/previewSeed.mts";

const live = {
  ok: true,
  authorized: false,
  data: {
    products: { updatedAt: 1, value: [{ id: "p1", name: "Souris", priceDZD: 1500 }] },
    deliveryCompanies: { updatedAt: 1, value: [{ id: "c1" }] },
    orders: { updatedAt: 1, value: [{ id: "must-not-be-copied" }] },
    employees: { updatedAt: 1, value: [{ id: "must-not-be-copied" }] },
  },
};
function fakeFetch(body: unknown, status = 200) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

test("an empty preview copies the public catalogue once, and no orders or staff", async () => {
  const store = new CasMemStore();
  const { impl, calls } = fakeFetch(live);
  assert.equal(await seedPreviewCatalogue(store as never, "preview", impl), true);
  assert.equal((store.peekValue("products") as Array<{ id: string }>)[0].id, "p1");
  assert.equal(await store.get("orders", { type: "json" }), null);
  assert.equal(await store.get("employees", { type: "json" }), null);
  assert.equal(await seedPreviewCatalogue(store as never, "preview", impl), false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init?.method ?? "GET", "GET");
  assert.equal(calls[0].init?.headers, undefined);
});

test("production never copies anything, and existing preview data is kept", async () => {
  const { impl, calls } = fakeFetch(live);
  assert.equal(await seedPreviewCatalogue(new CasMemStore() as never, "production", impl), false);
  const filled = new CasMemStore({ products: envelope([{ id: "mine" }]) });
  assert.equal(await seedPreviewCatalogue(filled as never, "preview", impl), false);
  assert.equal((filled.peekValue("products") as Array<{ id: string }>)[0].id, "mine");
  assert.equal(calls.length, 0);
});

test("a live shop that can't be read leaves the preview empty without an error", async () => {
  const store = new CasMemStore();
  assert.equal(await seedPreviewCatalogue(store as never, "preview", fakeFetch({}, 503).impl), false);
  assert.equal(await store.get("products", { type: "json" }), null);
});
