import { getStore } from "@netlify/blobs";
import type { Context } from "@netlify/functions";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { authenticateRequest, evaluateCors, type BlobStoreLike } from "../lib/security.mts";
import {
  PREVIEW_STORE_SUFFIX,
  resolveDeployContextName,
  resolveStoreEnvironment,
  scopedStoreName,
} from "../lib/environment.mts";
import { runCasSelfTest, type CasStoreLike } from "../lib/casSelfTest.mts";

// ============================================================================
// STAGE 0 — PREVIEW-ONLY ISOLATION & CONDITIONAL-WRITE SELF-TEST
// ----------------------------------------------------------------------------
// POST /.netlify/functions/stage0-selftest
//   Auth: a Super Admin session of the PREVIEW store, or the header
//   `X-Selftest-Key` matching STAGE0_SELFTEST_KEY (a preview-only Netlify env
//   variable, at least 24 characters; unset = header auth disabled).
// - Always answers 404 on the production deploy: it never runs there.
// - Reports which deploy context and store names this deploy uses.
// - Runs the conditional-write checks on scratch keys of a dedicated
//   "top-laptop-selftest-preview" store (never the application stores).
// ============================================================================

const APP_STORE_NAME = "top-laptop-store";
const SELFTEST_STORE_NAME = "top-laptop-selftest";

function readEnv(name: string): string {
  const netlifyVal = (globalThis as { Netlify?: { env?: { get?: (k: string) => string | undefined } } })
    .Netlify?.env?.get?.(name);
  if (typeof netlifyVal === "string" && netlifyVal.trim()) return netlifyVal.trim();
  const v = typeof process !== "undefined" ? process.env?.[name] : undefined;
  return typeof v === "string" ? v.trim() : "";
}

function selfTestKeyMatches(req: Request): boolean {
  const expected = readEnv("STAGE0_SELFTEST_KEY");
  const supplied = (req.headers.get("x-selftest-key") || "").trim();
  if (expected.length < 24 || !supplied) return false;
  const a = createHash("sha256").update(expected).digest();
  const b = createHash("sha256").update(supplied).digest();
  return timingSafeEqual(a, b);
}

export interface SelfTestHandlerDeps {
  appStore?: BlobStoreLike;
  scratchStore?: CasStoreLike;
}

export function createSelfTestHandler(deps?: SelfTestHandlerDeps) {
  return async (req: Request, context?: Context): Promise<Response> => {
    const env = resolveStoreEnvironment(context);
    if (env !== "preview") {
      return new Response("Not found", { status: 404 });
    }

    const cors = evaluateCors(req, "POST, OPTIONS", env);
    const headers = { ...cors.headers, "Content-Type": "application/json", "Cache-Control": "no-store" };
    if (!cors.allowed) {
      return new Response(JSON.stringify({ ok: false, error: "Forbidden origin" }), { status: 403, headers });
    }
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors.headers });
    }
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ ok: false, error: "Method not allowed" }), { status: 405, headers });
    }

    const appStoreName = scopedStoreName(APP_STORE_NAME, env);
    const scratchStoreName = scopedStoreName(SELFTEST_STORE_NAME, env);
    // Defence in depth: refuse to run unless both names are preview-scoped.
    if (!appStoreName.endsWith(PREVIEW_STORE_SUFFIX) || !scratchStoreName.endsWith(PREVIEW_STORE_SUFFIX)) {
      return new Response("Not found", { status: 404 });
    }

    try {
      const appStore: BlobStoreLike =
        deps?.appStore ?? getStore({ name: appStoreName, consistency: "strong" });
      const keyAuth = selfTestKeyMatches(req);
      const auth = keyAuth ? null : await authenticateRequest(req, appStore, { env });
      if (!keyAuth && (!auth || !auth.authenticated || !auth.principal.isSuperAdmin)) {
        return new Response(JSON.stringify({ ok: false, error: "Super Admin session required" }), {
          status: auth?.authenticated ? 403 : 401,
          headers,
        });
      }

      const scratchStore: CasStoreLike =
        deps?.scratchStore ??
        (getStore({ name: scratchStoreName, consistency: "strong" }) as unknown as CasStoreLike);

      let concurrency = 20;
      try {
        const body = (await req.json()) as { concurrency?: unknown };
        if (typeof body?.concurrency === "number") concurrency = body.concurrency;
      } catch {
        // empty body → defaults
      }

      const report = await runCasSelfTest(scratchStore, {
        runId: `${Date.now()}-${randomBytes(4).toString("hex")}`,
        concurrency,
      });

      return new Response(
        JSON.stringify({
          ok: report.passed,
          environment: env,
          deployContext: resolveDeployContextName(context) || "(unknown → treated as preview)",
          storesInUse: {
            application: appStoreName,
            rateLimit: scopedStoreName("top-laptop-auth-ratelimit", env),
            selfTestScratch: scratchStoreName,
          },
          report,
        }),
        { status: 200, headers }
      );
    } catch (error) {
      console.error("stage0-selftest error:", error);
      return new Response(JSON.stringify({ ok: false, error: "Self-test failed to run" }), {
        status: 500,
        headers,
      });
    }
  };
}

export default createSelfTestHandler();
