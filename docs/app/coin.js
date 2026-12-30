/* The opening's coin: the Bradley Analytics logo as a real solid object, drawn live by the graphics chip.

   The ball is a thick disc -- black face, raised gold seams, raised white letters with their words cut in, a gold edge,
   the same on its back -- and the silver ring is its own piece around it. The two spin against each other and lock
   together facing you, then one light passes across. The logo's colours are its own; the light only adds the shine, and
   the silver ring's shine carries a little rainbow.

   It runs in a worker with the canvas handed over (OffscreenCanvas), so nothing the app does while it starts can make it
   stutter; where a browser can't do that, the same file runs on the page. No video, so Low Power Mode can't stop it.
   app/coin.webp: red the gold, green the letters, blue the words cut in them (made from assets/ba-logo-962-*.webp).

   worker: postMessage({ canvas, size, tex }) -> "up" at the first picture, "end" when it's done, "fail"
   page:   BACoin(canvas, size, tex, function (what) {}) */
(function (G) {
  "use strict";
  var LEN = 2.75;
  var VS = "attribute vec2 p;varying vec2 v;void main(){v=p;gl_Position=vec4(p,0.,1.);}";
  var FS = [
    "precision highp float;varying vec2 v;uniform sampler2D T;uniform float t,px;uniform mat3 A,B;",
    "const float R=.915,H=.085,Ri=.957,Hr=.05;",
    // the room: dark, with a big soft light overhead, two tall ones at the sides and one that travels
    "float box(vec3 d,vec3 c,vec2 s,float k){vec3 z=normalize(c),x=normalize(cross(vec3(0.,1.,.001),z)),y=cross(z,x);float w=dot(d,z);if(w<=0.)return 0.;vec2 q=vec2(dot(d,x),dot(d,y))/w;vec2 e=smoothstep(s+k,s-k,abs(q));return e.x*e.y;}",
    "vec3 room(vec3 d,float r){float k=.06+r;float sw=mix(-2.6,2.6,clamp((t-1.55)/.95,0.,1.));",
    " vec3 c=vec3(.10,.105,.12)+.16*smoothstep(-.7,1.,d.y)+.24*smoothstep(.55,1.,d.z);",
    " c+=vec3(1.25,1.22,1.16)*box(d,vec3(.1,1.,.55),vec2(.85,.32),k);",
    " c+=vec3(.75,.80,.92)*box(d,vec3(-1.,.15,.42),vec2(.16,.9),k);",
    " c+=vec3(.95,.86,.72)*box(d,vec3(1.,.05,.5),vec2(.13,.8),k);",
    " c+=vec3(1.5,1.45,1.35)*box(d,normalize(vec3(sw,.25*sw,1.)),vec2(.10,2.2),k*.8);",
    " return c;}",
    "vec3 hue(float h){return .5+.5*cos(6.2832*(h+vec3(0.,.33,.67)));}",
    "float high(vec2 u){vec3 m=texture2D(T,u).rgb;return max(m.r*.62,m.g)-.45*m.b*m.g;}",
    // a ray against a flat ring (r0 to r1, half as thick as h): which side it lands on
    "bool tube(vec3 o,vec3 d,float r0,float r1,float h,inout float best,out vec3 n,out vec3 q){bool hit=false;",
    " if(abs(d.z)>1e-4)for(int i=0;i<2;i++){float s=i==0?1.:-1.;float k=(s*h-o.z)/d.z;vec3 w=o+d*k;float r=length(w.xy);if(k>0.&&k<best&&r<=r1&&r>=r0){best=k;n=vec3(0.,0.,s);q=w;hit=true;}}",
    " float a=dot(d.xy,d.xy),b=dot(o.xy,d.xy);",
    " for(int j=0;j<2;j++){float rr=j==0?r1:r0;if(rr<=0.)break;float c=dot(o.xy,o.xy)-rr*rr,D=b*b-a*c;if(D<=0.||a<1e-6)continue;D=sqrt(D);",
    "  for(int i=0;i<2;i++){float k=(-b+(i==0?-D:D))/a;vec3 w=o+d*k;if(k>0.&&k<best&&abs(w.z)<=h){vec3 m=vec3(w.xy/rr,0.)*(j==0?1.:-1.);if(dot(m,d)<0.){best=k;n=m;q=w;hit=true;}}}}",
    " return hit;}",
    "vec4 shot(vec2 s){vec3 ro=vec3(0.,0.,5.2),rd=normalize(vec3(s*1.09,-5.));",
    " if(length(s)>1.12)return vec4(0.);",
    " float best=1e9;vec3 n,q;vec3 oA=ro*A,dA=rd*A,oB=ro*B,dB=rd*B;int what=0;",
    " vec3 n1,q1;if(tube(oA,dA,0.,R,H,best,n1,q1)){what=1;n=n1;q=q1;}",
    " vec3 n2,q2;if(tube(oB,dB,Ri,1.,Hr,best,n2,q2)){what=2;n=n2;q=q2;}",
    " if(what==0)return vec4(0.);",
    " vec3 col;",
    " if(what==2){",
    //  silver: rounded across its width, its shine split a little into colours
    "  float r=length(q.xy);vec2 er=q.xy/r;vec3 m=n;if(abs(n.z)>.5){float w=(r-.5*(Ri+1.))/(.5*(1.-Ri));m=normalize(vec3(er*w*1.15,n.z));}else m=normalize(n+vec3(0.,0.,.9*q.z/Hr));",
    "  vec3 N=B*m,F=reflect(rd,N);vec3 e=room(F,.05);float lum=dot(e,vec3(.33));",
    "  float an=atan(q.y,q.x);vec3 holo=hue(an*.48+F.x*.9+F.y*.6+t*.22);float f=pow(1.-max(0.,-dot(rd,N)),3.);",
    "  col=vec3(.80,.815,.84)*(.62+.62*e)+vec3(.30)*f;col*=mix(vec3(1.),holo*1.45,clamp(.10+.34*smoothstep(.5,1.3,lum)+.12*f,0.,.46));",
    " }else if(abs(n.z)<.5){",
    //  the ball's gold edge, finely reeded
    "  float an=atan(q.y,q.x);vec3 m=normalize(n+.42*cos(an*150.)*vec3(-n.y,n.x,0.)+vec3(0.,0.,.7*smoothstep(.55,1.,abs(q.z)/H)*sign(q.z)));vec3 N=A*m,e=room(reflect(rd,N),.12);",
    "  col=vec3(.86,.64,.20)*(.26+1.0*e);",
    " }else{",
    //  a face: how high each spot stands gives it its slope
    "  float s2=sign(n.z);vec2 u=vec2(s2*q.x,q.y)*.5+.5;u.y=1.-u.y;float d=1.6/1024.;",
    "  vec3 M=texture2D(T,u).rgb;float hx=high(u+vec2(d,0.))-high(u-vec2(d,0.)),hy=high(u+vec2(0.,d))-high(u-vec2(0.,d));",
    "  float hx2=high(u+vec2(2.6*d,0.))-high(u-vec2(2.6*d,0.)),hy2=high(u+vec2(0.,2.6*d))-high(u-vec2(0.,2.6*d));",
    "  vec2 g=-vec2(hx+.6*hx2,-(hy+.6*hy2))*.85;float r=length(q.xy)/R;vec3 m=normalize(vec3(s2*g.x,g.y,1.));m.xy+=q.xy/max(r,1e-3)*(.05*r+.55*smoothstep(.965,1.,r));m=normalize(vec3(m.xy,s2*m.z));",
    "  vec3 N=A*m,F=reflect(rd,N);float fr=pow(1.-max(0.,-dot(rd,N)),4.);",
    //  black: a satin steel with the faintest brushing round the middle
    "  float br=.5+.5*sin(length(q.xy)*900.);vec3 e0=room(F,.42);vec3 blk=vec3(.165)*(.62+.55*e0)+.10*fr+.006*br;",
    "  vec3 e1=room(F,.03);vec3 tint=mix(vec3(.72,.525,.045),vec3(.96,.83,.44),clamp(.5+.55*(q.y-s2*q.x)+.35*(dot(e1,vec3(.33))-.4),0.,1.));vec3 gold=tint*(.60+.74*e1)+.12*fr;",
    "  vec3 e2=room(F,.2);vec3 wht=vec3(.985)*(.70+.30*max(0.,dot(N,normalize(vec3(.1,.5,1.)))))+.16*e2;wht=mix(wht,vec3(.66)*(.72+.4*e2),M.b*.9);",
    "  col=mix(blk,gold,M.r);col=mix(col,wht,M.g);",
    "  col*=1.-.38*smoothstep(0.,.9,high(u+vec2(-.004,-.006))-high(u))*(1.-M.g);",               // (the letters' own soft shadow)
    " }",
    " return vec4(min(col,vec3(1.)),1.);}",
    "void main(){vec4 c=vec4(0.);for(int i=0;i<4;i++){vec2 o=i==0?vec2(.375,.125):i==1?vec2(-.125,.375):i==2?vec2(-.375,-.125):vec2(.125,-.375);c+=shot(v+o*px);}c*=.25;gl_FragColor=c;}"
  ].join("\n");

  function mul(a, b) { var o = [], i, j; for (i = 0; i < 3; i++) for (j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]; return o; }
  function rx(a) { var c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; }
  function ry(a) { var c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; }
  function rz(a) { var c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; }
  function glm(m, k) { var o = []; for (var j = 0; j < 3; j++) for (var i = 0; i < 3; i++) o.push(m[i * 3 + j] * k); return o; }      // (by columns)
  function ease(x) { x = Math.max(0, Math.min(1, x)); return 1 - Math.pow(1 - x, 3.6); }
  function pose(t) {
    var a = ease(t / 1.95), b = ease(t / 2.15), rock = Math.exp(-Math.max(0, t - 1.6) * 2.2) * Math.sin(Math.max(0, t - 1.6) * 6) * 0.05;
    return { ball: mul(ry(-(1 - a) * Math.PI * 4.5 + rock), rx(-(1 - a) * 0.5 + rock * 0.5)),
      ring: mul(mul(rz((1 - b) * 0.9), rx((1 - b) * Math.PI * 3)), ry((1 - b) * 0.8 - rock * 0.7)), size: 0.62 + 0.38 * ease(t / 1.3), show: Math.min(1, t / 0.22) };
  }

  function run(cv, size, tex, tell) {
    cv.width = cv.height = size;
    var o = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: "high-performance" }, gl = null;
    try { gl = cv.getContext("webgl", o); } catch (e) {}
    if (!gl) return tell("fail");
    var sh = function (k, s) { var x = gl.createShader(k); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
    var P;
    try {
      P = gl.createProgram(); gl.attachShader(P, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(P, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(P);
      if (!gl.getProgramParameter(P, gl.LINK_STATUS)) throw new Error("link");
    } catch (e) { if (G.console) console.warn(String(e)); return tell("fail"); }
    gl.useProgram(P); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(P, 0, "p"); gl.vertexAttribPointer(gl.getAttribLocation(P, "p"), 2, gl.FLOAT, false, 0, 0);
    var U = {}; ["T", "t", "px", "A", "B"].forEach(function (k) { U[k] = gl.getUniformLocation(P, k); });
    var frame = function (t) {
      var p = pose(t); gl.viewport(0, 0, size, size); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(U.t, t); gl.uniform1f(U.px, 2 / size); gl.uniformMatrix3fv(U.A, false, glm(p.ball, 1)); gl.uniformMatrix3fv(U.B, false, glm(p.ring, 1));
      var w = size * p.size, d = (size - w) / 2; gl.viewport(d, d, w, w); gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    G.__coinFrame = frame;
    fetch(tex).then(function (r) { if (!r.ok) throw 0; return r.blob(); }).then(function (b) { return createImageBitmap(b); }).then(function (im) {
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      var ani = gl.getExtension("EXT_texture_filter_anisotropic"); if (ani) gl.texParameterf(gl.TEXTURE_2D, ani.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      var raf = G.requestAnimationFrame ? function (f) { G.requestAnimationFrame(f); } : function (f) { setTimeout(function () { f(performance.now()); }, 16); };
      var t = 0, last = 0, up = false;
      if (G.__coinHold) { tell("up"); return; }
      (function step(now) {
        // (the time of the pictures, not of the clock: a slow first picture doesn't skip any of the spin)
        t += last ? Math.min(0.034, (now - last) / 1000) : 0; last = now;
        frame(Math.min(t, LEN)); if (!up) { up = true; tell("up"); }
        if (t < LEN) raf(step); else tell("end");
      })(performance.now());
    }).catch(function () { tell("fail"); });
  }
  if (typeof document === "undefined") G.onmessage = function (e) { run(e.data.canvas, e.data.size, e.data.tex, function (m) { G.postMessage(m); }); };
  else G.BACoin = run;
})(self);
