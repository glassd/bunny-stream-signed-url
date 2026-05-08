/**
 * Bunny Stream signed iframe-embed URL helper.
 *
 * When you enable "Token Authentication" on a Bunny Stream library, the
 * iframe embed URL grows two required query parameters:
 *
 *   ?token={token}&expires={unixSeconds}
 *
 * where the token is computed as:
 *
 *   base64url(SHA256(securityKey + videoGuid + expires))
 *
 * The `securityKey` is NOT the library's API key — it's a separate value
 * that appears in the Bunny dashboard as "Token Authentication Key" once
 * you enable token auth on the library. Bunny recomputes the same hash
 * on the edge; if it doesn't match, the player refuses to load. A
 * "leaked" URL stops working at the timestamp it was signed for.
 *
 * The hash input order is sticky and easy to get wrong: it's
 * `securityKey + videoGuid + expires` (concatenated as strings, no
 * separators), and the output must be base64**url**-encoded — replace
 * `+` with `-`, `/` with `_`, strip trailing `=` padding.
 *
 * @see https://docs.bunny.net/docs/stream-embedding-videos-on-a-website#token-authentication
 */
import { createHash } from "node:crypto"

// ─── Types ──────────────────────────────────────────────────────────────────

export type BunnyStreamConfig = {
  /** Bunny Stream library ID (number). Visible in the Bunny dashboard. */
  libraryId: string | number

  /**
   * Token Authentication Key from the library's Security tab. NOT the
   * library API key — this is a separate value shown only when token
   * authentication is enabled on the library.
   */
  securityKey: string
}

/**
 * Player query-param options. See Bunny's iframe player docs for the
 * full list — this type stays open-ended on purpose so consumers can
 * pass any current or future parameter.
 *
 * @see https://docs.bunny.net/docs/stream-iframe-player-parameters
 */
export type PlayerOptions = {
  autoplay?: boolean
  preload?: boolean
  muted?: boolean
  loop?: boolean
  responsive?: boolean
  /** Start playback at this many seconds. */
  t?: number
  /** Override the default poster image with a custom URL. */
  poster?: string
  /** Forward-compatible passthrough for any other player param. */
  [key: string]: string | number | boolean | undefined
}

export type SignParams = {
  /** The video's GUID (UUID) within the library. */
  videoGuid: string

  /**
   * Token lifetime, seconds from now. Default 4 hours — long enough to
   * watch a lesson, short enough that a screenshot-shared URL stops
   * working the same day. Pick something sensible for your content.
   */
  expiresInSeconds?: number

  /** Optional player query-param overrides. */
  playerOptions?: PlayerOptions
}

export type BunnyStream = {
  /** Build a signed iframe embed URL for the given video. */
  getEmbedUrl(params: SignParams): string
}

// ─── Defaults ───────────────────────────────────────────────────────────────

const DEFAULT_EXPIRY_SECONDS = 4 * 60 * 60
const EMBED_BASE = "https://iframe.mediadelivery.net/embed"

// ─── Factory ────────────────────────────────────────────────────────────────

/**
 * Bind a library ID + security key once and get a small object back with
 * the embed-URL builder pre-configured.
 *
 * @example
 * ```ts
 * const bunny = createBunnyStream({
 *   libraryId: process.env.BUNNY_STREAM_LIBRARY_ID!,
 *   securityKey: process.env.BUNNY_STREAM_SECURITY_KEY!,
 * })
 *
 * const url = bunny.getEmbedUrl({
 *   videoGuid: "12345678-1234-1234-1234-123456789012",
 *   expiresInSeconds: 3600,
 *   playerOptions: { autoplay: false, preload: true },
 * })
 * // → https://iframe.mediadelivery.net/embed/12345/12345678-...?token=...&expires=...&autoplay=false&preload=true
 * ```
 */
export function createBunnyStream(config: BunnyStreamConfig): BunnyStream {
  if (config.libraryId === "" || config.libraryId === undefined) {
    throw new Error("bunny-stream-signed-url: libraryId is required")
  }
  if (!config.securityKey) {
    throw new Error(
      "bunny-stream-signed-url: securityKey is required — this is the " +
        "library's Token Authentication Key, not its API key",
    )
  }

  return {
    getEmbedUrl: (params) =>
      buildEmbedUrl({
        libraryId: config.libraryId,
        securityKey: config.securityKey,
        ...params,
      }),
  }
}

// ─── Pure functions (also exported for direct use) ──────────────────────────

/**
 * Compute the signed token for a given video + expiry timestamp.
 *
 * Returns the base64url-encoded SHA-256 of `securityKey + videoGuid + expires`.
 * The result is safe to drop directly into a URL query string — no further
 * encoding required.
 */
export function signEmbedToken(
  securityKey: string,
  videoGuid: string,
  expires: number,
): string {
  return createHash("sha256")
    .update(`${securityKey}${videoGuid}${expires}`)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "")
}

/**
 * Build a signed Bunny Stream iframe embed URL from explicit parameters.
 * Useful when you want to manage `expires` yourself (e.g. round it to a
 * cache-friendly boundary) or when you're working in a multi-tenant
 * setup where binding the library + key to a factory doesn't fit.
 */
export function buildEmbedUrl(params: {
  libraryId: string | number
  securityKey: string
  videoGuid: string
  expiresInSeconds?: number
  /** Absolute expiry timestamp; overrides `expiresInSeconds` if both are passed. */
  expiresAt?: number
  playerOptions?: PlayerOptions
}): string {
  const expires =
    params.expiresAt ??
    Math.floor(Date.now() / 1000) +
      (params.expiresInSeconds ?? DEFAULT_EXPIRY_SECONDS)

  const token = signEmbedToken(params.securityKey, params.videoGuid, expires)

  const url = new URL(`${EMBED_BASE}/${params.libraryId}/${params.videoGuid}`)
  url.searchParams.set("token", token)
  url.searchParams.set("expires", String(expires))

  if (params.playerOptions) {
    for (const [k, v] of Object.entries(params.playerOptions)) {
      if (v === undefined) continue
      url.searchParams.set(k, typeof v === "boolean" ? String(v) : String(v))
    }
  }

  return url.toString()
}
