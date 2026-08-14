const {
  fetchDailyScrobbleCount,
  fetchTopArtistsRaw,
  fetchTopTags,
} = require("./lastfmClient")

const DAILY_WINDOW_DAYS = 90
const GENRE_ARTIST_LIMIT = 20
const GENRE_TAG_LIMIT = 30
const CONCURRENCY = 5
const STALE_MS = 6 * 60 * 60 * 1000

const cache = {
  dailyCounts: { data: [], updatedAt: null },
  genreCloud: { data: [], updatedAt: null },
  refreshing: false,
}

async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length)
  let idx = 0
  async function worker() {
    while (idx < items.length) {
      const i = idx++
      results[i] = await fn(items[i], i)
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  )
  return results
}

// UTC calendar day boundaries — no per-user timezone handling, fine for a
// personal site (see plan's "known caveats").
function utcDayBoundaries(daysAgo) {
  const now = new Date()
  const dayStartMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() - daysAgo,
    0,
    0,
    0,
  )
  const from = Math.floor(dayStartMs / 1000)
  const to = from + 86399
  const date = new Date(dayStartMs).toISOString().slice(0, 10)
  return { from, to, date }
}

async function refreshDailyCounts() {
  const days = Array.from({ length: DAILY_WINDOW_DAYS }, (_, i) =>
    utcDayBoundaries(DAILY_WINDOW_DAYS - 1 - i),
  )
  const counts = await mapWithConcurrency(days, CONCURRENCY, async (day) => ({
    date: day.date,
    count: await fetchDailyScrobbleCount(day.from, day.to),
  }))
  cache.dailyCounts = { data: counts, updatedAt: new Date().toISOString() }
}

async function refreshGenreCloud() {
  const artists = await fetchTopArtistsRaw("3month", GENRE_ARTIST_LIMIT)
  const weightByTag = new Map()
  await mapWithConcurrency(artists, CONCURRENCY, async (artist, rank) => {
    const tags = await fetchTopTags(artist.name)
    const artistWeight = GENRE_ARTIST_LIMIT - rank
    for (const tag of tags.slice(0, 10)) {
      const tagWeight = (parseInt(tag.count, 10) || 0) * artistWeight
      weightByTag.set(tag.name, (weightByTag.get(tag.name) || 0) + tagWeight)
    }
  })
  const sorted = [...weightByTag.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, GENRE_TAG_LIMIT)
    .map(([name, weight], i) => ({ name, weight, rank: i + 1 }))
  cache.genreCloud = { data: sorted, updatedAt: new Date().toISOString() }
}

async function refreshAll() {
  if (cache.refreshing) return
  cache.refreshing = true
  const start = Date.now()
  console.log("[musicCache] refresh started")
  const results = await Promise.allSettled([
    refreshDailyCounts(),
    refreshGenreCloud(),
  ])
  results.forEach((result, i) => {
    if (result.status === "rejected") {
      const label = i === 0 ? "dailyCounts" : "genreCloud"
      console.error(
        `[musicCache] ${label} refresh failed:`,
        result.reason?.message || result.reason,
      )
    }
  })
  console.log(`[musicCache] refresh finished in ${Date.now() - start}ms`)
  cache.refreshing = false
}

function getDailyCounts() {
  return cache.dailyCounts
}

// Derives weekly buckets from the same dailyCounts cache at read time —
// avoids fetching Last.fm data twice for heatmap + trend chart.
function getWeeklyTrend() {
  const daily = cache.dailyCounts.data
  if (!daily.length) return { data: [], updatedAt: cache.dailyCounts.updatedAt }
  const weeks = []
  for (let i = 0; i < daily.length; i += 7) {
    const chunk = daily.slice(i, i + 7)
    weeks.push({
      weekStart: chunk[0].date,
      weekEnd: chunk[chunk.length - 1].date,
      count: chunk.reduce((sum, d) => sum + d.count, 0),
    })
  }
  return { data: weeks, updatedAt: cache.dailyCounts.updatedAt }
}

function getGenreCloud() {
  return cache.genreCloud
}

// Fire-and-forget refresh if data is stale — never blocks the caller, so
// route handlers stay fast and always return 200 even pre-warm.
function ensureFreshOrStale(staleMs = STALE_MS) {
  const updatedAt = cache.dailyCounts.updatedAt
  const isStale = !updatedAt || Date.now() - new Date(updatedAt).getTime() > staleMs
  if (isStale && !cache.refreshing) {
    refreshAll().catch((err) =>
      console.error("[musicCache] background refresh error:", err),
    )
  }
}

function startScheduler(intervalMs) {
  refreshAll().catch((err) =>
    console.error("[musicCache] initial refresh error:", err),
  )
  setInterval(() => {
    refreshAll().catch((err) =>
      console.error("[musicCache] scheduled refresh error:", err),
    )
  }, intervalMs)
}

module.exports = {
  getDailyCounts,
  getWeeklyTrend,
  getGenreCloud,
  ensureFreshOrStale,
  startScheduler,
}
