const axios = require("axios")

const LASTFM_BASE_URL = "https://ws.audioscrobbler.com/2.0/"

async function lastfmGet(params) {
  try {
    const response = await axios.get(LASTFM_BASE_URL, {
      params: {
        api_key: process.env.LASTFM_API_KEY,
        format: "json",
        ...params,
      },
    })
    return response.data
  } catch (error) {
    const err = new Error(`Last.fm request failed: ${params.method}`)
    err.context = { method: params.method, cause: error.message }
    throw err
  }
}

// user.getrecenttracks with limit=1 still returns the exact total count for
// the range in @attr.total, so this avoids paging through actual tracks.
async function fetchDailyScrobbleCount(fromUnix, toUnix) {
  const data = await lastfmGet({
    method: "user.getrecenttracks",
    user: process.env.LASTFM_USERNAME,
    from: fromUnix,
    to: toUnix,
    limit: 1,
  })
  return parseInt(data.recenttracks?.["@attr"]?.total || "0", 10)
}

async function fetchTopArtistsRaw(period, limit) {
  const data = await lastfmGet({
    method: "user.gettopartists",
    user: process.env.LASTFM_USERNAME,
    period,
    limit,
  })
  return data.topartists?.artist || []
}

async function fetchTopTags(artistName) {
  const data = await lastfmGet({
    method: "artist.gettoptags",
    artist: artistName,
    autocorrect: 1,
  })
  return data.toptags?.tag || []
}

async function fetchTopAlbumsRaw(period, limit) {
  const data = await lastfmGet({
    method: "user.gettopalbums",
    user: process.env.LASTFM_USERNAME,
    period,
    limit,
  })
  return data.topalbums?.album || []
}

module.exports = {
  fetchDailyScrobbleCount,
  fetchTopArtistsRaw,
  fetchTopTags,
  fetchTopAlbumsRaw,
}
