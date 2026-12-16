// ============================================================================
// PRODUCT CATEGORIES (managed from the admin panel)
// ----------------------------------------------------------------------------
// - Public read (storefront menus, filters, URLs, SEO).
// - Only a Super Admin or a manage_products holder may change them (never the
//   ACCOUNTANT role).
// - Category and subcategory ids are permanent slugs (they are in product data
//   and URLs). A category or subcategory still used by a product cannot be
//   deleted: it can be hidden (active: false) instead.
// ============================================================================

type Rec = Record<string, unknown>;

const ID_RE = /^[a-z0-9_]{2,40}$/;
const ICONS = new Set(["gamepad", "laptop", "briefcase", "monitor", "key", "bag", "headphones", "cpu", "printer", "mouse", "keyboard", "cable", "tag", "sparkles"]);
const ACCENTS = new Set(["cyan", "blue", "slate", "teal", "indigo", "amber", "emerald", "purple"]);
const MAX_CATEGORIES = 60;
const MAX_SUBCATEGORIES = 60;

function text(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function productSubcategory(p: Rec): string {
  const dd = p.digitalDetails as Rec | undefined;
  const bd = p.bagDetails as Rec | undefined;
  return text(p.subcategory, 60) || text(dd?.subcategory, 60) || text(bd?.subcategory, 60);
}

export function validateCategories(
  incoming: unknown,
  products: Rec[]
): { ok: true; value: Rec[] } | { ok: false; status: number; error: string } {
  if (!Array.isArray(incoming) || incoming.length === 0) {
    return { ok: false, status: 400, error: "The category list cannot be empty" };
  }
  if (incoming.length > MAX_CATEGORIES) return { ok: false, status: 400, error: "Too many categories" };

  const seen = new Set<string>();
  const out: Rec[] = [];
  for (const [i, raw] of (incoming as Rec[]).entries()) {
    const id = text(raw?.id, 40);
    const nameFr = text(raw?.nameFr, 80);
    const nameAr = text(raw?.nameAr, 80);
    if (!ID_RE.test(id)) return { ok: false, status: 400, error: `Invalid category id: ${id || "(empty)"}` };
    if (seen.has(id)) return { ok: false, status: 400, error: `Duplicate category: ${id}` };
    if (!nameFr || !nameAr) return { ok: false, status: 400, error: `Category ${id} needs a French and an Arabic name` };
    seen.add(id);
    const subsIn = Array.isArray(raw.subcategories) ? (raw.subcategories as Rec[]) : [];
    if (subsIn.length > MAX_SUBCATEGORIES) return { ok: false, status: 400, error: `Too many subcategories in ${id}` };
    const subSeen = new Set<string>();
    const subcategories: Rec[] = [];
    for (const s of subsIn) {
      const sid = text(s?.id, 40);
      const sFr = text(s?.nameFr, 80);
      const sAr = text(s?.nameAr, 80);
      if (!ID_RE.test(sid)) return { ok: false, status: 400, error: `Invalid subcategory id in ${id}` };
      if (subSeen.has(sid)) return { ok: false, status: 400, error: `Duplicate subcategory ${sid} in ${id}` };
      if (!sFr || !sAr) return { ok: false, status: 400, error: `Subcategory ${sid} needs a French and an Arabic name` };
      subSeen.add(sid);
      subcategories.push({ id: sid, nameFr: sFr, nameAr: sAr });
    }
    out.push({
      id,
      nameFr,
      nameAr,
      icon: ICONS.has(String(raw.icon)) ? raw.icon : "tag",
      accent: ACCENTS.has(String(raw.accent)) ? raw.accent : "cyan",
      active: raw.active !== false,
      showInMenu: raw.showInMenu === true,
      featured: raw.featured === true,
      menuNameFr: text(raw.menuNameFr, 60) || undefined,
      menuNameAr: text(raw.menuNameAr, 60) || undefined,
      taglineFr: text(raw.taglineFr, 80),
      taglineAr: text(raw.taglineAr, 80),
      order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : i + 1,
      subcategories,
    });
  }

  // A category or subcategory still used by a product cannot be removed.
  const byId = new Map(out.map((c) => [String(c.id), c]));
  for (const p of products) {
    const cat = text(p?.category, 40);
    if (!cat) continue;
    const def = byId.get(cat);
    if (!def) {
      return {
        ok: false,
        status: 409,
        error: `Category "${cat}" is still used by products (e.g. ${String(p.name || p.id)}). Hide it instead of deleting it, or move its products first.`,
      };
    }
    const sub = productSubcategory(p);
    const subs = def.subcategories as Rec[];
    if (sub && subs.length > 0 && !subs.some((s) => s.id === sub)) {
      return {
        ok: false,
        status: 409,
        error: `Subcategory "${sub}" of "${cat}" is still used by products (e.g. ${String(p.name || p.id)}).`,
      };
    }
  }
  return { ok: true, value: out };
}
