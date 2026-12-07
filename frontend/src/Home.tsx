import { useState } from 'react'
import { createGame, forgetGame, loadGames, rememberName, saveGame, savedName, type Color } from './api'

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
    <div className="home">
      <section className="card hero">
        <h1>Play chess with someone you love, wherever they are.</h1>
        <p className="muted">Start a game, send the invite link, and play live from anywhere in the world.</p>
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
            <div className="segmented">
              {(['white', 'random', 'black'] as const).map((c) => (
                <button type="button" key={c} className={color === c ? 'active' : ''} onClick={() => setColor(c)}>
                  {c === 'white' ? '♔ White' : c === 'black' ? '♚ Black' : '🎲 Random'}
                </button>
              ))}
            </div>
          </div>

          <button className="btn primary big" disabled={busy || !name.trim()}>
            {busy ? 'Creating…' : 'Start a new game'}
          </button>
          {error && <p className="error">{error}</p>}
        </form>
      </section>

      {recent.length > 0 && (
        <section className="card">
          <h2>Your games</h2>
          <ul className="game-list">
            {recent.map(([id, g]) => (
              <li key={id}>
                <a href={`#/g/${id}`}>
                  Game <code>{id.slice(0, 6)}</code>
                  <span className="muted"> · {new Date(g.createdAt).toLocaleDateString()}</span>
                </a>
                <button
                  className="btn ghost small"
                  title="Remove from this device"
                  onClick={() => {
                    forgetGame(id)
                    setGames(loadGames())
                  }}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
