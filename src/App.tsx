import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import { Activity, ArrowLeft, ArrowRight, CloudDownload, FileUp, RotateCcw, Sparkles, Upload, WifiOff } from 'lucide-react'
import { createEngine, type EngineInfo } from './engine'
import { createGameReview, reviewMove, REVIEW_TAG_LABELS, type GameReview, type ReviewPosition } from './review'

function uciLineToSan(fen: string, line: string): string[] {
  const chess = new Chess(fen)
  const san: string[] = []
  for (const uci of line.trim().split(/\s+/).filter(Boolean)) {
    if (uci === '(none)' || uci === '0000') break
    try {
      const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
      if (!move) break
      san.push(move.san)
    } catch { break }
  }
  return san
}

type MoveRow = { san: string; uci: string; fen: string; color: 'w' | 'b' }
type SavedGame = { id: string; title: string; pgn: string; importedAt: number; review?: GameReview }
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const pieces: Record<string, string> = { K:'♔', Q:'♕', R:'♖', B:'♗', N:'♘', P:'♙', k:'♚', q:'♛', r:'♜', b:'♝', n:'♞', p:'♟' }
const files = 'abcdefgh'

function readGame(pgn: string): { moves: MoveRow[]; headers: Record<string,string>; error?: string } {
  try {
    const chess = new Chess()
    chess.loadPgn(pgn)
    const headers = chess.getHeaders()
    const history = chess.history({ verbose: true })
    const replay = new Chess()
    const moves: MoveRow[] = [{ san: 'Início', uci: '', fen: replay.fen(), color: 'w' }]
    for (const move of history) {
      replay.move(move)
      moves.push({ san: move.san, uci: move.from + move.to + (move.promotion || ''), fen: replay.fen(), color: move.color })
    }
    if (!history.length) return { moves, headers, error: 'O PGN foi lido, mas não contém lances.' }
    return { moves, headers }
  } catch {
    return { moves: [], headers: {}, error: 'Não consegui interpretar esse PGN. Confira se o arquivo contém uma partida válida.' }
  }
}

function App() {
  const [pgn, setPgn] = useState('')
  const [moves, setMoves] = useState<MoveRow[]>([])
  const [headers, setHeaders] = useState<Record<string,string>>({})
  const [current, setCurrent] = useState(0)
  const [error, setError] = useState('')
  const [engineStatus, setEngineStatus] = useState<'idle'|'loading'|'ready'|'error'>('idle')
  const [analysis, setAnalysis] = useState<EngineInfo | null>(null)
  const [bestMove, setBestMove] = useState('')
  const [bestMoveSan, setBestMoveSan] = useState('')
  const [busy, setBusy] = useState(false)
  const [analysisDepth, setAnalysisDepth] = useState(20)
  const [reviewDepth, setReviewDepth] = useState(10)
  const [fullReview, setFullReview] = useState<GameReview | null>(null)
  const [reviewBusy, setReviewBusy] = useState(false)
  const [reviewProgress, setReviewProgress] = useState({ done: 0, total: 0, depth: 0 })
  const [reviewError, setReviewError] = useState('')
  const reviewCancelled = useRef(false)
  const [username, setUsername] = useState('Cauayaya')
  const [lichessStatus, setLichessStatus] = useState('')
  const [saved, setSaved] = useState<SavedGame[]>(() => {
    try { return JSON.parse(localStorage.getItem('chesslab.games') || '[]') } catch { return [] }
  })
  const worker = useRef<ReturnType<typeof createEngine> | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const fen = moves[current]?.fen || START
  const position = useMemo(() => { const c = new Chess(); c.load(fen); return c }, [fen])
  const board = position.board()
  const gameTitle = [headers.White, headers.Black].filter(Boolean).join(' × ') || 'Partida importada'

  useEffect(() => { try { localStorage.setItem('chesslab.games', JSON.stringify(saved)) } catch { setError('O armazenamento local está cheio. Exporte ou remova algumas partidas para liberar espaço.') } }, [saved])
  useEffect(() => () => worker.current?.terminate(), [])

  function importPgn(text: string) {
    const result = readGame(text)
    if (result.error) { setError(result.error); return }
    setPgn(text); setMoves(result.moves); setHeaders(result.headers); setCurrent(0)
    setAnalysis(null); setBestMove(''); setBestMoveSan(''); setError('')
    const previous = saved.find(g => g.pgn === text)
    const game: SavedGame = { id: previous?.id || crypto.randomUUID(), title: [result.headers.White, result.headers.Black].filter(Boolean).join(' × ') || `Partida ${new Date().toLocaleDateString('pt-BR')}`, pgn: text, importedAt: Date.now(), review: previous?.review }
    setSaved(old => [game, ...old.filter(g => g.pgn !== text)])
    setFullReview(previous?.review || null)
    setReviewError('')
  }

  async function analysePosition() {
    if (!moves.length) { setError('Importe uma partida antes de analisar.'); return }
    setBusy(true); setAnalysis(null); setBestMove(''); setBestMoveSan('')
    try {
      setEngineStatus('loading')
      if (!worker.current) worker.current = createEngine()
      const result = await worker.current.analyse(fen, analysisDepth, info => setAnalysis(info))
      setEngineStatus('ready'); setAnalysis(result.info); setBestMove(result.bestMove)
      setBestMoveSan(uciLineToSan(fen, result.bestMove)[0] || result.bestMove)
    } catch {
      setEngineStatus('error'); setError('Não foi possível iniciar o Stockfish. Tente recarregar o aplicativo.')
    } finally { setBusy(false) }
  }

  async function analyseFullGame() {
    if (moves.length < 2) { setReviewError('Importe uma partida com lances antes de iniciar a revisão.'); return }
    reviewCancelled.current = false
    setReviewBusy(true); setReviewError(''); setFullReview(null)
    setReviewProgress({ done: 0, total: moves.length, depth: 0 })
    setEngineStatus('loading')
    try {
      if (!worker.current) worker.current = createEngine()
      const positions: ReviewPosition[] = []
      for (let index = 0; index < moves.length; index += 1) {
        if (reviewCancelled.current) return
        const result = await worker.current.analyse(moves[index].fen, reviewDepth, info => {
          setReviewProgress({ done: index, total: moves.length, depth: info.depth || 0 })
        })
        positions.push({ ...result.info, bestMove: result.bestMove })
        setReviewProgress({ done: index + 1, total: moves.length, depth: result.info.depth || reviewDepth })
      }
      if (reviewCancelled.current) return
      const reviewedMoves = moves.slice(1).map((move, index) => {
        const before = positions[index]
        const after = positions[index + 1]
        const bestMoveSan = uciLineToSan(moves[index].fen, before.bestMove)[0] || before.bestMove
        return reviewMove(move, before, after, bestMoveSan, index + 1)
      })
      const review = createGameReview(reviewedMoves, reviewDepth)
      setFullReview(review)
      setSaved(old => old.map(game => game.pgn === pgn ? { ...game, review } : game))
      setEngineStatus('ready')
    } catch (e) {
      if (!reviewCancelled.current) {
        setReviewError(e instanceof Error ? e.message : 'Não foi possível concluir a revisão completa.')
        setEngineStatus('error')
      }
    } finally {
      setReviewBusy(false)
    }
  }

  function stopFullReview() {
    reviewCancelled.current = true
    worker.current?.stop()
    setReviewError('Revisão interrompida pelo usuário.')
    setEngineStatus('ready')
  }

  async function importLichess() {
    const name = username.trim()
    if (!name) { setLichessStatus('Digite seu usuário do Lichess.'); return }
    setLichessStatus('Buscando partidas públicas…')
    try {
      const response = await fetch(`https://lichess.org/api/games/user/${encodeURIComponent(name)}?max=10`, { headers: { Accept: 'application/x-chess-pgn' } })
      if (!response.ok) throw new Error(response.status === 404 ? 'Usuário não encontrado.' : `Lichess respondeu com erro ${response.status}.`)
      const text = await response.text()
      const first = text.split(/\n\s*\n(?=\[)/)[0]
      if (!first?.trim()) throw new Error('Nenhuma partida pública encontrada.')
      setLichessStatus('Partida importada do histórico público.')
      importPgn(first)
    } catch (e) { setLichessStatus(e instanceof Error ? e.message : 'Falha ao conectar ao Lichess.') }
  }

  function loadSaved(game: SavedGame) { importPgn(game.pgn) }
  function onFile(file?: File) {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => importPgn(String(reader.result || ''))
    reader.readAsText(file)
  }
  const turn = position.turn() === 'w' ? 'Brancas' : 'Pretas'
  const evalText = analysis?.mate !== undefined ? `#${analysis.mate}` : analysis?.score !== undefined ? `${analysis.score > 0 ? '+' : ''}${analysis.score.toFixed(2)}` : '—'
  const principalVariation = analysis?.pv?.length ? uciLineToSan(fen, analysis.pv.join(' ')).join(' ') : ''
  const aggregateStats = useMemo(() => {
    const reviews = saved.map(game => game.review).filter((review): review is GameReview => Boolean(review))
    const allMoves = reviews.flatMap(review => review.moves)
    const averageFor = (color: 'w' | 'b') => {
      const selected = allMoves.filter(move => move.color === color)
      return selected.length ? Math.round(selected.reduce((sum, move) => sum + move.lossCp, 0) / selected.length) : 0
    }
    return {
      games: reviews.length,
      moveCount: allMoves.length,
      averageLoss: allMoves.length ? Math.round(allMoves.reduce((sum, move) => sum + move.lossCp, 0) / allMoves.length) : 0,
      blunders: allMoves.filter(move => move.tag === 'blunder').length,
      mistakes: allMoves.filter(move => move.tag === 'mistake').length,
      inaccuracies: allMoves.filter(move => move.tag === 'inaccuracy').length,
      whiteAverageLoss: averageFor('w'),
      blackAverageLoss: averageFor('b'),
    }
  }, [saved])

  return <main className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-mark">♞</div><div><strong>ChessLab</strong><small>SEU LABORATÓRIO DE XADREZ</small></div></div>
      <div className="top-actions"><span className="local-pill"><span/> Armazenamento local</span><button className="icon-btn" title="Reiniciar posição" onClick={() => setCurrent(0)}><RotateCcw size={17}/></button></div>
    </header>
    <section className="welcome">
      <div><p className="eyebrow">ANÁLISE DE PARTIDAS</p><h1>Entenda cada lance.<br/><em>Evolua a cada partida.</em></h1><p className="subhead">Importe uma partida e descubra o que aconteceu no tabuleiro.</p></div>
      <div className="welcome-icon">♟</div>
    </section>
    <section className="import-grid">
      <div className="panel import-panel">
        <div className="panel-heading"><div className="panel-icon"><FileUp size={18}/></div><div><h2>Importar PGN</h2><p>Arquivo ou texto da partida</p></div></div>
        <textarea value={pgn} onChange={e => setPgn(e.target.value)} placeholder={'Cole aqui o PGN da partida…\n\n[Event "Rated Blitz"]\n[White "Player"]\n[Black "Opponent"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *'} />
        <div className="button-row"><button className="primary-btn" onClick={() => importPgn(pgn)}><Upload size={16}/> Analisar PGN</button><button className="secondary-btn" onClick={() => fileRef.current?.click()}>Escolher arquivo</button><input ref={fileRef} hidden type="file" accept=".pgn,.txt" onChange={e => onFile(e.target.files?.[0])}/></div>
      </div>
      <div className="panel lichess-panel">
        <div className="panel-heading"><div className="panel-icon lichess-mark">♞</div><div><h2>Conectar Lichess</h2><p>Importação de partidas públicas</p></div></div>
        <p className="muted-copy">Comece pelo seu nome de usuário. A conexão OAuth para histórico privado entra na próxima etapa.</p>
        <label htmlFor="lichess-user">USUÁRIO DO LICHESS</label>
        <div className="input-row"><span>@</span><input id="lichess-user" value={username} onChange={e => setUsername(e.target.value)} placeholder="seu_usuario" onKeyDown={e => e.key === 'Enter' && importLichess()}/></div>
        <button className="secondary-btn full-btn" onClick={importLichess}><CloudDownload size={16}/> Buscar partidas recentes</button>
        {lichessStatus && <p className="status-line">{lichessStatus}</p>}
        <div className="privacy-note"><WifiOff size={14}/> Partidas importadas ficam salvas apenas neste dispositivo.</div>
      </div>
    </section>
    {error && <div className="error-banner">{error}<button onClick={() => setError('')}>×</button></div>}
    {aggregateStats.games > 0 && <section className="panel advanced-stats-panel"><div className="panel-heading"><div className="panel-icon"><Activity size={18}/></div><div><h2>Estatísticas avançadas</h2><p>Consolidado das partidas revisadas neste dispositivo</p></div></div><div className="advanced-stats-grid"><div><span>Partidas revisadas</span><strong>{aggregateStats.games}</strong></div><div><span>Lances avaliados</span><strong>{aggregateStats.moveCount}</strong></div><div><span>Perda média</span><strong>{aggregateStats.averageLoss} <small>cp</small></strong></div><div><span>Blunders</span><strong>{aggregateStats.blunders}</strong></div><div><span>Erros</span><strong>{aggregateStats.mistakes}</strong></div><div><span>Imprecisões</span><strong>{aggregateStats.inaccuracies}</strong></div></div><div className="color-stats"><span>Perda média das Brancas: <strong>{aggregateStats.whiteAverageLoss} cp</strong></span><span>Perda média das Pretas: <strong>{aggregateStats.blackAverageLoss} cp</strong></span></div><p className="stats-disclaimer">As métricas são estimativas do Stockfish na profundidade escolhida; não representam uma porcentagem oficial de precisão.</p></section>}
    <section className="workspace">
      <div className="board-panel panel">
        <div className="board-head"><div><p className="eyebrow">TABULEIRO</p><h2>{gameTitle}</h2></div><span className="turn-pill">{turn} jogam</span></div>
        <div className="board-wrap">
          <div className="eval-strip"><div className="eval-black" style={{height: analysis?.score !== undefined ? `${Math.max(5, Math.min(95, 50 - analysis.score * 12))}%` : '50%'}}/><div className="eval-white"/></div>
          <div className="chessboard" role="grid" aria-label="Tabuleiro de xadrez">
            {board.flat().map((piece, idx) => {
              const row = Math.floor(idx / 8), col = idx % 8
              const square = `${'abcdefgh'[col]}${8-row}`
              const isLight = (row + col) % 2 === 0
              return <div key={square} className={`square ${isLight ? 'light' : 'dark'}`} role="gridcell" aria-label={square}>
                {col === 0 && <span className="coord rank">{8-row}</span>}
                {row === 7 && <span className="coord file">{'abcdefgh'[col]}</span>}
                {piece && <span className={`piece ${piece.color === 'w' ? 'white-piece' : 'black-piece'}`}>{pieces[piece.color === 'w' ? piece.type.toUpperCase() : piece.type]}</span>}
              </div>
            })}
          </div>
        </div>
        <div className="board-controls"><button className="icon-btn" disabled={!moves.length || current === 0} onClick={() => {setCurrent(0);setAnalysis(null)}}><RotateCcw size={16}/></button><button className="icon-btn" disabled={!moves.length || current === 0} onClick={() => {setCurrent(v => Math.max(0,v-1));setAnalysis(null)}}><ArrowLeft size={17}/></button><span>{moves.length ? `${current} / ${moves.length-1}` : 'Aguardando partida'}</span><button className="icon-btn" disabled={!moves.length || current >= moves.length-1} onClick={() => {setCurrent(v => Math.min(moves.length-1,v+1));setAnalysis(null)}}><ArrowRight size={17}/></button><button className="icon-btn" disabled={!moves.length || current >= moves.length-1} onClick={() => {setCurrent(moves.length-1);setAnalysis(null)}}><ArrowRight size={16}/><ArrowRight size={16}/></button></div>
      </div>
      <aside className="side-column">
        <div className="panel analysis-panel">
          <div className="panel-heading"><div className="panel-icon"><Activity size={18}/></div><div><h2>Análise do motor</h2><p>Stockfish · execução local</p></div></div>
          <div className="eval-card"><span>AVALIAÇÃO · PERSPECTIVA DAS BRANCAS</span><strong>{evalText}</strong><small>{analysis?.depth ? `Profundidade ${analysis.depth}` : 'Aguardando análise'}</small></div>
          <div className="analysis-options"><label htmlFor="analysis-depth">PROFUNDIDADE</label><select id="analysis-depth" value={analysisDepth} disabled={busy} onChange={e => setAnalysisDepth(Number(e.target.value))}><option value={13}>Rápida · 13</option><option value={18}>Padrão · 18</option><option value={20}>Profunda · 20</option><option value={22}>Muito profunda · 22</option><option value={25}>Máxima · 25</option></select></div>
          <button className="primary-btn full-btn" disabled={!moves.length || busy || reviewBusy} onClick={analysePosition}>{busy ? <><span className="spinner"/> Analisando…</> : <><Sparkles size={16}/> Analisar posição atual</>}</button>
          {busy && <div className="analysis-progress"><div><span>Progresso da busca</span><strong>{analysis?.depth ? `Profundidade ${analysis.depth}` : 'Inicializando…'}</strong></div><div className="progress-track"><i style={{width:`${Math.min(100,((analysis?.depth || 0)/analysisDepth)*100)}%`}}/></div></div>}
          <div className="best-move"><span>MELHOR LANCE</span><strong>{bestMoveSan || (busy ? 'Calculando…' : '—')}</strong><small>{principalVariation || 'A linha principal aparecerá aqui em notação algébrica.'}</small><small className="uci-line">{bestMove ? `UCI: ${bestMove}` : ''}</small></div>
          <div className="engine-foot"><span className={`engine-dot ${engineStatus}`}/>{engineStatus === 'ready' ? 'Motor pronto' : engineStatus === 'loading' ? 'Inicializando motor…' : engineStatus === 'error' ? 'Falha no motor' : 'Motor ainda não iniciado'}</div>
        </div>
        <div className="panel moves-panel"><div className="panel-heading"><div><h2>Lista de lances</h2><p>{moves.length ? `${moves.length-1} lances importados` : 'Importe uma partida para começar'}</p></div></div>
          <div className="move-list">{moves.length ? moves.slice(1).reduce((acc, move, i, arr) => { if (i%2===0) acc.push(<div className="move-pair" key={i}><span className="move-number">{Math.floor(i/2)+1}.</span><button className={current===i+1?'active-move':''} onClick={()=>{setCurrent(i+1);setAnalysis(null)}}>{move.san}</button>{arr[i+1] && <button className={current===i+2?'active-move':''} onClick={()=>{setCurrent(i+2);setAnalysis(null)}}>{arr[i+1].san}</button>}</div>); return acc }, [] as React.ReactNode[]) : <div className="empty-state">Seus lances aparecerão aqui.</div>}</div>
        </div>
      </aside>
    </section>
    {moves.length > 1 && <section className="panel full-review-panel"><div className="panel-heading"><div className="panel-icon"><Activity size={18}/></div><div><h2>Revisão completa da partida</h2><p>Stockfish · avaliação lance a lance · armazenamento local</p></div></div><div className="review-toolbar"><label htmlFor="review-depth">PROFUNDIDADE DA REVISÃO</label><select id="review-depth" value={reviewDepth} disabled={reviewBusy} onChange={e => setReviewDepth(Number(e.target.value))}><option value={8}>Rápida · 8</option><option value={10}>Padrão · 10</option><option value={12}>Detalhada · 12</option><option value={14}>Profunda · 14</option></select>{reviewBusy ? <button className="secondary-btn" onClick={stopFullReview}>Interromper revisão</button> : <button className="primary-btn" onClick={analyseFullGame}>Revisar partida inteira</button>}</div>{reviewBusy && <div className="review-progress"><div><span>Avaliando posição {reviewProgress.done} de {reviewProgress.total}</span><strong>{reviewProgress.depth ? `Profundidade ${reviewProgress.depth}` : 'Iniciando Stockfish…'}</strong></div><div className="progress-track"><i style={{width:`${reviewProgress.total ? (reviewProgress.done / reviewProgress.total) * 100 : 0}%`}}/></div></div>}{reviewError && <p className="review-error">{reviewError}</p>}{fullReview && <><div className="review-summary-grid"><div><span>Perda média</span><strong>{fullReview.stats.averageLossCp} <small>cp</small></strong></div><div><span>Melhores lances</span><strong>{fullReview.stats.best}</strong></div><div><span>Imprecisões</span><strong>{fullReview.stats.inaccuracies}</strong></div><div><span>Erros</span><strong>{fullReview.stats.mistakes}</strong></div><div><span>Blunders</span><strong>{fullReview.stats.blunders}</strong></div></div><div className="review-move-list">{fullReview.moves.map(move => <article className="review-move" key={move.ply}><div className="review-move-head"><span>{move.moveNumber}{move.color === 'w' ? '.' : '…'} {move.color === 'w' ? 'Brancas' : 'Pretas'}</span><strong>{move.san}</strong><span className={`review-tag ${move.tag}`}>{REVIEW_TAG_LABELS[move.tag]}</span><b>{move.lossCp} cp</b></div><p>{move.explanation}</p></article>)}</div><p className="stats-disclaimer">Revisão concluída na profundidade {fullReview.depth}. As classificações são estimativas e podem variar conforme a profundidade e o tempo de cálculo.</p></>}</section>}
    <section className="panel history-panel"><div className="panel-heading"><div><h2>Seu histórico local</h2><p>{saved.length} partida(s) salvas neste dispositivo</p></div></div>
      {saved.length ? <div className="saved-list">{saved.map(game => <button key={game.id} className="saved-game" onClick={()=>loadSaved(game)}><span className="saved-icon">♟</span><span><strong>{game.title}</strong><small>{new Date(game.importedAt).toLocaleString('pt-BR')}{game.review ? ' · Revisada' : ''}</small></span><ArrowRight size={16}/></button>)}</div> : <div className="empty-state">Quando você importar sua primeira partida, ela aparecerá aqui.</div>}
    </section>
    <footer>CHESSLAB <span>·</span> FEITO PARA ESTUDAR, ENTENDER E EVOLUIR</footer>
  </main>
}
export default App
