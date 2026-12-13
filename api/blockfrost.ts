import {
  jsonNoStore,
  resolveVercelNetwork,
  resolveVercelUpstream,
  validateProxyTarget,
} from "./_shared";

async function handleProxy(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const rawSubpath =
    url.searchParams.get("__subpath") ??
    url.pathname.replace(/^\/api\/blockfrost\/?/, "");

  const forwardedParams = new URLSearchParams(url.searchParams);
  forwardedParams.delete("__subpath");
  const rawSearch = forwardedParams.toString();

  const validation = validateProxyTarget(request.method, rawSubpath, rawSearch);
  if (!validation.ok) {
    return jsonNoStore({ error: validation.error }, validation.status);
  }

  const network = resolveVercelNetwork();
  const upstream = resolveVercelUpstream(network);
  if (!upstream) {
    return jsonNoStore(
      {
        error: "Provider not configured",
        message:
          "Add BLOCKFROST_PROJECT_ID or DEMETER_API_KEY in Vercel Environment Variables.",
      },
      503,
    );
  }

  const targetUrl = `${upstream.baseUrl}/${validation.subpath}`;
  const forwardHeaders: Record<string, string> = { ...upstream.headers };
  const contentType = request.headers.get("content-type");
  if (contentType && contentType.trim()) {
    forwardHeaders["Content-Type"] = contentType;
  } else if (request.method === "POST") {
    forwardHeaders["Content-Type"] = "application/json";
  }

  let body: ArrayBuffer | undefined;
  if (request.method === "POST") {
    body = await request.arrayBuffer();
    if (body.byteLength > 1024 * 1024) {
      return jsonNoStore({ error: "Request body exceeds 1 MB limit" }, 413);
    }
  }

  try {
    const upstreamRes = await fetch(targetUrl, {
      method: request.method,
      headers: forwardHeaders,
      body,
      signal: AbortSignal.timeout(30_000),
    });

    const responseBuf = await upstreamRes.arrayBuffer();
    return new Response(responseBuf, {
      status: upstreamRes.status,
      headers: {
        "Content-Type":
          upstreamRes.headers.get("content-type") ??
          "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : "FetchError";
    return jsonNoStore(
      {
        error: "Upstream provider request failed",
        detail: name,
      },
      502,
    );
  }
}

export async function GET(request: Request): Promise<Response> {
  return handleProxy(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleProxy(request);
}
