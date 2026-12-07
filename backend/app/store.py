"""Game model and SQLite persistence.

Secrets (player tokens, invite codes) are never stored in plain text — only
their SHA-256 hashes, so a leaked database can't be used to hijack a game.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
import sqlite3
import time
from dataclasses import dataclass, field
from typing import Optional

import chess

WHITE, BLACK = "white", "black"


def new_secret() -> str:
    return secrets.token_urlsafe(32)


def hash_secret(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def secret_matches(value: str, stored_hash: Optional[str]) -> bool:
    if not stored_hash or not value:
        return False
    return hmac.compare_digest(hash_secret(value), stored_hash)


@dataclass
class Game:
    id: str
    white_hash: Optional[str] = None
    black_hash: Optional[str] = None
    invite_hash: Optional[str] = None
    white_name: str = ""
    black_name: str = ""
    moves: list = field(default_factory=list)  # UCI strings
    result: Optional[str] = None  # "1-0", "0-1", "1/2-1/2"
    end_reason: Optional[str] = None
    draw_offer: Optional[str] = None  # color that offered
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)
    board: chess.Board = field(default_factory=chess.Board, repr=False)

    def rebuild_board(self) -> None:
        self.board = chess.Board()
        for uci in self.moves:
            self.board.push_uci(uci)

    def color_for_token(self, token: str) -> Optional[str]:
        if secret_matches(token, self.white_hash):
            return WHITE
        if secret_matches(token, self.black_hash):
            return BLACK
        return None

    def color_for_hash(self, token_hash: str) -> Optional[str]:
        if self.white_hash and hmac.compare_digest(token_hash, self.white_hash):
            return WHITE
        if self.black_hash and hmac.compare_digest(token_hash, self.black_hash):
            return BLACK
        return None

    @property
    def turn(self) -> str:
        return WHITE if self.board.turn == chess.WHITE else BLACK

    @property
    def is_over(self) -> bool:
        return self.result is not None

    def finish(self, result: str, reason: str) -> None:
        self.result = result
        self.end_reason = reason
        self.draw_offer = None

    def check_outcome(self) -> None:
        outcome = self.board.outcome(claim_draw=True)
        if outcome is not None:
            self.finish(outcome.result(), outcome.termination.name.lower())

    def reset_with_swapped_colors(self) -> None:
        self.white_hash, self.black_hash = self.black_hash, self.white_hash
        self.white_name, self.black_name = self.black_name, self.white_name
        self.moves = []
        self.result = None
        self.end_reason = None
        self.draw_offer = None
        self.board = chess.Board()


SCHEMA = """
CREATE TABLE IF NOT EXISTS games (
    id TEXT PRIMARY KEY,
    white_hash TEXT,
    black_hash TEXT,
    invite_hash TEXT,
    white_name TEXT NOT NULL,
    black_name TEXT NOT NULL,
    moves TEXT NOT NULL,
    result TEXT,
    end_reason TEXT,
    draw_offer TEXT,
    created_at REAL NOT NULL,
    updated_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_games_updated ON games(updated_at);
"""

COLUMNS = (
    "id", "white_hash", "black_hash", "invite_hash", "white_name", "black_name",
    "moves", "result", "end_reason", "draw_offer", "created_at", "updated_at",
)


class Store:
    """Write-through cache over SQLite. All access happens on the event loop thread."""

    def __init__(self, path: str) -> None:
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.executescript(SCHEMA)
        self.cache: dict = {}

    def count(self) -> int:
        return self.db.execute("SELECT COUNT(*) FROM games").fetchone()[0]

    def get(self, game_id: str) -> Optional[Game]:
        if game_id in self.cache:
            return self.cache[game_id]
        row = self.db.execute(
            f"SELECT {', '.join(COLUMNS)} FROM games WHERE id = ?", (game_id,)
        ).fetchone()
        if row is None:
            return None
        data = dict(zip(COLUMNS, row))
        data["moves"] = data["moves"].split() if data["moves"] else []
        game = Game(**data)
        game.rebuild_board()
        self.cache[game_id] = game
        return game

    def save(self, game: Game) -> None:
        game.updated_at = time.time()
        values = [getattr(game, c) for c in COLUMNS]
        values[COLUMNS.index("moves")] = " ".join(game.moves)
        placeholders = ", ".join("?" for _ in COLUMNS)
        self.db.execute(
            f"INSERT OR REPLACE INTO games ({', '.join(COLUMNS)}) VALUES ({placeholders})",
            values,
        )
        self.db.commit()
        self.cache[game.id] = game

    def evict(self, game_id: str) -> None:
        self.cache.pop(game_id, None)

    def delete_older_than(self, cutoff: float) -> int:
        cur = self.db.execute("DELETE FROM games WHERE updated_at < ?", (cutoff,))
        self.db.commit()
        for gid in [g.id for g in self.cache.values() if g.updated_at < cutoff]:
            self.cache.pop(gid, None)
        return cur.rowcount
