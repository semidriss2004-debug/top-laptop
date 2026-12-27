import { getStore } from "@netlify/blobs";
import type { Config, Context } from "@netlify/functions";
import { resolveStoreEnvironment, scopedStoreName } from "../lib/environment.mts";
import { unwrapBlobEnvelope } from "../lib/security.mts";
import { renderProductPage } from "../lib/productPage.mts";
import { INITIAL_PRODUCTS } from "../../src/data/initialProducts.ts";

// Serves /product/<address> with the product already in the page (see
// netlify/lib/productPage.mts). If the store cannot be read, the plain page is
// served and the browser loads the product itself, as before.

// The [[headers]] of netlify.toml do not apply to function answers, so the same
// security headers are repeated here.
const PAGE_HEADERS: Record<string, string> = {
  "Content-Type": "text/html; charset=utf-8",
  "X-Frame-Options": "SAMEORIGIN",
  "Content-Security-Policy": "frame-ancestors 'self'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

// Each deploy has its own function instances, so the built page cannot go stale.
let cachedHtml: string | null = null;

async function loadBuiltPage(origin: string): Promise<string> {
  if (cachedHtml) return cachedHtml;
  const res = await fetch(new URL("/index.html", origin));
  if (!res.ok) throw new Error(`index.html answered ${res.status}`);
  const html = await res.text();
  if (!html.includes('id="root"')) throw new Error("Unexpected index.html");
  cachedHtml = html;
  return html;
}

function readSlug(context: Context): string {
  const raw = context.params?.slug ?? "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export default async (req: Request, context: Context): Promise<Response> => {
  const origin = new URL(req.url).origin;
  let html: string;
  try {
    html = await loadBuiltPage(origin).catch(() => loadBuiltPage(origin));
  } catch (error) {
    console.error("product-page: built page unavailable", error);
    return new Response("<!doctype html><title>TOP LAPTOP</title><p>Veuillez actualiser la page.</p>", {
      status: 503,
      headers: { ...PAGE_HEADERS, "Cache-Control": "no-store", "Retry-After": "60" },
    });
  }

  try {
    const env = resolveStoreEnvironment(context);
    const store = getStore({ name: scopedStoreName("top-laptop-store", env), consistency: "strong" });
    const [products, categories, settings, deliveryCompanies] = (
      await Promise.all(
        ["products", "categories", "settings", "deliveryCompanies"].map((key) => store.get(key, { type: "json" }))
      )
    ).map((raw) => unwrapBlobEnvelope(raw));

    const page = renderProductPage({
      html,
      routeParam: readSlug(context),
      // Previews have their own, usually empty, store: use the same demo catalogue
      // the browser starts with. The live site never does.
      products: products ?? (env === "production" ? null : INITIAL_PRODUCTS),
      categories,
      settings,
      deliveryCompanies,
    });
    return new Response(page.html, {
      status: page.status,
      headers: {
        ...PAGE_HEADERS,
        "Cache-Control": "public, max-age=0, must-revalidate",
        // One minute on Netlify's side: a price change shows quickly, and the
        // browser refreshes it from the live store data anyway.
        ...(page.status === 200 ? { "Netlify-CDN-Cache-Control": "public, s-maxage=60" } : {}),
      },
    });
  } catch (error) {
    console.error("product-page: product data unavailable, serving the plain page", error);
    return new Response(html, { status: 200, headers: { ...PAGE_HEADERS, "Cache-Control": "no-store" } });
  }
};

export const config: Config = {
  path: ["/product/:slug", "/product/:slug/"],
};
