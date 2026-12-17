import { test } from "node:test";
import assert from "node:assert/strict";
import { findTrackedOrder, publicTrackingView } from "../netlify/lib/tracking.mts";

const orders = [
  {
    id: "TL-ABC123",
    customerPhone: "0555 12 34 56",
    status: "shipped",
    statusHistory: [
      { status: "new", changedAt: "2026-12-01T10:00:00Z", changedBy: "Client Web" },
      { status: "shipped", changedAt: "2026-12-02T10:00:00Z", changedBy: "Amine", note: "client difficile, rappeler" },
    ],
    notes: "internal",
    totalPurchaseCostDZD: 1000,
  },
];

test("needs the right code and phone", () => {
  assert.ok(findTrackedOrder(orders, "tl-abc123", "0555123456"));
  assert.ok(findTrackedOrder(orders, "TL-ABC123", "+213555123456"));
  assert.equal(findTrackedOrder(orders, "TL-ABC123", ""), null);
  assert.equal(findTrackedOrder(orders, "TL-ABC123", "0661000000"), null);
  assert.equal(findTrackedOrder(orders, "TL-ABC123", "56"), null);
  assert.equal(findTrackedOrder(orders, "TL-XXXXXX", "0555123456"), null);
});

test("shows only status steps, never staff notes or names", () => {
  const view = publicTrackingView(findTrackedOrder(orders, "TL-ABC123", "0555123456")!);
  assert.deepEqual(view.statusHistory, [
    { status: "new", changedAt: "2026-12-01T10:00:00Z" },
    { status: "shipped", changedAt: "2026-12-02T10:00:00Z" },
  ]);
  const json = JSON.stringify(view);
  assert.doesNotMatch(json, /difficile|Amine|internal|PurchaseCost|0555/);
});
