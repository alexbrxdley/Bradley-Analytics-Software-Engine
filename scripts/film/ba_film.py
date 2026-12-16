"""Bradley Analytics Film Room, on your own computer: track a whole game fast with Ultralytics (on an NVIDIA graphics
card, or Apple's), then add the result to the Film Room (film.html: Add film -> "Tracking file").

The Film Room tracks film in the browser; this does the same job with Ultralytics' own YOLO11 and its BoT-SORT tracker
(with camera-motion compensation), at full speed on a real graphics card -- a 32-minute game in a few minutes. It writes
the same tracking file the browser makes (every player's box and identity frame by frame, the ball, the camera's
motion, each player's jersey colours), so the Film Room's calibration, review, stats and playbook all work on it.

    pip install ultralytics opencv-python lap
    python ba_film.py game.mp4                      # -> game.track.json
    python ba_film.py game.mp4 --fps 10 --model yolo11s.pt --pose

Then in the Film Room: + Add film -> Video file (the same game.mp4) -> tick "I have a tracking file" -> pick
game.track.json. It skips straight to calibrating and reviewing.
"""
import argparse
import json
import math
import sys

import cv2
import numpy as np


def appearance(frame, box):
    """The jersey: the same 75-bin colour histogram of the torso the browser's tracker makes (film-worker.js)."""
    x1, y1, x2, y2 = box
    w, h = x2 - x1, y2 - y1
    a, b = int(x1 + w * 0.28), int(x2 - w * 0.28)
    c, d = int(y1 + h * 0.18), int(y1 + h * 0.52)
    crop = frame[max(0, c):max(0, d), max(0, a):max(0, b)]
    if crop.size < 18:
        return None
    rgb = crop[:, :, ::-1].reshape(-1, 3).astype(np.float32) / 255
    r, g, bl = rgb[:, 0], rgb[:, 1], rgb[:, 2]
    mx, mn = rgb.max(1), rgb.min(1)
    v, s = mx, np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    dd = np.maximum(mx - mn, 1e-6)
    hh = np.where(mx == r, ((g - bl) / dd) % 6, np.where(mx == g, (bl - r) / dd + 2, (r - g) / dd + 4))
    hh = (hh * 60 + 360) % 360
    grey = (s < 0.22) | (v < 0.16)
    bins = np.where(grey, 72 + np.where(v < 0.3, 0, np.where(v < 0.7, 1, 2)),
                    (hh // 45).astype(int) * 9 + np.where(s < 0.5, 0, np.where(s < 0.75, 1, 2)) * 3 + np.where(v < 0.45, 0, np.where(v < 0.75, 1, 2)))
    hist = np.bincount(bins.astype(int), minlength=75)[:75].astype(np.float64)
    hist = np.sqrt(hist / max(1, len(bins)))
    n = np.linalg.norm(hist) or 1
    return (hist / n).tolist()


def camera_motion(prev, cur, people):
    """The camera's motion between two frames (an affine map), from the floor and the stands -- not the players."""
    if prev is None:
        return None
    mask = np.full(prev.shape, 255, np.uint8)
    k = prev.shape[1] / 640
    for b in people:
        cv2.rectangle(mask, (int(b[0] / k) - 4, int(b[1] / k) - 4), (int(b[2] / k) + 4, int(b[3] / k) + 4), 0, -1)
    pts = cv2.goodFeaturesToTrack(prev, 200, 0.01, 8, mask=mask)
    if pts is None or len(pts) < 12:
        return None
    nxt, st, _ = cv2.calcOpticalFlowPyrLK(prev, cur, pts, None, winSize=(15, 15), maxLevel=3)
    good = st.reshape(-1) == 1
    if good.sum() < 10:
        return None
    A, inl = cv2.estimateAffine2D(pts[good], nxt[good], method=cv2.RANSAC, ransacReprojThreshold=1.0)
    if A is None:
        return None
    sc = math.sqrt(abs(A[0, 0] * A[1, 1] - A[0, 1] * A[1, 0]))
    if sc < 0.85 or sc > 1.18 or abs(A[0, 1]) > 0.06 or abs(A[1, 0]) > 0.06:
        return "cut"
    return [round(float(A[0, 0]), 5), round(float(A[0, 1]), 5), round(float(A[0, 2]) * k, 2), round(float(A[1, 0]), 5), round(float(A[1, 1]), 5), round(float(A[1, 2]) * k, 2)]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video")
    ap.add_argument("--fps", type=float, default=8, help="frames tracked a second (the browser's Standard is 8)")
    ap.add_argument("--model", default="yolo11n.pt", help="yolo11n.pt (fast), yolo11s.pt / yolo11m.pt (more accurate)")
    ap.add_argument("--pose", action="store_true", help="each player's joints too (yolo11n-pose.pt)")
    ap.add_argument("--out", default=None)
    a = ap.parse_args()
    from ultralytics import YOLO
    det = YOLO(a.model)
    pose = YOLO("yolo11n-pose.pt") if a.pose else None
    cap = cv2.VideoCapture(a.video)
    vfps = cap.get(cv2.CAP_PROP_FPS) or 30
    W, H = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    k = min(1.0, 1280 / W)
    TW, TH = round(W * k), round(H * k)
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 0
    step = vfps / a.fps
    frames, embs, first, last, hits, prev_gray, nf, nxt = [], {}, {}, {}, {}, None, 0, 0.0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        idx = nf
        nf += 1
        if idx + 1e-6 < nxt:
            continue
        nxt += step
        if k < 1:
            frame = cv2.resize(frame, (TW, TH), interpolation=cv2.INTER_AREA)
        t = idx / vfps
        # people (class 0) and the ball (32), tracked by Ultralytics' BoT-SORT (camera-motion compensation on)
        r = det.track(frame, persist=True, classes=[0, 32], conf=0.1, iou=0.6, tracker="botsort.yaml", verbose=False)[0]
        P, B, people = [], None, []
        if r.boxes is not None and len(r.boxes):
            for bx, c, cl, tid in zip(r.boxes.xyxy.cpu().numpy(), r.boxes.conf.cpu().numpy(), r.boxes.cls.cpu().numpy(),
                                      (r.boxes.id.cpu().numpy() if r.boxes.id is not None else [None] * len(r.boxes))):
                x1, y1, x2, y2 = [int(round(v)) for v in bx]
                if int(cl) == 32:
                    if B is None or c * 100 > B[4]:
                        B = [int((x1 + x2) / 2), int((y1 + y2) / 2), int(max(3, (x2 - x1 + y2 - y1) / 4)), 1, int(c * 100)]
                    continue
                if tid is None:
                    continue
                tid = int(tid)
                people.append((x1, y1, x2, y2))
                row = [tid, x1, y1, x2, y2, int(c * 100)]
                if pose is not None:
                    pr = pose(frame[max(0, y1 - 10):y2 + 10, max(0, x1 - 10):x2 + 10], verbose=False)[0]
                    if pr.keypoints is not None and len(pr.keypoints):
                        kp = pr.keypoints.data[0].cpu().numpy()
                        row.append([int(v) if j % 3 != 2 else int(v * 100) for j, v in
                                    enumerate((kp + np.array([max(0, x1 - 10), max(0, y1 - 10), 0])).reshape(-1))])
                P.append(row)
                e = appearance(frame, (x1, y1, x2, y2))
                if e is not None and c > 0.45:
                    old = embs.get(tid)
                    embs[tid] = e if old is None else [0.9 * o + 0.1 * n for o, n in zip(old, e)]
                first.setdefault(tid, len(frames))
                last[tid] = len(frames)
                hits[tid] = hits.get(tid, 0) + 1
        gray = cv2.cvtColor(cv2.resize(frame, (640, round(640 * TH / TW))), cv2.COLOR_BGR2GRAY)
        M = camera_motion(prev_gray, gray, people)
        prev_gray = gray
        frames.append([round(t, 3), P, B, None if M in (None, "cut") else M, 1 if M == "cut" else 0])
        if len(frames) % 50 == 0:
            sys.stdout.write(f"\r{t / 60:5.1f} min" + (f" of {total / vfps / 60:.1f}" if total else "") + f" · {len(last)} identities")
            sys.stdout.flush()
    tracks = []
    for tid in sorted(last):
        e = embs.get(tid)
        if e is not None:
            n = math.sqrt(sum(v * v for v in e)) or 1
            e = [round(v / n, 3) for v in e]
        tracks.append({"id": tid, "start": first[tid], "last": last[tid], "hits": hits[tid], "nEmb": hits[tid] if e else 0, "emb": e})
    out = a.out or a.video.rsplit(".", 1)[0] + ".track.json"
    with open(out, "w") as f:
        json.dump({"v": 1, "kind": "ba-film-track", "meta": {"fps": a.fps, "W": TW, "H": TH, "backend": "ultralytics:" + a.model},
                   "frames": frames, "tracks": tracks}, f, separators=(",", ":"))
    print(f"\n{len(frames)} frames, {len(tracks)} identities -> {out}")


if __name__ == "__main__":
    main()
