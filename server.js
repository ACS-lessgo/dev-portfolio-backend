import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import express from 'express'
import cors from 'cors'
import compression from 'compression'
import { VIEWS, filterMovies, groupTiers, sortAll, watchLanes, tierShares, heroPicks, hotTakes, genreStats } from './lib/movies.js'

const movies = JSON.parse(readFileSync(new URL('./data/movies.json', import.meta.url), 'utf8'))

// The list only changes on deploy, so everything the page derives from it is computed once at boot.
const watched = movies.filter((m) => m.status === 'watched').length
const wall = heroPicks(movies)
const overview = {
  watched,
  total: movies.length,
  wall,
  takes: hotTakes(movies),
  genres: genreStats(movies),
  shares: tierShares(movies).map((t) => ({ ...t, pct: Math.round((t.count / watched) * 100) })),
  verdict: `${watched} watched, ${wall.length} peak, ${movies.filter((m) => m.tier === 'D').length} regrets, ${movies.length - watched} to go.`,
}

const origins = (process.env.ALLOWED_ORIGINS ?? 'https://dev-portfolio-omega-gray.vercel.app,http://localhost:5173,http://127.0.0.1:5173').split(',')
const cache = 'public, max-age=300, stale-while-revalidate=86400'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.use(cors({ origin: origins, methods: ['GET'] }))
  app.use(compression())

  app.get('/health', (_req, res) => res.json({ ok: true, movies: movies.length }))

  app.get('/api/movies/overview', (_req, res) => res.set('Cache-Control', cache).json(overview))

  app.get('/api/movies', (req, res) => {
    const view = VIEWS.includes(req.query.view) ? req.query.view : 'tiers'
    const query = String(req.query.q ?? '').slice(0, 100)
    const genre = String(req.query.genre ?? '').slice(0, 40)
    const found = filterMovies(movies, { view, query, genre })
    const body = { view, count: found.length }
    if (view === 'tiers') body.tiers = groupTiers(found)
    else if (view === 'all') body.movies = sortAll(found)
    else body.queue = watchLanes(query || genre ? found.map(({ queue: _q, ...m }) => m) : found)
    res.set('Cache-Control', cache).json(body)
  })

  return app
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = process.env.PORT || 3000
  createApp().listen(port, () => console.log(`Movies API on :${port}`))
}
