"""Bake Mixamo moves (FBX files in docs/games/blacktop/assets/models/) into Blacktop's rig (assets/rig.txt).

Each move is retargeted onto the game's own skeleton (the bones' turns measured against each skeleton's rest pose, so
a Mixamo character with differently oriented bones still moves the game's players the same way), sampled at 30 frames
a second, and stored the way the game reads its clips. A move with the same name as one already there replaces it.

    pip install playwright && playwright install chromium
    npm install three@0.160.0          (in this folder)
    python3 scripts/blacktop/bake_moves.py idle=Idle.fbx run=Running.fbx dribble=dribble.fbx
"""
import base64, json, os, shutil, struct, sys, tempfile, threading, http.server, functools
import numpy as np
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
GAME = os.path.join(HERE, "..", "..", "docs", "games", "blacktop", "assets")
RIG = os.path.join(GAME, "rig.txt")

def read_rig():
    b = base64.b64decode(open(RIG).read()); n = struct.unpack("<I", b[:4])[0]
    return b, json.loads(b[4:4 + n]), 4 + n

def main(pairs):
    src, h, base = read_rig(); nb = len(h["bones"])
    tmp = tempfile.mkdtemp()
    bones = [{"name": x["name"], "parent": x["parent"], "r": x["r"]} for x in h["bones"]]
    page = open(os.path.join(HERE, "bake_moves.html")).read().replace("__BONES__", json.dumps(bones)).replace("__MOVES__", json.dumps([[f, n] for n, f in pairs]))
    open(os.path.join(tmp, "index.html"), "w").write(page)
    os.symlink(os.path.join(HERE, "node_modules", "three"), os.path.join(tmp, "three"))
    for _, f in pairs: shutil.copy(os.path.join(GAME, "models", f), tmp)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(http.server.SimpleHTTPRequestHandler, directory=tmp))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        br = p.chromium.launch(); pg = br.new_page(); pg.goto("http://127.0.0.1:%d/index.html" % srv.server_port)
        pg.wait_for_function("window.OUT", timeout=180000); C = pg.evaluate("window.OUT"); br.close()
    srv.shutdown()
    names = [n for n, _ in pairs]
    clips, blobs = [], []
    for c in h["clips"]:
        if c["name"] in names: continue
        nf = c["frames"]; clips.append(dict(c))
        blobs.append((np.frombuffer(src, np.int16, nf * nb * 4, base + c["rot"]).copy(), np.frombuffer(src, np.float32, nf * 3, base + c["hips"]).copy()))
    rest_hips = h["bones"][0]["t"][1]
    for n in names:
        d = C[n]; nf = d["nf"]; q = np.array(d["rot"]).reshape(nf, nb, 4); q /= np.linalg.norm(q, axis=2, keepdims=True)
        for f in range(1, nf):
            s = np.sign((q[f] * q[f - 1]).sum(1)); s[s == 0] = 1; q[f] *= s[:, None]
        hp = np.array(d["hips"]).reshape(nf, 3) * (rest_hips / d["restHipsY"])
        hp[:, 0] -= hp[:, 0].mean(); hp[:, 2] -= hp[:, 2].mean(); hp[:, 2] += 1.8          # (in place)
        clips.append({"name": n, "duration": (nf - 1) / h["fps"], "frames": nf})
        blobs.append((np.round(q.reshape(-1) * 32767).astype(np.int16), hp.astype(np.float32).reshape(-1)))
    body = bytearray()
    for c, (r, hp) in zip(clips, blobs):
        c["rot"] = len(body); body += r.tobytes(); c["hips"] = len(body); body += hp.tobytes()
    ibm = src[base + h["ibm"]: base + h["ibm"] + nb * 64]; h["clips"] = clips; h["ibm"] = len(body); body += ibm
    hb = json.dumps(h).encode()
    while (4 + len(hb)) % 4: hb += b" "
    open(RIG, "w").write(base64.b64encode(struct.pack("<I", len(hb)) + hb + bytes(body)).decode())
    print("baked:", [(c["name"], c["frames"]) for c in clips])

if __name__ == "__main__":
    main([a.split("=", 1) for a in sys.argv[1:]])
