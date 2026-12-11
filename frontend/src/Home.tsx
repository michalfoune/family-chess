import { useState } from 'react'
import { defaultPieces } from 'react-chessboard'
import { createGame, forgetGame, loadGames, rememberName, saveGame, savedName, type Color } from './api'
import { ArrowRightIcon, ShieldCheckIcon, ShuffleIcon, TrashIcon } from './icons'

const MINI_SQUARES = [
  ['bR', null, 'bB', 'bQ'],
  ['bP', 'bP', null, 'bP'],
  [null, null, 'wN', null],
  ['wP', null, 'wP', 'wK'],
] as const

export default function Home({ notice }: { notice?: string }) {
  const [name, setName] = useState(savedName())
  const [color, setColor] = useState<Color | 'random'>('white')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [games, setGames] = useState(loadGames())

  const start = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await createGame(name.trim(), color)
      rememberName(name.trim())
      saveGame(res.game_id, { token: res.token, invite: res.invite, createdAt: Date.now() })
      location.hash = `#/g/${res.game_id}`
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const recent = Object.entries(games).sort((a, b) => b[1].createdAt - a[1].createdAt)

  return (
    <div className="home-layout">
      <div className="home-intro">
        <div className="eyebrow">
          <span className="eyebrow-dot" />
          No accounts · Instant private link
        </div>
        <h1>
          Modern chess for <span className="accent-text">two people</span>, anywhere.
        </h1>
        <p className="lead">
          Start a private board in seconds, share a one-time invite link, and play live—or take turns at your own pace across laptop and phone.
        </p>

        <div className="mini-board-card" aria-hidden="true">
          <div className="mini-board">
            {MINI_SQUARES.flatMap((row, r) =>
              row.map((piece, c) => {
                const isDark = (r + c) % 2 === 1
                const isLast = (r === 2 && c === 2) || (r === 3 && c === 1)
                const Piece = piece ? defaultPieces[piece] : null
                return (
                  <div
                    key={`${r}-${c}`}
                    className={`mini-sq ${isDark ? 'dark' : 'light'} ${isLast ? 'hl' : ''}`}
                  >
                    {Piece && <Piece svgStyle={{ width: '82%', height: '82%' }} />}
                  </div>
                )
              }),
            )}
          </div>
          <div className="mini-board-meta">
            <div className="mini-badge">
              <ShieldCheckIcon size={14} />
              Server-verified moves
            </div>
            <div className="mini-caption">One-time invite · Saved automatically</div>
          </div>
        </div>
      </div>

      <div className="home-col">
        <section className="card hero-card">
          <div className="card-head">
            <h2>Start a new game</h2>
            <p className="muted small">Choose your side to generate an invite link.</p>
          </div>
          {notice && <p className="notice">{notice}</p>}

          <form onSubmit={start} className="form">
            <label>
              <span>Your name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={20}
                placeholder="e.g. Dad"
                required
                autoFocus
              />
            </label>

            <div className="field">
              <span>Play as</span>
              <div className="color-picker" role="radiogroup" aria-label="Choose your color">
                <button
                  type="button"
                  role="radio"
                  aria-checked={color === 'white'}
                  className={`color-opt ${color === 'white' ? 'active' : ''}`}
                  onClick={() => setColor('white')}
                >
                  <span className="color-opt-icon">
                    {defaultPieces.wK({ svgStyle: { width: 28, height: 28 } })}
                  </span>
                  <span>White</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={color === 'random'}
                  className={`color-opt ${color === 'random' ? 'active' : ''}`}
                  onClick={() => setColor('random')}
                >
                  <span className="color-opt-icon random-icon">
                    <ShuffleIcon size={20} />
                  </span>
                  <span>Random</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={color === 'black'}
                  className={`color-opt ${color === 'black' ? 'active' : ''}`}
                  onClick={() => setColor('black')}
                >
                  <span className="color-opt-icon">
                    {defaultPieces.bK({ svgStyle: { width: 28, height: 28 } })}
                  </span>
                  <span>Black</span>
                </button>
              </div>
            </div>

            <button className="btn primary big" disabled={busy || !name.trim()}>
              <span>{busy ? 'Creating board…' : 'Create private game'}</span>
              {!busy && <ArrowRightIcon size={17} />}
            </button>
            {error && <p className="error">{error}</p>}
          </form>
        </section>

        {recent.length > 0 && (
          <section className="card recent-card">
            <div className="recent-head">
              <h2>Your games</h2>
              <span className="count-badge">{recent.length}</span>
            </div>
            <ul className="game-list">
              {recent.map(([id, g]) => (
                <li key={id}>
                  <a href={`#/g/${id}`} className="game-list-link">
                    <span className="game-list-icon">
                      {defaultPieces.wN({ svgStyle: { width: 20, height: 20 } })}
                    </span>
                    <span className="game-list-meta">
                      <span className="game-list-title">
                        Game <code>{id.slice(0, 6)}</code>
                      </span>
                      <span className="muted small">{formatRelativeDate(g.createdAt)}</span>
                    </span>
                    <ArrowRightIcon size={14} className="game-list-arrow" />
                  </a>
                  <button
                    type="button"
                    className="icon-btn subtle"
                    title="Remove from this device"
                    aria-label={`Remove game ${id.slice(0, 6)}`}
                    onClick={() => {
                      forgetGame(id)
                      setGames(loadGames())
                    }}
                  >
                    <TrashIcon size={14} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}

function formatRelativeDate(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (diffSec < 60) return 'Started just now'
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
