import { useEffect, useState } from 'react'
import { loadGames, saveGame } from './api'
import Home from './Home'
import Join from './Join'
import GameView from './GameView'

function useHash() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const onChange = () => setHash(location.hash)
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return hash
}

export default function App() {
  const hash = useHash()
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean)

  let page
  if (parts[0] === 'join' && parts.length === 3) {
    page = <Join gameId={parts[1]} invite={parts[2]} />
  } else if (parts[0] === 'g' && parts[1]) {
    const id = parts[1]
    if (parts[2]) {
      // Personal link opened on another device: store the token, then hide it from the URL.
      saveGame(id, { token: parts[2], createdAt: Date.now() })
      history.replaceState(null, '', `#/g/${id}`)
    }
    const saved = loadGames()[id]
    page = saved ? <GameView key={id} gameId={id} saved={saved} /> : <Home notice="That game isn't saved on this device." />
  } else {
    page = <Home />
  }

  return (
    <div className="app">
      <header className="topbar">
        <a href="#/" className="brand">
          <span className="logo">♞</span> Family Chess
        </a>
      </header>
      <main>{page}</main>
    </div>
  )
}
