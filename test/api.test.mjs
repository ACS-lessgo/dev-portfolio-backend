import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../server.js'

const server = createApp().listen(0)
const base = `http://127.0.0.1:${server.address().port}`
const get = async (path, headers) => {
  const r = await fetch(base + path, { headers })
  return { r, body: await r.json() }
}
test.after(() => server.close())

test('overview has the page-level numbers', async () => {
  const { r, body } = await get('/api/movies/overview')
  assert.equal(r.status, 200)
  assert.ok(body.watched > 0 && body.wall.length && body.shares.length && body.genres.length)
  assert.match(body.verdict, /watched/)
  assert.match(r.headers.get('cache-control'), /max-age/)
})

test('list: tiers grouped, search and bad view handled', async () => {
  const tiers = await get('/api/movies?view=tiers')
  assert.ok(tiers.body.tiers.length && tiers.body.count > 0)
  const hit = await get('/api/movies?view=all&q=dune')
  assert.ok(hit.body.movies.length > 0 && hit.body.movies.every((m) => /dune/i.test(m.title)))
  const bad = await get('/api/movies?view=nope')
  assert.equal(bad.body.view, 'tiers')
  const wl = await get('/api/movies?view=watchlist')
  assert.ok(wl.body.queue)
})

test('cors allows the site and not strangers', async () => {
  const ok = await get('/health', { Origin: 'https://dev-portfolio-omega-gray.vercel.app' })
  assert.equal(ok.r.headers.get('access-control-allow-origin'), 'https://dev-portfolio-omega-gray.vercel.app')
  const no = await get('/health', { Origin: 'https://evil.example' })
  assert.equal(no.r.headers.get('access-control-allow-origin'), null)
})
