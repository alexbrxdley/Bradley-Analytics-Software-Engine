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
