import { jsonNoStore, readDeploymentManifest } from "./_shared";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const profile = url.searchParams.get("profile") ?? "preprod";
  const result = readDeploymentManifest(profile);
  if (!result.ok) {
    return jsonNoStore({ error: result.error }, result.status);
  }
  return jsonNoStore(result.data, 200);
}
