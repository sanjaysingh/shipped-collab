import { handleApi } from "./api.ts";
import { JoinLimiter } from "./limiter.ts";
import { classify, configuredHosts, hostRole } from "./route.ts";
import { serveSite, sitesHome } from "./site.ts";

export { JoinLimiter };

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const role = hostRole(url.hostname, configuredHosts(env));
    if (!role) return new Response("Not found", { status: 404 });

    let pathname = url.pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return new Response("Bad path", { status: 400 });
    }
    const where = classify(role, pathname);
    try {
      if (where.kind === "redirect") {
        const target = new URL(request.url);
        target.pathname = where.to;
        return Response.redirect(target, 301);
      }
      if (where.kind === "sites-home") return sitesHome(request);
      if (where.kind === "site") return await serveSite(request, env, where.slug, where.file);
      if (where.kind === "editor-api") return await handleApi(request, env, where.pathname, where.slug, "editor");
      if (where.kind === "admin-api") return await handleApi(request, env, where.pathname, null, "admin");
      if (where.kind === "app" || where.kind === "editor") return await serveApp(request, env, true);
      if (where.kind === "asset" || where.kind === "pass") return await serveApp(request, env, false);
      if (where.kind === "unknown" && role !== "sites") return await serveApp(request, env, false);
      return new Response("Not found", { status: 404 });
    } catch (error) {
      console.log(
        JSON.stringify({
          event: "request_failed",
          message: error instanceof Error ? error.message : "unknown",
        }),
      );
      return Response.json({ error: "Something went wrong." }, { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;

async function serveApp(request: Request, env: Env, fallback: boolean): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Not found", { status: 404 });
  const url = new URL(request.url);
  const asset = await env.ASSETS.fetch(request);
  if (url.pathname.startsWith("/assets/")) return hashedAsset(asset);
  if (asset.ok || !fallback) return asset;
  return env.ASSETS.fetch(new Request(new URL("/", url.origin), request));
}

function hashedAsset(asset: Response): Response {
  const type = asset.headers.get("content-type") ?? "";
  if (asset.ok && !type.includes("text/html")) {
    const headers = new Headers(asset.headers);
    headers.set("cache-control", "public, max-age=31536000, immutable");
    return new Response(asset.body, { status: asset.status, headers });
  }
  void asset.body?.cancel();
  return new Response("Not found", {
    status: 404,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
