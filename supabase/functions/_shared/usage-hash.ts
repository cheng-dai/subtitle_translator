// license_activations stores sha256(installationId) next to the buyer's email.
// Usage data and checkout tags hash a prefixed ID instead, so the usage table
// shares no key with the license tables; only Stripe links a purchase to it.
export function usageHashInput(installationId: string): string {
  return `lingon-usage:${installationId}`;
}
