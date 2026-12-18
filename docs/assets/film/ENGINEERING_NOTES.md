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
