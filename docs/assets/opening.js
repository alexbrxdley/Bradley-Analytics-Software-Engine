/* The opening: the logo as solid metal, spinning and locking together, before the app (or the website, once it's been added
   to a phone's or computer's home screen) shows. It was rendered once, ahead of time (tools/opening/open.py), so a phone
   only has to play it: nothing the app does while it starts can slow it down.
   Low Power Mode on an iPhone doesn't let a video start by itself: then the same thing plays as a moving picture.
   Once each time the app is opened; a tap skips it; Settings > Opening animation turns it off. */
(function () {
  "use strict";
  var H = document.documentElement, app = /^\/ba-app(\/|$)/.test(location.pathname), on = true, done = false;
  function own() { try { return window.top === window && (navigator.standalone === true || matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: fullscreen)").matches) && !/BradleyAnalyticsApp/.test(navigator.userAgent); } catch (e) { return false; } }
  function boot() { if (document.body) document.body.classList.remove("booting"); else document.addEventListener("DOMContentLoaded", boot); }
  if (!app && !own()) return;
  try { on = JSON.parse(localStorage.getItem("baapp:splash") || "true") !== false; } catch (e) {}
  try { if (sessionStorage.getItem("baapp:opened")) on = false; sessionStorage.setItem("baapp:opened", "1"); } catch (e) {}
  if (!on) { boot(); return; }
  var B = "/assets/opening/", V = "?v=2", calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var css = document.createElement("style");
  css.textContent = ".ba-open{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;background:#000;opacity:1;transition:opacity .36s ease;touch-action:none}.ba-open>div{position:relative;width:min(94vw,76vh,560px);aspect-ratio:1;transition:transform .42s cubic-bezier(.4,0,.2,1)}" +
    ".ba-open :is(img,video){position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block}.ba-open.out{opacity:0;pointer-events:none}.ba-open.out>div{transform:scale(1.08)}.ba-open .in{animation:baOpenIn .3s ease both}@keyframes baOpenIn{from{opacity:0}}";
  (document.head || H).appendChild(css);
  var box = document.createElement("div"), pic = document.createElement("div"); box.className = "ba-open"; box.setAttribute("aria-hidden", "true"); box.appendChild(pic); H.appendChild(box);
  function end() { if (done) return; done = true; box.classList.add("out"); boot(); setTimeout(function () { box.remove(); css.remove(); }, 440); }
  function put(el) { pic.textContent = ""; pic.appendChild(el); return el; }
  function still() { if (done) return; var i = new Image(); i.className = "in"; i.src = B + "still.webp" + V; put(i); setTimeout(end, 1100); }
  function moving() {                                              // (the moving picture)
    if (done) return; var i = new Image(), go = function () { if (done) return; clearTimeout(late); put(i); setTimeout(end, 2560); }, late = setTimeout(function () { i.onload = null; still(); }, 2200);
    i.onload = go; i.onerror = function () { clearTimeout(late); still(); }; i.src = B + "open.webp" + V;
  }
  function film() {
    var v = document.createElement("video"), state = 0; v.muted = true; v.defaultMuted = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.setAttribute("muted", ""); v.disablePictureInPicture = true;
    function no() { if (state === 2 || done) return; state = 2; try { localStorage.setItem("ba:openpic", String(Date.now())); } catch (e) {} moving(); }
    var late = setTimeout(function () { if (state === 0) { state = 2; still(); } }, 2400);
    fetch(B + "open.mp4" + V).then(function (r) { if (!r.ok) throw 0; return r.blob(); }).then(function (b) {
      if (state || done) return; clearTimeout(late); state = 1; v.src = URL.createObjectURL(new Blob([b], { type: "video/mp4" })); put(v); v.onended = end; v.onerror = no;
      var p = v.play(); if (p && p.catch) p.catch(no);
      setTimeout(function () { if (state === 1 && !done && v.currentTime < 0.05) no(); }, 700); setTimeout(function () { if (state === 1) end(); }, 4200);
    }).catch(function () { clearTimeout(late); if (!state) { state = 2; still(); } });
  }
  box.addEventListener("pointerdown", end);
  if (calm) still();
  else { var saver = 0; try { saver = +localStorage.getItem("ba:openpic") || 0; } catch (e) {} if (Date.now() - saver < 6 * 36e5) moving(); else film(); }
})();
