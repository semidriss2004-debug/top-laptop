// ============================================================================
// PREVIEW CATALOGUE COPY
// ----------------------------------------------------------------------------
// A deploy preview has its own empty "-preview" store, so the owner would try a
// change on demo items instead of the shop's real products. The first visit to
// an empty preview copies what any visitor of the live shop can already read
// (products, categories, delivery prices, settings) into the preview store.
//
// One way only: it reads the live shop's public answer without a session and
// writes to the preview store. Orders, customers and staff are never copied, and
// nothing happens on the production deploy.
// ============================================================================
import type { StoreEnvironment } from "./environment.mts";

const LIVE_PUBLIC_CATALOGUE_URL =
  "https://top-laptop-dz-store.netlify.app/.netlify/functions/store-data";

export const PREVIEW_COPIED_KEYS = [
  "categories",
  "deliveryCompanies",
  "wilayas",
  "settings",
  "themeSettings",
  // Last on purpose: its presence means that the copy is complete.
  "products",
] as const;

interface SeedStore {
  get: (key: string, options: { type: "json"; consistency: "strong" }) => Promise<unknown>;
  setJSON: (key: string, value: unknown, options?: { onlyIfNew: true }) => Promise<unknown>;
}

/** Returns true when it copied the catalogue. Never throws: an empty preview still works. */
export async function seedPreviewCatalogue(
  store: SeedStore,
  env: StoreEnvironment,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  if (env !== "preview") return false;
  try {
    const existing = await store.get("products", { type: "json", consistency: "strong" });
    if (existing !== null && existing !== undefined) return false;

    const response = await fetchImpl(LIVE_PUBLIC_CATALOGUE_URL, {
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return false;
    const live = (await response.json()) as { authorized?: boolean; data?: Record<string, unknown> };
    if (live.authorized || !live.data?.products) return false;

    for (const key of PREVIEW_COPIED_KEYS) {
      const envelope = live.data[key];
      if (envelope !== null && envelope !== undefined) {
        await store.setJSON(key, envelope, { onlyIfNew: true });
      }
    }
    return true;
  } catch {
    return false;
  }
}
