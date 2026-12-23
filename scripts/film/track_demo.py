"""The home page's Celtics video: tracked ahead of time by Bradley Video Tracking Software itself (the browser engine,
assets/film/film-worker.js, run in a headless Chrome), then written as assets/film/celtics-track.json for
assets/film/ba-track.js to draw over the film as it plays.

    pip install playwright && playwright install chromium
    (serve docs/ at http://127.0.0.1:8850 -- e.g. the site's local server)
    ffmpeg -i clip.mp4 -vf "fps=10,scale=1052:592" -q:v 3 frames/%04d.jpg
    python scripts/film/track_demo.py frames/ answers.json        # the engine's answer for every frame
Then each clip's answers are joined into the replay file (each player's team and number, once read, given to his
earlier frames too -- the Film Room's own end-of-film clean-up does the same)."""
import sys, json, os, re, time

from playwright.sync_api import sync_playwright
seg = sys.argv[1]; out = sys.argv[2]
frames = sorted(os.listdir(seg))
PAGE = """<!doctype html><html><body><script>
window.go = async function (n, fps) {
  const w = new Worker('/assets/film/film-worker.js?v=9');
  const res = [];
  let ready, got;
  w.onmessage = (e) => { const m = e.data; if (m.type === 'ready') ready(m); if (m.type === 'result' || m.type === 'error') got(m); };
  const B = '/assets/film/';
  const r0 = new Promise(r => ready = r);
  w.postMessage({ type: 'init', ortBase: B + 'ort/', backend: 'wasm', models: { det: B + 'models/yolo11n.onnx', detWide: B + 'models/yolo11n-wide.onnx', num: B + 'models/jersey-num.onnx', detSharp: B + 'models/yolo11s-1024.onnx' }, forceSharp: true, wide: true, usePose: false, fps: fps });
  const rd = await r0; res.push({ ready: rd });
  for (let i = 0; i < n; i++) {
    const blob = await (await fetch('/__f/' + String(i + 1).padStart(4, '0') + '.jpg')).blob();
    const bm = await createImageBitmap(blob);
    const p = new Promise(r => got = r);
    const t0 = performance.now();
    w.postMessage({ type: 'frame', bitmap: bm, i: i, t: i / fps, lite: false }, [bm]);
    const m = await p; m.ms = Math.round(performance.now() - t0); res.push(m);
  }
  return res;
};
</script></body></html>"""
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context()
    ctx.route("http://127.0.0.1:8850/__trk.html", lambda r: r.fulfill(status=200, body=PAGE, content_type="text/html"))
    def fr(r):
        name = r.request.url.rsplit("/", 1)[1]
        r.fulfill(status=200, body=open(os.path.join(seg, name), "rb").read(), content_type="image/jpeg")
    ctx.route(re.compile(r"http://127\.0\.0\.1:8850/__f/.*"), fr)
    pg = ctx.new_page(); pg.on("console", lambda m: print("console", m.text[:200]) if m.type == "error" else None)
    pg.goto("http://127.0.0.1:8850/__trk.html")
    t = time.time()
    res = pg.evaluate("([n, f]) => go(n, f)", [len(frames), 10])
    print("time", round(time.time() - t, 1), res[0], [r.get("ms") for r in res[1:6]])
    json.dump(res, open(out, "w"))
    b.close()
