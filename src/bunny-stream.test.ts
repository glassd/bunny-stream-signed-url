import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  buildEmbedUrl,
  createBunnyStream,
  signEmbedToken,
} from "./bunny-stream"

const LIBRARY_ID = "12345"
const SECURITY_KEY = "test-security-key-not-real"
const VIDEO_GUID = "abcdef00-1111-2222-3333-444455556666"

describe("signEmbedToken", () => {
  it("produces a deterministic base64url-encoded string", () => {
    const t1 = signEmbedToken(SECURITY_KEY, VIDEO_GUID, 1700000000)
    const t2 = signEmbedToken(SECURITY_KEY, VIDEO_GUID, 1700000000)
    expect(t1).toBe(t2)
  })

  it("output is base64url-safe (no +, /, or trailing =)", () => {
    // Pick inputs that historically produce + or / in standard base64.
    // Run a handful and assert none contain unsafe characters.
    for (let i = 0; i < 50; i++) {
      const t = signEmbedToken(SECURITY_KEY, VIDEO_GUID, 1700000000 + i)
      expect(t).toMatch(/^[A-Za-z0-9_-]+$/)
    }
  })

  it("changes when securityKey changes", () => {
    const t1 = signEmbedToken("key-one-aaaaaaaaaa", VIDEO_GUID, 1700000000)
    const t2 = signEmbedToken("key-two-bbbbbbbbbb", VIDEO_GUID, 1700000000)
    expect(t1).not.toBe(t2)
  })

  it("changes when videoGuid changes", () => {
    const t1 = signEmbedToken(SECURITY_KEY, "guid-1", 1700000000)
    const t2 = signEmbedToken(SECURITY_KEY, "guid-2", 1700000000)
    expect(t1).not.toBe(t2)
  })

  it("changes when expires changes", () => {
    const t1 = signEmbedToken(SECURITY_KEY, VIDEO_GUID, 1700000000)
    const t2 = signEmbedToken(SECURITY_KEY, VIDEO_GUID, 1700000001)
    expect(t1).not.toBe(t2)
  })

  it("matches a known-good value (regression guard)", () => {
    // SHA-256 of "test-security-key-not-realabcdef00-1111-2222-3333-4444555566661700000000"
    // base64url-encoded.  Computed once and pinned here so any accidental
    // change to the hash input format will surface as a failing test.
    const expected = "54LglPc1s52kHkjt7uvCQFQaA3w2X2vkM_PU8efU7X8"
    expect(signEmbedToken(SECURITY_KEY, VIDEO_GUID, 1700000000)).toBe(expected)
  })
})

describe("buildEmbedUrl", () => {
  it("uses the correct base URL and embeds libraryId + videoGuid in the path", () => {
    const url = buildEmbedUrl({
      libraryId: LIBRARY_ID,
      securityKey: SECURITY_KEY,
      videoGuid: VIDEO_GUID,
      expiresAt: 1700000000,
    })
    expect(url).toMatch(
      new RegExp(
        `^https://iframe\\.mediadelivery\\.net/embed/${LIBRARY_ID}/${VIDEO_GUID}\\?`,
      ),
    )
  })

  it("includes token + expires query params", () => {
    const url = new URL(
      buildEmbedUrl({
        libraryId: LIBRARY_ID,
        securityKey: SECURITY_KEY,
        videoGuid: VIDEO_GUID,
        expiresAt: 1700000000,
      }),
    )
    expect(url.searchParams.get("token")).toBeTruthy()
    expect(url.searchParams.get("expires")).toBe("1700000000")
  })

  it("token in the URL matches signEmbedToken output", () => {
    const url = new URL(
      buildEmbedUrl({
        libraryId: LIBRARY_ID,
        securityKey: SECURITY_KEY,
        videoGuid: VIDEO_GUID,
        expiresAt: 1700000000,
      }),
    )
    const expected = signEmbedToken(SECURITY_KEY, VIDEO_GUID, 1700000000)
    expect(url.searchParams.get("token")).toBe(expected)
  })

  it("accepts a numeric libraryId", () => {
    const url = buildEmbedUrl({
      libraryId: 12345,
      securityKey: SECURITY_KEY,
      videoGuid: VIDEO_GUID,
      expiresAt: 1700000000,
    })
    expect(url).toContain("/embed/12345/")
  })

  it("expiresInSeconds adds to current time when expiresAt is omitted", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-04-27T00:00:00Z"))
    try {
      const now = Math.floor(Date.now() / 1000)
      const url = new URL(
        buildEmbedUrl({
          libraryId: LIBRARY_ID,
          securityKey: SECURITY_KEY,
          videoGuid: VIDEO_GUID,
          expiresInSeconds: 3600,
        }),
      )
      expect(url.searchParams.get("expires")).toBe(String(now + 3600))
    } finally {
      vi.useRealTimers()
    }
  })

  it("default expiry is 4 hours when neither expiresAt nor expiresInSeconds is given", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-04-27T00:00:00Z"))
    try {
      const now = Math.floor(Date.now() / 1000)
      const url = new URL(
        buildEmbedUrl({
          libraryId: LIBRARY_ID,
          securityKey: SECURITY_KEY,
          videoGuid: VIDEO_GUID,
        }),
      )
      expect(url.searchParams.get("expires")).toBe(String(now + 4 * 60 * 60))
    } finally {
      vi.useRealTimers()
    }
  })

  it("expiresAt overrides expiresInSeconds when both are passed", () => {
    const url = new URL(
      buildEmbedUrl({
        libraryId: LIBRARY_ID,
        securityKey: SECURITY_KEY,
        videoGuid: VIDEO_GUID,
        expiresAt: 1700000000,
        expiresInSeconds: 3600,
      }),
    )
    expect(url.searchParams.get("expires")).toBe("1700000000")
  })

  it("appends player options as query params", () => {
    const url = new URL(
      buildEmbedUrl({
        libraryId: LIBRARY_ID,
        securityKey: SECURITY_KEY,
        videoGuid: VIDEO_GUID,
        expiresAt: 1700000000,
        playerOptions: { autoplay: false, preload: true, t: 30 },
      }),
    )
    expect(url.searchParams.get("autoplay")).toBe("false")
    expect(url.searchParams.get("preload")).toBe("true")
    expect(url.searchParams.get("t")).toBe("30")
  })

  it("skips player options whose value is undefined", () => {
    const url = new URL(
      buildEmbedUrl({
        libraryId: LIBRARY_ID,
        securityKey: SECURITY_KEY,
        videoGuid: VIDEO_GUID,
        expiresAt: 1700000000,
        playerOptions: { autoplay: false, muted: undefined },
      }),
    )
    expect(url.searchParams.has("autoplay")).toBe(true)
    expect(url.searchParams.has("muted")).toBe(false)
  })

  it("passes through arbitrary forward-compatible player params", () => {
    const url = new URL(
      buildEmbedUrl({
        libraryId: LIBRARY_ID,
        securityKey: SECURITY_KEY,
        videoGuid: VIDEO_GUID,
        expiresAt: 1700000000,
        playerOptions: { somethingNew: "yes" },
      }),
    )
    expect(url.searchParams.get("somethingNew")).toBe("yes")
  })
})

describe("createBunnyStream", () => {
  it("throws if libraryId is empty string", () => {
    expect(() =>
      createBunnyStream({ libraryId: "", securityKey: SECURITY_KEY }),
    ).toThrow(/libraryId is required/)
  })

  it("throws if securityKey is empty", () => {
    expect(() =>
      createBunnyStream({ libraryId: LIBRARY_ID, securityKey: "" }),
    ).toThrow(/securityKey is required/)
  })

  it("getEmbedUrl produces a URL matching buildEmbedUrl with the same inputs", () => {
    const bunny = createBunnyStream({
      libraryId: LIBRARY_ID,
      securityKey: SECURITY_KEY,
    })

    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-04-27T00:00:00Z"))
    try {
      const a = bunny.getEmbedUrl({ videoGuid: VIDEO_GUID })
      const b = buildEmbedUrl({
        libraryId: LIBRARY_ID,
        securityKey: SECURITY_KEY,
        videoGuid: VIDEO_GUID,
      })
      expect(a).toBe(b)
    } finally {
      vi.useRealTimers()
    }
  })

  it("forwards player options through the factory", () => {
    const bunny = createBunnyStream({
      libraryId: LIBRARY_ID,
      securityKey: SECURITY_KEY,
    })
    const url = new URL(
      bunny.getEmbedUrl({
        videoGuid: VIDEO_GUID,
        expiresInSeconds: 3600,
        playerOptions: { autoplay: false },
      }),
    )
    expect(url.searchParams.get("autoplay")).toBe("false")
  })
})

// One sanity check on the time mocking — make sure we restore real time
// between suites so other tests aren't affected.
describe("test environment", () => {
  beforeEach(() => {
    vi.useRealTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it("real timers are active after fake-time tests", () => {
    const a = Date.now()
    expect(a).toBeGreaterThan(1700000000_000)
  })
})
