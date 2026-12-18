/* Deterministic regression tests for the in-browser tracker. Run: node film-tracker.test.js */
"use strict";
const fs = require('fs'); const vm = require('vm');
const context = { console, Float64Array, Float32Array, Int32Array, Uint8Array, Math, isFinite };
vm.createContext(context); vm.runInContext(fs.readFileSync(__dirname + '/film-track.js', 'utf8'), context);
const T = context.BAFilmTrack; let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('PASS', name); } catch (e) { console.error('FAIL', name, e.message); process.exitCode = 1; } }
function assert(v, m) { if (!v) throw new Error(m || 'assertion failed'); }
function near(a,b,e,m) { assert(Math.abs(a-b)<=e,(m||'not near')+': '+a+' vs '+b); }
function det(x,score=0.9,emb=[1,0,0]) { return {box:[x,100,x+30,180],score,emb:emb.slice(),context:[0,1],clean:true}; }
test('IoU exact overlap and disjoint boxes',()=>{near(T.iou([0,0,10,10],[0,0,10,10]),1,1e-9);near(T.iou([0,0,10,10],[20,20,30,30]),0,1e-9);});
test('Hungarian assignment is one-to-one',()=>{const m=T.hungarian([[0.1,0.2],[0.11,0.9]],0.8);assert(m.length===2,'two matches');assert(m[0][1]!==m[1][1],'unique columns');});
test('Kalman prediction advances by elapsed frame count',()=>{const k=new T.KF(T.xyah([0,0,20,40]));k.v[0]=3;k.predict(4);near(k.x[0],22,1e-9,'x displacement');});
test('Tracker retains identity across a dropped-frame interval',()=>{const tr=new T.Tracker({fps:10,high:0.3,low:0.05,newThresh:0.3,bufferSec:3});tr.update([det(10)],null,0.1);tr.update([det(16)],null,0.1);let a=tr.update([det(22)],null,0.1);assert(a.length===1,'confirmed track');const id=a[0].id;tr.update([],null,0.1);a=tr.update([det(34)],null,0.2);assert(a.length===1,'track recovered');assert(a[0].id===id,'same track ID');});
test('Tracker keeps two distinct nearby players separate',()=>{const tr=new T.Tracker({fps:10,high:0.3,low:0.05,newThresh:0.3});let a=tr.update([det(10,0.95,[1,0,0]),det(70,0.95,[0,1,0])],null,0.1);tr.update([det(13,0.95,[1,0,0]),det(67,0.95,[0,1,0])],null,0.1);a=tr.update([det(16,0.95,[1,0,0]),det(64,0.95,[0,1,0])],null,0.1);assert(a.length===2,'two active tracks');assert(a[0].id!==a[1].id,'distinct IDs');});
console.log(`${passed} tracker tests passed.`);
test('Ball tracker uses elapsed seconds for fast movement',()=>{const b=new T.BallTracker(10);const ball=x=>({box:[x-5,95,x+5,105],score:0.9});b.update([ball(100)],null,0.1);b.update([ball(150)],null,0.1);const r=b.update([ball(195)],null,0.1);assert(r&&r.seen,'fast ball remains associated');near(r.x,195,1,'ball position');});
test('Ball tracker rejects implausible teleport detections',()=>{const b=new T.BallTracker(10);const ball=x=>({box:[x-5,95,x+5,105],score:0.99});b.update([ball(100)],null,0.1);b.update([ball(110)],null,0.1);const r=b.update([ball(900)],null,0.1);assert(r===null||!r.seen,'teleport is not accepted as the same ball');});
test('Ball tracker survives a short missed observation',()=>{const b=new T.BallTracker(10);const ball=x=>({box:[x-5,95,x+5,105],score:0.9});b.update([ball(100)],null,0.1);b.update([ball(120)],null,0.1);const predicted=b.update([],null,0.1);assert(predicted&&!predicted.seen,'short gap is predicted');const recovered=b.update([ball(160)],null,0.1);assert(recovered&&recovered.seen,'ball reacquired');});
