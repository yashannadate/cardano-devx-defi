import {
  jsonNoStore,
  resolveVercelNetwork,
  resolveVercelUpstream,
} from "./_shared";

export async function GET(): Promise<Response> {
  const network = resolveVercelNetwork();
  const upstream = resolveVercelUpstream(network);

  return jsonNoStore({
    ok: Boolean(upstream),
    configured: Boolean(upstream),
    network,
    providerMode: upstream?.mode ?? "unconfigured",
    source: upstream?.source ?? null,
    message: upstream
      ? undefined
      : "No Preprod provider key configured. Add BLOCKFROST_PROJECT_ID or DEMETER_API_KEY in Vercel Environment Variables.",
  });
}
