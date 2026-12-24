import { z } from "zod";

const DIRECT_CODE_VERIFIER_PREFIX = "paperclip-direct-oauth:";
const RELAY_CODE_VERIFIER_PREFIX = "paperclip-cloud-oauth-relay:";
const CLOUD_CONNECTOR_CODE_VERIFIER_LEGACY = "paperclip-cloud-connector";
const CLOUD_CONNECTOR_CODE_VERIFIER_PREFIX = "paperclip-cloud-connector:";
const NON_DIRECT_FLOW_MARKERS = new Set(["vercel-connect", CLOUD_CONNECTOR_CODE_VERIFIER_LEGACY]);

const relayedOAuthCodeVerifierPayloadSchema = z.object({
  v: z.literal(1),
  codeVerifier: z.string().min(1),
  redirectUri: z.string().url(),
  brokerId: z.string().min(1).optional(),
}).strict();

const directOAuthCodeVerifierPayloadSchema = z.object({
  v: z.literal(1),
  codeVerifier: z.string().min(1),
  redirectUri: z.string().url(),
}).strict();

const cloudConnectorCodeVerifierPayloadSchema = z.object({
  v: z.literal(1),
  brokerId: z.string().min(1),
}).strict();

export type DecodedOAuthStateCodeVerifier =
  | { mode: "direct"; codeVerifier: string; redirectUri?: string }
  | { mode: "cloud_relay"; codeVerifier: string; redirectUri: string; brokerId?: string }
  | { mode: "non_direct" };

/**
 * Encodes the originating OAuth broker identifier into `toolOauthStates.codeVerifier`
 * for managed connector flows so callback redemption always targets the broker
 * that issued the authorization session.
 */
export function encodeCloudConnectorCodeVerifier(brokerId?: string): string {
  if (!brokerId) return CLOUD_CONNECTOR_CODE_VERIFIER_LEGACY;
  const payload = cloudConnectorCodeVerifierPayloadSchema.parse({ v: 1, brokerId });
  return `${CLOUD_CONNECTOR_CODE_VERIFIER_PREFIX}${JSON.stringify(payload)}`;
}

export function decodeCloudConnectorBrokerId(raw: string): string | undefined {
  if (raw === CLOUD_CONNECTOR_CODE_VERIFIER_LEGACY) return "legacy";
  if (!raw.startsWith(CLOUD_CONNECTOR_CODE_VERIFIER_PREFIX)) return undefined;
  try {
    const parsed = cloudConnectorCodeVerifierPayloadSchema.safeParse(
      JSON.parse(raw.slice(CLOUD_CONNECTOR_CODE_VERIFIER_PREFIX.length)),
    );
    return parsed.success ? parsed.data.brokerId : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Encodes a PKCE verifier together with the fixed Paperclip Cloud relay
 * callback URL (and optional originating broker ID) into `toolOauthStates.codeVerifier`
 * using an explicit versioned schema, keeping the database schema unchanged while
 * distinguishing relayed states from direct and managed-connector flows.
 */
export function encodeRelayedOAuthCodeVerifier(input: {
  codeVerifier: string;
  redirectUri: string;
  brokerId?: string;
}): string {
  const payload = relayedOAuthCodeVerifierPayloadSchema.parse({
    v: 1,
    codeVerifier: input.codeVerifier,
    redirectUri: input.redirectUri,
    ...(input.brokerId ? { brokerId: input.brokerId } : {}),
  });
  return `${RELAY_CODE_VERIFIER_PREFIX}${JSON.stringify(payload)}`;
}

/**
 * Keeps the exact redirect URI a direct sign-in was started with next to its
 * PKCE verifier. The provider's callback GET carries no browser Origin, so this
 * is the only record of an address that was proven by the initiating request.
 */
export function encodeDirectOAuthCodeVerifier(input: {
  codeVerifier: string;
  redirectUri: string;
}): string {
  const payload = directOAuthCodeVerifierPayloadSchema.parse({ v: 1, ...input });
  return `${DIRECT_CODE_VERIFIER_PREFIX}${JSON.stringify(payload)}`;
}

export function decodeOAuthStateCodeVerifier(raw: string): DecodedOAuthStateCodeVerifier {
  if (NON_DIRECT_FLOW_MARKERS.has(raw) || raw.startsWith(CLOUD_CONNECTOR_CODE_VERIFIER_PREFIX)) {
    return { mode: "non_direct" };
  }
  if (raw.startsWith(DIRECT_CODE_VERIFIER_PREFIX)) {
    try {
      const parsed = directOAuthCodeVerifierPayloadSchema.safeParse(
        JSON.parse(raw.slice(DIRECT_CODE_VERIFIER_PREFIX.length)),
      );
      if (parsed.success) {
        const { codeVerifier, redirectUri } = parsed.data;
        return { mode: "direct", codeVerifier, redirectUri };
      }
    } catch {
      // Corrupt direct markers fail closed.
    }
    return { mode: "non_direct" };
  }
  // States saved before the redirect URI was recorded hold the bare verifier.
  if (!raw.startsWith(RELAY_CODE_VERIFIER_PREFIX)) {
    return { mode: "direct", codeVerifier: raw };
  }
  try {
    const parsed = relayedOAuthCodeVerifierPayloadSchema.safeParse(
      JSON.parse(raw.slice(RELAY_CODE_VERIFIER_PREFIX.length)),
    );
    if (parsed.success) {
      return {
        mode: "cloud_relay",
        codeVerifier: parsed.data.codeVerifier,
        redirectUri: parsed.data.redirectUri,
        ...(parsed.data.brokerId ? { brokerId: parsed.data.brokerId } : {}),
      };
    }
  } catch {
    // Corrupt relay markers fail closed.
  }
  return { mode: "non_direct" };
}
