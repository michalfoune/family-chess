export type Color = 'white' | 'black'

export type SavedGame = {
  token: string
  invite?: string
  createdAt: number
}

const GAMES_KEY = 'fc.games'
const NAME_KEY = 'fc.name'

export function loadGames(): Record<string, SavedGame> {
  try {
    const raw = JSON.parse(localStorage.getItem(GAMES_KEY) || '{}')
    return raw && typeof raw === 'object' ? raw : {}
  } catch {
    return {}
  }
}

export function saveGame(id: string, game: SavedGame) {
  localStorage.setItem(GAMES_KEY, JSON.stringify({ ...loadGames(), [id]: game }))
}

export function forgetGame(id: string) {
  const games = loadGames()
  delete games[id]
  localStorage.setItem(GAMES_KEY, JSON.stringify(games))
}

export const savedName = () => localStorage.getItem(NAME_KEY) || ''
export const rememberName = (name: string) => localStorage.setItem(NAME_KEY, name)

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const detail = typeof data.detail === 'string' ? data.detail : 'Something went wrong. Please try again.'
    throw new Error(detail)
  }
  return data as T
}

export function createGame(name: string, color: Color | 'random') {
  return post<{ game_id: string; token: string; invite: string; color: Color }>('/api/games', { name, color })
}

export function joinGame(gameId: string, invite: string, name: string) {
  return post<{ game_id: string; token: string; color: Color }>(
    `/api/games/${encodeURIComponent(gameId)}/join`,
    { invite, name },
  )
}

// Secrets live in the URL *fragment* (#...), which browsers never send to the server.
export const inviteLink = (id: string, invite: string) => `${location.origin}/#/join/${id}/${invite}`
export const personalLink = (id: string, token: string) => `${location.origin}/#/g/${id}/${token}`
