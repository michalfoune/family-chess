import { useCallback, useEffect, useRef, useState } from 'react'
import type { Color } from './api'

export type PlayerInfo = { name: string; joined: boolean; online: boolean }

export type GameState = {
  you: Color | null
  fen: string
  turn: Color
  moves: string[]
  last_move: string | null
  check: string | null
  white: PlayerInfo
  black: PlayerInfo
  result: string | null
  end_reason: string | null
  draw_offer: Color | null
}

export type Reaction = { id: number; emoji: string; from: Color }
export type ConnStatus = 'connecting' | 'open' | 'reconnecting' | 'unauthorized'

/** Authenticated, auto-reconnecting WebSocket connection to one game. */
export function useGame(gameId: string, token: string) {
  const [state, setState] = useState<GameState | null>(null)
  const [status, setStatus] = useState<ConnStatus>('connecting')
  const [reaction, setReaction] = useState<Reaction | null>(null)
  const [error, setError] = useState<string | null>(null)
  const wsRef = useRef<WebSocket | null>(null)

  useEffect(() => {
    let stopped = false
    let retries = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    const connect = () => {
      clearTimeout(timer)
      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      const ws = new WebSocket(`${proto}://${location.host}/api/games/${encodeURIComponent(gameId)}/ws`)
      wsRef.current = ws

      ws.onopen = () => {
        ws.send(JSON.stringify({ token })) // authenticate first; token never goes in the URL
      }
      ws.onmessage = (event) => {
        let msg: any
        try {
          msg = JSON.parse(event.data)
        } catch {
          return
        }
        if (msg.type === 'state') {
          retries = 0
          setStatus('open')
          setState(msg as GameState)
        } else if (msg.type === 'react') {
          setReaction({ id: Date.now(), emoji: msg.emoji, from: msg.from })
        } else if (msg.type === 'error') {
          if (msg.code === 'unauthorized') {
            stopped = true
            setStatus('unauthorized')
          } else {
            setError(String(msg.message ?? 'Error'))
          }
        }
      }
      ws.onclose = () => {
        if (stopped || wsRef.current !== ws) return
        setStatus('reconnecting')
        timer = setTimeout(connect, Math.min(1000 * 2 ** retries++, 15000))
      }
    }

    // Phones suspend sockets in the background — reconnect right away on return.
    const onWake = () => {
      const ws = wsRef.current
      if (!stopped && document.visibilityState === 'visible' && (!ws || ws.readyState === WebSocket.CLOSED)) {
        retries = 0
        connect()
      }
    }

    connect()
    document.addEventListener('visibilitychange', onWake)
    window.addEventListener('online', onWake)
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onWake)
      window.removeEventListener('online', onWake)
      wsRef.current?.close()
    }
  }, [gameId, token])

  useEffect(() => {
    if (!error) return
    const t = setTimeout(() => setError(null), 2500)
    return () => clearTimeout(t)
  }, [error])

  const send = useCallback((msg: object): boolean => {
    const ws = wsRef.current
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg))
      return true
    }
    setError('Not connected — reconnecting…')
    return false
  }, [])

  return { state, status, reaction, error, send }
}
