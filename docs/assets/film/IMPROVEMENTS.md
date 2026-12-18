# Bradley Analytics Film Room — tracking update

## Included in this build

### Tip-off / starting-lineup identity anchors
- The calibration step now includes a starting-lineup assignment control backed by the signed-in team's registered roster.
- Select a roster member, arm the assignment, and click inside that player's detected box on the calibration frame.
- Assignments are restricted to one shared frame so a player box from one moment is not accidentally matched against detections from another moment.
- The selected roster jersey number and team are sent to the tracking worker as a manual identity anchor.
- The worker matches the selected box to its tracked detection by bounding-box IoU and pins the number/team to that player's tracking slot. This provides an identity source even when jersey OCR cannot read the number.
- Reassigning the same roster member replaces the earlier assignment. A duplicate number on the same team is cleared from the other slot rather than displayed twice.
- The assignments are saved inside the calibration data with the film session.

### Runtime/cache
- Worker URL version advanced to `v=7` so browsers do not continue using the previous cached worker implementation.

## How to use the lineup assignment
1. Open a game from Film Room.
2. In calibration, seek to the opening tip-off (or another clear frame showing the five starters).
3. Set the tip-off time, calibrate the court, and wait until the player detections appear.
4. Choose a roster member, click **Click a player on the video**, then click inside that player's detected box.
5. Repeat for each starter, without changing the video frame between assignments.
6. Continue to tracking. The manually assigned roster number is authoritative for the matched tracking slot; OCR remains useful for players who were not manually assigned and for later verification.

## Validation performed
- JavaScript syntax validation (`node --check`) for `film.js` and `film-worker.js`.
- Source assertions confirming the assignment UI, worker message, saved calibration payload, manual slot binding, and worker cache-version bump are present.
- ZIP integrity test after packaging.

## Important limitations
- This is a browser-side tracking feature. It has not been validated against the user's authenticated Hudl session, production Supabase project, or a full-length live browser/GPU run in this environment.
- A manual assignment can only anchor a player if the detector finds that player on the selected frame and the tracked box overlaps the clicked box sufficiently. If a player is occluded or not detected, retry on a clearer frame.
- This build does not claim perfect player detection, automatic substitution recognition, or event-level statistical accuracy. Video-only assists, rebounds, steals, blocks and other events still require validation before being treated as official statistics.

## Added on top of this build (Bradley Analytics update 15)
Everything above is kept. Added:
- **Starting five, finished:** the calibration step now has the controls the assignment code expected (pick a roster player, "Click a player on the video", Clear). The named starters' names are drawn under them on the frame. The tracker now follows the clicked player's box until he has a place, instead of giving up when he has moved. The roster's team is never relabelled by the click (the tracker's own team naming is kept), and a coach-named number is never overturned by a jersey read or the end-of-film clean-up.
- **"Who is he?" on a saved film:** a coach clicks any player, picks him from the roster (or types a number), and he's that player for the whole film: his card, photo, stats. It's saved with the film.
- **Kept from update 13/14 (merged, not replaced):** exact frame timing (frames taken when the browser presents them); the end-of-film clean-up (referee and bench stretches dropped, swapped stretches put back, one number per player); hair, skin, legs and height matching for teammates and crossings; smooth saved-film rings between tracked frames; jersey look-alike letters read as digits; 1920-pixel tracking frames; roster photo preferred on the hover card.
- **Fix:** films never calibrated still count their players (only calibrated films use "no court known = off the court").

## Added on top of this build (Bradley Analytics update 16)
Everything above is kept. Added:
- **Normal-speed playback while tracking:** the film in "3. Track" now always plays at 1x. The old code slowed the video to half or quarter speed whenever tracking fell behind. Now, when tracking falls behind, it skips the expensive extras (pose, thumbnails, the slow text reader) on those frames and keeps up, and the film never slows down. Uploaded video files can also be watched at normal speed while they're tracked (the default). "Every frame, as fast as this device can" is still there for the most detail.
- **Our own jersey-number reader (`models/jersey-num.onnx`):** a small network trained only on jersey numbers. It was trained on hundreds of thousands of rendered chests: 60 fonts, every jersey and number colour, outlines, cloth folds, turned bodies, arms in the way, motion blur, TV compression, and numbers only 7 pixels tall. It reads every clean player on the floor every frame (about 1 ms a player) and says how sure it is. For our team, only our roster's numbers count as answers. The general text reader still runs, but its answer is thrown out whenever our reader rules it out. On real broadcast frames, single frames, the two together read 21 of 35 visible numbers with **0 wrong**; before, the text reader alone read 11 to 18 with 2 to 6 wrong. Across a film, each player's reads add up, so he gets his number once he has shown it clearly a few times.
- **Referees:**
  - A striped shirt is now recognized by its texture: vertical stripes survive averaging the torso down its columns.
  - A grey shirt over black trousers, unlike both teams' jerseys, counts as a referee too (the stripes are too small to see on a wide high-school camera). Both cues are skipped if a team dresses like that itself.
  - In calibration, "Not a player (a referee, a coach)" in the player list marks anyone the tracker took for a player. He's left out all game, including his new boxes after a crossing.
  - On a saved film, the "Who is he?" box has a **Not a player** button, which removes him (no ring, no stats).
