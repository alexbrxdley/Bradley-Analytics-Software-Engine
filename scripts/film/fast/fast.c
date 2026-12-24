// Bradley Video Tracking Software: the inner loops of finding and following the court, and of the camera's motion, in C for
// WebAssembly (SIMD). The same maths as film-find.js and film-worker.js, which keep their own versions for a browser without it.
//   sh build.sh   ->  docs/assets/film/film-fast.js
typedef unsigned char u8; typedef unsigned int u32;
#define X __attribute__((visibility("default")))
#define NB 8
#define W 640
#define PI 3.14159265358979f
extern u8 __heap_base; static u32 top_ = 0;
static u32 need(u32 end) { u32 have = __builtin_wasm_memory_size(0) * 65536u; if (end > have) if (__builtin_wasm_memory_grow(0, (end - have + 65535u) / 65536u) == (unsigned long)-1) return 0; return 1; }
static float *G, *g, *S, *E, *T, *PT, *OUT; static u8 *D, *mask, *fine, *coarse, *px; static int H_ = 0;
void *memset(void *d, int c, unsigned long n) { u8 *p = d; while (n--) *p++ = c; return d; }
void *memcpy(void *d, const void *s, unsigned long n) { u8 *p = d; const u8 *q = s; while (n--) *p++ = *q++; return d; }
static void zero(void *p, u32 n) { __builtin_memset(p, 0, n); }
static inline float fabs_(float a) { return __builtin_fabsf(a); }
static inline float sq(float a) { return __builtin_sqrtf(a); }
// room for a picture h high -> where its pixels (RGBA, 640 wide) go
X u8 *room(int h) {
  if (h != H_) {
    u32 n = W * h, p = ((u32)&__heap_base + 15) & ~15u;
#define A(v, b) v = (void *)p; p = (p + (b) + 64 + 15) & ~15u;
    A(PT, 4 * 6 * 2048) A(OUT, 4 * 4 * 40000) A(G, 4 * n) A(g, 4 * n) A(S, 4 * n) A(E, 4 * n) A(T, 4 * n) A(D, n) A(mask, n) A(fine, NB * n) A(coarse, NB * n / 16 + 640) A(px, 4 * n)
    top_ = p; if (!need(p)) return 0; H_ = h;
  }
  return px;
}
X float *points(void) { return PT; }
X float *out(void) { return OUT; }
X u8 *masks(void) { return mask; }
// the angle of (dx, dy), 0..pi, by a quick formula good to a twentieth of a degree
static inline float ang(float dx, float dy) {
  float ax = fabs_(dx), ay = fabs_(dy), mn = ax < ay ? ax : ay, mx = ax < ay ? ay : ax, t = mx > 0 ? mn / mx : 0, t2 = t * t, a = ((-0.0464964749f * t2 + 0.15931422f) * t2 - 0.327622764f) * t2 * t + t;
  if (ay > ax) a = 1.57079637f - a; if ((dx < 0) != (dy < 0) && dx != 0 && dy != 0) a = PI - a; return a;
}
static void blur(float *a, int h, int r, int y0) {
  float n = 1.0f / (2 * r + 1), sum[W];
  for (int pass = 0; pass < 2; pass++) {
    for (int y = y0; y < h; y++) { float s = 0, *q = a + y * W, *o = T + y * W; for (int x = -r; x <= r; x++) s += q[x < 0 ? 0 : x]; for (int x = 0; x < W; x++) { o[x] = s * n; s += q[x + r + 1 >= W ? W - 1 : x + r + 1] - q[x - r < 0 ? 0 : x - r]; } }
#define ROW(y) (T + ((y) < y0 ? y0 : (y) >= h ? h - 1 : (y)) * W)
    for (int x = 0; x < W; x++) sum[x] = 0;
    for (int y = -r; y <= r; y++) { float *q = ROW(y0 + y); for (int x = 0; x < W; x++) sum[x] += q[x]; }
    for (int y = y0; y < h; y++) { float *q = a + y * W, *p = ROW(y + r + 1), *m = ROW(y - r); for (int x = 0; x < W; x++) { q[x] = sum[x] * n; sum[x] += p[x] - m[x]; } }
  }
}
// nbox boxes (x1, y1, x2, y2, floats) are in out(); the first row worth looking at is y0
X void lines(int h, int nbox, int y0) {
  int w = W, n = w * h;
  int yb = y0 - 22; if (yb < 0) yb = 0;
  zero(g + yb * w, 4 * (n - yb * w)); zero(S + yb * w, 4 * (n - yb * w)); zero(mask, n); zero(fine, NB * n); zero(D, n);
  for (int i = y0 * w; i < n; i++) G[i] = 0.35f * px[4 * i] + 0.5f * px[4 * i + 1] + 0.15f * px[4 * i + 2];
  for (int y = y0 + 1; y < h - 1; y++) { float *o = g + y * w, *a = G + (y - 1) * w, *b = G + y * w, *c = G + (y + 1) * w; for (int x = 1; x < w - 1; x++) o[x] = (4 * b[x] + 2 * (b[x - 1] + b[x + 1] + a[x] + c[x]) + a[x - 1] + a[x + 1] + c[x - 1] + c[x + 1]) * 0.0625f; }
  for (int y = y0 + 3; y < h - 3; y++) for (int x = 3; x < w - 3; x++) {
    int i = y * w + x; float c = g[i], l = g[i - 1], r = g[i + 1], u = g[i - w], d = g[i + w], xx = g[i - 2] + g[i + 2] - 2 * c, yy = g[i - 2 * w] + g[i + 2 * w] - 2 * c, gx = r - l, gy = d - u;
    if (xx * xx + yy * yy + gx * gx + gy * gy < 20) { S[i] = fabs_(gx) * 0.4f; continue; }
    float xy = (g[i - 2 * w - 2] + g[i + 2 * w + 2] - g[i - 2 * w + 2] - g[i + 2 * w - 2]) * 0.25f, tr = (xx + yy) * 0.5f, df = sq((xx - yy) * (xx - yy) * 0.25f + xy * xy), l1 = tr - df, l2 = tr + df;
    int neg = fabs_(l1) > fabs_(l2); float big = neg ? l1 : l2, oth = neg ? l2 : l1, rid = fabs_(big) - 1.6f * fabs_(oth); if (rid < 0) rid = 0; if (big > 0) rid *= 0.55f;
    float ed = 0.42f * sq(gx * gx + gy * gy), an;
    // (half the angle of (xx - yy, 2 xy) is the ridge's own: by the half-angle's direction, no arctangent)
    if (rid >= ed) { float a = xx - yy, b = 2 * xy, m = sq(a * a + b * b), hx = m + a, hy = b; if (hx < 1e-6f * m) { hx = 0; hy = 1; } an = ang(hx, hy); if (!neg) an += PI * 0.5f; } else an = ang(gx, gy) + PI * 0.5f;
    float v = rid > ed ? rid : ed; S[i] = v > 60 ? 60 : v; if (an >= PI) an -= PI; D[i] = (int)(an * (NB / PI) + 0.5f) % NB;
  }
  for (int k = 0; k < nbox; k++) { float *p = OUT + 4 * k; int x1 = (int)__builtin_floorf(p[0]) - 2, x2 = (int)__builtin_ceilf(p[2]) + 2, y1 = (int)__builtin_floorf(p[1]) - 2, y2 = (int)__builtin_ceilf(p[3]) + 2; if (x1 < 0) x1 = 0; if (y1 < 0) y1 = 0; if (x2 > w) x2 = w; if (y2 > h) y2 = h; for (int y = y1; y < y2; y++) for (int x = x1; x < x2; x++) mask[y * w + x] = 1; }
  __builtin_memcpy(E + yb * w, S + yb * w, 4 * (n - yb * w)); blur(E, h, 9, yb);
  static const int KX[13] = { 0, 1, -1, 0, 0, 2, -2, 0, 0, 3, -3, 0, 0 }, KY[13] = { 0, 0, 0, 1, -1, 0, 0, 2, -2, 0, 0, 3, -3 }; static const float KV[13] = { 1, .8f, .8f, .8f, .8f, .5f, .5f, .5f, .5f, .25f, .25f, .25f, .25f };
  int KO[13]; for (int j = 0; j < 13; j++) KO[j] = (KY[j] * w + KX[j]) * NB;
  for (int y = y0 + 4; y < h - 4; y++) for (int x = 4; x < w - 4; x++) {
    int i = y * w + x; if (S[i] < 3 || mask[i]) continue; float v = S[i] / (E[i] * 2.2f + 7); if (v > 1) v = 1; if (v < 0.12f) continue;
    int b = D[i], b1 = (b + 1) % NB, b2 = (b + NB - 1) % NB; u8 *f = fine + i * NB;
    for (int j = 0; j < 13; j++) { u8 *q = f + KO[j]; float vv = v * KV[j] * 255; u8 a = (int)(vv + 0.5f), c = (int)(vv * 0.6f + 0.5f); if (q[b] < a) q[b] = a; if (q[b1] < c) q[b1] = c; if (q[b2] < c) q[b2] = c; }
  }
}
// the quarter-size maps a search starts on
X void quarter(int h) {
  int cw = W >> 2, ch = h >> 2; zero(coarse, cw * ch * NB);
  for (int y = 0; y < ch * 4; y++) for (int x = 0; x < cw * 4; x++) { u8 *c = coarse + ((y >> 2) * cw + (x >> 2)) * NB, *f = fine + (y * W + x) * NB; for (int b = 0; b < NB; b++) c[b] = c[b] > f[b] ? c[b] : f[b]; }
}
static void homog(const float *v, int h, float *o) {
  double gx = v[0], gy = v[1], cx = v[5], cy = v[3], cz = v[4], fx = gx - cx, fy = gy - cy, fz = -cz, d = __builtin_sqrt(fx * fx + fy * fy + fz * fz); fx /= d; fy /= d; fz /= d;
  double f = W * d / v[2], rx = -fy, ry = fx, rl = __builtin_sqrt(rx * rx + ry * ry); rx /= rl; ry /= rl; double dx = -fz * ry, dy = fz * rx, dz = -(-fx * ry + fy * rx), rz = 0; if (dz > 0) { dx = -dx; dy = -dy; dz = -dz; }
  if (v[6] != 0) { double a = v[6], a2 = a * a, cr = 1 - a2 / 2 + a2 * a2 / 24, sr = a * (1 - a2 / 6 + a2 * a2 / 120), ax = rx * cr + dx * sr, ay = ry * cr + dy * sr, az = dz * sr, bx = dx * cr - rx * sr, by = dy * cr - ry * sr, bz = dz * cr; rx = ax; ry = ay; rz = az; dx = bx; dy = by; dz = bz; }
  double u0 = W / 2.0, v0 = h / 2.0, r2 = -(rx * cx + ry * cy + rz * cz), q2 = -(dx * cx + dy * cy + dz * cz), z2 = -(fx * cx + fy * cy + fz * cz);
  o[0] = f * rx + u0 * fx; o[1] = f * ry + u0 * fy; o[2] = f * r2 + u0 * z2; o[3] = f * dx + v0 * fx; o[4] = f * dy + v0 * fy; o[5] = f * q2 + v0 * z2; o[6] = fx; o[7] = fy; o[8] = z2;
}
// P: the court's points in PT, [X, Y, dx, dy, weight] each, np of them
static float score(const float *H, int np, int h, int isc, int step) {
  float s = 0, ws = 0, tot = 0, k = isc ? 0.25f : 1; int mw = isc ? W >> 2 : W; const u8 *maps = isc ? coarse : fine; float xm = W - 7, ym = h - 7;
  for (int i = 0; i < np; i += step) {
    const float *p = PT + 5 * i; float X_ = p[0], Y = p[1], z = H[6] * X_ + H[7] * Y + H[8]; tot += p[4]; if (z <= 1) continue; float iz = 1 / z, x = (H[0] * X_ + H[1] * Y + H[2]) * iz, y = (H[3] * X_ + H[4] * Y + H[5]) * iz;
    if (!(x >= 6 && y >= 6 && x <= xm && y <= ym)) continue; if (mask[(int)(y + 0.5f) * W + (int)(x + 0.5f)]) continue;
    float dx = (H[0] - x * H[6]) * p[2] + (H[1] - x * H[7]) * p[3], dy = (H[3] - y * H[6]) * p[2] + (H[4] - y * H[7]) * p[3]; int b = (int)(ang(dx, dy) * (NB / PI) + 0.5f) % NB;
    s += p[4] * maps[((int)(y * k) * mw + (int)(x * k)) * NB + b]; ws += p[4];
  }
  float sn = ws / tot; if (sn < 0.12f) return 0; float lo = 0.3f - sn; return s / ws / 255 - (lo > 0 ? 0.3f * lo : 0);
}
X float score1(int np, int h, int isc, int step) { float H[9]; homog(OUT, h, H); return score(H, np, h, isc, step); }
static float pen(const float *x, const float *pr) {
  float e; if (pr[3] > 0) { float a = (x[3] - pr[0]) / pr[3], b = (x[4] - pr[1]) / (pr[3] * 0.5f), c = (x[5] - pr[2]) / pr[3]; e = a * a + b * b + c * c; } else { float a = (x[3] - 92) / 30, b = (x[4] - 34) / 14, c = x[5] / 9; e = 0.5f * a * a + 0.5f * b * b + c * c; }
  float r = x[6] / 0.01f; return 0.012f * e + 0.004f * r * r;
}
// OUT: the view (7), then the prior [back, up, side, sd or 0]. The best view comes back in OUT, its score is returned
X float refine(int np, int h, int wide) {
  float v[7], pr[4], st[7], H[9], x[7]; for (int i = 0; i < 7; i++) v[i] = OUT[i]; for (int i = 0; i < 4; i++) pr[i] = OUT[7 + i]; int hp = pr[3] > 0;
  if (wide) { st[0] = 2.4f; st[1] = 2; st[2] = 0.045f * v[2]; st[3] = 4; st[4] = 2.2f; st[5] = 1.5f; st[6] = 0.006f; } else { st[0] = 0.8f; st[1] = 0.7f; st[2] = 0.014f * v[2]; st[3] = hp ? 0.6f : 1.5f; st[4] = hp ? 0.35f : 0.9f; st[5] = hp ? 0.4f : 0.8f; st[6] = 0.002f; }
#define F(q) (homog(q, h, H), score(H, np, h, 0, 1) - pen(q, pr))
#define CP for (int z = 0; z < 7; z++) x[z] = v[z];
#define TK { float s = F(x); if (s > bs + 1e-5f) { bs = s; for (int z = 0; z < 7; z++) v[z] = x[z]; any = 1; } }
  float bs = F(v);
  for (int rd = 0; rd < (wide ? 7 : 5); rd++) {
    int any = 1, it = 0; while (any && it++ < 5) {
      any = 0; for (int d = 0; d < 7; d++) for (int sg = -1; sg <= 1; sg += 2) { CP x[d] += sg * st[d]; TK }
      for (int c = 0; c < 6; c++) { float sg = c & 1 ? 1 : -1; CP if (c < 2) { x[1] += sg * st[1]; x[2] -= sg * st[2]; } else if (c < 4) { x[3] += sg * st[3]; x[4] += sg * st[4]; } else { x[1] += sg * st[1]; x[4] += sg * st[4]; } TK }
    }
    for (int i = 0; i < 7; i++) st[i] *= 0.5f;
  }
  homog(v, h, H); for (int i = 0; i < 7; i++) OUT[i] = v[i]; return score(H, np, h, 0, 1);
}
// every view on a grid from one camera place: OUT[0..10] = back, up, side, span0, span1, x0, x1, y0, y1; -> how many, as [gx, gy, span, s]
X int grid(int np, int h) {
  float c[9]; for (int i = 0; i < 9; i++) c[i] = OUT[i]; int n = 0; float v[7], H[9]; v[3] = c[0]; v[4] = c[1]; v[5] = c[2]; v[6] = 0;
  for (float sp = c[3]; sp < c[4]; sp *= 1.075f) for (float x = c[5]; x <= c[6]; x += sp / 26) for (float y = c[7]; y <= c[8]; y += sp / 30) { if (n >= 40000) return n; v[0] = x; v[1] = y; v[2] = sp; homog(v, h, H); float *o = OUT + 4 * n++; o[0] = x; o[1] = y; o[2] = sp; o[3] = score(H, np, h, 1, 4); }
  return n;
}
// ------------------------------------------------------------------ the camera's motion: pyramidal Lucas-Kanade on small grey pictures
#define GN 65536
static float PA[3][GN], PB[3][GN]; static int pw[3], ph[3]; static float QP[4 * 512];
X float *grayA(void) { return PA[0]; } X float *grayB(void) { return PB[0]; } X float *lkpts(void) { return QP; }
static void half(float (*P)[GN]) { for (int l = 1; l < 3; l++) for (int y = 0; y < ph[l]; y++) for (int x = 0; x < pw[l]; x++) { float *a = P[l - 1] + 2 * y * pw[l - 1] + 2 * x; P[l][y * pw[l] + x] = (a[0] + a[1] + a[pw[l - 1]] + a[pw[l - 1] + 1]) * 0.25f; } }
static inline float at(const float *g, int w, int h, float x, float y) { if (x < 0) x = 0; if (y < 0) y = 0; if (x > w - 1.001f) x = w - 1.001f; if (y > h - 1.001f) y = h - 1.001f; int a = (int)x, b = (int)y; float u = x - a, v = y - b; const float *o = g + b * w + a; return (o[0] * (1 - u) + o[1] * u) * (1 - v) + (o[w] * (1 - u) + o[w + 1] * u) * v; }
// n points (x, y) in QP -> (x, y, moved or not) back as [x, y, X, Y], X = -1e9 when lost
X void lk(int n, int w, int h) {
  pw[0] = w; ph[0] = h; for (int l = 1; l < 3; l++) { pw[l] = pw[l - 1] >> 1; ph[l] = ph[l - 1] >> 1; } half(PA); half(PB);
  enum { R = 4, N = 81 };
  for (int i = 0; i < n; i++) {
    float *p = QP + 4 * i, gx = 0, gy = 0; int ok = 1;
    for (int l = 2; l >= 0; l--) {
      const float *A_ = PA[l], *B = PB[l]; int lw = pw[l], lh = ph[l]; float s = 1.0f / (1 << l), x0 = p[0] * s, y0 = p[1] * s, ix[N], iy[N], iv[N], xx = 0, yy = 0, xy = 0; gx *= 2; gy *= 2; int k = 0;
      for (int dy = -R; dy <= R; dy++) for (int dx = -R; dx <= R; dx++, k++) { float X_ = x0 + dx, Y = y0 + dy, a = (at(A_, lw, lh, X_ + 1, Y) - at(A_, lw, lh, X_ - 1, Y)) * 0.5f, b = (at(A_, lw, lh, X_, Y + 1) - at(A_, lw, lh, X_, Y - 1)) * 0.5f; xx += a * a; yy += b * b; xy += a * b; ix[k] = a; iy[k] = b; iv[k] = at(A_, lw, lh, X_, Y); }
      float det = xx * yy - xy * xy; if (det < 1e-3f) { ok = 0; break; } float vx = 0, vy = 0;
      for (int it = 0; it < 8; it++) { float bx = 0, by = 0; k = 0; for (int dy = -R; dy <= R; dy++) for (int dx = -R; dx <= R; dx++, k++) { float e = iv[k] - at(B, lw, lh, x0 + dx + gx + vx, y0 + dy + gy + vy); bx += e * ix[k]; by += e * iy[k]; } float ux = (yy * bx - xy * by) / det, uy = (xx * by - xy * bx) / det; vx += ux; vy += uy; if (ux * ux + uy * uy < 0.0009f) break; }
      gx += vx; gy += vy;
    }
    p[2] = ok ? p[0] + gx : -1e9f; p[3] = ok ? p[1] + gy : -1e9f;
  }
}
