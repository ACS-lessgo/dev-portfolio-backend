const express = require("express")
const axios = require("axios")
const dotenv = require("dotenv")
const cors = require("cors")
const { fetchTopAlbumsRaw } = require("./lastfmClient")
const musicCache = require("./musicCache")

dotenv.config()
const app = express()
app.use(cors())
app.use(express.json())

musicCache.startScheduler(
  Number(process.env.MUSIC_CACHE_REFRESH_MS) || 6 * 60 * 60 * 1000,
)

const SPOTIFY_TOKEN_URL = "https://accounts.spotify.com/api/token"
const SPOTIFY_NOW_PLAYING_URL =
  "https://api.spotify.com/v1/me/player/currently-playing"
const LASTFM_BASE_URL = "https://ws.audioscrobbler.com/2.0/"

// LAST.FM SERVICES

// Proxy for Recent Tracks
app.get("/api/lastfm/recent", async (req, res) => {
  try {
    const { LASTFM_API_KEY, LASTFM_USERNAME } = process.env
    const response = await axios.get(LASTFM_BASE_URL, {
      params: {
        method: "user.getrecenttracks",
        user: LASTFM_USERNAME,
        api_key: LASTFM_API_KEY,
        format: "json",
        limit: 5,
      },
    })

    // Map the data here so the frontend stays "dumb" and light
    const tracks = response.data.recenttracks.track.map((track) => ({
      name: track.name,
      artist: track.artist["#text"],
      image: track.image[3]["#text"] || track.image[2]["#text"],
      url: track.url,
      nowPlaying: track["@attr"]?.nowplaying === "true",
      date: track.date ? new Date(track.date.uts * 1000) : new Date(),
    }))

    res.json(tracks)
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch Last.fm recent tracks" })
  }
})

// Proxy for Top Data (Tracks & Artists)
app.get("/api/lastfm/top", async (req, res) => {
  const { period = "7day", limit = 5, type = "track" } = req.query
  const method = type === "artist" ? "user.gettopartists" : "user.gettoptracks"

  try {
    const response = await axios.get(LASTFM_BASE_URL, {
      params: {
        method,
        user: process.env.LASTFM_USERNAME,
        api_key: process.env.LASTFM_API_KEY,
        format: "json",
        period,
        limit,
      },
    })

    const data = response.data.toptracks || response.data.topartists
    res.json(data.track || data.artist)
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch Last.fm top data" })
  }
})

// Proxy for Last.fm User Info
app.get("/api/lastfm/user-info", async (req, res) => {
  try {
    const { LASTFM_API_KEY, LASTFM_USERNAME } = process.env
    const response = await axios.get(LASTFM_BASE_URL, {
      params: {
        method: "user.getinfo",
        user: LASTFM_USERNAME,
        api_key: LASTFM_API_KEY,
        format: "json",
      },
    })

    if (!response.data.user)
      return res.status(404).json({ error: "User not found" })

    const user = response.data.user
    res.json({
      name: user.name,
      playcount: parseInt(user.playcount),
      country: user.country,
      image: user.image[3]["#text"] || user.image[2]["#text"],
      registered: new Date(parseInt(user.registered.unixtime) * 1000),
      url: user.url,
    })
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch Last.fm user info" })
  }
})

// Listening activity: daily counts (90d) + derived weekly trend, cached
app.get("/api/lastfm/activity", (req, res) => {
  musicCache.ensureFreshOrStale()
  const daily = musicCache.getDailyCounts()
  const weekly = musicCache.getWeeklyTrend()
  res.json({
    daily: daily.data,
    weekly: weekly.data,
    updatedAt: daily.updatedAt,
  })
})

// Genre/tag cloud aggregated from top artists' tags, cached
app.get("/api/lastfm/genres", (req, res) => {
  musicCache.ensureFreshOrStale()
  const genres = musicCache.getGenreCloud()
  res.json({ tags: genres.data, updatedAt: genres.updatedAt })
})

// Top albums for the given period, fetched live (single Last.fm call, same
// pattern as the existing /top route — not part of the heavy cache)
app.get("/api/lastfm/top-albums", async (req, res) => {
  const { period = "7day", limit = 10 } = req.query
  try {
    const albums = await fetchTopAlbumsRaw(period, limit)
    res.json(
      albums.map((album) => ({
        name: album.name,
        artist: album.artist?.name || album.artist?.["#text"] || album.artist,
        playcount: parseInt(album.playcount, 10) || 0,
        image: album.image?.[3]?.["#text"] || album.image?.[2]?.["#text"] || null,
        url: album.url,
      })),
    )
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch Last.fm top albums" })
  }
})

// SPOTIFY NOW PLAYING

const getSpotifyAccessToken = async () => {
  const { SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, SPOTIFY_REFRESH_TOKEN } =
    process.env
  const credentials = Buffer.from(
    `${SPOTIFY_CLIENT_ID}:${SPOTIFY_CLIENT_SECRET}`,
  ).toString("base64")

  const response = await axios.post(
    SPOTIFY_TOKEN_URL,
    new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: SPOTIFY_REFRESH_TOKEN,
    }),
    {
      headers: {
        Authorization: `Basic ${credentials}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
    },
  )
  return response.data.access_token
}

app.get("/api/spotify/now-playing", async (req, res) => {
  try {
    const accessToken = await getSpotifyAccessToken()

    const response = await axios.get(SPOTIFY_NOW_PLAYING_URL, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })

    if (response.data && response.data.item) {
      return res.json({
        song: response.data.item.name,
        artist: response.data.item.artists
          .map((artist) => artist.name)
          .join(", "),
        image: response.data.item.album.images[0]?.url || null,
      })
    }

    return res.json({ message: "No song playing" })
  } catch (error) {
    return res.status(500).json({ error: "Failed to fetch Spotify data" })
  }
})

const PORT = process.env.PORT || 3000

app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`)
})
