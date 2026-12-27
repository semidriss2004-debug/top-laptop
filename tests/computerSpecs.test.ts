import assert from "node:assert/strict";
import test from "node:test";
import { isComputerProduct } from "../src/utils/computerProducts.ts";

const base = {
  sku: "", barcode: "", purchasePriceDZD: 0, profitDZD: 0, profitMarginPercent: 0,
  stock: 0, minStockAlert: 3, condition: "new", status: "available", images: [],
  description: { fr: "", ar: "" }, brand: "Other", priceDZD: 1000, createdAt: "",
};
const p = (extra: Record<string, unknown>) => ({ ...base, id: "x", name: "x", ...extra }) as never;

test("laptops and desktops show the CPU / RAM / SSD / GPU block", () => {
  for (const category of ["laptops", "desktops", "gaming", "professional", "business"]) {
    assert.equal(isComputerProduct(p({ category })), true, category);
  }
});

test("accessories never show the computer spec block", () => {
  assert.equal(isComputerProduct(p({ category: "accessories", name: "Casque Havit H2002D" })), false);
  assert.equal(isComputerProduct(p({ category: "accessories", name: "Clavier Havit KB903L" })), false);
  assert.equal(isComputerProduct(p({ category: "laptop_bags_cases" })), false);
  assert.equal(isComputerProduct(p({ category: "components", storage: "SSD 1 To" })), false);
  assert.equal(isComputerProduct(p({ category: "casques" })), false);
  assert.equal(isComputerProduct(p({ category: "gaming", isDigital: true })), false);
});

test("a computer in an admin-created category still shows its specs", () => {
  assert.equal(isComputerProduct(p({ category: "mini_pc", processor: "Intel i5", ram: "16 Go" })), true);
  assert.equal(isComputerProduct(p({ category: "mini_pc", processor: "Intel i5" })), false);
});

test("a computer card shows only the specs that are filled in", async () => {
  const { getFilledComputerSpecs } = await import("../src/utils/computerProducts.ts");
  assert.deepEqual(getFilledComputerSpecs(p({ category: "laptops" })), []);
  assert.deepEqual(
    getFilledComputerSpecs(p({ category: "laptops", processor: "Intel i5", storage: " ", gpu: "RTX 4060" })),
    [{ key: "processor", value: "Intel i5" }, { key: "gpu", value: "RTX 4060" }],
  );
  assert.deepEqual(getFilledComputerSpecs(p({ category: "accessories", storage: "SSD 1 To" })), []);
});
