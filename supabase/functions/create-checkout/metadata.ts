import { usageHashInput } from "../_shared/usage-hash.ts";

// Tags a checkout with the installation's usage hash, so a payment can be
// matched to the usage reports of the installation it came from. Versions
// before 2.1 send no body and are tagged with the product only.
export async function checkoutMetadata(
  body: unknown,
  hash: (value: string) => Promise<string>,
): Promise<Record<string, string>> {
  const metadata: Record<string, string> = { product: "lingon_lifetime" };
  const installationId = (body as { installationId?: unknown } | null | undefined)?.installationId;
  if (typeof installationId === "string" && installationId.length >= 16 && installationId.length <= 200) {
    metadata.installation_hash = await hash(usageHashInput(installationId));
  }
  return metadata;
}
