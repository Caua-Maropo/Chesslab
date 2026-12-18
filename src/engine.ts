export type EngineInfo = { depth?: number; score?: number; mate?: number; pv?: string[] }
export type EngineResult = { bestMove: string; info: EngineInfo }

export function createEngine() {
  const worker = new Worker('/engine/stockfish-19-lite-single.js')
  let readyResolve: (() => void) | undefined
  let readyReject: ((error: Error) => void) | undefined
  let searchResolve: ((result: EngineResult) => void) | undefined
  let searchReject: ((error: Error) => void) | undefined
  let progressCallback: ((info: EngineInfo) => void) | undefined
  let latest: EngineInfo = {}
  let readyDone = false
  let rootIsWhite = true
  let timeout: ReturnType<typeof setTimeout> | undefined

  worker.onmessage = (event: MessageEvent<string>) => {
    const line = String(event.data).trim()
    if (line === 'uciok') worker.postMessage('isready')
    else if (line === 'readyok') { readyDone = true; readyResolve?.(); readyResolve = undefined }
    else if (line.startsWith('info ')) {
      const depth = line.match(/\bdepth (\d+)/)
      const cp = line.match(/\bscore cp (-?\d+)/)
      const mate = line.match(/\bscore mate (-?\d+)/)
      const pv = line.match(/\bpv (.+)$/)
      if (depth) latest.depth = Number(depth[1])
      if (cp) { latest.score = (Number(cp[1]) / 100) * (rootIsWhite ? 1 : -1); delete latest.mate }
      if (mate) { latest.mate = Number(mate[1]) * (rootIsWhite ? 1 : -1); delete latest.score }
      if (pv) latest.pv = pv[1].trim().split(/\s+/)
      progressCallback?.({ ...latest })
    } else if (line.startsWith('bestmove ')) {
      if (timeout) clearTimeout(timeout)
      const bestMove = line.split(/\s+/)[1]
      searchResolve?.({ bestMove, info: { ...latest } })
      searchResolve = undefined; searchReject = undefined; progressCallback = undefined
    }
  }
  worker.onerror = () => {
    const error = new Error('Falha ao carregar o Stockfish.')
    readyReject?.(error); searchReject?.(error)
  }
  const ready = new Promise<void>((resolve, reject) => { readyResolve = resolve; readyReject = reject })
  worker.postMessage('uci')
  return {
    async analyse(fen: string, depth = 20, onProgress?: (info: EngineInfo) => void): Promise<EngineResult> {
      if (!readyDone) await ready
      if (timeout) clearTimeout(timeout)
      latest = {}; progressCallback = onProgress
      rootIsWhite = fen.split(' ')[1] !== 'b'
      const result = new Promise<EngineResult>((resolve, reject) => {
        searchResolve = resolve; searchReject = reject
        timeout = setTimeout(() => {
          worker.postMessage('stop')
          searchReject?.(new Error('A análise excedeu o tempo limite.'))
          searchResolve = undefined; searchReject = undefined; progressCallback = undefined
        }, 120000)
      })
      worker.postMessage('ucinewgame')
      worker.postMessage(`position fen ${fen}`)
      worker.postMessage(`go depth ${Math.max(1, Math.min(30, Math.floor(depth)))}`)
      return result
    },
    stop() {
      worker.postMessage('stop')
      if (timeout) clearTimeout(timeout)
      searchResolve = undefined; searchReject?.(new Error('Análise interrompida.')); searchReject = undefined; progressCallback = undefined
    },
    terminate() { if (timeout) clearTimeout(timeout); worker.terminate() }
  }
}