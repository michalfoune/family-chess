# ♞ Family Chess

A small, secure web app for playing live chess with family across the world.
You start a game and send a link. The other person opens it and you both play
in real time, on a laptop or a phone.

- **Backend:** Python, FastAPI, WebSockets, [python-chess](https://python-chess.readthedocs.io/) (the server checks every move), SQLite
- **Frontend:** React and TypeScript (Vite), [react-chessboard](https://github.com/Clariity/react-chessboard), chess.js
- **Deploy:** a single Docker container

## Features

- Live play. Moves show up on the other screen right away.
- You can move by dragging pieces or by tapping a piece and then a square. Legal moves are highlighted.
- Shows the last move, check, captured pieces, the material score, and the move list.
- Draw offers, resigning, and "Play again" (which swaps colors).
- An online dot for your opponent, a move sound, and a "● Your move" browser tab title.
- Emoji reactions ❤️ 👏 😮 😂 🤔 👋
- Games are saved. You can close the tab and come back later, or keep playing on another device.

## Security

| What | How |
|---|---|
| Only two people can play | Creating a game gives you a random 256-bit **player token**. Your opponent gets a **one-time invite**, which stops working after it is used. |
| Secrets stay out of logs | Links keep secrets after the `#`, and browsers never send that part to the server. Tokens are sent in request bodies or the first WebSocket message, never in the URL path. |
| A stolen database doesn't let anyone take over a game | Only SHA-256 hashes of tokens are stored. Tokens are compared in constant time. |
| No cheating | The server checks every move with python-chess and does not trust the browser. |
| Abuse limits | Limits on how often IPs can create or join games, how many WebSocket messages a connection can send, how big a message can be, and how many games can exist. Old games are deleted automatically (30 days by default). |
| Browser protections | Strict CSP, `frame-ancestors 'none'`, HSTS, `nosniff`, `no-referrer`. WebSocket connections are checked against the site's Origin. |
| Input handling | Names are cleaned up and capped at 20 characters. Reactions must be on a fixed list. React escapes all output. |
| Container | Runs as a non-root user. The API docs endpoints are turned off. |

The site must be served over **HTTPS** when it is live. The hosting below handles that for you.

## Run locally

```bash
# Backend (terminal 1)
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/uvicorn app.main:app --reload --port 8000

# Frontend (terminal 2)
cd frontend
npm install
npm run dev          # open http://localhost:5173
```

To try it alone, open the invite link in a private or incognito window.

Run the tests with `cd backend && .venv/bin/python -m pytest`.

## Deploy (Fly.io: about 5 minutes, about $0 to $2 per month)

```bash
brew install flyctl && fly auth signup        # or: fly auth login
fly launch --no-deploy --copy-config          # choose a unique app name
fly volumes create chess_data --size 1        # keeps games across restarts
fly deploy --ha=false                         # ONE machine (SQLite and live sockets live in it)
```

Your site will be at `https://<app-name>.fly.dev`. Start a game there and send
the invite link to your opponent.

> Keep the app on a **single machine**. Games are stored in a SQLite file on
> that machine, and live connections are tracked in its memory.

Other hosts work too, such as Render, Railway, or your own VPS behind Caddy.
They need to run the `Dockerfile`, put a persistent disk at `/data`, and serve
it over HTTPS. If the host puts a proxy in front of the app, set
`TRUST_PROXY_HEADERS=1` so rate limits see each visitor's real IP.

### Settings (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `CHESS_DB_PATH` | `/data/chess.db` | SQLite file |
| `ALLOWED_ORIGINS` | *(same host)* | Comma-separated list of origins allowed to open WebSockets |
| `TRUST_PROXY_HEADERS` | `0` | Read client IPs from `Fly-Client-IP` or `X-Forwarded-For` |
| `GAME_TTL_DAYS` | `30` | Delete games with no activity for this many days |
| `MAX_GAMES` | `1000` | Maximum number of games stored |
