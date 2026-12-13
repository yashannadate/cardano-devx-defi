import { jsonNoStore, listDeploymentProfiles } from "./_shared";

export async function GET(): Promise<Response> {
  const profiles = listDeploymentProfiles();
  return jsonNoStore({
    defaultProfile: profiles.includes("preprod") ? "preprod" : (profiles[0] ?? "preprod"),
    profiles,
  });
}
