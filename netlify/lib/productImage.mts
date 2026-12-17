// Turns a product photo stored inside the product (a data: address) into bytes
// that can be served at a normal address for Google and social networks.

const DATA_URI = /^data:(image\/(?:webp|jpeg|jpg|png|gif|avif));base64,([A-Za-z0-9+/=\s]+)$/i;

export type ProductImageResult =
  | { kind: "bytes"; contentType: string; body: Uint8Array }
  | { kind: "redirect"; location: string }
  | { kind: "missing" };

export function resolveProductImage(products: unknown, productId: string, index: number): ProductImageResult {
  if (!Array.isArray(products) || !Number.isInteger(index) || index < 0 || index > 50) return { kind: "missing" };
  const product = products.find(
    (p) => p && typeof p === "object" && (p as Record<string, unknown>).id === productId
  ) as Record<string, unknown> | undefined;
  if (!product || product.discontinued === true) return { kind: "missing" };
  const images = Array.isArray(product.images) ? product.images : [];
  const img = images[index];
  if (typeof img !== "string" || !img) return { kind: "missing" };
  if (/^https:\/\//i.test(img)) return { kind: "redirect", location: img };
  const match = img.match(DATA_URI);
  if (!match) return { kind: "missing" };
  const contentType = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
  const body = Uint8Array.from(Buffer.from(match[2].replace(/\s+/g, ""), "base64"));
  return body.length > 0 ? { kind: "bytes", contentType, body } : { kind: "missing" };
}
