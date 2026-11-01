export function json(data: unknown, status = 200, headers?: HeadersInit): Response {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("content-type", "application/json; charset=utf-8");
  responseHeaders.set("cache-control", "no-store");
  return Response.json(data, { status, headers: responseHeaders });
}

export async function readJson(request: Request, maxBytes: number): Promise<unknown> {
  const advertised = Number(request.headers.get("content-length") ?? "0");
  if (advertised > maxBytes) {
    throw new PayloadTooLarge();
  }
  const text = await request.text();
  if (text.length > maxBytes) throw new PayloadTooLarge();
  if (!text) return {};
  return JSON.parse(text) as unknown;
}

export class PayloadTooLarge extends Error {
  constructor() {
    super("File is too large.");
  }
}
