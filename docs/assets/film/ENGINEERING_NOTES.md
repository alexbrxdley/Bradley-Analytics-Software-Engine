# Film Room tracking engineering notes

## Tracking pipeline

1. Video frames are resized/letterboxed to the detector's configured input size.
2. YOLO11 ONNX inference runs in a dedicated Web Worker. WebGPU is attempted first; ONNX Runtime WebAssembly is the fallback.
3. Person and sports-ball candidates are decoded and class-wise NMS is applied.
4. Player appearance descriptors are sampled from the torso; optional pose inference supplies keypoints.
5. Sparse optical flow estimates global camera motion. The multi-object tracker compensates track state for that motion.
6. ByteTrack-style high/low confidence association uses Hungarian assignment, motion/size gates and appearance distances. Lost tracks are retained and re-identification is attempted.
7. Court calibration, team classification and roster/jersey-number slots filter non-court detections and map tracks to basketball identities.
8. Analysis derives court coordinates and downstream metrics from tracked observations.

## Change in this revision

The Kalman state prediction now advances by elapsed tracker-frame time (`elapsed seconds × configured sampling FPS`) rather than assuming every submitted frame is exactly one tracker interval apart. The state transition and covariance propagation use the elapsed interval. This matters when the browser samples at a lower rate, video decoding skips a frame, or a pause/seek creates a longer interval. Previously, the state prediction lagged behind the actual player position after such gaps, increasing the chance of a lost association or identity switch.

## Regression tests

Run from this directory:

```sh
node film-tracker.test.js
```

The deterministic suite covers IoU, one-to-one Hungarian assignment, elapsed-time Kalman prediction, recovery of a track after a dropped-frame interval, and separation of two distinct nearby players.

## Accuracy and validation boundary

These tests validate tracker primitives and synthetic association behavior. They do not establish detection recall, jersey OCR accuracy, substitution recognition, shot/event accuracy, or end-to-end performance on a specific gym/broadcast. Those require labeled full-game video and a browser run against the actual video source. A model's output confidence is not a substitute for a human-verified stat.

## Additional revision: time-aware ball association

The ball tracker previously predicted one fixed velocity step per processed frame. That is incorrect when the video sampler changes its cadence: a ball can travel a large distance between two observations, while the old tracker predicted the same displacement regardless of elapsed time. The ball tracker now:

- Stores velocity in pixels per second and predicts with the actual elapsed media time.
- Applies the camera-motion transform to both ball position and velocity.
- Uses a time- and speed-dependent physical search gate, with confidence used only to rank candidates inside that gate.
- Estimates a smoothed acceleration term and permits only a short extrapolation during missed detections.
- Resets stale state after a longer loss rather than allowing an old trajectory to capture an unrelated object.

The worker now passes the media-time delta into the ball tracker. Three additional deterministic tests cover fast motion across sampled frames, rejection of implausible teleport detections, and short-gap prediction/reacquisition.

## Updated regression results

`node film-tracker.test.js` now runs eight deterministic tests. These remain synthetic unit tests, not a substitute for evaluation on annotated basketball footage. In particular, ball visibility, ball-vs-player confusion, deflections, shots, and camera cuts still require real-video validation.

## Court-first tracking (December 2026)

- `film-find.js` finds the NBA court's lines in the picture and solves the camera, so every player has a spot in feet. No court in the picture (an ad, a close-up): no rings.
- `film-ten.js` follows the ten in feet, not pixels; sorts the clothes into two teams and the referees; settles each team's numbers together against the two rosters.
- `models/ball.onnx` is our own ball finder. It sees the ball held up and at the release; it mostly loses it against the crowd. `releases()` in `film-analytics.js` calls a shot from the release: who, where, how far, result "not seen" (`result.attempts`, kept out of the box score until a coach says made or missed).
- `ba-board.js` is the digital court under the highlights. When the video is in the Highlight Index, points and shooting come from the play-by-play, not from the picture.
- Measured on two hand-labelled clips (100 and 81 pictures, 10 a second, also used while tuning): men found 82% / 92%; right team 97% / 96%; identity (IDF1) 81% / 93%; numbers right 99% / 79%; fans or referees shown 0.68 / 0.22 a picture. Known misses: a man in shadow on the far side, two numbers alike (11 and 0), long hides behind others.

## Live and gym film (late December 2026)

- The YouTube switch showed nothing because each answer took about 1.6 s on a page without cross-origin isolation, so every picture looked like a cut and no player was ever confirmed. The live path (`initlive`, `liveFrame`, `liveFound`) now follows the camera on every picture and runs the player finder (`film-det.js`) beside it; players are carried in court feet between looks. Rings are carried by the camera's own speed to the picture on screen (`Smoother` in `ba-track.js`), and pictures are timed from when they were captured.
- Wide-angle lenses: `BAFilmFind.lens()` follows long edges and picks the bend that makes them straight (one number, division model). It rides after a mapping's nine numbers: `[l, cx, cy, R, 1]`; `FA.apply` and `FA.inv3` handle it. Ordinary lenses give 0.
- A file is checked for a camera that never moves (`stands()` in `film.js`), whatever was picked on the first step.
- Officials: long dark trousers under a plain grey or black shirt (`darkLegs`, `rs` in `film-ten.js`), and people planted on the far sideline or baseline are left out.
- Measured on the same two labelled clips with the live path, one thread: men found 93% / 89%; fans or officials shown 1.5 / 1.3 a picture; right team 97% / 91%; IDF1 84% / 79%; numbers right 99% / 73%. Both clips were also in the player finder's training footage, so expect less on new arenas. Not measured: a real graphics card, a real YouTube tab.

## Stutter, and the numbers (23 December 2026)

- The page and the playing video are drawn by the graphics card, so a long look for players on it stops them. `film-det.js` now uses the card only where a look takes a blink (light model 14 ms or less, sharp 26 ms); otherwise the processor does it, beside them. Each captured picture is copied to plain memory once (`soft()`), the capture is capped at 1280 x 720, the old engine is no longer started with the switch, and `pace()` in `ba-track.js` holds the tracker back when the page's own frames come late.
- `mini-player.js` keeps a steady video clock from YouTube's uneven reports; rings drawn from saved tracking use it.
- `models/jersey-48.onnx` replaces `jersey-num.onnx` (which can be deleted). Taught on drawn jerseys (`scripts/film/numbers`), then on real crops from the two hand-labelled clips. Taught on one clip and tried on the other: numbers right 99% of 367 and 89% of 316 player-pictures, against 99% of 288 and 79% of 166 before.
- `film-lock.js` (new): follows each player's own patch of the picture, about 11 to 30 times a second, from the exact picture the finder saw him in up to the one on screen. Before it, a man was carried forward by a guess for half a second or more on a slow computer. It also tells the tracker where each man went, so the next look is matched to the right one, and it drops everything the moment the shot changes.
- How it was measured: a frame code stamped into the test video, every drawn ring logged with the video frame on screen at that moment, and its distance to the nearest detected person (within half a body width counts). 2 processor cores, no graphics card: 18% before, 42% after. The same with the video at a third of its speed, standing in for a computer three times faster: 49% before, 73% after. The finder's own sightings score about 80% on that ruler. The ruler asks for a person, not the right person.
- Known to remain: a referee sometimes gets a ring; men bunched under the basket can swap; on a very slow computer fast breaks still slip.

## Showing up every time, and speed (23 December 2026, second pass)

- Why nothing showed over the highlights: no court found meant no rings at all; refusing, or sharing a window or the whole screen instead of the tab, stopped it without a word (Safari and Firefox offer only those); and a lost court wiped every player.
- No court found: `film-worker.js` now follows the players on a stand-in floor (`looseOf`, `fitLoose`; `loose: 1` in a result). Rings, teams and numbers work; the digital court, spots in feet and shooting need the real court, so they stay off. `?nocourt` on the worker's address forces it for tests.
- Sharing: asked for straight on the click; tab, window or screen all work (`locate()` in `highlight-track.js` finds the video from four small coloured squares). A line on the video says what's happening. The choice is remembered. `fetchAhead()` downloads the tracker's files while the video starts.
- `film-fast.js` (built from `scripts/film/fast` with `build.sh`): the court and camera arithmetic in WebAssembly; the JavaScript versions remain as the fallback.
- One player finder everywhere (`ba-players.onnx`). Against `yolo11s-1024.onnx` on the two labelled clips it found 94% / 96% of the men, against 83% / 92%, in about an eighth of the time. Both clips were in its training footage, so expect less on new arenas.
- Film Room on a slow computer: every other picture gets the full look, and film-lock.js carries the players across the one between, checked from both sides.
- Numbers: a number read stays with its player through crowds and missed looks (up to 22 s), and each lineup is remembered over a cut. After a cut he still has to show it again before it's drawn.
- Measured on the two labelled clips, 2 processor cores, no graphics card. Film Room: 181 / 176 ms a picture before, 97 / 93 after; men found 86% / 97% before, 91% / 93% after; IDF1 73% / 94% before, 84% / 84% after; numbers right 93% / 99% before, 92% / 99% after. Live with no court found: men found 85% / 91%, numbers right 91% / 99% (nothing was drawn before). Runs vary by a few points: when the first looks take one man for a referee it can last a few seconds.
- Not measured: the real YouTube page, a computer with a graphics card, Safari, Firefox.

## Measured on the owner's own laptop (23 December 2026, third pass)

A 6-core Lenovo with AMD graphics built into the processor (Windows, Chrome), through the Claude app's browser pane while it was hidden, so slower than in front:

- One look at the players: 91 ms on the graphics chip, 300 to 500 ms on the processor with one core (the site isn't cross-origin isolated).
- Blacktop: 42 to 89 ms a frame on High. 12 lights worked out for every pixel were the biggest cost.
- 36 videos indexed that day, none with tracking kept.

What changed:

- `engine.html` + `docs/_headers`: the tracker's workers start in an unseen page served with `Document-Isolation-Policy: isolate-and-credentialless`, so several cores share one look (Chrome and Edge 137 or newer). Nothing else on the site is served differently. `Line` in `ba-track.js` falls back to a plain worker.
- The processor is asked first, the graphics chip only when it takes under 14 ms: the chip has the video to draw. Two of three looks are at the band the players stand in (`band()`), cut on the finder's 32-pixel grid. `ba-players-s.onnx` (448 x 256, taught at that size) is the fallback for a slow computer.
- While a video is tracked the page's looping decorations hold still (`calm`).
- Square outlines (`paint.box`), their size steadied; the Film Room shows the real video playing evenly behind the tracker instead of one tracked picture at a time.
- Numbers: `Ten.again()` keeps each numbered player's look (hair, skin, legs, height) and knows him again after a cut, only on a clear match. On the test cut, numbers shown rightly in the second second: 23% before, 44% after; wrong ones 0% (1% to 3% from the fifth second on, as before).
- Shared tracking is kept a minute at a time, packed by the browser (`worker/src/track.js`, `trk4:`). The old way unpacked and rewrote the whole recording on each upload; most likely past a free Worker's 10 ms of computing, though the server's own logs weren't seen. The indexer now says how many minutes are saved, or why not, and goes back over indexed videos that have no tracking.
- Live scores on the two labelled clips, 2 cores: men found 90% / 96%, IDF1 81% / 86%, numbers right 97% / 99%. Whole-picture looks: 92% / 94%, 83% / 90%, 99% / 99%.
- Not measured: the new version on that laptop, the real YouTube page.

## Christmas pass (25 December 2026)

Measured on the live site from the owner's laptop first: the tracker took 10.6 s to start and picked the small finder; nothing had been saved since 24 December (KV's 1,000 writes a day were used up); on a computer without a fast graphics card the ball was never found at all, so passes, touches and shots stayed at zero.

- Start: the processor's finder is timed by its best run, and the graphics chip is only tried when that is over 330 ms. 2.6 s here on two cores, with the full finder.
- Storage: `worker/src/track.js` keeps tracking in Supabase (`supabase/schema-16.sql`: table `hl_track`, private bucket `hl-tracks`), KV as before when that isn't set up. A failed save says why.
- The ball: `film-ball.js`, a worker of its own on the processor. `ball-2.onnx` is two nets that have to agree: the old `ball.onnx`, and a new one with a wider view trained on hand-checked spots, their look-alikes (heads, shoes, hands) and drawn balls. On 105 held-out pictures of one arena, 21 spots scored 0.5 or more and about 18 were the ball; the old net alone, on 52 of them, about 9 of 14. Placed in 25 of the 181 pictures of the two labelled clips after `ballPath()`, none before; short gaps are filled in. Needs more than three cores. Its answers arrive late, as `late: { i, L }`, for picture i.
- `ballPath()` in `film-analytics.js` picks the ball's way through each shot of the game from every spot seen, the camera's motion taken out by the court. Heads and shoes still get in at times.
- New stats: who guards whom and how closely, how open each shot was, how it came, what such a look usually brings, contests, paint touches, drives, points allowed, spacing. Film Room: "Defense & shot quality" and Matchups (CSV). Digital court: a line from each defender to his man, "On the ball", three columns, Matchups (CSV). Expected points are typical rates by distance moved by the defender's distance, not a fitted model. `film-analytics.test.js` checks them on a made-up play; the two labelled clips hold no complete shot to check them on.
- Blacktop: 4v4 and 5v5 (pick-up players fill in: the game has only a few stars a team), the 3-point contest (`Contest`), faces that blink, smile, strain and shout (morphs `x_blink`, `x_smile`, `x_hard`, `x_open` and teeth, from MakeHuman's CC0 expression shapes), soft hair edges, jerseys that hang straight.
- Live scores on the two labelled clips: men found 90% / 96%, IDF1 81% / 86%, numbers right 97% / 99%, the same as before.
- Not measured: this version on that laptop, the real YouTube page, saving to the real Supabase.
