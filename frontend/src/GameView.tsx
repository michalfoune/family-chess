import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import { Chessboard, defaultPieces } from 'react-chessboard'
import { forgetGame, inviteLink, personalLink, type Color, type SavedGame } from './api'
import {
  CheckIcon,
  ChevronFirstIcon,
  ChevronLastIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  FlagIcon,
  FlipIcon,
  HandshakeIcon,
  RematchIcon,
  ShareIcon,
  SmartphoneIcon,
  VolumeOffIcon,
  VolumeOnIcon,
} from './icons'
import {
  BOARD_THEMES,
  getBoardTheme,
  loadBoardTheme,
  loadSoundEnabled,
  saveBoardTheme,
  saveSoundEnabled,
  type BoardThemeId,
} from './theme'
import { useGame, type GameState, type PlayerInfo } from './useGame'

const REACTIONS = ['❤️', '👏', '😮', '😂', '🤔', '👋']
const PROMOTIONS = [
  { p: 'q', label: 'Queen' },
  { p: 'r', label: 'Rook' },
  { p: 'b', label: 'Bishop' },
  { p: 'n', label: 'Knight' },
] as const

const END_REASONS: Record<string, string> = {
  checkmate: 'by checkmate',
  resignation: 'by resignation',
  agreement: 'by mutual agreement',
  stalemate: 'by stalemate',
  insufficient_material: 'insufficient material',
  threefold_repetition: 'threefold repetition',
  fivefold_repetition: 'fivefold repetition',
  fifty_moves: '50-move rule',
  seventyfive_moves: '75-move rule',
}

const other = (c: Color): Color => (c === 'white' ? 'black' : 'white')

type Snapshot = {
  fen: string
  lastMove: [string, string] | null
  checkSquare: string | null
}

function buildHistory(moves: string[]): Snapshot[] {
  const c = new Chess()
  const list: Snapshot[] = [{ fen: c.fen(), lastMove: null, checkSquare: null }]
  for (const san of moves) {
    try {
      const m = c.move(san)
      list.push({
        fen: c.fen(),
        lastMove: [m.from, m.to],
        checkSquare: c.inCheck() ? findKingSquare(c, c.turn()) : null,
      })
    } catch {
      break
    }
  }
  return list
}

function findKingSquare(c: Chess, side: 'w' | 'b'): string | null {
  for (const row of c.board()) {
    for (const sq of row) {
      if (sq && sq.type === 'k' && sq.color === side) return sq.square
    }
  }
  return null
}

export default function GameView({ gameId, saved }: { gameId: string; saved: SavedGame }) {
  const { state, status, reaction, error, send } = useGame(gameId, saved.token)
  const [selected, setSelected] = useState<Square | null>(null)
  const [optimisticFen, setOptimisticFen] = useState<string | null>(null)
  const [promotion, setPromotion] = useState<{ from: Square; to: Square } | null>(null)
  const [confirmResign, setConfirmResign] = useState(false)
  const [viewIndex, setViewIndex] = useState<number | null>(null)
  const [flippedFor, setFlippedFor] = useState<Color | null>(null)
  const [boardThemeId, setBoardThemeId] = useState<BoardThemeId>(loadBoardTheme)
  const [soundOn, setSoundOn] = useState<boolean>(loadSoundEnabled)

  const boardTheme = useMemo(() => getBoardTheme(boardThemeId), [boardThemeId])

  // Every fresh server state is the source of truth.
  useEffect(() => {
    setOptimisticFen(null)
    setSelected(null)
    setPromotion(null)
    setConfirmResign(false)
    setViewIndex(null)
  }, [state])

  useMoveSound(state, soundOn)

  const history = useMemo(() => buildHistory(state?.moves ?? []), [state?.moves])
  const liveIndex = history.length - 1
  const isReviewing = viewIndex !== null && viewIndex < liveIndex
  const activeSnapshot = isReviewing ? history[viewIndex] : null

  const fen = isReviewing ? activeSnapshot!.fen : (optimisticFen ?? state?.fen)
  const chess = useMemo(() => new Chess(fen), [fen])
  const you = state?.you ?? null
  const bothJoined = !!state?.white.joined && !!state?.black.joined
  const myTurn = !!state && !state.result && bothJoined && state.turn === you && !optimisticFen && !isReviewing

  // Keyboard navigation for move history.
  useEffect(() => {
    if (!state || liveIndex === 0) return
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        setViewIndex((cur) => Math.max(0, (cur ?? liveIndex) - 1))
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        setViewIndex((cur) => {
          if (cur === null) return null
          return cur + 1 >= liveIndex ? null : cur + 1
        })
      } else if (e.key === 'Home') {
        e.preventDefault()
        setViewIndex(0)
      } else if (e.key === 'End') {
        e.preventDefault()
        setViewIndex(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [state, liveIndex])

  useEffect(() => {
    document.title = myTurn ? '● Your move — Family Chess' : 'Family Chess'
    return () => {
      document.title = 'Family Chess'
    }
  }, [myTurn])

  const selectBoardTheme = (id: BoardThemeId) => {
    setBoardThemeId(id)
    saveBoardTheme(id)
  }

  const toggleSound = () => {
    setSoundOn((prev) => {
      const next = !prev
      saveSoundEnabled(next)
      return next
    })
  }

  if (status === 'unauthorized') {
    return (
      <div className="card center">
        <h2>This game isn’t available</h2>
        <p className="muted">It may have expired, or this device’s access is no longer valid.</p>
        <button
          className="btn primary"
          onClick={() => {
            forgetGame(gameId)
            location.hash = '#/'
          }}
        >
          Back home
        </button>
      </div>
    )
  }
  if (!state || !you) {
    return (
      <div className="card center connecting-card">
        <div className="spinner" />
        <p className="muted">Connecting to your board…</p>
      </div>
    )
  }

  const isMine = (pieceType: string) => pieceType[0] === you[0]

  const commit = (from: Square, to: Square, promo?: string) => {
    const next = new Chess(chess.fen())
    next.move({ from, to, promotion: promo })
    if (send({ type: 'move', uci: from + to + (promo ?? '') })) setOptimisticFen(next.fen())
    setSelected(null)
    setPromotion(null)
  }

  const tryMove = (from: Square, to: Square): boolean => {
    if (!myTurn) return false
    const moves = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to)
    if (!moves.length) return false
    if (moves.some((m) => m.promotion)) {
      setPromotion({ from, to })
      return false
    }
    commit(from, to)
    return true
  }

  const onSquareClick = ({ square, piece }: { square: string; piece: { pieceType: string } | null }) => {
    if (!myTurn) return
    const sq = square as Square
    if (selected && selected !== sq && tryMove(selected, sq)) return
    setSelected(piece && isMine(piece.pieceType) && sq !== selected ? sq : null)
  }

  // ---- square highlights
  const squareStyles: Record<string, React.CSSProperties> = {}
  const displayedLastMove = isReviewing
    ? activeSnapshot!.lastMove
    : !optimisticFen && state.last_move
      ? ([state.last_move.slice(0, 2), state.last_move.slice(2, 4)] as [string, string])
      : null

  if (displayedLastMove) {
    for (const sq of displayedLastMove) {
      squareStyles[sq] = { backgroundColor: boardTheme.lastMove }
    }
  }

  const displayedCheck = isReviewing ? activeSnapshot!.checkSquare : !optimisticFen ? state.check : null
  if (displayedCheck) {
    squareStyles[displayedCheck] = {
      background: 'radial-gradient(circle, rgba(239, 68, 68, 0.92) 0%, rgba(220, 38, 38, 0.52) 48%, transparent 78%)',
    }
  }

  if (selected && !isReviewing) {
    squareStyles[selected] = { backgroundColor: boardTheme.selected }
    for (const m of chess.moves({ square: selected, verbose: true })) {
      squareStyles[m.to] = {
        ...squareStyles[m.to],
        backgroundImage: m.captured
          ? `radial-gradient(circle, transparent 60%, ${boardTheme.hintRing} 62%, ${boardTheme.hintRing} 76%, transparent 78%)`
          : `radial-gradient(circle, ${boardTheme.hintDot} 22%, transparent 24%)`,
      }
    }
  }

  const opp = other(you)
  const flipped = flippedFor === you
  const orientation: Color = flipped ? opp : you
  const topColor: Color = other(orientation)
  const bottomColor: Color = orientation
  const mat = material(fen ?? state.fen)
  const status_ = statusText(state, you, bothJoined, myTurn)

  return (
    <div className="game">
      <div className="board-col">
        <PlayerBar
          info={state[topColor]}
          color={topColor}
          active={!isReviewing && bothJoined && !state.result && state.turn === topColor}
          captured={mat[topColor]}
          you={topColor === you}
        />

        <div className={`board-wrap ${myTurn ? 'my-turn-ring' : ''}`}>
          <Chessboard
            options={{
              id: 'main',
              position: fen,
              boardOrientation: orientation,
              allowDragging: !isReviewing,
              canDragPiece: ({ piece }) => myTurn && isMine(piece.pieceType),
              onPieceDrop: ({ sourceSquare, targetSquare }) =>
                targetSquare ? tryMove(sourceSquare as Square, targetSquare as Square) : false,
              onSquareClick,
              squareStyles,
              dropSquareStyle: { boxShadow: boardTheme.dropHighlight },
              animationDurationInMs: 180,
              allowDrawingArrows: true,
              boardStyle: { borderRadius: 12, overflow: 'hidden' },
              lightSquareStyle: { backgroundColor: boardTheme.light },
              darkSquareStyle: { backgroundColor: boardTheme.dark },
              lightSquareNotationStyle: { color: boardTheme.lightCoord, fontWeight: 700, fontSize: 11 },
              darkSquareNotationStyle: { color: boardTheme.darkCoord, fontWeight: 700, fontSize: 11 },
            }}
          />

          {promotion && (
            <div className="overlay" onClick={() => setPromotion(null)}>
              <div className="promo" onClick={(e) => e.stopPropagation()}>
                <p>Promote pawn</p>
                <div className="promo-grid">
                  {PROMOTIONS.map((item) => {
                    const pieceKey = `${you[0]}${item.p.toUpperCase()}`
                    const Piece = defaultPieces[pieceKey]
                    return (
                      <button
                        key={item.p}
                        type="button"
                        title={item.label}
                        aria-label={`Promote to ${item.label}`}
                        onClick={() => commit(promotion.from, promotion.to, item.p)}
                      >
                        {Piece && <Piece svgStyle={{ width: 46, height: 46 }} />}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          )}

          {reaction && (
            <div key={reaction.id} className="reaction-pop">
              <span className="emoji">{reaction.emoji}</span>
              <span className="from">{reaction.from === you ? 'You' : state[reaction.from].name}</span>
            </div>
          )}
        </div>

        <PlayerBar
          info={state[bottomColor]}
          color={bottomColor}
          active={!isReviewing && bothJoined && !state.result && state.turn === bottomColor}
          captured={mat[bottomColor]}
          you={bottomColor === you}
        />

        <div className="board-toolbar">
          <div className="theme-swatches" role="group" aria-label="Board theme">
            {BOARD_THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`swatch-btn ${boardThemeId === t.id ? 'active' : ''}`}
                onClick={() => selectBoardTheme(t.id)}
                title={`${t.name} board`}
                aria-label={`${t.name} board theme`}
                aria-pressed={boardThemeId === t.id}
              >
                <span className="swatch-chip" style={{ background: `linear-gradient(135deg, ${t.light} 50%, ${t.dark} 50%)` }} />
              </button>
            ))}
          </div>

          <div className="toolbar-right">
            <button
              type="button"
              className={`tool-btn ${flipped ? 'active' : ''}`}
              onClick={() => setFlippedFor((cur) => (cur === you ? null : you))}
              title="Flip board"
            >
              <FlipIcon size={15} />
              <span>Flip</span>
            </button>
            <button
              type="button"
              className="tool-btn"
              onClick={toggleSound}
              title={soundOn ? 'Mute move sounds' : 'Unmute move sounds'}
              aria-label={soundOn ? 'Mute move sounds' : 'Unmute move sounds'}
            >
              {soundOn ? <VolumeOnIcon size={15} /> : <VolumeOffIcon size={15} />}
            </button>
          </div>
        </div>
      </div>

      <aside className="side">
        <div className={`card status ${myTurn ? 'my-turn' : ''} ${state.result ? 'over' : ''} ${state.check && !state.result ? 'in-check' : ''}`}>
          <div className="status-top">
            <span className={`status-indicator ${state.result ? 'done' : myTurn ? 'live' : ''}`} />
            <div className="status-main">{status_.title}</div>
          </div>
          {status_.sub && <div className="muted small status-sub">{status_.sub}</div>}
          {status !== 'open' && <div className="pill warn">Reconnecting…</div>}
          {error && <div className="pill err">{error}</div>}
        </div>

        {!bothJoined && saved.invite && <InviteCard link={inviteLink(gameId, saved.invite)} />}

        {state.draw_offer === opp && !state.result && (
          <div className="card offer">
            <div className="offer-head">
              <HandshakeIcon size={16} />
              <span>
                <b>{state[opp].name}</b> offers a draw
              </span>
            </div>
            <div className="row">
              <button className="btn primary" onClick={() => send({ type: 'draw', action: 'accept' })}>
                Accept
              </button>
              <button className="btn" onClick={() => send({ type: 'draw', action: 'decline' })}>
                Decline
              </button>
            </div>
          </div>
        )}

        <div className="card moves-card">
          <div className="moves-header">
            <span className="moves-title">Moves</span>
            {isReviewing ? (
              <button type="button" className="live-pill" onClick={() => setViewIndex(null)}>
                Viewing #{viewIndex} · Back to live
              </button>
            ) : (
              <span className="muted small">{state.moves.length === 0 ? 'Start' : `${Math.ceil(state.moves.length / 2)} ${state.moves.length <= 2 ? 'turn' : 'turns'}`}</span>
            )}
          </div>

          <MoveList
            moves={state.moves}
            activePly={viewIndex ?? liveIndex}
            onSelect={(ply) => setViewIndex(ply >= liveIndex ? null : ply)}
          />

          <div className="replay-bar" role="group" aria-label="Move navigation">
            <button
              type="button"
              className="replay-btn"
              disabled={liveIndex === 0 || (viewIndex ?? liveIndex) === 0}
              onClick={() => setViewIndex(0)}
              title="First position (Home)"
              aria-label="First position"
            >
              <ChevronFirstIcon size={15} />
            </button>
            <button
              type="button"
              className="replay-btn"
              disabled={liveIndex === 0 || (viewIndex ?? liveIndex) === 0}
              onClick={() => setViewIndex(Math.max(0, (viewIndex ?? liveIndex) - 1))}
              title="Previous move (Left arrow)"
              aria-label="Previous move"
            >
              <ChevronLeftIcon size={15} />
            </button>
            <button
              type="button"
              className="replay-btn"
              disabled={!isReviewing}
              onClick={() => setViewIndex((cur) => (cur === null || cur + 1 >= liveIndex ? null : cur + 1))}
              title="Next move (Right arrow)"
              aria-label="Next move"
            >
              <ChevronRightIcon size={15} />
            </button>
            <button
              type="button"
              className="replay-btn"
              disabled={!isReviewing}
              onClick={() => setViewIndex(null)}
              title="Latest move (End)"
              aria-label="Latest move"
            >
              <ChevronLastIcon size={15} />
            </button>
          </div>
        </div>

        <div className="card actions">
          {state.result ? (
            <button className="btn primary big" onClick={() => send({ type: 'new_game' })}>
              <RematchIcon size={16} />
              <span>Play again (swap colors)</span>
            </button>
          ) : (
            <div className="row">
              <button
                className="btn"
                disabled={!bothJoined || state.draw_offer !== null}
                onClick={() => send({ type: 'draw', action: 'offer' })}
              >
                <HandshakeIcon size={15} />
                <span>{state.draw_offer === you ? 'Offered…' : 'Draw'}</span>
              </button>
              {confirmResign ? (
                <button className="btn danger" onClick={() => send({ type: 'resign' })}>
                  Confirm resign
                </button>
              ) : (
                <button className="btn" disabled={!bothJoined} onClick={() => setConfirmResign(true)}>
                  <FlagIcon size={14} />
                  <span>Resign</span>
                </button>
              )}
            </div>
          )}

          <div className="reactions" aria-label="Quick reactions">
            {REACTIONS.map((r) => (
              <button key={r} type="button" onClick={() => send({ type: 'react', emoji: r })} title="Send reaction">
                {r}
              </button>
            ))}
          </div>
        </div>

        <DeviceLink link={personalLink(gameId, saved.token)} />
      </aside>
    </div>
  )
}

// ---------------------------------------------------------------- pieces ----

function PlayerBar(props: {
  info: PlayerInfo
  color: Color
  active: boolean
  captured: { pieces: string[]; plus: number }
  you?: boolean
}) {
  const { info, color, active, captured, you } = props
  const initials = info.joined ? getInitials(info.name) : '?'

  return (
    <div className={`player ${active ? 'active' : ''}`}>
      <div className={`avatar ${color}`}>
        <span>{initials}</span>
        {info.joined && !you && (
          <span className={`avatar-dot ${info.online ? 'on' : ''}`} title={info.online ? 'Online' : 'Offline'} />
        )}
      </div>

      <div className="player-meta">
        <div className="player-name-row">
          <span className="name">
            {info.joined ? info.name : <span className="muted">Waiting for opponent…</span>}
          </span>
          {you && <span className="you-tag">You</span>}
        </div>
        <div className="captured-row">
          <span className="captured-pieces">
            {captured.pieces.map((code, idx) => {
              const Piece = defaultPieces[code]
              return Piece ? (
                <span key={`${code}-${idx}`} className="cap-piece">
                  <Piece svgStyle={{ width: 16, height: 16 }} />
                </span>
              ) : null
            })}
          </span>
          {captured.plus > 0 && <span className="mat-plus">+{captured.plus}</span>}
        </div>
      </div>

      {active && <span className="turn-pill">{you ? 'Your turn' : 'Turn'}</span>}
    </div>
  )
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[1][0]).toUpperCase()
}

function MoveList({
  moves,
  activePly,
  onSelect,
}: {
  moves: string[]
  activePly: number
  onSelect: (ply: number) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: 'smooth' })
  }, [moves.length])

  const rows: [string, string | undefined][] = []
  for (let i = 0; i < moves.length; i += 2) rows.push([moves[i], moves[i + 1]])

  return (
    <div className="moves" ref={ref}>
      {rows.length === 0 && <p className="muted center-text small">No moves yet — White to play</p>}
      {rows.map(([w, b], i) => {
        const wPly = i * 2 + 1
        const bPly = i * 2 + 2
        return (
          <div className="move-row" key={i}>
            <span className="num">{i + 1}.</span>
            <button
              type="button"
              className={`move-btn ${activePly === wPly ? 'current' : ''}`}
              onClick={() => onSelect(wPly)}
            >
              {w}
            </button>
            {b ? (
              <button
                type="button"
                className={`move-btn ${activePly === bPly ? 'current' : ''}`}
                onClick={() => onSelect(bPly)}
              >
                {b}
              </button>
            ) : (
              <span />
            )}
          </div>
        )
      })}
    </div>
  )
}

function InviteCard({ link }: { link: string }) {
  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Play chess with me!', text: "Let's play chess", url: link })
        return
      } catch {
        /* user cancelled */
      }
    }
  }
  return (
    <div className="card invite">
      <div className="invite-title">Invite your opponent</div>
      <p className="muted small">Send this one-time link. It automatically expires as soon as they join.</p>
      <div className="copy-row">
        <input readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Invite link" />
        <CopyButton text={link} />
      </div>
      {'share' in navigator && (
        <button type="button" className="btn" onClick={share}>
          <ShareIcon size={15} />
          <span>Share link…</span>
        </button>
      )}
    </div>
  )
}

function DeviceLink({ link }: { link: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="device-link">
      <button type="button" className="linklike" onClick={() => setOpen(!open)}>
        <SmartphoneIcon size={14} />
        <span>Continue on another device</span>
      </button>
      {open && (
        <div className="card small device-drawer">
          <p className="muted small">
            This is <b>your private key</b> to this seat — anyone with it can move your pieces. Only open it on your own devices.
          </p>
          <CopyButton text={link} label="Copy my private link" />
        </div>
      )}
    </div>
  )
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className={`btn primary ${copied ? 'copied' : ''}`}
      onClick={async () => {
        await navigator.clipboard.writeText(text).catch(() => {})
        setCopied(true)
        setTimeout(() => setCopied(false), 1600)
      }}
    >
      {copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
      <span>{copied ? 'Copied' : label}</span>
    </button>
  )
}

// --------------------------------------------------------------- helpers ----

function statusText(s: GameState, you: Color, bothJoined: boolean, myTurn: boolean) {
  const opp = other(you)
  if (s.result) {
    const reason = END_REASONS[s.end_reason ?? ''] ?? ''
    if (s.result === '1/2-1/2') return { title: 'Draw', sub: reason }
    const winner: Color = s.result === '1-0' ? 'white' : 'black'
    return winner === you
      ? { title: 'You won!', sub: reason }
      : { title: `${s[opp].name} won`, sub: reason }
  }
  if (!bothJoined) return { title: 'Waiting for opponent', sub: 'Share the invite link below to begin.' }
  const check = s.check ? 'Check · ' : ''
  if (myTurn) {
    return {
      title: `${check}Your move`,
      sub: s[opp].online ? `${s[opp].name} is online` : `${s[opp].name} is away — they’ll see it later`,
    }
  }
  return {
    title: `${check}${s[opp].name}’s move`,
    sub: s[opp].online ? 'Thinking…' : 'Away right now — you can return anytime',
  }
}

const VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 }
const START: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 }

/** Pieces each side has captured (as react-chessboard piece codes), plus material advantage. */
function material(fen: string): Record<Color, { pieces: string[]; plus: number }> {
  const board = fen.split(' ')[0]
  const count = (ch: string) => board.split(ch).length - 1
  const whiteTook: string[] = []
  const blackTook: string[] = []
  let whiteScore = 0
  let blackScore = 0
  for (const t of ['q', 'r', 'b', 'n', 'p']) {
    const lostBlack = Math.max(0, START[t] - count(t))
    const lostWhite = Math.max(0, START[t] - count(t.toUpperCase()))
    for (let i = 0; i < lostBlack; i++) whiteTook.push(`b${t.toUpperCase()}`)
    for (let i = 0; i < lostWhite; i++) blackTook.push(`w${t.toUpperCase()}`)
    whiteScore += lostBlack * VALUES[t]
    blackScore += lostWhite * VALUES[t]
  }
  return {
    white: { pieces: whiteTook, plus: whiteScore - blackScore },
    black: { pieces: blackTook, plus: blackScore - whiteScore },
  }
}

/** Tactile wooden "tock" when a move lands. */
function useMoveSound(state: GameState | null, enabled: boolean) {
  const prev = useRef<number | null>(null)
  const ctx = useRef<AudioContext | null>(null)
  const n = state?.moves.length ?? null
  useEffect(() => {
    if (enabled && n !== null && prev.current !== null && n > prev.current) {
      try {
        ctx.current ??= new AudioContext()
        const ac = ctx.current
        const osc = ac.createOscillator()
        const gain = ac.createGain()
        osc.type = 'triangle'
        osc.frequency.setValueAtTime(state?.check ? 580 : 320, ac.currentTime)
        osc.frequency.exponentialRampToValueAtTime(115, ac.currentTime + 0.09)
        gain.gain.setValueAtTime(0.24, ac.currentTime)
        gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.11)
        osc.connect(gain).connect(ac.destination)
        osc.start()
        osc.stop(ac.currentTime + 0.12)
      } catch {
        /* audio not available */
      }
    }
    prev.current = n
  }, [n, state?.check, enabled])
}
