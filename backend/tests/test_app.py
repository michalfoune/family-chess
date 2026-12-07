import os
import tempfile

os.environ["CHESS_DB_PATH"] = os.path.join(tempfile.mkdtemp(), "test.db")

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app import main

ORIGIN = {"origin": "http://testserver"}


@pytest.fixture()
def client():
    main.create_limiter.hits.clear()
    main.join_limiter.hits.clear()
    with TestClient(main.app) as c:
        yield c


def new_game(client, color="white"):
    r = client.post("/api/games", json={"name": "Dad", "color": color})
    assert r.status_code == 201
    g = r.json()
    r = client.post(f"/api/games/{g['game_id']}/join", json={"invite": g["invite"], "name": "Kid"})
    assert r.status_code == 200
    return g, r.json()


def connect(client, game_id, token):
    ws = client.websocket_connect(f"/api/games/{game_id}/ws", headers=ORIGIN)
    ws.__enter__()
    ws.send_json({"token": token})
    return ws


def recv_state(ws):
    while True:
        msg = ws.receive_json()
        if msg["type"] == "state":
            return msg


def test_create_and_join(client):
    g, j = new_game(client)
    assert g["color"] == "white" and j["color"] == "black"
    assert g["token"] != j["token"]


def test_invite_is_single_use(client):
    g, _ = new_game(client)
    r = client.post(f"/api/games/{g['game_id']}/join", json={"invite": g["invite"], "name": "Eve"})
    assert r.status_code == 404


def test_bad_invite_rejected(client):
    r = client.post("/api/games", json={"name": "Dad"})
    gid = r.json()["game_id"]
    r = client.post(f"/api/games/{gid}/join", json={"invite": "x" * 43, "name": "Eve"})
    assert r.status_code == 404


def test_name_sanitised(client):
    r = client.post("/api/games", json={"name": "  Dad\u0000‮  <b>  "})
    assert r.status_code == 201
    game = main.store.get(r.json()["game_id"])
    assert game.white_name == "Dad <b>"


def test_security_headers(client):
    r = client.get("/api/health")
    assert "frame-ancestors 'none'" in r.headers["content-security-policy"]
    assert r.headers["x-content-type-options"] == "nosniff"


def test_ws_rejects_bad_token(client):
    g, _ = new_game(client)
    with client.websocket_connect(f"/api/games/{g['game_id']}/ws", headers=ORIGIN) as ws:
        ws.send_json({"token": "nope"})
        assert ws.receive_json() == {"type": "error", "code": "unauthorized"}
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()


def test_ws_rejects_foreign_origin(client):
    g, _ = new_game(client)
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(
            f"/api/games/{g['game_id']}/ws", headers={"origin": "https://evil.example"}
        ) as ws:
            ws.receive_json()


def test_full_game_flow(client):
    g, j = new_game(client)
    white = connect(client, g["game_id"], g["token"])
    s = recv_state(white)
    assert s["you"] == "white" and s["turn"] == "white"

    black = connect(client, g["game_id"], j["token"])
    s = recv_state(black)
    assert s["you"] == "black" and s["white"]["online"] and s["black"]["online"]
    recv_state(white)  # presence update

    # Black can't move out of turn.
    black.send_json({"type": "move", "uci": "e7e5"})
    assert black.receive_json()["type"] == "error"
    recv_state(black)

    # Illegal move rejected.
    white.send_json({"type": "move", "uci": "e2e5"})
    assert white.receive_json()["message"] == "illegal move"
    recv_state(white)

    # Fool's mate.
    for ws, uci in [(white, "f2f3"), (black, "e7e5"), (white, "g2g4"), (black, "d8h4")]:
        ws.send_json({"type": "move", "uci": uci})
        recv_state(white)
        s = recv_state(black)
    assert s["result"] == "0-1" and s["end_reason"] == "checkmate"
    assert s["moves"] == ["f3", "e5", "g4", "Qh4#"]

    # Rematch swaps colors.
    white.send_json({"type": "new_game"})
    s = recv_state(white)
    assert s["you"] == "black" and s["white"]["name"] == "Kid" and s["moves"] == []

    white.__exit__(None, None, None)
    black.__exit__(None, None, None)


def test_draw_and_resign(client):
    g, j = new_game(client)
    white = connect(client, g["game_id"], g["token"])
    black = connect(client, g["game_id"], j["token"])
    recv_state(white); recv_state(white); recv_state(black)

    white.send_json({"type": "draw", "action": "offer"})
    assert recv_state(black)["draw_offer"] == "white"
    recv_state(white)
    # Offerer can't accept own offer.
    white.send_json({"type": "draw", "action": "accept"})
    assert white.receive_json()["type"] == "error"
    recv_state(white)
    black.send_json({"type": "draw", "action": "accept"})
    s = recv_state(black)
    assert s["result"] == "1/2-1/2" and s["end_reason"] == "agreement"
    recv_state(white)

    white.send_json({"type": "new_game"})
    recv_state(white); recv_state(black)
    # Now black (original creator) has swapped to black; white is the kid.
    white.send_json({"type": "resign"})
    s = recv_state(black)
    assert s["result"] == "1-0" and s["end_reason"] == "resignation"

    white.__exit__(None, None, None)
    black.__exit__(None, None, None)


def test_reaction_whitelist(client):
    g, j = new_game(client)
    white = connect(client, g["game_id"], g["token"])
    recv_state(white)
    white.send_json({"type": "react", "emoji": "<script>"})
    assert white.receive_json()["type"] == "error"
    recv_state(white)
    white.send_json({"type": "react", "emoji": "❤️"})
    assert white.receive_json() == {"type": "react", "from": "white", "emoji": "❤️"}
    white.__exit__(None, None, None)


def test_persistence_survives_cache_eviction(client):
    g, j = new_game(client)
    white = connect(client, g["game_id"], g["token"])
    recv_state(white)
    white.send_json({"type": "move", "uci": "e2e4"})
    recv_state(white)
    white.__exit__(None, None, None)
    main.store.evict(g["game_id"])
    black = connect(client, g["game_id"], j["token"])
    s = recv_state(black)
    assert s["moves"] == ["e4"] and s["turn"] == "black"
    black.__exit__(None, None, None)
