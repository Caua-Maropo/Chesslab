export type EngineInfo = { depth?: number; score?: number; mate?: number; pv?: string[] }
export type EngineResult = { bestMove: string; info: EngineInfo }

export function createEngine() {
  const worker = new Worker('/engine/stockfish-19-lite-single.js')
  let readyResolve: (() => void) | undefined
  let searchResolve: ((result: EngineResult) => void) | undefined
  let latest: EngineInfo = {}

  worker.onmessage = (event: MessageEvent<string>) => {
    const line = String(event.data)
    if (line === 'uciok') {
      worker.postMessage('isready')
    } else if (line === 'readyok') {
      readyResolve?.()
      readyResolve = undefined
    } else if (line.startsWith('info ')) {
      const depth = line.match(/\bdepth (\d+)/)
      const cp = line.match(/\bscore cp (-?\d+)/)
      const mate = line.match(/\bscore mate (-?\d+)/)
      const pv = line.match(/\bpv (.+)$/)
      if (depth) latest.depth = Number(depth[1])
      if (cp) latest.score = Number(cp[1]) / 100
      if (mate) latest.mate = Number(mate[1])
      if (pv) latest.pv = pv[1].trim().split(/\s+/)
    } else if (line.startsWith('bestmove ')) {
      const bestMove = line.split(/\s+/)[1]
      searchResolve?.({ bestMove, info: { ...latest } })
      searchResolve = undefined
    }
  }

  const ready = new Promise<void>((resolve) => { readyResolve = resolve })
  worker.postMessage('uci')

  return {
    async analyse(fen: string, depth = 12): Promise<EngineResult> {
      await ready
      latest = {}
      const result = new Promise<EngineResult>((resolve) => { searchResolve = resolve })
      worker.postMessage(`position fen ${fen}`)
      worker.postMessage(`go depth ${depth}`)
      return result
    },
    stop() { worker.postMessage('stop') },
    terminate() { worker.terminate() }
  }
}