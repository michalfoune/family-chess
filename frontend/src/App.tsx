import { useEffect, useState } from 'react'
import { loadGames, saveGame } from './api'
import { KnightLogo, MoonIcon, SunIcon } from './icons'
import { applyUiTheme, loadUiTheme, type UiTheme } from './theme'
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
  const [uiTheme, setUiTheme] = useState<UiTheme>(() => {
    const initial = loadUiTheme()
    applyUiTheme(initial)
    return initial
  })

  const toggleUiTheme = () => {
    const next: UiTheme = uiTheme === 'dark' ? 'light' : 'dark'
    setUiTheme(next)
    applyUiTheme(next)
  }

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
          <span className="logo">
            <KnightLogo size={20} />
          </span>
          <span className="brand-text">
            <span className="brand-name">Family Chess</span>
            <span className="brand-tag">Private live board</span>
          </span>
        </a>

        <div className="topbar-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={toggleUiTheme}
            title={uiTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={uiTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {uiTheme === 'dark' ? <SunIcon size={17} /> : <MoonIcon size={17} />}
          </button>
        </div>
      </header>
      <main>{page}</main>
    </div>
  )
}
