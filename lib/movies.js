export const TIERS = ['SS', 'S', 'A', 'B', 'C', 'D']

export const TIER_BLURB = {
  SS: 'peak cinema, untouchable',
  S: 'all-time, rewatch yearly',
  A: 'great, would recommend',
  B: 'good, once is enough',
  C: 'fine',
  D: 'why did I finish this',
}

export const VIEWS = ['tiers', 'all', 'watchlist']

// posters load straight from TMDB's image CDN (no key needed); `poster` is filled in by `npm run movies:posters`
export const posterUrl = (movie, size = 'w342') =>
  movie.poster ? `https://image.tmdb.org/t/p/${size}${movie.poster}` : null

export const tmdbUrl = (movie) =>
  movie.tmdbId ? `https://www.themoviedb.org/movie/${movie.tmdbId}` : null

// lower-case and strip diacritics; curly apostrophes (phone keyboards) are straightened too
const fold = (s) =>
  String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’]/g, "'")
    .toLowerCase()

const isWatched = (m) => m.status === 'watched'

export function filterMovies(
  movies,
  { view = 'tiers', query = '', genre = '' } = {},
) {
  const q = fold(query.trim())
  return movies.filter((m) => {
    if (view === 'watchlist' && isWatched(m)) return false
    if (view !== 'watchlist' && view !== 'all' && !isWatched(m)) return false
    if (genre && !m.genres?.includes(genre)) return false
    return !q || fold(m.title).includes(q)
  })
}

// the SS wall: peak cinema, by rank (unranked in file order)
export const heroPicks = (movies) =>
  movies
    .filter((m) => isWatched(m) && m.tier === 'SS' && m.poster)
    .sort(byRank)

// strongest written notes from the top (SS/S) and the bottom (D), alternating love / hate
export function hotTakes(movies, perSide = 2) {
  const pick = (tiers) =>
    movies
      .filter(
        (m) => isWatched(m) && m.note && m.poster && tiers.includes(m.tier),
      )
      .sort((a, b) => b.note.length - a.note.length)
      .slice(0, perSide)
  const love = pick(['SS', 'S'])
  const hate = pick(['D'])
  return love
    .flatMap((m, i) => (hate[i] ? [m, hate[i]] : [m]))
    .concat(hate.slice(love.length))
}

// per-genre average tier over watched movies, best first; `tier` is the average rounded to a letter
export function genreStats(movies, min = 10) {
  const acc = {}
  for (const m of movies) {
    if (!isWatched(m)) continue
    for (const g of m.genres ?? []) {
      acc[g] ??= { count: 0, sum: 0 }
      acc[g].count++
      acc[g].sum += TIERS.indexOf(m.tier)
    }
  }
  return Object.entries(acc)
    .filter(([, a]) => a.count >= min)
    .map(([genre, a]) => ({
      genre,
      count: a.count,
      avg: a.sum / a.count,
      tier: TIERS[Math.round(a.sum / a.count)],
    }))
    .sort((a, b) => a.avg - b.avg || b.count - a.count)
}

// `rank` 1, 2, 3... orders movies first-to-last inside their tier; unranked ones follow in file order
const byRank = (a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity)

export function groupTiers(movies) {
  return TIERS.map((tier) => {
    const list = movies.filter((m) => isWatched(m) && m.tier === tier)
    list.sort(byRank)
    return { tier, blurb: TIER_BLURB[tier], count: list.length, movies: list }
  }).filter((g) => g.movies.length)
}

// flat "All" view: ranked first (S to D), the watchlist last
export function sortAll(movies) {
  const rank = (m) => (isWatched(m) ? TIERS.indexOf(m.tier) : TIERS.length)
  return [...movies].sort((a, b) => rank(a) - rank(b))
}

// watchlist view: `queue` picks first (in order), the rest in lanes by main genre, oldest first.
// Lanes with fewer than `min` films fold into "More".
export function watchLanes(movies, min = 4) {
  const list = movies.filter((m) => !isWatched(m))
  const next = list.filter((m) => m.queue).sort((a, b) => a.queue - b.queue)
  const byGenre = {}
  for (const m of list.filter((m) => !m.queue)) (byGenre[m.genres?.[0] ?? 'More'] ??= []).push(m)
  const lanes = []
  const more = []
  for (const [name, ms] of Object.entries(byGenre)) {
    if (ms.length >= min) lanes.push({ name, movies: ms })
    else more.push(...ms)
  }
  if (more.length) lanes.push({ name: 'More', movies: more })
  for (const l of lanes) l.movies.sort((a, b) => a.year - b.year)
  return { next, lanes: lanes.sort((a, b) => (a.name === 'More') - (b.name === 'More') || b.movies.length - a.movies.length) }
}

// move a watchlist film to watched; `rank` inserts at that spot in the tier (others shift down), blank leaves it unranked.
// Returns a new array, throws on bad input. Used by the dev-only "Mark watched" form (see vite.config.js).
export function markWatched(movies, id, { tier, rank, rating, note } = {}) {
  const m = movies.find((x) => x.id === id)
  if (!m || m.status !== 'watchlist') throw new Error(`not on the watchlist: ${id}`)
  const num = (v) => (v === '' || v == null ? undefined : Number(v))
  const r = num(rank)
  const { queue, ...rest } = m
  const done = { ...rest, status: 'watched', tier, rating: num(rating), note: note?.trim() || undefined, rank: r }
  const out = movies.map((x) =>
    x === m ? done : r !== undefined && isWatched(x) && x.tier === tier && x.rank >= r ? { ...x, rank: x.rank + 1 } : x,
  )
  const errors = validateMovies(out)
  if (errors.length) throw new Error(errors.join('; '))
  return out
}

const countOf = (movies, status) =>
  movies.filter((m) => m.status === status).length

export const statLine = (movies) =>
  `${countOf(movies, 'watched')} watched, ${countOf(movies, 'watchlist')} to go`

export const countLabel = (n) => `${n} ${n === 1 ? 'movie' : 'movies'}`

export function tierShares(movies) {
  return TIERS.map((tier) => ({
    tier,
    count: movies.filter((m) => isWatched(m) && m.tier === tier).length,
  })).filter((t) => t.count)
}

export function validateMovies(movies) {
  const errors = []
  const seen = new Set()
  for (const m of movies) {
    if (seen.has(m.id)) errors.push(`duplicate id: ${m.id}`)
    seen.add(m.id)
    if (!m.title || !m.title.trim()) errors.push(`empty title on ${m.id}`)
    if (!['watched', 'watchlist'].includes(m.status))
      errors.push(`unknown status "${m.status}" on ${m.id}`)
    if (m.status === 'watched' && !TIERS.includes(m.tier))
      errors.push(`watched movie needs a tier (SS-D) on ${m.id}`)
    if (m.status === 'watchlist' && m.tier)
      errors.push(`watchlist movie must not have a tier on ${m.id}`)
    if (!Number.isInteger(m.year))
      errors.push(`year must be an integer on ${m.id}`)
    if (m.rank !== undefined && !(Number.isInteger(m.rank) && m.rank >= 0))
      errors.push(`rank must be a whole number, 0 or more, on ${m.id}`)
    if (m.queue !== undefined && !(Number.isInteger(m.queue) && m.queue >= 1 && m.status === 'watchlist'))
      errors.push(`queue must be a whole number, 1 or more, on a watchlist movie (${m.id})`)
    if (m.rank !== undefined && m.status !== 'watched')
      errors.push(`rank only applies to watched movies (${m.id})`)
    if (
      m.rating !== undefined &&
      !(typeof m.rating === 'number' && m.rating >= 0 && m.rating <= 10)
    )
      errors.push(`rating must be 0-10 on ${m.id}`)
    if (m.poster !== undefined && !/^\/[\w-]+\.(jpg|png)$/.test(m.poster))
      errors.push(`poster must look like "/abc123.jpg" on ${m.id}`)
    if (m.tmdbId !== undefined && !Number.isInteger(m.tmdbId))
      errors.push(`tmdbId must be an integer on ${m.id}`)
  }
  return errors
}
