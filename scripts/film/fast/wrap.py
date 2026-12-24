import base64,sys
b=base64.b64encode(open(sys.argv[1],'rb').read()).decode()
open(sys.argv[2],'w').write('''/* Bradley Video Tracking Software: the court and camera maths, compiled (made by scripts/film/fast/build.sh from fast.c).
   root.BAFast is the module's exports, or null in a browser without WebAssembly SIMD: film-find.js and film-worker.js then
   use their own versions. */
(function (root) {
  "use strict";
  try {
    var s = "%s";
    var a = atob(s), u = new Uint8Array(a.length); for (var i = 0; i < a.length; i++) u[i] = a.charCodeAt(i);
    root.BAFast = new WebAssembly.Instance(new WebAssembly.Module(u), {}).exports;
  } catch (e) { root.BAFast = null; }
})(typeof self !== "undefined" ? self : globalThis);
'''%b)
print(len(b))
