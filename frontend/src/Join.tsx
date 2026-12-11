import { useEffect, useState } from 'react'
import { joinGame, loadGames, rememberName, saveGame, savedName } from './api'
import { ArrowRightIcon, KnightLogo } from './icons'

export default function Join({ gameId, invite }: { gameId: string; invite: string }) {
  const [name, setName] = useState(savedName())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // If this device already has a seat in the game (e.g. the creator clicked their own link), go straight in.
  useEffect(() => {
    if (loadGames()[gameId]) location.replace(`#/g/${gameId}`)
  }, [gameId])

  const join = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await joinGame(gameId, invite, name.trim())
      rememberName(name.trim())
      saveGame(res.game_id, { token: res.token, createdAt: Date.now() })
      location.replace(`#/g/${res.game_id}`) // drop the used invite from history
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="join-wrap">
      <section className="card hero-card">
        <div className="join-crest">
          <KnightLogo size={28} />
        </div>
        <h1>You’re invited to play chess</h1>
        <p className="muted">Enter your name to claim the open seat at this private board.</p>
        <form onSubmit={join} className="form">
          <label>
            <span>Your name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={20}
              placeholder="e.g. Alex"
              required
              autoFocus
            />
          </label>
          <button className="btn primary big" disabled={busy || !name.trim()}>
            <span>{busy ? 'Taking your seat…' : 'Join game'}</span>
            {!busy && <ArrowRightIcon size={17} />}
          </button>
          {error && <p className="error">{error}</p>}
        </form>
      </section>
    </div>
  )
}
