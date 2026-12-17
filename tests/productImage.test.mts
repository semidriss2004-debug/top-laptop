import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveProductImage } from "../netlify/lib/productImage.mts";

const pngPixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const products = [
  { id: "p1", images: [`data:image/png;base64,${pngPixel}`, "https://cdn.example.com/a.jpg", "data:text/html;base64,PGI+"] },
  { id: "p2", images: [`data:image/png;base64,${pngPixel}`], discontinued: true },
];

test("returns the decoded photo", () => {
  const r = resolveProductImage(products, "p1", 0);
  assert.equal(r.kind, "bytes");
  if (r.kind === "bytes") {
    assert.equal(r.contentType, "image/png");
    assert.deepEqual([...r.body.slice(1, 4)], [0x50, 0x4e, 0x47]); // "PNG"
  }
});

test("redirects photos already hosted elsewhere", () => {
  assert.deepEqual(resolveProductImage(products, "p1", 1), { kind: "redirect", location: "https://cdn.example.com/a.jpg" });
});

test("refuses non-image data, unknown or hidden products, bad numbers", () => {
  assert.equal(resolveProductImage(products, "p1", 2).kind, "missing");
  assert.equal(resolveProductImage(products, "nope", 0).kind, "missing");
  assert.equal(resolveProductImage(products, "p2", 0).kind, "missing");
  assert.equal(resolveProductImage(products, "p1", -1).kind, "missing");
  assert.equal(resolveProductImage(products, "p1", 1.5).kind, "missing");
});
