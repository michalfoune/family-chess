import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import { Chessboard } from 'react-chessboard'
import { forgetGame, inviteLink, personalLink, type Color, type SavedGame } from './api'
import { useGame, type GameState, type PlayerInfo } from './useGame'

const REACTIONS = ['❤️', '👏', '😮', '😂', '🤔', '👋']
const PROMOTIONS = [
  { p: 'q', w: '♕', b: '♛' },
  { p: 'r', w: '♖', b: '♜' },
  { p: 'b', w: '♗', b: '♝' },
  { p: 'n', w: '♘', b: '♞' },
]
const END_REASONS: Record<string, string> = {
  checkmate: 'by checkmate',
  resignation: 'by resignation',
  agreement: 'by agreement',
  stalemate: 'by stalemate',
  insufficient_material: 'insufficient material',
  threefold_repetition: 'threefold repetition',
  fivefold_repetition: 'fivefold repetition',
  fifty_moves: '50-move rule',
  seventyfive_moves: '75-move rule',
}

const other = (c: Color): Color => (c === 'white' ? 'black' : 'white')

export default function GameView({ gameId, saved }: { gameId: string; saved: SavedGame }) {
  const { state, status, reaction, error, send } = useGame(gameId, saved.token)
  const [selected, setSelected] = useState<Square | null>(null)
  const [optimisticFen, setOptimisticFen] = useState<string | null>(null)
  const [promotion, setPromotion] = useState<{ from: Square; to: Square } | null>(null)
  const [confirmResign, setConfirmResign] = useState(false)

  // Every fresh server state is the source of truth.
  useEffect(() => {
    setOptimisticFen(null)
    setSelected(null)
    setPromotion(null)
    setConfirmResign(false)
  }, [state])

  useMoveSound(state)

  const fen = optimisticFen ?? state?.fen
  const chess = useMemo(() => new Chess(fen), [fen])
  const you = state?.you ?? null
  const bothJoined = !!state?.white.joined && !!state?.black.joined
  const myTurn = !!state && !state.result && bothJoined && state.turn === you && !optimisticFen

  useEffect(() => {
    document.title = myTurn ? '● Your move — Family Chess' : 'Family Chess'
    return () => {
      document.title = 'Family Chess'
    }
  }, [myTurn])

  if (status === 'unauthorized') {
    return (
      <div className="card center">
        <h2>This game isn't available</h2>
        <p className="muted">It may have expired, or this device's access is no longer valid.</p>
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
    return <div className="card center muted">Connecting to your game…</div>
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
  if (state.last_move && !optimisticFen) {
    for (const sq of [state.last_move.slice(0, 2), state.last_move.slice(2, 4)]) {
      squareStyles[sq] = { background: 'rgba(250, 204, 21, 0.38)' }
    }
  }
  if (state.check && !optimisticFen) {
    squareStyles[state.check] = {
      background: 'radial-gradient(circle, rgba(239,68,68,.95) 0%, rgba(239,68,68,.5) 45%, transparent 75%)',
    }
  }
  if (selected) {
    squareStyles[selected] = { background: 'rgba(99, 102, 241, 0.55)' }
    for (const m of chess.moves({ square: selected, verbose: true })) {
      squareStyles[m.to] = {
        ...squareStyles[m.to],
        backgroundImage: m.captured
          ? 'radial-gradient(circle, transparent 58%, rgba(30,27,75,.45) 60%)'
          : 'radial-gradient(circle, rgba(30,27,75,.4) 22%, transparent 24%)',
      }
    }
  }

  const opp = other(you)
  const mat = material(fen ?? state.fen)
  const status_ = statusText(state, you, bothJoined, myTurn)

  return (
    <div className="game">
      <div className="board-col">
        <PlayerBar info={state[opp]} color={opp} active={bothJoined && !state.result && state.turn === opp} captured={mat[opp]} />

        <div className="board-wrap">
          <Chessboard
            options={{
              id: 'main',
              position: fen,
              boardOrientation: you,
              allowDragging: true,
              canDragPiece: ({ piece }) => myTurn && isMine(piece.pieceType),
              onPieceDrop: ({ sourceSquare, targetSquare }) =>
                targetSquare ? tryMove(sourceSquare as Square, targetSquare as Square) : false,
              onSquareClick,
              squareStyles,
              animationDurationInMs: 200,
              allowDrawingArrows: true,
              boardStyle: { borderRadius: 14, overflow: 'hidden' },
              lightSquareStyle: { backgroundColor: '#eef0f8' },
              darkSquareStyle: { backgroundColor: '#8e9bc6' },
              darkSquareNotationStyle: { color: '#eef0f8' },
              lightSquareNotationStyle: { color: '#6e7bab' },
            }}
          />

          {promotion && (
            <div className="overlay" onClick={() => setPromotion(null)}>
              <div className="promo" onClick={(e) => e.stopPropagation()}>
                <p>Promote to</p>
                <div>
                  {PROMOTIONS.map((p) => (
                    <button key={p.p} onClick={() => commit(promotion.from, promotion.to, p.p)}>
                      {you === 'white' ? p.w : p.b}
                    </button>
                  ))}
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

        <PlayerBar info={state[you]} color={you} active={myTurn} captured={mat[you]} you />
      </div>

      <aside className="side">
        <div className={`card status ${myTurn ? 'my-turn' : ''} ${state.result ? 'over' : ''}`}>
          <div className="status-main">{status_.title}</div>
          {status_.sub && <div className="muted">{status_.sub}</div>}
          {status !== 'open' && <div className="pill warn">Reconnecting…</div>}
          {error && <div className="pill err">{error}</div>}
        </div>

        {!bothJoined && saved.invite && <InviteCard link={inviteLink(gameId, saved.invite)} />}

        {state.draw_offer === opp && !state.result && (
          <div className="card offer">
            <div>
              🤝 <b>{state[opp].name}</b> offers a draw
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

        <div className="card">
          <MoveList moves={state.moves} />
        </div>

        <div className="card actions">
          {state.result ? (
            <button className="btn primary big" onClick={() => send({ type: 'new_game' })}>
              Play again (swap colors)
            </button>
          ) : (
            <div className="row">
              <button
                className="btn"
                disabled={!bothJoined || state.draw_offer !== null}
                onClick={() => send({ type: 'draw', action: 'offer' })}
              >
                {state.draw_offer === you ? 'Draw offered…' : '½ Offer draw'}
              </button>
              {confirmResign ? (
                <button className="btn danger" onClick={() => send({ type: 'resign' })}>
                  Really resign?
                </button>
              ) : (
                <button className="btn" disabled={!bothJoined} onClick={() => setConfirmResign(true)}>
                  🏳 Resign
                </button>
              )}
            </div>
          )}

          <div className="reactions">
            {REACTIONS.map((r) => (
              <button key={r} onClick={() => send({ type: 'react', emoji: r })} title="Send reaction">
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

function PlayerBar(props: { info: PlayerInfo; color: Color; active: boolean; captured: { pieces: string; plus: number }; you?: boolean }) {
  const { info, color, active, captured, you } = props
  return (
    <div className={`player ${active ? 'active' : ''}`}>
      <span className={`swatch ${color}`} />
      <span className="name">
        {info.joined ? info.name : <span className="muted">Waiting for opponent…</span>}
        {you && <span className="muted"> (you)</span>}
      </span>
      {info.joined && !you && <span className={`dot ${info.online ? 'on' : ''}`} title={info.online ? 'Online' : 'Offline'} />}
      <span className="captured">
        {captured.pieces}
        {captured.plus > 0 && <b> +{captured.plus}</b>}
      </span>
    </div>
  )
}

function MoveList({ moves }: { moves: string[] }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: 'smooth' })
  }, [moves.length])
  const rows = []
  for (let i = 0; i < moves.length; i += 2) rows.push([moves[i], moves[i + 1]])
  return (
    <div className="moves" ref={ref}>
      {rows.length === 0 && <p className="muted center-text">No moves yet</p>}
      {rows.map(([w, b], i) => (
        <div className="move-row" key={i}>
          <span className="num">{i + 1}.</span>
          <span className={i * 2 === moves.length - 1 ? 'last' : ''}>{w}</span>
          <span className={i * 2 + 1 === moves.length - 1 ? 'last' : ''}>{b ?? ''}</span>
        </div>
      ))}
    </div>
  )
}

function InviteCard({ link }: { link: string }) {
  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Play chess with me!', text: "Let's play chess ♟️", url: link })
        return
      } catch {
        /* user cancelled */
      }
    }
  }
  return (
    <div className="card invite">
      <div className="invite-title">💌 Invite your opponent</div>
      <p className="muted small">Send this one-time link. It stops working once they've joined.</p>
      <div className="copy-row">
        <input readOnly value={link} onFocus={(e) => e.target.select()} />
        <CopyButton text={link} />
      </div>
      {'share' in navigator && (
        <button className="btn" onClick={share}>
          Share…
        </button>
      )}
    </div>
  )
}

function DeviceLink({ link }: { link: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="device-link">
      <button className="linklike" onClick={() => setOpen(!open)}>
        📱 Continue on another device
      </button>
      {open && (
        <div className="card small">
          <p className="muted small">
            This is <b>your private key</b> to this game — anyone with it can move your pieces. Only open it on your own devices.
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
      className="btn primary"
      onClick={async () => {
        await navigator.clipboard.writeText(text).catch(() => {})
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      }}
    >
      {copied ? '✓ Copied' : label}
    </button>
  )
}

// --------------------------------------------------------------- helpers ----

function statusText(s: GameState, you: Color, bothJoined: boolean, myTurn: boolean) {
  const opp = other(you)
  if (s.result) {
    const reason = END_REASONS[s.end_reason ?? ''] ?? ''
    if (s.result === '1/2-1/2') return { title: '🤝 Draw', sub: reason }
    const winner: Color = s.result === '1-0' ? 'white' : 'black'
    return winner === you
      ? { title: '🎉 You won!', sub: reason }
      : { title: `${s[opp].name} won`, sub: reason }
  }
  if (!bothJoined) return { title: 'Waiting for your opponent', sub: 'Send them the invite link below.' }
  const check = s.check ? 'Check! ' : ''
  if (myTurn) return { title: `${check}Your move`, sub: s[opp].online ? `${s[opp].name} is watching` : `${s[opp].name} is away — they'll see your move later` }
  return { title: `${check}${s[opp].name}'s move`, sub: s[opp].online ? 'Thinking…' : 'Away right now — you can close this page and come back later' }
}

const VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 }
const START: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 }
const GLYPH: Record<string, string> = { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛' }

/** Pieces each side has captured, plus material advantage. */
function material(fen: string): Record<Color, { pieces: string; plus: number }> {
  const board = fen.split(' ')[0]
  const count = (ch: string) => board.split(ch).length - 1
  let whiteTook = '', blackTook = '', whiteScore = 0, blackScore = 0
  for (const t of ['q', 'r', 'b', 'n', 'p']) {
    const lostBlack = Math.max(0, START[t] - count(t))
    const lostWhite = Math.max(0, START[t] - count(t.toUpperCase()))
    whiteTook += GLYPH[t].repeat(lostBlack)
    blackTook += GLYPH[t].repeat(lostWhite)
    whiteScore += lostBlack * VALUES[t]
    blackScore += lostWhite * VALUES[t]
  }
  return {
    white: { pieces: whiteTook, plus: whiteScore - blackScore },
    black: { pieces: blackTook, plus: blackScore - whiteScore },
  }
}

/** Soft "tock" when a move lands. */
function useMoveSound(state: GameState | null) {
  const prev = useRef<number | null>(null)
  const ctx = useRef<AudioContext | null>(null)
  const n = state?.moves.length ?? null
  useEffect(() => {
    if (n !== null && prev.current !== null && n > prev.current) {
      try {
        ctx.current ??= new AudioContext()
        const ac = ctx.current
        const osc = ac.createOscillator()
        const gain = ac.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(state?.check ? 660 : 420, ac.currentTime)
        osc.frequency.exponentialRampToValueAtTime(180, ac.currentTime + 0.12)
        gain.gain.setValueAtTime(0.25, ac.currentTime)
        gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.15)
        osc.connect(gain).connect(ac.destination)
        osc.start()
        osc.stop(ac.currentTime + 0.16)
      } catch {
        /* audio not available */
      }
    }
    prev.current = n
  }, [n, state?.check])
}
