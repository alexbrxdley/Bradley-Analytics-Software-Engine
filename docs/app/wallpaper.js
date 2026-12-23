/* The app's wallpapers, lit like real surfaces: tilt the phone and the light moves across them (a mouse does it on a
   computer). Drawn with WebGL -- each wallpaper is a surface with real bumps (a normal map) and a material (how dark,
   how metallic, how glossy), lit by a key light, a warm light in the app's accent colour and a cool one, all of which
   follow the tilt -- so the shine slides over the edges the way it would on the real thing. Redrawn only when the tilt
   changes.

   Wallpapers:
     logo      (the default) the Bradley Analytics logo as a 3D badge of matte-black metal, raised off a gradient black
               background, with a soft shadow that moves away from the light; flat until tilted, then the bevels catch the
               light and the faces sheen over in gold and silver
     parquet   black parquet: squares of five lacquered planks, silver seams
     titanium  brushed titanium
     honeycomb a raised metal honeycomb
     plain     the gradient black alone

   BAWall.start(canvas, { kind, accent: [r, g, b] (0-1) }) -> { set(kind), accent(rgb), tilt(x, y), resize(), kinds }
   x and y run -1..1 (left/right, toward/away). Returns null where WebGL isn't available (the page keeps its CSS gradient). */
(function () {
  "use strict";
  var KINDS = [["logo", "3D logo"], ["parquet", "Black parquet"], ["titanium", "Brushed titanium"], ["honeycomb", "Honeycomb"], ["plain", "Plain"]];
  // material: albedo comes from the texture; metal (0-1), shine (specular exponent), tile (css px per texture repeat)
  var MAT = {
    logo: { metal: 0.62, shine: 46, env: 1.0 },
    parquet: { metal: 0.22, shine: 70, env: 0.55, tile: 200 },
    walnut: { metal: 0.18, shine: 70, env: 0.5, tile: 200 },
    carbon: { metal: 0.45, shine: 34, env: 0.8, tile: 64 },
    titanium: { metal: 0.85, shine: 22, env: 0.7, tile: 240 },
    honeycomb: { metal: 0.8, shine: 40, env: 1.0, tile: 90 },
    plain: { metal: 0, shine: 1, env: 0 }
  };

  var VS = "attribute vec2 p; varying vec2 v; void main(){ v = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }";
  var FS = [
    "precision highp float;",
    "varying vec2 v;",
    "uniform vec2 uRes; uniform vec2 uTilt; uniform float uKind; uniform sampler2D uN; uniform sampler2D uA;",
    "uniform vec4 uLogo; uniform float uTile; uniform vec3 uAcc; uniform float uShine; uniform float uMetal; uniform float uEnv; uniform float uDpr;",
    "float hash(vec2 q){ return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }",
    // the room the surface reflects: a soft white key light, a warm band in the accent colour and a cool blue-silver
    // band; all of them slide as the phone tilts
    "vec3 env(vec3 r, vec2 t){",
    "  float key = exp(-pow((r.x * 0.7 + r.y * 0.7 - 0.05 + t.x * 0.6 - t.y * 0.5) * 3.6, 2.0));",
    "  float warm = exp(-pow((r.x - 0.32 - t.x * 0.7) * 4.2, 2.0)) * 0.9;",
    "  float cool = exp(-pow((r.y + 0.3 + t.y * 0.7) * 4.2, 2.0)) * 0.6;",
    "  return vec3(0.92, 0.93, 0.96) * key + uAcc * warm + vec3(0.62, 0.72, 0.9) * cool;",
    "}",
    "void main(){",
    "  vec2 px = vec2(v.x, 1.0 - v.y) * uRes;",
    "  vec2 par = -uTilt * 16.0 * uDpr;",                                   // (the surface drifts a little: depth)
    "  vec2 c = (px - uRes * 0.5) / uRes.y;",
    "  float g = smoothstep(1.05, 0.0, length(c - vec2(uTilt.x * 0.1, -0.18 - uTilt.y * 0.1)));",
    "  vec3 bg = mix(vec3(0.0), vec3(0.085, 0.085, 0.095), g);",
    "  vec3 n = vec3(0.0, 0.0, 1.0); vec3 alb = bg; float m = 0.0; float sh = 0.0;",
    "  if (uKind > 0.5 && uKind < 1.5) {",
    "    vec2 q = (px + par - uLogo.xy) / uLogo.zw;",
    "    if (q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0) { vec4 N = texture2D(uN, q); m = N.a; n = normalize(N.xyz * 2.0 - 1.0); alb = texture2D(uA, q).rgb; }",
    "    vec2 qs = q - vec2(-uTilt.x, uTilt.y) * 0.03 - vec2(0.0, 0.022);",     // (the shadow falls away from the light)
    "    if (qs.x > 0.0 && qs.y > 0.0 && qs.x < 1.0 && qs.y < 1.0) sh = texture2D(uA, qs).a;",
    "  } else if (uKind > 1.5) {",
    "    vec2 q = (px + par) / uTile;",
    "    vec4 N = texture2D(uN, q); n = normalize(N.xyz * 2.0 - 1.0); alb = texture2D(uA, q).rgb; m = 1.0;",
    "  }",
    "  float tilt = clamp(length(uTilt) * 1.25, 0.0, 1.0);",
    // (the eye looks at the middle of the screen, so the room's reflection sweeps across a flat face as a gradient)
    "  vec3 V = normalize(vec3(-c.x * 0.6, c.y * 0.6, 1.0));",
    "  vec3 L = normalize(vec3(-uTilt.x * 0.9, uTilt.y * 0.9, 0.75));",
    "  vec3 H = normalize(L + V);",
    "  float diff = max(dot(n, L), 0.0);",
    "  float sp = pow(max(dot(n, H), 0.0), uShine) * (0.05 + 0.75 * tilt);",
    "  vec3 R = reflect(-V, n);",
    "  vec3 e = env(R, uTilt) * uEnv;",
    "  float edge = clamp((1.0 - n.z) * 3.0, 0.0, 1.0);",                   // (bevels and grooves catch more of the room)
    "  vec3 lit = alb * (0.35 + 0.65 * diff) + mix(vec3(sp) * 0.8, vec3(sp) * e * 1.3, uMetal)",
    "           + e * uMetal * (0.025 + 0.2 * tilt + edge * (0.34 + 0.9 * tilt));",
    "  vec3 col = mix(bg * (1.0 - sh * 0.75), lit, m);",
    "  col += (hash(px) - 0.5) / 255.0;",                                    // (no banding in the dark gradient)
    "  gl_FragColor = vec4(col, 1.0);",
    "}"].join("\n");

  // ------------------------------------------------------------ textures (made once each, in the phone)
  function blur(src, w, h, r, passes) {                    // box blur, both ways, a few times (about a Gaussian)
    var a = new Float32Array(src), b = new Float32Array(w * h);
    for (var p = 0; p < passes; p++) {
      for (var y = 0; y < h; y++) {                        // across
        var row = y * w, acc = 0;
        for (var x = -r; x <= r; x++) acc += a[row + Math.min(w - 1, Math.max(0, x))];
        for (x = 0; x < w; x++) {
          b[row + x] = acc / (2 * r + 1);
          acc += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
        }
      }
      for (x = 0; x < w; x++) {                            // down
        acc = 0;
        for (y = -r; y <= r; y++) acc += b[Math.min(h - 1, Math.max(0, y)) * w + x];
        for (y = 0; y < h; y++) {
          a[y * w + x] = acc / (2 * r + 1);
          acc += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
        }
      }
    }
    return a;
  }
  function normals(hgt, w, h, k, wrap) {                   // a height map -> RGB normals (0-255)
    var out = new Uint8Array(w * h * 4);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var xl = wrap ? (x - 1 + w) % w : Math.max(0, x - 1), xr = wrap ? (x + 1) % w : Math.min(w - 1, x + 1);
      var yu = wrap ? (y - 1 + h) % h : Math.max(0, y - 1), yd = wrap ? (y + 1) % h : Math.min(h - 1, y + 1);
      var dx = (hgt[y * w + xr] - hgt[y * w + xl]) * k, dy = (hgt[yd * w + x] - hgt[yu * w + x]) * k;
      var l = Math.sqrt(dx * dx + dy * dy + 1), i = (y * w + x) * 4;
      // (texture rows run top to bottom and so does screen y here: "up" on the surface is -y)
      out[i] = Math.round((-dx / l * 0.5 + 0.5) * 255); out[i + 1] = Math.round((dy / l * 0.5 + 0.5) * 255); out[i + 2] = Math.round((1 / l * 0.5 + 0.5) * 255); out[i + 3] = 255;
    }
    return out;
  }
  function rnd(seed) { var s = seed; return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
  function loadImg(u) { return new Promise(function (res, rej) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = rej; im.src = u; }); }
  function alphaOf(im, S) {
    var c = document.createElement("canvas"); c.width = c.height = S;
    var x = c.getContext("2d"); x.drawImage(im, 0, 0, S, S);
    return x.getImageData(0, 0, S, S).data;
  }

  // the logo: three layers of the real logo (the disc with its ring, the ball's lines, the letters) stacked into a badge
  function logoTex(base) {
    var S = 768;
    return Promise.all(["under", "ball", "letters"].map(function (n) { return loadImg(base + "assets/ba-logo-962-" + n + ".webp"); })).then(function (ims) {
      var U = alphaOf(ims[0], S), B = alphaOf(ims[1], S), T = alphaOf(ims[2], S), N = S * S;
      var hgt = new Float32Array(N), mask = new Float32Array(N), ring = new Float32Array(N), lett = new Float32Array(N);
      for (var i = 0; i < N; i++) {
        var j = i * 4, ua = U[j + 3] / 255, lum = (U[j] + U[j + 1] + U[j + 2]) / 765, ba = B[j + 3] / 255, ta = T[j + 3] / 255;
        var r = ua * Math.max(0, (lum - 0.3) / 0.5);                       // (the silver ring round the disc)
        ring[i] = Math.min(1, r); lett[i] = ta;
        hgt[i] = Math.max(ua * (0.3 + 0.28 * ring[i]), ba * 0.66, ta * 1.0);
        mask[i] = Math.max(ua, ba, ta);
      }
      var soft = blur(hgt, S, S, 2, 2);                    // (rounded bevels)
      var nrm = normals(soft, S, S, 7.5, false);
      var shadow = blur(mask, S, S, 9, 3);
      var alb = new Uint8Array(N * 4), R = rnd(11);
      for (i = 0; i < N; i++) {
        var j2 = i * 4, base0 = 0.05 + 0.02 * lett[i] + 0.06 * ring[i] + (R() - 0.5) * 0.012;
        var v = Math.round(Math.max(0, Math.min(1, base0)) * 255);
        alb[j2] = v; alb[j2 + 1] = v; alb[j2 + 2] = Math.round(v * 1.04); alb[j2 + 3] = Math.round(Math.min(1, shadow[i] * 1.2) * 255);
        nrm[j2 + 3] = Math.round(mask[i] * 255);
      }
      return { w: S, h: S, n: nrm, a: alb, wrap: false };
    });
  }
  // parquet: squares of five planks, each square turned against its neighbours; lacquered, with grain and seams
  function parquetTex(walnut) {
    var S = 512, sq = 256, pl = sq / 5, N = S * S, R = rnd(walnut ? 5 : 7);
    var hgt = new Float32Array(N), alb = new Uint8Array(N * 4);
    var tones = walnut ? [[0.16, 0.10, 0.06], [0.19, 0.12, 0.07], [0.14, 0.09, 0.05], [0.21, 0.14, 0.08], [0.17, 0.11, 0.065]]
                       : [[0.075, 0.075, 0.08], [0.09, 0.09, 0.095], [0.065, 0.065, 0.07], [0.1, 0.1, 0.105], [0.082, 0.082, 0.087]];
    var plank = [], grainSeed = [];
    for (var k = 0; k < 40; k++) { plank.push(R()); grainSeed.push(R() * 100); }
    for (var y = 0; y < S; y++) for (var x = 0; x < S; x++) {
      var sx = Math.floor(x / sq), sy = Math.floor(y / sq), turned = (sx + sy) % 2 === 1;
      var lx = x % sq, ly = y % sq, across = turned ? ly : lx, along = turned ? lx : ly;
      var pi = Math.floor(across / pl), inP = across - pi * pl;
      var dEdge = Math.min(inP, pl - inP, along, sq - along);             // (to the plank's nearest edge)
      var bevel = Math.min(1, dEdge / 2.2);
      var id = (sx * 2 + sy) * 5 + pi, t = tones[(pi + sx * 2 + sy) % 5];
      var grain = Math.sin((across * 0.9 + Math.sin(along * 0.035 + grainSeed[id]) * 3.5) * 0.85 + grainSeed[id]) * 0.5 + 0.5;
      hgt[y * S + x] = bevel * (0.92 + 0.08 * plank[id]) - grain * 0.035;
      var shade = 0.92 + plank[id] * 0.16 - grain * 0.08, i = (y * S + x) * 4;
      alb[i] = Math.round(Math.min(1, t[0] * shade) * 255); alb[i + 1] = Math.round(Math.min(1, t[1] * shade) * 255); alb[i + 2] = Math.round(Math.min(1, t[2] * shade) * 255); alb[i + 3] = 255;
    }
    return { w: S, h: S, n: normals(blur(hgt, S, S, 1, 1), S, S, 5, true), a: alb, wrap: true };
  }
  function carbonTex() {
    var S = 256, cell = 32, N = S * S, hgt = new Float32Array(N), alb = new Uint8Array(N * 4);
    for (var y = 0; y < S; y++) for (var x = 0; x < S; x++) {
      var cx = Math.floor(x / cell), cy = Math.floor(y / cell), horiz = (cx + cy) % 2 === 0;
      var u = (horiz ? y : x) % cell / cell, w = (horiz ? x : y) % cell / cell;
      var tow = Math.sin(u * Math.PI);                                     // (a tow's round back)
      var fib = Math.sin((horiz ? y : x) * 2.6) * 0.04;
      hgt[y * S + x] = tow * (0.75 + 0.25 * Math.sin(w * Math.PI)) + fib;
      var v = Math.round((0.045 + tow * 0.035) * 255), i = (y * S + x) * 4;
      alb[i] = v; alb[i + 1] = v; alb[i + 2] = Math.round(v * 1.08); alb[i + 3] = 255;
    }
    return { w: S, h: S, n: normals(hgt, S, S, 3, true), a: alb, wrap: true };
  }
  function titaniumTex() {
    var S = 512, N = S * S, R = rnd(3), hgt = new Float32Array(N), alb = new Uint8Array(N * 4), line = new Float32Array(S);
    for (var y = 0; y < S; y++) line[y] = R();
    var sm = blur(line, 1, S, 1, 1);
    for (y = 0; y < S; y++) for (var x = 0; x < S; x++) {
      var s = sm[y] * 0.6 + R() * 0.08, i = (y * S + x) * 4;
      hgt[y * S + x] = s * 0.25;
      var v = Math.round((0.1 + s * 0.05) * 255);
      alb[i] = v; alb[i + 1] = Math.round(v * 1.01); alb[i + 2] = Math.round(v * 1.05); alb[i + 3] = 255;
    }
    return { w: S, h: S, n: normals(hgt, S, S, 4, true), a: alb, wrap: true };
  }
  function honeyTex() {
    // (a tile that repeats: 3 columns and 4 rows of cells on a hexagonal lattice; each cell is raised, with a groove
    // where it meets its neighbours -- the line halfway between two cell centres)
    var S = 256, N = S * S, hgt = new Float32Array(N), alb = new Uint8Array(N * 4), w = S / 3, hh = S / 4, pts = [];
    for (var cx = -1; cx <= 3; cx++) for (var cy = -1; cy <= 4; cy++) pts.push([cx * w + (Math.abs(cy) % 2 ? w / 2 : 0), cy * hh]);
    for (var y = 0; y < S; y++) for (var x = 0; x < S; x++) {
      var d1 = 1e9, d2 = 1e9;
      for (var k = 0; k < pts.length; k++) {
        var dx = x - pts[k][0], dy = y - pts[k][1], d = Math.sqrt(dx * dx + dy * dy);
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
      }
      var e = (d2 - d1) / 2, rim = Math.min(1, Math.max(0, (e - 1.5) / 5));
      hgt[y * S + x] = rim * (0.9 + 0.1 * Math.cos(d1 / w * 3.0));
      var v = Math.round((0.045 + 0.035 * rim) * 255), i = (y * S + x) * 4;
      alb[i] = v; alb[i + 1] = v; alb[i + 2] = Math.round(v * 1.05); alb[i + 3] = 255;
    }
    return { w: S, h: S, n: normals(blur(hgt, S, S, 1, 1), S, S, 6, true), a: alb, wrap: true };
  }

  // ------------------------------------------------------------ the renderer
  function start(canvas, opts) {
    opts = opts || {};
    var gl = null;
    try { gl = canvas.getContext("webgl", { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: "low-power" }) || canvas.getContext("experimental-webgl"); } catch (e) {}
    if (!gl) return null;
    function sh(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
    var pr = gl.createProgram();
    try { gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); } catch (e) { return null; }
    gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
    gl.useProgram(pr);
    var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(pr, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    var U = {}; ["uRes", "uTilt", "uKind", "uN", "uA", "uLogo", "uTile", "uAcc", "uShine", "uMetal", "uEnv", "uDpr"].forEach(function (n) { U[n] = gl.getUniformLocation(pr, n); });
    gl.uniform1i(U.uN, 0); gl.uniform1i(U.uA, 1);
    var texN = gl.createTexture(), texA = gl.createTexture();
    var base = opts.base || "/", kind = opts.kind || "logo", acc = opts.accent || [0.96, 0.83, 0.44], tx = 0, ty = 0, dirty = true, ready = false, cache = {}, dpr = 1;
    function upload(t) {
      [[texN, t.n], [texA, t.a]].forEach(function (p, k) {
        gl.activeTexture(k ? gl.TEXTURE1 : gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, p[0]);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, t.w, t.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, p[1]);
        if (t.wrap) {
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
          gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        } else {
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        }
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      });
    }
    function make(k) {
      if (!cache[k]) cache[k] = k === "logo" ? logoTex(base) : Promise.resolve().then(function () {
        return k === "parquet" ? parquetTex(false) : k === "walnut" ? parquetTex(true) : k === "carbon" ? carbonTex() : k === "titanium" ? titaniumTex() : k === "honeycomb" ? honeyTex() : null;
      });
      return cache[k];
    }
    function set(k) {
      if (!MAT[k]) k = "logo";
      kind = k; ready = k === "plain";
      if (k === "plain") { dirty = true; return Promise.resolve(); }
      return make(k).then(function (t) { if (kind !== k || !t) return; upload(t); ready = true; dirty = true; }).catch(function () { kind = "plain"; ready = true; dirty = true; });
    }
    function resize() {
      dpr = Math.min(1.5, window.devicePixelRatio || 1);
      var w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
      if (w && h && (canvas.width !== w || canvas.height !== h)) { canvas.width = w; canvas.height = h; }
      dirty = true;
    }
    function draw() {
      if (Math.abs(canvas.clientHeight * dpr - canvas.height) > 2 || Math.abs(canvas.clientWidth * dpr - canvas.width) > 2) resize();
      var W = canvas.width, H = canvas.height, m = MAT[kind] || MAT.plain;
      gl.viewport(0, 0, W, H);
      gl.uniform2f(U.uRes, W, H); gl.uniform2f(U.uTilt, tx, ty); gl.uniform1f(U.uDpr, dpr);
      gl.uniform1f(U.uKind, !ready || kind === "plain" ? 0 : kind === "logo" ? 1 : 2);
      var s = Math.min(W * 0.86, H * 0.5);
      gl.uniform4f(U.uLogo, (W - s) / 2, H * 0.47 - s / 2, s, s);
      gl.uniform1f(U.uTile, (m.tile || 200) * dpr);
      gl.uniform3f(U.uAcc, acc[0], acc[1], acc[2]);
      gl.uniform1f(U.uShine, m.shine); gl.uniform1f(U.uMetal, m.metal); gl.uniform1f(U.uEnv, m.env);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function loop() {
      if (dirty && !document.hidden) { dirty = false; draw(); }
      requestAnimationFrame(loop);
    }
    resize(); set(kind); requestAnimationFrame(loop);
    addEventListener("resize", resize);
    // (the phone's own bars come and go without a resize event: the drawing always matches the canvas's real size,
    // or the logo is stretched)
    if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
    addEventListener("orientationchange", function () { setTimeout(resize, 300); });
    canvas.addEventListener("webglcontextlost", function (e) { e.preventDefault(); });
    canvas.addEventListener("webglcontextrestored", function () { cache = {}; set(kind); });
    return {
      kinds: KINDS,
      set: set,
      accent: function (rgb) { acc = rgb; dirty = true; },
      tilt: function (x, y) { if (Math.abs(x - tx) > 0.0015 || Math.abs(y - ty) > 0.0015) { tx = x; ty = y; dirty = true; } },
      resize: resize,
      redraw: function () { dirty = true; }
    };
  }
  // ------------------------------------------------------------ the opening: the real logo, in metal
  // The app's logo in its own colours (assets/icon-512.png) on the same 3D badge as the wallpaper (its bevels from the
  // logo's layers): it swings round to face you and grows, and a band of light runs across the metal.
  // BAWall.splash(canvas) -> false where WebGL isn't available (the page shows the plain logo instead).
  var SFS = [
    "precision highp float;",
    "varying vec2 v;",
    "uniform vec2 uRes; uniform sampler2D uN; uniform sampler2D uA; uniform float uAng; uniform float uScale; uniform float uSweep;",
    "void main(){",
    "  vec2 px = vec2(v.x, 1.0 - v.y) * uRes;",
    "  float s = min(uRes.x, uRes.y) * 0.68 * uScale;",          // (the canvas is larger than the logo: room for the swing)
    "  vec2 p = (px - uRes * 0.5) / s;",
    "  float d = 2.4, ca = cos(uAng), sa = sin(uAng), den = d * ca - p.x * sa;",
    "  float x = p.x * d / den, y = p.y * (d + x * sa) / d;",
    "  vec2 q = vec2(x, y) + 0.5;",
    "  vec3 col = vec3(0.0); float a = 0.0;",
    "  if (den > 0.0 && q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0) {",
    "    vec4 N = texture2D(uN, q); vec4 A = texture2D(uA, q); a = A.a;",
    "    vec3 n = normalize(N.xyz * 2.0 - 1.0);",
    "    n = vec3(n.x * ca + n.z * sa, n.y, -n.x * sa + n.z * ca);",          // (the logo's turn turns its surface too)
    "    vec3 L = normalize(vec3(-0.9 + uSweep * 1.8, 0.5, 0.75)), H = normalize(L + vec3(0.0, 0.0, 1.0));",
    "    float diff = max(dot(n, L), 0.0), spec = pow(max(dot(n, H), 0.0), 50.0);",
    "    vec3 R = reflect(vec3(0.0, 0.0, -1.0), n);",
    "    float band = exp(-pow((R.x * 0.85 + R.y * 0.45 + (p.x + p.y) * 0.9 - (uSweep * 3.2 - 1.6)) * 2.6, 2.0));",
    "    float edge = clamp((1.0 - n.z) * 3.0, 0.0, 1.0);",
    "    vec3 alb = A.rgb;",
    "    col = alb * (0.55 + 0.6 * diff) + spec * mix(vec3(1.0), alb + 0.25, 0.5) * 0.8 + band * (0.35 + 0.65 * edge) * mix(vec3(1.0, 0.97, 0.9), alb + 0.35, 0.45) * 0.75;",
    "  }",
    "  gl_FragColor = vec4(col * a, a);",
    "}"].join("\n");
  function splash(canvas, opts) {
    opts = opts || {};
    var gl = null;
    try { gl = canvas.getContext("webgl", { antialias: true, alpha: true, premultipliedAlpha: true }); } catch (e) {}
    if (!gl) return false;
    function sh(type, src) { var x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; }
    var pr = gl.createProgram();
    try { gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, SFS)); } catch (e) { return false; }
    gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return false;
    gl.useProgram(pr);
    var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(pr, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    var U = {}; ["uRes", "uN", "uA", "uAng", "uScale", "uSweep"].forEach(function (n) { U[n] = gl.getUniformLocation(pr, n); });
    gl.uniform1i(U.uN, 0); gl.uniform1i(U.uA, 1);
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(canvas.clientWidth * dpr); canvas.height = Math.round(canvas.clientHeight * dpr);
    var base = opts.base || "/";
    Promise.all([logoTex(base), loadImg(base + "assets/icon-512.png")]).then(function (r) {
      var t = r[0], S = t.w, c = document.createElement("canvas"); c.width = c.height = S;
      var x = c.getContext("2d"); x.drawImage(r[1], 10, 10, 491, 491, 0, 0, S, S);   // (the icon has a small margin; the layers don't)
      var col = x.getImageData(0, 0, S, S).data;
      [[gl.TEXTURE0, t.n], [gl.TEXTURE1, col]].forEach(function (p) {
        var tex = gl.createTexture(); gl.activeTexture(p[0]); gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, S, S, 0, gl.RGBA, gl.UNSIGNED_BYTE, p[1] instanceof Uint8Array ? p[1] : new Uint8Array(p[1].buffer));
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      });
      var t0 = performance.now();
      var easeBack = function (k) { var c1 = 1.4, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); };
      (function frame(now) {
        var s = (now - t0) / 1000, k = Math.min(1, s / 0.95);
        gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(U.uRes, canvas.width, canvas.height);
        gl.uniform1f(U.uAng, 1.25 * (1 - easeBack(k)));
        gl.uniform1f(U.uScale, 0.7 + 0.3 * easeBack(k));
        gl.uniform1f(U.uSweep, Math.max(0, Math.min(1, (s - 0.45) / 0.9)));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        canvas.classList.add("on");
        if (s < 1.6) requestAnimationFrame(frame);
      })(t0);
    }).catch(function () { if (opts.fail) opts.fail(); });
    return true;
  }

  window.BAWall = { start: start, kinds: KINDS, splash: splash };
})();
