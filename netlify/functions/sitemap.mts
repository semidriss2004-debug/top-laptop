import { getStore } from "@netlify/blobs";
import type { Config, Context } from "@netlify/functions";
import { resolveStoreEnvironment, scopedStoreName } from "../lib/environment.mts";
import { unwrapBlobEnvelope } from "../lib/security.mts";
import { buildSitemapXml, SITE_ORIGIN } from "../lib/sitemap.mts";

// Live sitemap: read from the store on each request (cached one hour), so new
// products appear for Google without a deploy.
export default async (req: Request, context?: Context): Promise<Response> => {
  const env = resolveStoreEnvironment(context);
  try {
    const store = getStore({ name: scopedStoreName("top-laptop-store", env), consistency: "strong" });
    const [products, categories] = await Promise.all([
      store.get("products", { type: "json" }),
      store.get("categories", { type: "json" }),
    ]);
    // Previews list their own address; the live site always lists the main domain.
    const origin = env === "production" ? SITE_ORIGIN : new URL(req.url).origin;
    const xml = buildSitemapXml({
      products: unwrapBlobEnvelope(products),
      categories: unwrapBlobEnvelope(categories),
      origin,
    });
    return new Response(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, max-age=3600, must-revalidate",
      },
    });
  } catch (error) {
    console.error("sitemap: store read failed", error);
    return new Response("Sitemap temporarily unavailable", {
      status: 503,
      headers: { "Retry-After": "600", "Content-Type": "text/plain; charset=utf-8" },
    });
  }
};

export const config: Config = {
  path: "/sitemap.xml",
};
