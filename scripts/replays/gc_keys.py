"""Gets replay keys (cluster + salt) from the Dota 2 Game Coordinator, through the Steam client.

This is what the Dota client does when you open a match: it asks Valve's Game Coordinator (GC)
for the match details, which include the replay salt needed for the download URL
http://replay{cluster}.valve.net/570/{match_id}_{salt}.dem.bz2.

It uses the Steam client that is already running and logged in on this machine (through Dota's own
steam_api64.dll), so it needs no password or cookies. While it runs, Steam shows the account as
playing Dota 2. It refuses to start while Dota 2 itself is running, since both would use the
same GC session.

Valve limits match-details requests per account (OpenDota's notes say about 100 a day). The script
stops at the first sign of a limit: a request with no answer, or a result other than OK.

    py scripts/replays/gc_keys.py < match_ids.txt

Reads match ids (one per line) from stdin and prints one JSON object per line:
    {"id", "result", "cluster", "salt", "state", "start", "duration", "mode", "outcome", "players"}
state: 0 replay available, 1 not recorded, 2 expired. outcome: 2 Radiant won, 3 Dire won.
The last line is {"done": true, "asked": n, "stopped": reason or null}.

Environment: DOTA_STEAM_API (path to steam_api64.dll, default: found from the Steam library),
GC_GAP (seconds between requests, default 1.5).
"""

import ctypes
import json
import os
import re
import struct
import subprocess
import sys
import time

PROTO = 0x80000000
HELLO, WELCOME = 4006, 4004
DETAILS_REQ, DETAILS_RES = 7095, 7096
GAP = float(os.environ.get("GC_GAP", "1.5"))


def out(obj):
    print(json.dumps(obj), flush=True)


def find_dll():
    if os.environ.get("DOTA_STEAM_API"):
        return os.environ["DOTA_STEAM_API"]
    import winreg

    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam") as k:
        steam = winreg.QueryValueEx(k, "SteamPath")[0]
    libs = [steam]
    vdf = os.path.join(steam, "steamapps", "libraryfolders.vdf")
    if os.path.exists(vdf):
        libs += [p.replace("\\\\", "\\") for p in re.findall(r'"path"\s+"([^"]+)"', open(vdf, encoding="utf8").read())]
    for lib in libs:
        p = os.path.join(lib, "steamapps", "common", "dota 2 beta", "game", "bin", "win64", "steam_api64.dll")
        if os.path.exists(p):
            return p
    raise SystemExit("steam_api64.dll not found: is Dota 2 installed? Set DOTA_STEAM_API.")


def varint(n):
    b = b""
    while True:
        c = n & 0x7F
        n >>= 7
        if n:
            b += bytes([c | 0x80])
        else:
            return b + bytes([c])


def read_varint(buf, i):
    n = shift = 0
    while True:
        c = buf[i]
        i += 1
        n |= (c & 0x7F) << shift
        shift += 7
        if not c & 0x80:
            return n, i


def decode(buf):
    """Protobuf message -> {field number: [values]}; nested messages stay as bytes."""
    i, msg = 0, {}
    while i < len(buf):
        key, i = read_varint(buf, i)
        field, wire = key >> 3, key & 7
        if wire == 0:
            v, i = read_varint(buf, i)
        elif wire == 1:
            v = struct.unpack_from("<Q", buf, i)[0]
            i += 8
        elif wire == 5:
            v = struct.unpack_from("<I", buf, i)[0]
            i += 4
        elif wire == 2:
            n, i = read_varint(buf, i)
            v = buf[i : i + n]
            i += n
        else:
            raise ValueError("unsupported wire type %d" % wire)
        msg.setdefault(field, []).append(v)
    return msg


def first(m, f, default=None):
    return m[f][0] if f in m else default


def signed(v):
    return v - (1 << 64) if v is not None and v >= 1 << 63 else v


# CMsgDOTAMatch.Player: hero_id 3; items 4-9 (inventory), 59-61 (backpack), 76 and 83 (neutral
# slots); deaths 15; level 27; net_worth 52.
ITEM_FIELDS = [4, 5, 6, 7, 8, 9, 59, 60, 61, 76, 83]


def player(raw):
    p = decode(raw)
    items = [signed(first(p, f)) for f in ITEM_FIELDS]
    return {
        "hero_id": first(p, 3),
        "items": [i for i in items if i is not None and i > 0],
        "deaths": first(p, 15, 0),
        "level": first(p, 27, 0),
        "net_worth": first(p, 52, 0),
    }


def main():
    tasks = subprocess.run(["tasklist", "/fi", "imagename eq dota2.exe", "/fo", "csv", "/nh"], capture_output=True, text=True).stdout
    if "dota2.exe" in tasks.lower():
        out({"done": True, "asked": 0, "stopped": "Dota 2 is running"})
        return
    ids = [int(x) for x in sys.stdin.read().split() if x.strip().isdigit()]
    os.environ["SteamAppId"] = "570"
    os.environ["SteamGameId"] = "570"
    dll = ctypes.CDLL(find_dll())
    err = ctypes.create_string_buffer(1024)
    dll.SteamAPI_InitFlat.restype = ctypes.c_int
    if dll.SteamAPI_InitFlat(err) != 0:
        out({"done": True, "asked": 0, "stopped": "Steam API init failed (is Steam running and logged in?): %s" % err.value.decode(errors="replace")})
        return
    try:
        run(dll, ids)
    finally:
        dll.SteamAPI_Shutdown()


def run(dll, ids):
    dll.SteamInternal_CreateInterface.restype = ctypes.c_void_p
    dll.SteamInternal_CreateInterface.argtypes = [ctypes.c_char_p]
    client = next(filter(None, (dll.SteamInternal_CreateInterface(b"SteamClient%03d" % v) for v in range(23, 15, -1))), None)
    dll.SteamAPI_GetHSteamUser.restype = ctypes.c_int32
    dll.SteamAPI_GetHSteamPipe.restype = ctypes.c_int32
    gi = dll.SteamAPI_ISteamClient_GetISteamGenericInterface
    gi.restype = ctypes.c_void_p
    gi.argtypes = [ctypes.c_void_p, ctypes.c_int32, ctypes.c_int32, ctypes.c_char_p]
    gc = gi(client, dll.SteamAPI_GetHSteamUser(), dll.SteamAPI_GetHSteamPipe(), b"SteamGameCoordinator001")
    if not gc:
        out({"done": True, "asked": 0, "stopped": "no Game Coordinator interface"})
        return
    # ISteamGameCoordinator vtable: SendMessage, IsMessageAvailable, RetrieveMessage
    vt = ctypes.cast(ctypes.cast(gc, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
    send = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_char_p, ctypes.c_uint32)(vt[0])
    avail = ctypes.CFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint32))(vt[1])
    retrieve = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint32), ctypes.c_void_p, ctypes.c_uint32, ctypes.POINTER(ctypes.c_uint32))(vt[2])

    def gc_send(msg, body):
        data = struct.pack("<Ii", msg | PROTO, 0) + body
        return send(gc, msg | PROTO, data, len(data))

    def gc_recv(want, timeout):
        end = time.time() + timeout
        while time.time() < end:
            dll.SteamAPI_RunCallbacks()
            size = ctypes.c_uint32()
            while avail(gc, ctypes.byref(size)):
                buf = ctypes.create_string_buffer(size.value)
                mt, got = ctypes.c_uint32(), ctypes.c_uint32()
                retrieve(gc, ctypes.byref(mt), buf, size.value, ctypes.byref(got))
                raw = buf.raw[: got.value]
                if mt.value & PROTO:
                    hl = struct.unpack_from("<i", raw, 4)[0]
                    raw = raw[8 + hl :]
                if mt.value & ~PROTO == want:
                    return raw
            time.sleep(0.05)
        return None

    for _ in range(6):  # hello until welcome
        gc_send(HELLO, b"\x38\x01")  # engine = Source 2
        if gc_recv(WELCOME, 5) is not None:
            break
    else:
        out({"done": True, "asked": 0, "stopped": "no welcome from the Game Coordinator"})
        return

    asked, stopped = 0, None
    for mid in ids:
        gc_send(DETAILS_REQ, b"\x08" + varint(mid))
        asked += 1
        body = gc_recv(DETAILS_RES, 20)
        if body is None:
            stopped = "no answer (rate limited?)"
            break
        res = decode(body)
        result = first(res, 1)
        m = decode(first(res, 2, b""))
        out(
            {
                "id": mid,
                "result": result,
                "cluster": first(m, 10),
                "salt": first(m, 13),
                "state": first(m, 34, 0),
                "start": first(m, 4),
                "duration": first(m, 3),
                "mode": first(m, 31),
                "outcome": first(m, 50),
                "players": [player(p) for p in m.get(5, [])],
            }
        )
        if result == 2:  # match not found: skip it
            time.sleep(GAP)
            continue
        if result != 1:
            stopped = "result %s (rate limited?)" % result
            break
        time.sleep(GAP)
    out({"done": True, "asked": asked, "stopped": stopped})


if __name__ == "__main__":
    main()
