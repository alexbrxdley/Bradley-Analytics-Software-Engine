"""Runs the Highlight Indexer (docs/indexer.html) by itself, on a computer in the cloud: every NBA highlight video is
cut into its single plays and each play matched to the play-by-play, with nobody at a computer.

Opens https://www.bradley-analytics.com/indexer.html?auto=1 in Google Chrome (on a virtual screen: xvfb). Where a
person would share the tab, Chrome's own screencast of the page is handed to it instead (the same pictures). The video plays in
YouTube's own embedded player and only its rectangle is read, as numbers (where each play starts and ends); nothing is
downloaded or kept. The page saves each video's plays to the site's server as it goes (/hlidx/<videoId>), newest games
first, so a run that's stopped early has still saved everything it finished.

    python3 scripts/auto_index.py [minutes]        (default 320: GitHub's limit for one job is 6 hours)

Run by .github/workflows/index-highlights.yml.
"""
import asyncio
import os
import sys
import time

from playwright.async_api import async_playwright

SITE = os.environ.get("SITE_URL", "https://www.bradley-analytics.com").rstrip("/")
MINUTES = float(sys.argv[1]) if len(sys.argv) > 1 else 320
ARGS = [
    "--autoplay-policy=no-user-gesture-required",
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    "--window-size=1600,1000",
]


async def main():
    end = time.time() + MINUTES * 60
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel=os.environ.get("CHROME_CHANNEL", "chrome"), headless=False, args=ARGS)
        page = await browser.new_page(viewport={"width": 1560, "height": 940})
        page.on("console", lambda m: m.type == "error" and print("  [page]", m.text[:200], flush=True))
        # The page is told it's an automatic run: instead of asking to share its tab, it takes the browser's own
        # screencast of the page (the same pictures), handed in here one by one.
        await page.add_init_script("window.__hlFeedMode = true;")
        cdp = await page.context.new_cdp_session(page)

        async def frame(ev):
            try:
                await page.evaluate("b => window.__hlFrame && window.__hlFrame(b)", ev["data"])
            except Exception:  # noqa: BLE001
                pass
            try:
                await cdp.send("Page.screencastFrameAck", {"sessionId": ev["sessionId"]})
            except Exception:  # noqa: BLE001
                pass

        cdp.on("Page.screencastFrame", lambda ev: asyncio.ensure_future(frame(ev)))
        await page.goto(SITE + "/indexer.html?auto=1", wait_until="domcontentloaded")
        await cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 85, "maxWidth": 1280, "maxHeight": 800, "everyNthFrame": 1})
        last, idle_since, first = "", None, True
        while time.time() < end:
            await asyncio.sleep(20)
            try:
                st = await page.evaluate("window.__hlAuto ? window.__hlAuto() : null")
            except Exception as e:  # noqa: BLE001
                print("page not answering:", e, flush=True)
                continue
            if not st:
                continue
            if first:
                first = False
                print(f"{st['games']} videos, {st['done']} already indexed", flush=True)
            if st["state"] != last:
                last = st["state"]
                print(time.strftime("%H:%M:%S"), f"[{st['saved']} saved, {st['queue']} waiting]", last[:220], flush=True)
            # nothing left and nothing running for 15 minutes: done for this run
            if not st["running"] and st["queue"] == 0:
                idle_since = idle_since or time.time()
                if time.time() - idle_since > 900:
                    break
            else:
                idle_since = None
        st = (await page.evaluate("window.__hlAuto ? window.__hlAuto() : null")) or {}
        print(f"Done: {st.get('saved', 0)} videos indexed this run; {st.get('queue', 0)} still waiting for the next run.")
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
