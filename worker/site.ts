import { contentTypeFor, objectKey } from "./paths.ts";

export async function serveSite(request: Request, env: Env, slug: string, file: string): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: siteHeaders("text/plain; charset=utf-8") });
  }

  const workspace = await env.DB.prepare("SELECT id FROM workspaces WHERE slug = ?")
    .bind(slug)
    .first<{ id: string }>();
  if (!workspace) return new Response("Not found", { status: 404, headers: siteHeaders("text/plain; charset=utf-8") });

  const key = objectKey(workspace.id, file);
  if (request.method === "HEAD") {
    const head = await env.FILES.head(key);
    if (!head) return new Response(null, { status: 404, headers: siteHeaders("text/plain; charset=utf-8") });
    return new Response(null, { headers: siteHeaders(head.httpMetadata?.contentType ?? contentTypeFor(file)) });
  }

  const object = await env.FILES.get(key);
  if (!object) return new Response("Not found", { status: 404, headers: siteHeaders("text/plain; charset=utf-8") });
  return new Response(object.body, {
    headers: siteHeaders(object.httpMetadata?.contentType ?? contentTypeFor(file)),
  });
}

export function sitesHome(request: Request): Response {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Not found", { status: 404 });
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Sites</title>
    <style>
      html, body { height: 100%; margin: 0; background: #1e1e1e; color: #cccccc; font: 16px/1.5 "Segoe UI", sans-serif; }
      main { min-height: 100%; display: grid; place-items: center; padding: 32px; }
      h1 { margin: 0 0 8px; font-size: 32px; font-weight: 600; }
      p { margin: 0; max-width: 36rem; color: #858585; }
    </style>
  </head>
  <body>
    <main>
      <div>
        <h1>Sites</h1>
        <p>Each website has its own address.</p>
      </div>
    </main>
  </body>
</html>`;
  return new Response(request.method === "HEAD" ? null : html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function siteHeaders(contentType: string): Headers {
  const headers = new Headers();
  headers.set("content-type", contentType);
  headers.set("cache-control", "no-cache");
  headers.set("x-content-type-options", "nosniff");
  return headers;
}
