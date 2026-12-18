import { cache } from "react"

const ARENA_API_BASE = "https://api.are.na/v2"
const ARENA_V3_API_BASE = "https://api.are.na/v3"

/** The "channel of channels" — each sub-channel is one playlist. */
export const PLAYLISTS_CHANNEL_SLUG = "playlists4u"

export async function arenaFetch(path: string, init?: RequestInit, base = ARENA_API_BASE) {
  const accessToken = process.env.ARENA_ACCESS_TOKEN

  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  })

  if (!response.ok) {
    const text = await response.text()
    throw new Error(`Are.na API error: ${response.status} ${text}`)
  }

  return response
}

type ArenaImageUrls = {
  thumb?: { url: string }
  square?: { url: string }
  display?: { url: string }
  large?: { url: string }
  original?: { url: string }
}

type ArenaUser = {
  slug?: string | null
  full_name?: string | null
  username?: string | null
  avatar_image?: { thumb?: string | null; display?: string | null } | null
  avatar?: string | null
}

type ArenaContentItem = {
  id: number
  slug?: string
  title?: string | null
  generated_title?: string | null
  class: string
  length?: number
  connected_at?: string
  image?: ArenaImageUrls | null
  source?: { url?: string | null } | null
  content?: string | null
  metadata?: { description?: string | null } | null
  user?: ArenaUser | null
}

type ArenaChannelResponse = {
  id: number
  slug: string
  title: string
  length: number
  contents?: ArenaContentItem[] | null
  metadata?: { description?: string | null } | null
  user?: ArenaUser | null
}

export type ArenaBlockThumbnail = {
  id: number
  imageUrl: string | null
  title: string | null
}

export type ArenaCreator = {
  name: string
  avatarUrl: string | null
}

type ArenaContentBlockBase = {
  id: number
  title: string | null
  description: string | null
  addedAt: string | null
  // Set when the block links to a YouTube video, so the viewer can embed it.
  youtubeId: string | null
}

/** A non-Spotify block in a playlist's content grid: either an image, or text/a link. */
export type ArenaContentBlock =
  | (ArenaContentBlockBase & { kind: "image"; imageUrl: string })
  | (ArenaContentBlockBase & { kind: "text"; text: string })

export type ArenaPlaylistChannel = {
  slug: string
  appSlug: string
  title: string
  length: number
  addedAt: string | null
  thumbnails: ArenaBlockThumbnail[]
  tags: string[]
  creator: ArenaCreator
}

export type ArenaPlaylistNeighbor = {
  appSlug: string
  title: string
}

/** A YouTube block played directly as a queue entry (no Spotify track behind it). */
export type ArenaVideoTrack = {
  blockId: number
  youtubeId: string
  title: string | null
  imageUrl: string | null
}

export type ArenaPlaylistDetail = {
  title: string
  appSlug: string
  trackIds: string[]
  // Set on boards with no Spotify tracks: their YouTube blocks (e.g. DJ sets)
  // become the playable queue instead of sitting in the content grid.
  videoTracks: ArenaVideoTrack[]
  trackImages: Record<string, string | null>
  tags: string[]
  description: string | null
  arenaUrl: string | null
  otherBlocks: ArenaContentBlock[]
  prevPlaylist: ArenaPlaylistNeighbor | null
  nextPlaylist: ArenaPlaylistNeighbor | null
  creator: ArenaCreator
}

const TAGS_MARKER_RE = /tags:\s*/i

/**
 * Channel descriptions often include a "tags:" marker followed by a
 * comma-separated list of tags, possibly alongside other free-text notes.
 * Splits the tags out from whatever description text remains.
 */
function splitDescriptionTags(description: string | null | undefined): {
  tags: string[]
  rest: string | null
} {
  if (!description) return { tags: [], rest: null }

  const match = description.match(TAGS_MARKER_RE)
  if (!match || match.index === undefined) {
    const rest = description.trim()
    return { tags: [], rest: rest.length > 0 ? rest : null }
  }

  const before = description.slice(0, match.index)
  const after = description.slice(match.index + match[0].length)
  const newlineIndex = after.indexOf("\n")
  const tagsPortion = newlineIndex === -1 ? after : after.slice(0, newlineIndex)
  const afterTags = newlineIndex === -1 ? "" : after.slice(newlineIndex + 1)

  const tags = tagsPortion
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0)

  const rest = `${before}${afterTags}`.trim()

  return { tags, rest: rest.length > 0 ? rest : null }
}

/** The sub-channel's owner, for display as the playlist's creator. */
function extractCreator(user: ArenaUser | null | undefined): ArenaCreator {
  return {
    name: user?.full_name?.trim() || user?.username?.trim() || "unknown",
    avatarUrl: user?.avatar_image?.display ?? user?.avatar_image?.thumb ?? user?.avatar ?? null,
  }
}

/** Turns a display title into a URL-friendly slug by swapping spaces for dashes. */
export function titleToSlug(title: string): string {
  return title.trim().replace(/\s+/g, "-")
}

const SPOTIFY_TRACK_URL_RE = /open\.spotify\.com\/track\/([a-zA-Z0-9]+)/

function extractSpotifyTrackId(block: ArenaContentItem): string | null {
  const match = block.source?.url?.match(SPOTIFY_TRACK_URL_RE)
  return match ? match[1] : null
}

// Covers youtube.com/watch?v=, youtu.be/, /shorts/, /embed/, /live/ and
// music.youtube.com links. Video IDs are always 11 chars of [A-Za-z0-9_-].
const YOUTUBE_URL_RE =
  /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/

function extractYoutubeId(block: ArenaContentItem): string | null {
  const candidates = [block.source?.url, block.content?.trim()]
  for (const candidate of candidates) {
    const match = candidate?.match(YOUTUBE_URL_RE)
    if (match) return match[1]
  }
  return null
}

/** Best-quality image URL available for a block, for rendering at its natural size. */
function extractContentImageUrl(block: ArenaContentItem): string | null {
  return (
    block.image?.large?.url ??
    block.image?.original?.url ??
    block.image?.display?.url ??
    block.image?.square?.url ??
    block.image?.thumb?.url ??
    null
  )
}

/**
 * Turns a non-Spotify block into a content-grid entry: an image block if it
 * has one, otherwise its text (falling back to its source URL for link
 * blocks with no body text). Blocks with neither are dropped.
 */
function toContentBlock(
  block: ArenaContentItem,
  markdownDescriptions?: Map<number, string | null>
): ArenaContentBlock | null {
  // Are.na falls back to the literal string "Untitled" for blocks with no
  // real title — treat that the same as no title at all.
  const rawTitle = block.generated_title ?? block.title ?? null
  const title = rawTitle && rawTitle.trim().toLowerCase() !== "untitled" ? rawTitle : null
  const description =
    (markdownDescriptions?.has(block.id)
      ? markdownDescriptions.get(block.id)
      : block.metadata?.description
    )?.trim() || null
  const addedAt = block.connected_at ?? null
  const youtubeId = extractYoutubeId(block)
  const base = { id: block.id, title, description, addedAt, youtubeId }
  const imageUrl = extractContentImageUrl(block)
  if (imageUrl) return { ...base, kind: "image", imageUrl }

  const text = block.content?.trim() || block.source?.url?.trim() || null
  if (text) return { ...base, kind: "text", text }

  return null
}

/** Sorts blocks by the datetime they were added to the channel, most recent first. */
function sortByConnectedAtDesc<T extends { connected_at?: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const aTime = a.connected_at ? new Date(a.connected_at).getTime() : 0
    const bTime = b.connected_at ? new Date(b.connected_at).getTime() : 0
    return bTime - aTime
  })
}

/**
 * Fetches a channel's metadata and its contents as two separate calls.
 * `GET /channels/:slug` embeds a `contents` field, but that embed is served
 * from a cache that can lag well behind reality (newly-connected blocks can
 * be missing from it for days); `GET /channels/:slug/contents` isn't, so
 * that's the one we trust for the actual block list.
 */
async function fetchChannel(slug: string, per: number): Promise<ArenaChannelResponse> {
  const [channelResponse, contentsResponse] = await Promise.all([
    arenaFetch(`/channels/${slug}`),
    arenaFetch(`/channels/${slug}/contents?per=${per}`),
  ])
  const channel = (await channelResponse.json()) as ArenaChannelResponse
  const { contents } = (await contentsResponse.json()) as { contents?: ArenaContentItem[] }
  return {
    ...channel,
    contents: sortByConnectedAtDesc(contents ?? []),
  }
}

type ArenaV3Description = { markdown?: string | null } | null

/**
 * The markdown source of a channel's description and its blocks'
 * descriptions, from the v3 API. v2's `metadata.description` mangles some
 * markdown — e.g. it drops angle-bracketed link URLs, turning
 * `[text](<https://…>)` into `[text]()` — while v3 returns it as written.
 * Returns null if v3 can't be reached, so callers fall back to v2's copy.
 */
async function fetchMarkdownDescriptions(
  slug: string,
  per: number
): Promise<{ channel: string | null; blocks: Map<number, string | null> } | null> {
  try {
    const [channelResponse, contentsResponse] = await Promise.all([
      arenaFetch(`/channels/${slug}`, undefined, ARENA_V3_API_BASE),
      arenaFetch(`/channels/${slug}/contents?per=${per}`, undefined, ARENA_V3_API_BASE),
    ])
    const channel = (await channelResponse.json()) as { description?: ArenaV3Description }
    const { data } = (await contentsResponse.json()) as {
      data?: { id: number; description?: ArenaV3Description }[]
    }
    const blocks = new Map(
      (data ?? []).map((block) => [block.id, block.description?.markdown ?? null])
    )
    return { channel: channel.description?.markdown ?? null, blocks }
  } catch (error) {
    console.error("Failed to fetch markdown descriptions from Are.na v3", error)
    return null
  }
}

/** Fetches a channel (and its first page of blocks) by slug. */
export async function fetchArenaChannel(slug: string): Promise<ArenaChannelResponse> {
  return fetchChannel(slug, 20)
}

/**
 * A sub-channel's thumbnails (most-recently-added first — the UI clips this
 * list to whatever fits the column's width, so recent thumbnails are
 * favored over older ones) and tags. Fetched from the sub-channel directly
 * rather than trusted from the parent list's embedded copy, whose
 * `metadata.description` is sometimes truncated (missing the "tags:"
 * prefix).
 */
async function fetchChannelExtras(
  slug: string
): Promise<{ thumbnails: ArenaBlockThumbnail[]; tags: string[] }> {
  const channel = await fetchChannel(slug, 100)
  const contents = channel.contents ?? []

  const thumbnails = contents.map((block) => ({
    id: block.id,
    imageUrl: block.image?.square?.url ?? block.image?.thumb?.url ?? null,
    title: block.generated_title ?? block.title ?? null,
  }))

  return { thumbnails, tags: splitDescriptionTags(channel.metadata?.description).tags }
}

/**
 * The sub-channels (playlists) inside a fetched playlists4u channel, in the
 * order they're displayed on the homepage — this same order drives prev/next
 * navigation on a playlist's page.
 */
function getPlaylistSubChannels(
  parent: ArenaChannelResponse
): (ArenaContentItem & { slug: string })[] {
  return (parent.contents ?? []).filter(
    (item): item is ArenaContentItem & { slug: string } =>
      item.class === "Channel" && typeof item.slug === "string"
  )
}

/** Every playlist (sub-channel) inside the playlists4u channel, with its thumbnails. */
export async function fetchPlaylistChannels(): Promise<ArenaPlaylistChannel[]> {
  const parent = await fetchChannel(PLAYLISTS_CHANNEL_SLUG, 100)
  const subChannels = getPlaylistSubChannels(parent)

  return Promise.all(
    subChannels.map(async (channel) => {
      const title = channel.title ?? channel.slug
      const { thumbnails, tags } = await fetchChannelExtras(channel.slug)
      return {
        slug: channel.slug,
        appSlug: titleToSlug(title),
        title,
        length: channel.length ?? 0,
        addedAt: channel.connected_at ?? null,
        thumbnails,
        tags,
        creator: extractCreator(channel.user),
      }
    })
  )
}

/**
 * Finds the sub-channel whose title slugifies to `appSlug` and returns the
 * Spotify track IDs for its Spotify blocks (most-recently-added first),
 * plus the non-Spotify blocks that have an image, for the content grid.
 */
export const fetchPlaylistBySlug = cache(async function fetchPlaylistBySlug(
  appSlug: string
): Promise<ArenaPlaylistDetail | null> {
  const parent = await fetchChannel(PLAYLISTS_CHANNEL_SLUG, 100)
  const subChannels = getPlaylistSubChannels(parent)
  const matchIndex = subChannels.findIndex(
    (item) => titleToSlug(item.title ?? item.slug) === appSlug
  )
  if (matchIndex === -1) return null
  const match = subChannels[matchIndex]

  const toNeighbor = (item: ArenaContentItem & { slug: string }): ArenaPlaylistNeighbor => ({
    appSlug: titleToSlug(item.title ?? item.slug),
    title: item.title ?? item.slug,
  })
  const prevPlaylist = matchIndex > 0 ? toNeighbor(subChannels[matchIndex - 1]) : null
  const nextPlaylist =
    matchIndex < subChannels.length - 1 ? toNeighbor(subChannels[matchIndex + 1]) : null

  const [channel, markdownDescriptions] = await Promise.all([
    fetchChannel(match.slug, 100),
    fetchMarkdownDescriptions(match.slug, 100),
  ])
  const contents = channel.contents ?? []

  const trackIds = contents.map(extractSpotifyTrackId).filter((id): id is string => id !== null)

  // The Are.na image attached to each Spotify block is its album art —
  // Are.na scrapes it straight from Spotify's oEmbed when the link is added.
  const trackImages: Record<string, string | null> = {}
  for (const block of contents) {
    const trackId = extractSpotifyTrackId(block)
    if (trackId) trackImages[trackId] = extractContentImageUrl(block)
  }

  // A board with no Spotify tracks but some YouTube links is a video board —
  // its YouTube blocks play as the queue rather than living in the grid.
  const isVideoBoard =
    trackIds.length === 0 && contents.some((block) => extractYoutubeId(block) !== null)
  const videoTracks: ArenaVideoTrack[] = isVideoBoard
    ? contents.flatMap((block) => {
        const youtubeId = extractYoutubeId(block)
        if (!youtubeId) return []
        const rawTitle = block.generated_title ?? block.title ?? null
        const title = rawTitle && rawTitle.trim().toLowerCase() !== "untitled" ? rawTitle : null
        return [{ blockId: block.id, youtubeId, title, imageUrl: extractContentImageUrl(block) }]
      })
    : []

  const otherBlocks = contents
    .filter((block) => extractSpotifyTrackId(block) === null)
    .filter((block) => !isVideoBoard || extractYoutubeId(block) === null)
    .map((block) => toContentBlock(block, markdownDescriptions?.blocks))
    .filter((block): block is ArenaContentBlock => block !== null)

  const { tags, rest: description } = splitDescriptionTags(
    markdownDescriptions?.channel ?? channel.metadata?.description
  )

  const arenaUrl = channel.user?.slug
    ? `https://www.are.na/${channel.user.slug}/${channel.slug}`
    : null

  return {
    title: match.title ?? match.slug,
    appSlug,
    trackIds,
    videoTracks,
    trackImages,
    tags,
    description,
    arenaUrl,
    otherBlocks,
    prevPlaylist,
    nextPlaylist,
    creator: extractCreator(channel.user),
  }
})
