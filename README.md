# bunny-stream-signed-url

Tiny TypeScript helper for generating **token-authenticated (signed)
iframe embed URLs** for Bunny Stream. ~110 lines of code, zero runtime
dependencies, framework-neutral.

If you've enabled Token Authentication on a Bunny Stream library and your
player iframe is now refusing to load, this is the library that gets you
unstuck. The hashing recipe is simple but Bunny's docs scatter it across
three pages and one of the pages still uses the old query-string format.

```ts
import { createBunnyStream } from "bunny-stream-signed-url"

const bunny = createBunnyStream({
  libraryId: process.env.BUNNY_STREAM_LIBRARY_ID!,
  securityKey: process.env.BUNNY_STREAM_SECURITY_KEY!,
})

// In your video page loader, after checking the user has access:
const url = bunny.getEmbedUrl({
  videoGuid: "12345678-1234-1234-1234-123456789012",
  expiresInSeconds: 3600,
  playerOptions: { autoplay: false, preload: true },
})

// → drop into an <iframe src={url}> and you're done.
```

## Install

This is a public source repo — there's no npm package (yet). Pick whichever
works for your setup:

```bash
# Option 1 — copy the source files into your project
curl -O https://raw.githubusercontent.com/glassd/bunny-stream-signed-url/main/src/bunny-stream.ts

# Option 2 — install directly from GitHub
bun add github:glassd/bunny-stream-signed-url
# or
npm install github:glassd/bunny-stream-signed-url
```

The library has zero runtime dependencies — just `node:crypto` from Node's
stdlib. Works on Node 18+, Bun, and Deno (via `node:` shim).

## What it does

When you turn on **Token Authentication** for a Bunny Stream library, the
embed URL grows two required query params:

```
https://iframe.mediadelivery.net/embed/{libraryId}/{videoGuid}
  ?token={token}&expires={unixSeconds}
```

The `token` is computed as:

```
base64url( SHA256( securityKey + videoGuid + expires ) )
```

Plain string concatenation, no separators. Bunny's edge recomputes the
same hash; if it doesn't match, the player refuses to load. A leaked URL
stops working at the timestamp it was signed for — so a 1-hour-TTL URL
shared on Discord works for the rest of the hour and then fails.

## API

### `createBunnyStream(config)`

Bind your library ID + security key once and get back an object with
the URL builder pre-configured.

```ts
const bunny = createBunnyStream({
  libraryId: string | number,   // required
  securityKey: string,          // required — Token Authentication Key, NOT API key
})

bunny.getEmbedUrl({
  videoGuid: string,            // required — the video's GUID in the library
  expiresInSeconds?: number,    // default 4 hours
  playerOptions?: PlayerOptions, // forwarded to the player iframe
})
```

### Pure functions

If you'd rather pass the secret per-call (e.g. multi-tenant), or need
control over the absolute expiry timestamp:

```ts
signEmbedToken(securityKey, videoGuid, expires)  // → base64url string

buildEmbedUrl({
  libraryId, securityKey, videoGuid,
  expiresInSeconds?,    // adds to current time
  expiresAt?,           // absolute Unix timestamp (overrides expiresInSeconds)
  playerOptions?,
})
```

`expiresAt` is useful if you want to round expiry to a cache-friendly
boundary — e.g. always expire on the next hour mark — so a CDN in front
of your URL-signing endpoint can cache the response across requests.

### Player options

Bunny's iframe player accepts a long list of query params (`autoplay`,
`preload`, `muted`, `loop`, `responsive`, `t` for start-time, `poster`,
…). The `playerOptions` object is open-ended on purpose: pass any current
or future param, get it appended to the URL.

```ts
bunny.getEmbedUrl({
  videoGuid: "...",
  playerOptions: {
    autoplay: false,
    preload: true,
    muted: false,
    t: 30,
    somethingNew: "yes",   // forward-compatible — passes through verbatim
  },
})
```

`undefined` values are skipped, which lets you spread conditional options
cleanly without polluting the URL with empty params.

## Things that bite

### `securityKey` is NOT the library API key

Bunny's dashboard shows two different keys per library. The **API key**
is for server-to-server calls (uploading videos, listing them, etc.) —
this is NOT what you want. The **Token Authentication Key** appears in
the library's *Security* tab once you enable token auth, and that's the
one you sign URLs with. Mixing them up gets you a perfectly-formed token
that Bunny silently rejects.

### Hash input order is sticky

The hash input is `securityKey + videoGuid + expires`, in that exact
order, concatenated as strings with no separators. Reorder any of them
or add a delimiter and the edge rejects every URL with no useful error
in the player console. The `signEmbedToken()` regression test in this
repo pins a known-good output value so you'd notice immediately if
someone changed the recipe.

### Base64**url**, not standard base64

The token output uses URL-safe base64: `+` becomes `-`, `/` becomes `_`,
trailing `=` padding is stripped. Standard base64 strings drop into a URL
query param and get URL-encoded *again* by URLSearchParams, producing
double-encoded `%2B`/`%2F` that Bunny doesn't unwrap.

### Pick a TTL that matches your threat model

The default is 4 hours, which is "long enough to watch a course lesson
and finish your coffee, short enough that a screenshot-shared URL stops
working same-day." If you're protecting more sensitive content, drop to
30–60 minutes. If you have a CDN in front of your loader and want cache
hits, round `expiresAt` to a 5-minute boundary — every request in the
same window gets the same URL and the same cached response.

### This is for iframe embed URLs only

Bunny Stream supports several URL types — iframe embed, direct play,
HLS playlist via Pull Zone, MP4 progressive. **This library covers the
iframe embed URL only**, which is what the embedded `<iframe>` player
uses. If you're driving a custom player off the HLS playlist or MP4 URL
through a Pull Zone, the signing recipe is different (it signs over the
URL path, not just the videoGuid). PRs welcome.

## Why this exists

Built while wiring up Bunny Stream for a course platform. Bunny's docs
do cover all of this — but spread across three pages, one of which still
shows an old query-string-based recipe that no longer matches what the
edge expects. Ended up reading the Ruby SDK's source to confirm the hash
inputs. This is the working recipe distilled to one file.

## Tests

```bash
bun install
bun test
```

21 unit tests covering signing determinism, base64url safety, URL
structure, default expiry, `expiresAt` override, player option
passthrough, and a regression-guard test pinning a known-good hash so
any accidental change to the recipe gets caught immediately.

## License

MIT — see [LICENSE](./LICENSE).
