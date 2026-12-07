"""Family Chess — a tiny, secure, two-player online chess server.

Security model
--------------
* Creating a game returns a random 256-bit *player token* for the creator and a
  one-time *invite code* for the opponent. The invite is burned as soon as it's
  used, so only two people can ever hold a seat.
* Tokens travel in request bodies / the first WebSocket message, never in URLs,
  so they don't end up in server or proxy logs.
* Every move is validated server-side with python-chess; clients are untrusted.
* Strict input validation, message size and rate limits, WebSocket origin
  checks, and security headers (CSP, frame-ancestors, etc.).
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import secrets
import time
import unicodedata
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal, Optional
from urllib.parse import urlparse

import chess
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ValidationError, field_validator

from .store import BLACK, WHITE, Game, Store, hash_secret, new_secret, secret_matches

# ---------------------------------------------------------------- config ----

DB_PATH = os.environ.get("CHESS_DB_PATH", "chess.db")
STATIC_DIR = Path(os.environ.get("CHESS_STATIC_DIR", Path(__file__).parent.parent / "static"))
ALLOWED_ORIGINS = {o.strip().rstrip("/") for o in os.environ.get("ALLOWED_ORIGINS", "").split(",") if o.strip()}
TRUST_PROXY = os.environ.get("TRUST_PROXY_HEADERS", "0") == "1"
GAME_TTL_DAYS = int(os.environ.get("GAME_TTL_DAYS", "30"))
MAX_GAMES = int(os.environ.get("MAX_GAMES", "1000"))
MAX_WS_MESSAGE = 512
REACTIONS = {"❤️", "👏", "😮", "😂", "🤔", "👋"}
GAME_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,32}$")
UCI_RE = re.compile(r"^[a-h][1-8][a-h][1-8][qrbn]?$")

store: Store  # initialised in lifespan


# ------------------------------------------------------------ rate limit ----

class RateLimiter:
    """Sliding-window limiter keyed by e.g. client IP."""

    def __init__(self, limit: int, window: float) -> None:
        self.limit, self.window = limit, window
        self.hits: dict = defaultdict(deque)

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        q = self.hits[key]
        while q and now - q[0] > self.window:
            q.popleft()
        if len(q) >= self.limit:
            return False
        q.append(now)
        return True

    def prune(self) -> None:
        now = time.monotonic()
        for key in [k for k, q in self.hits.items() if not q or now - q[-1] > self.window]:
            del self.hits[key]


create_limiter = RateLimiter(limit=20, window=3600)
join_limiter = RateLimiter(limit=30, window=600)


def client_ip(headers, client) -> str:
    if TRUST_PROXY:
        fwd = headers.get("fly-client-ip") or headers.get("x-forwarded-for", "").split(",")[0].strip()
        if fwd:
            return fwd
    return client.host if client else "unknown"


# --------------------------------------------------------------- schemas ----

def clean_name(value: str) -> str:
    # Strip control / formatting characters, collapse whitespace.
    value = "".join(ch for ch in value if unicodedata.category(ch)[0] != "C")
    value = " ".join(value.split())
    return value[:20]


class CreateGame(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    color: Literal["white", "black", "random"] = "white"

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = clean_name(v)
        if not v:
            raise ValueError("name required")
        return v


class JoinGame(BaseModel):
    invite: str = Field(min_length=20, max_length=100)
    name: str = Field(min_length=1, max_length=40)

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = clean_name(v)
        if not v:
            raise ValueError("name required")
        return v


# ----------------------------------------------------------- connections ----

class Hub:
    """Tracks live sockets per game. Each socket is tied to a token *hash*, so
    seat lookups stay correct when colors are swapped for a rematch."""

    def __init__(self) -> None:
        self.rooms: dict = defaultdict(dict)  # game_id -> {ws: token_hash}
        self.locks: dict = defaultdict(asyncio.Lock)

    def add(self, game_id: str, ws: WebSocket, token_hash: str) -> None:
        self.rooms[game_id][ws] = token_hash

    def remove(self, game_id: str, ws: WebSocket) -> None:
        room = self.rooms.get(game_id)
        if room is None:
            return
        room.pop(ws, None)
        if not room:
            self.rooms.pop(game_id, None)
            self.locks.pop(game_id, None)

    def online(self, game: Game) -> dict:
        colors = {game.color_for_hash(h) for h in self.rooms.get(game.id, {}).values()}
        return {WHITE: WHITE in colors, BLACK: BLACK in colors}

    async def broadcast(self, game: Game, extra: Optional[dict] = None) -> None:
        online = self.online(game)
        for ws, token_hash in list(self.rooms.get(game.id, {}).items()):
            payload = extra if extra is not None else state_payload(game, game.color_for_hash(token_hash), online)
            try:
                await ws.send_json(payload)
            except Exception:
                self.remove(game.id, ws)


hub = Hub()


def state_payload(game: Game, you: Optional[str], online: dict) -> dict:
    board = game.board
    replay = chess.Board()
    san = []
    for uci in game.moves:
        move = chess.Move.from_uci(uci)
        san.append(replay.san(move))
        replay.push(move)
    king_in_check = None
    if board.is_check():
        king_in_check = chess.square_name(board.king(board.turn))
    return {
        "type": "state",
        "you": you,
        "fen": board.fen(),
        "turn": game.turn,
        "moves": san,
        "last_move": game.moves[-1] if game.moves else None,
        "check": king_in_check,
        "white": {"name": game.white_name, "joined": bool(game.white_hash), "online": online[WHITE]},
        "black": {"name": game.black_name, "joined": bool(game.black_hash), "online": online[BLACK]},
        "result": game.result,
        "end_reason": game.end_reason,
        "draw_offer": game.draw_offer,
    }


# ------------------------------------------------------------------- app ----

async def janitor() -> None:
    while True:
        try:
            cutoff = time.time() - GAME_TTL_DAYS * 86400
            store.delete_older_than(cutoff)
            for gid in [g for g in store.cache if g not in hub.rooms]:
                store.evict(gid)
            create_limiter.prune()
            join_limiter.prune()
        except Exception:  # never let the janitor die
            pass
        await asyncio.sleep(3600)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global store
    store = Store(DB_PATH)
    task = asyncio.create_task(janitor())
    yield
    task.cancel()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    h = response.headers
    h["Content-Security-Policy"] = (
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data:; font-src 'self'; connect-src 'self'; "
        "frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'"
    )
    h["X-Content-Type-Options"] = "nosniff"
    h["X-Frame-Options"] = "DENY"
    h["Referrer-Policy"] = "no-referrer"
    h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    h["Cross-Origin-Opener-Policy"] = "same-origin"
    h["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    if request.url.path.startswith("/api/"):
        h["Cache-Control"] = "no-store"
    return response


def valid_game_id(game_id: str) -> None:
    if not GAME_ID_RE.match(game_id):
        raise HTTPException(404, "Game not found")


@app.get("/api/health")
async def health():
    return {"ok": True}


@app.post("/api/games", status_code=201)
async def create_game(body: CreateGame, request: Request):
    if not create_limiter.allow(client_ip(request.headers, request.client)):
        raise HTTPException(429, "Too many games created. Try again later.")
    if store.count() >= MAX_GAMES:
        raise HTTPException(503, "Server is full. Try again later.")

    color = body.color if body.color != "random" else secrets.choice([WHITE, BLACK])
    token, invite = new_secret(), new_secret()
    game = Game(id=secrets.token_urlsafe(9), invite_hash=hash_secret(invite))
    if color == WHITE:
        game.white_hash, game.white_name = hash_secret(token), body.name
    else:
        game.black_hash, game.black_name = hash_secret(token), body.name
    store.save(game)
    return {"game_id": game.id, "token": token, "invite": invite, "color": color}


@app.post("/api/games/{game_id}/join")
async def join_game(game_id: str, body: JoinGame, request: Request):
    if not join_limiter.allow(client_ip(request.headers, request.client)):
        raise HTTPException(429, "Too many attempts. Try again later.")
    valid_game_id(game_id)
    game = store.get(game_id)
    # Same error for "no such game" and "bad/used invite" — no oracle.
    if game is None or not secret_matches(body.invite, game.invite_hash):
        raise HTTPException(404, "This invite link is invalid or has already been used.")

    token = new_secret()
    if game.white_hash is None:
        color, game.white_hash, game.white_name = WHITE, hash_secret(token), body.name
    else:
        color, game.black_hash, game.black_name = BLACK, hash_secret(token), body.name
    game.invite_hash = None  # burn the invite
    store.save(game)
    await hub.broadcast(game)
    return {"game_id": game.id, "token": token, "color": color}


# ------------------------------------------------------------- websocket ----

def origin_allowed(ws: WebSocket) -> bool:
    origin = ws.headers.get("origin")
    if not origin:
        return False
    origin = origin.rstrip("/")
    if ALLOWED_ORIGINS:
        return origin in ALLOWED_ORIGINS
    return urlparse(origin).netloc == ws.headers.get("host")


async def handle_message(game: Game, color: str, msg: dict) -> None:
    kind = msg.get("type")

    if kind == "move":
        uci = msg.get("uci")
        if not isinstance(uci, str) or not UCI_RE.match(uci):
            raise ValueError("bad move")
        if game.is_over or game.turn != color:
            raise ValueError("not your turn")
        if not (game.white_hash and game.black_hash):
            raise ValueError("waiting for opponent")
        move = chess.Move.from_uci(uci)
        if move not in game.board.legal_moves:
            raise ValueError("illegal move")
        game.board.push(move)
        game.moves.append(uci)
        game.draw_offer = None
        game.check_outcome()

    elif kind == "resign":
        if game.is_over:
            raise ValueError("game over")
        game.finish("0-1" if color == WHITE else "1-0", "resignation")

    elif kind == "draw":
        action = msg.get("action")
        if game.is_over:
            raise ValueError("game over")
        if action == "offer" and game.draw_offer is None:
            game.draw_offer = color
        elif action == "accept" and game.draw_offer not in (None, color):
            game.finish("1/2-1/2", "agreement")
        elif action == "decline" and game.draw_offer not in (None, color):
            game.draw_offer = None
        else:
            raise ValueError("bad draw action")

    elif kind == "new_game":
        if not game.is_over:
            raise ValueError("game still in progress")
        game.reset_with_swapped_colors()

    elif kind == "react":
        emoji = msg.get("emoji")
        if emoji not in REACTIONS:
            raise ValueError("bad reaction")
        await hub.broadcast(game, {"type": "react", "from": color, "emoji": emoji})
        return  # no state change

    else:
        raise ValueError("unknown message")

    store.save(game)
    await hub.broadcast(game)


@app.websocket("/api/games/{game_id}/ws")
async def game_socket(ws: WebSocket, game_id: str):
    if not origin_allowed(ws) or not GAME_ID_RE.match(game_id):
        await ws.close(code=1008)
        return
    await ws.accept()

    # First message must authenticate within 10 seconds.
    try:
        raw = await asyncio.wait_for(ws.receive_text(), timeout=10)
        token = json.loads(raw).get("token") if len(raw) <= MAX_WS_MESSAGE else None
    except Exception:
        token = None
    game = store.get(game_id) if isinstance(token, str) else None
    color = game.color_for_token(token) if game else None
    if game is None or color is None:
        await ws.send_json({"type": "error", "code": "unauthorized"})
        await ws.close(code=1008)
        return

    hub.add(game_id, ws, hash_secret(token))
    limiter = RateLimiter(limit=30, window=10)
    try:
        await hub.broadcast(game)
        while True:
            raw = await ws.receive_text()
            if len(raw) > MAX_WS_MESSAGE or not limiter.allow("ws"):
                await ws.close(code=1008)
                break
            # Re-resolve seat each time (colors swap on rematch).
            color = game.color_for_hash(hash_secret(token))
            try:
                msg = json.loads(raw)
                if not isinstance(msg, dict) or color is None:
                    raise ValueError("bad message")
                async with hub.locks[game_id]:
                    await handle_message(game, color, msg)
            except (ValueError, ValidationError, json.JSONDecodeError) as exc:
                # Tell the sender, and resync their board in case they moved optimistically.
                await ws.send_json({"type": "error", "message": str(exc)})
                await ws.send_json(state_payload(game, color, hub.online(game)))
    except WebSocketDisconnect:
        pass
    finally:
        hub.remove(game_id, ws)
        if game_id in hub.rooms:
            await hub.broadcast(game)


# ---------------------------------------------------------------- static ----

if STATIC_DIR.is_dir():
    app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
