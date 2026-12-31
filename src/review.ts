export type ReviewPosition = {
  bestMove: string
  score?: number
  mate?: number
  depth?: number
}

export type ReviewTag = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder'

export type ReviewedMove = {
  ply: number
  moveNumber: number
  color: 'w' | 'b'
  san: string
  uci: string
  bestMove: string
  bestMoveSan: string
  lossCp: number
  tag: ReviewTag
  explanation: string
}

export type GameReview = {
  createdAt: number
  depth: number
  moves: ReviewedMove[]
  stats: {
    averageLossCp: number
    best: number
    good: number
    inaccuracies: number
    mistakes: number
    blunders: number
    whiteAverageLossCp: number
    blackAverageLossCp: number
  }
}

function scoreInCentipawns(position: ReviewPosition): number {
  if (typeof position.score === 'number') return Math.round(position.score * 100)
  if (typeof position.mate === 'number') {
    const distance = Math.min(100, Math.abs(position.mate))
    return Math.sign(position.mate || 1) * (10000 - distance * 10)
  }
  return 0
}

function tagFor(lossCp: number, isBestMove: boolean): ReviewTag {
  if (isBestMove) return 'best'
  if (lossCp <= 20) return 'good'
  if (lossCp <= 50) return 'inaccuracy'
  if (lossCp <= 100) return 'mistake'
  return 'blunder'
}

function explanationFor(tag: ReviewTag, lossCp: number, bestMoveSan: string): string {
  const alternative = bestMoveSan
    ? ` O motor indicou ${bestMoveSan} como alternativa principal.`
    : ' Confira a linha principal no motor.'
  if (tag === 'best') return 'Você encontrou o primeiro lance indicado pelo motor nesta profundidade.'
  if (tag === 'good') return `A posição mudou pouco (perda estimada de ${lossCp} centipawns).${alternative}`
  if (tag === 'inaccuracy') return `Imprecisão: a avaliação piorou cerca de ${lossCp} centipawns.${alternative}`
  if (tag === 'mistake') return `Erro: o lance custou aproximadamente ${lossCp} centipawns em relação à avaliação anterior.${alternative}`
  return `Blunder: a avaliação caiu aproximadamente ${lossCp} centipawns.${alternative}`
}

export function reviewMove(
  move: { san: string; uci: string; color: 'w' | 'b' },
  before: ReviewPosition,
  after: ReviewPosition,
  bestMoveSan: string,
  ply: number,
): ReviewedMove {
  const side = move.color === 'w' ? 1 : -1
  const beforeForMover = scoreInCentipawns(before) * side
  const afterForMover = scoreInCentipawns(after) * side
  const lossCp = Math.max(0, beforeForMover - afterForMover)
  const isBestMove = Boolean(before.bestMove) && move.uci === before.bestMove
  const tag = tagFor(lossCp, isBestMove)

  return {
    ply,
    moveNumber: Math.ceil(ply / 2),
    color: move.color,
    san: move.san,
    uci: move.uci,
    bestMove: before.bestMove,
    bestMoveSan,
    lossCp,
    tag,
    explanation: explanationFor(tag, lossCp, bestMoveSan),
  }
}

export function createGameReview(moves: ReviewedMove[], depth: number): GameReview {
  const average = (items: ReviewedMove[]) => items.length
    ? Math.round(items.reduce((sum, move) => sum + move.lossCp, 0) / items.length)
    : 0
  const count = (tag: ReviewTag) => moves.filter(move => move.tag === tag).length

  return {
    createdAt: Date.now(),
    depth,
    moves,
    stats: {
      averageLossCp: average(moves),
      best: count('best'),
      good: count('good'),
      inaccuracies: count('inaccuracy'),
      mistakes: count('mistake'),
      blunders: count('blunder'),
      whiteAverageLossCp: average(moves.filter(move => move.color === 'w')),
      blackAverageLossCp: average(moves.filter(move => move.color === 'b')),
    },
  }
}

export const REVIEW_TAG_LABELS: Record<ReviewTag, string> = {
  best: 'Melhor lance',
  good: 'Bom',
  inaccuracy: 'Imprecisão',
  mistake: 'Erro',
  blunder: 'Blunder',
}
