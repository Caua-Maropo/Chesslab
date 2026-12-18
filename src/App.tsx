import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import { Activity, ArrowLeft, ArrowRight, CloudDownload, FileUp, RotateCcw, Sparkles, Upload, WifiOff } from 'lucide-react'
import { createEngine, type EngineInfo } from './engine'

function uciLineToSan(fen: string, line: string): string[] {
  const chess = new Chess(fen)
  const san: string[] = []
  for (const uci of line.trim().split(/\\s+/).filter(Boolean)) {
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
type SavedGame = { id: string; title: string; pgn: string; importedAt: number }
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

  useEffect(() => { localStorage.setItem('chesslab.games', JSON.stringify(saved)) }, [saved])
  useEffect(() => () => worker.current?.terminate(), [])

  function importPgn(text: string) {
    const result = readGame(text)
    if (result.error) { setError(result.error); return }
    setPgn(text); setMoves(result.moves); setHeaders(result.headers); setCurrent(0)
    setAnalysis(null); setBestMove(''); setBestMoveSan(''); setError('')
    const game: SavedGame = { id: crypto.randomUUID(), title: [result.headers.White, result.headers.Black].filter(Boolean).join(' × ') || `Partida ${new Date().toLocaleDateString('pt-BR')}`, pgn: text, importedAt: Date.now() }
    setSaved(old => [game, ...old.filter(g => g.pgn !== text)].slice(0, 30))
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
  const principalVariation = analysis?.pv?.length ? uciLineToSan(fen, analysis.pv).join(' ') : ''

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
          <button className="primary-btn full-btn" disabled={!moves.length || busy} onClick={analysePosition}>{busy ? <><span className="spinner"/> Analisando…</> : <><Sparkles size={16}/> Analisar posição atual</>}</button>
          {busy && <div className="analysis-progress"><div><span>Progresso da busca</span><strong>{analysis?.depth ? `Profundidade ${analysis.depth}` : 'Inicializando…'}</strong></div><div className="progress-track"><i style={{width:`${Math.min(100,((analysis?.depth || 0)/analysisDepth)*100)}%`}}/></div></div>}
          <div className="best-move"><span>MELHOR LANCE</span><strong>{bestMoveSan || (busy ? 'Calculando…' : '—')}</strong><small>{principalVariation || 'A linha principal aparecerá aqui em notação algébrica.'}</small><small className="uci-line">{bestMove ? `UCI: ${bestMove}` : ''}</small></div>
          <div className="engine-foot"><span className={`engine-dot ${engineStatus}`}/>{engineStatus === 'ready' ? 'Motor pronto' : engineStatus === 'loading' ? 'Inicializando motor…' : engineStatus === 'error' ? 'Falha no motor' : 'Motor ainda não iniciado'}</div>
        </div>
        <div className="panel moves-panel"><div className="panel-heading"><div><h2>Lista de lances</h2><p>{moves.length ? `${moves.length-1} lances importados` : 'Importe uma partida para começar'}</p></div></div>
          <div className="move-list">{moves.length ? moves.slice(1).reduce((acc, move, i, arr) => { if (i%2===0) acc.push(<div className="move-pair" key={i}><span className="move-number">{Math.floor(i/2)+1}.</span><button className={current===i+1?'active-move':''} onClick={()=>{setCurrent(i+1);setAnalysis(null)}}>{move.san}</button>{arr[i+1] && <button className={current===i+2?'active-move':''} onClick={()=>{setCurrent(i+2);setAnalysis(null)}}>{arr[i+1].san}</button>}</div>); return acc }, [] as React.ReactNode[]) : <div className="empty-state">Seus lances aparecerão aqui.</div>}</div>
        </div>
      </aside>
    </section>
    <section className="panel history-panel"><div className="panel-heading"><div><h2>Seu histórico local</h2><p>{saved.length} partida(s) salvas neste dispositivo</p></div></div>
      {saved.length ? <div className="saved-list">{saved.map(game => <button key={game.id} className="saved-game" onClick={()=>loadSaved(game)}><span className="saved-icon">♟</span><span><strong>{game.title}</strong><small>{new Date(game.importedAt).toLocaleString('pt-BR')}</small></span><ArrowRight size={16}/></button>)}</div> : <div className="empty-state">Quando você importar sua primeira partida, ela aparecerá aqui.</div>}
    </section>
    <footer>CHESSLAB <span>·</span> FEITO PARA ESTUDAR, ENTENDER E EVOLUIR</footer>
  </main>
}
export default App
