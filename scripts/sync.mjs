// Copies the movie list and its helper functions from the frontend repo, so there is one source of truth.
// Usage: npm run sync   (expects the frontend repo next to this one, or pass its path as the first argument)
import { copyFileSync, mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const front = resolve(process.argv[2] ?? resolve(here, '../../dev-portfolio'))
const pairs = [
  ['src/assets/movies.json', 'data/movies.json'],
  ['src/lib/movies.js', 'lib/movies.js'],
]
for (const [from, to] of pairs) {
  const dest = resolve(here, '..', to)
  mkdirSync(dirname(dest), { recursive: true })
  copyFileSync(resolve(front, from), dest)
  console.log(`${from} -> ${to}`)
}
