import { createRequire } from 'node:module'
import { mkdirSync, readdirSync, copyFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const require = createRequire(import.meta.url)
const pkg = require.resolve('stockfish/package.json')
const base = join(pkg, '..')
const target = resolve('public/engine')
mkdirSync(target, { recursive: true })

function find(dir, name) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      const hit = find(path, name)
      if (hit) return hit
    } else if (entry.name === name) return path
  }
  return null
}
for (const name of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
  const source = find(base, name)
  if (!source) throw new Error(`Não encontrei ${name} dentro do pacote stockfish instalado.`)
  copyFileSync(source, join(target, name))
}
console.log('Stockfish lite single copiado para public/engine.')