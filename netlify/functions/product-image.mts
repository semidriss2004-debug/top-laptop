import { getStore } from "@netlify/blobs";
import type { Config, Context } from "@netlify/functions";
import { resolveStoreEnvironment, scopedStoreName } from "../lib/environment.mts";
import { unwrapBlobEnvelope } from "../lib/security.mts";
import { resolveProductImage } from "../lib/productImage.mts";

// Serves a product photo at /product-image/<product id>/<photo number>.
export default async (_req: Request, context: Context): Promise<Response> => {
  const productId = decodeURIComponent(context.params?.id ?? "");
  const index = Number(context.params?.index ?? "");
  try {
    const env = resolveStoreEnvironment(context);
    const store = getStore({ name: scopedStoreName("top-laptop-store", env), consistency: "strong" });
    const products = unwrapBlobEnvelope(await store.get("products", { type: "json" }));
    const result = resolveProductImage(products, productId, index);
    if (result.kind === "bytes") {
      return new Response(result.body as BodyInit, {
        status: 200,
        headers: {
          "Content-Type": result.contentType,
          "Cache-Control": "public, max-age=86400",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    if (result.kind === "redirect") {
      return new Response(null, { status: 302, headers: { Location: result.location, "Cache-Control": "public, max-age=3600" } });
    }
    return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  } catch (error) {
    console.error("product-image: store read failed", error);
    return new Response("Temporarily unavailable", { status: 503, headers: { "Retry-After": "300" } });
  }
};

export const config: Config = {
  path: "/product-image/:id/:index",
};
