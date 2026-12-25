"""Blacktop's players: the MakeHuman (CC0) human on the game's skeleton, with cloth cut from his own body, and every face and
build control the game uses. Writes assets/athlete.txt, assets/var/*.txt (the hair, moved onto the new head) and skin photos."""
import numpy as np,json,base64,struct,cv2,os,sys,glob
from mh import *;import fit as FM
from scipy.spatial import cKDTree
DD=D
OUT=GA;N=FM.N;NI=FM.NI
def sh():
    d=shape(.55,.37,.08,1.)
    for k,w in(('torso/torso-vshape-incr',.45),('torso/torso-muscle-pectoral-incr',.25),('torso/torso-muscle-dorsi-incr',.3)):d+=w*tgt(k)
    for s in'lr':
        for k,w in((f'armslegs/{s}-upperarm-shoulder-muscle-incr',.55),(f'armslegs/{s}-upperarm-muscle-incr',.45),(f'armslegs/{s}-lowerarm-muscle-incr',.5),(f'armslegs/{s}-lowerleg-muscle-incr',.35),(f'armslegs/{s}-upperleg-muscle-incr',.2)):d+=w*tgt(k)
    return d
P0=C0+sh();NV=len(C0)
# ------- bits that ride on him: x = sum(w*P[ref]) + offset
def proxy(path,npz):
    V=[];sc={};on=False
    for l in open(path):
        t=l.split()
        if not t or t[0]=='#':continue
        if t[0] in('x_scale','y_scale','z_scale'):sc[t[0][0]]=(int(t[1]),int(t[2]),float(t[3]))
        elif t[0]=='verts':on=True
        elif on and len(t)==6:V.append([float(x) for x in t]+[0,0,0])
        elif on and len(t)==9:V.append([float(x) for x in t])
        elif on and len(t)==1 and t[0].isdigit():V.append([int(t[0]),0,1,1,0,0,0,0,0])
        elif on and t[0][0].isalpha() and V:on=False
    V=np.array(V,float);z=np.load(npz,allow_pickle=True)
    def ev(P):
        S=[abs(P[sc[a][0],i]-P[sc[a][1],i])/sc[a][2] if a in sc else 1. for i,a in enumerate('xyz')];r=V[:,:3].astype(int);return (P[r]*V[:,3:6,None]).sum(1)+V[:,6:9]*np.array(S)
    r=V[:,:3].astype(int);w=np.clip(V[:,3:6],0,None);w/=w.sum(1,keepdims=True);W=(FM.WT[r]*w[...,None]).sum(1);return ev,W,z['fvert'].astype(int),z['texco'].astype(float),z['fuvs'].astype(int),r[np.arange(len(r)),w.argmax(1)]
# weights nobody gave (lips, jaw, tongue; the seat): the nearest joint's
W=FM.WT;bad=W[:,:].sum(1)<.5;W[bad]=0;W[bad&(P0[:,1]>7.),NI['Head']]=1;W[bad&(P0[:,1]<=7.),NI['Hips']]=1
FM.WT=W/np.maximum(1e-9,W.sum(1,keepdims=True))
class Fit:
    """the fit found on one shape, then used on any (its morphs, whatever rides on it)"""
    def __init__(s,P):s.P=P
    def __call__(s,Q,Wq):
        A=np.concatenate([s.P,Q]);k=FM.WT;FM.WT=np.concatenate([k,Wq])
        try:o=FM.fit(A)[0][len(s.P):]
        finally:FM.WT=k
        return o
def fitall(P,Q,Wq):return Fit(P)(Q,Wq)
def tri(F):return np.concatenate([F[:,[0,1,2]],F[:,[0,2,3]]])
body=FV[GRP==0];bt=FT[GRP==0];G0=fitall(P0,P0,FM.WT)
# the head stands where the old one did, eyes at the same height, so the camera, hair and headbands still fit
ap={};E0=np.array([.0355,1.6713,.0960]);ei=[i for i,n in enumerate(GN) if n=='helper-l-eye'];eL=np.unique(FV[GRP==ei[0]]);eye=G0[eL].mean(0);print('eye centre',eye.round(4),'half size',(np.ptp(G0[eL],0)/2).round(4))
HK=1.08;DY=1.6713-.0;print('head scale to match',HK)
def head(p):
    """neck shortened, head a touch bigger, to the old eye line"""
    o=p.copy();y=p[:,1];t=np.clip((y-1.50)/(1.60-1.50),0,1);t=t*t*(3-2*t);k=1+(HK-1)*t;c=np.array([0,eye[1],eye[2]]);q=(p-c)*k[:,None]+c+np.array([0,1.6690-eye[1],.0830-eye[2]])*t[:,None]
    arm=np.abs(p[:,0])>.16;o[~arm]=q[~arm];return o
def G(P,Q=None,Wq=None,ref=None):
    r=fitall(ref if ref is not None else P,P if Q is None else Q,FM.WT if Wq is None else Wq);return head(r)
G0=G(P0)
# ------- controls
def T2(*a):
    d=np.zeros_like(C0)
    for n,w in a:
        for m in([n.replace('*',s) for s in 'lr'] if '*' in n else [n]):d+=w*tgt(m)
    return d
def EX(*a):
    d=np.zeros_like(C0)
    for n,w in a:
        for m in([n.replace('*',s) for s in('left','right')] if '*' in n else [n]):
            for e in('african','caucasian'):d+=.5*w*tgt(f'expression/units/{e}/{m}')
    return d
CT={'hw':T2(('head/head-scale-horiz-incr',.75)),'hl':T2(('head/head-scale-depth-incr',.7)),'fl':T2(('head/head-scale-vert-incr',.6),('chin/chin-height-incr',.35)),
 'jw':T2(('chin/chin-bones-incr',.8),('chin/chin-width-incr',.4),('head/head-square',.25)),'ch':T2(('chin/chin-prominent-incr',.6),('chin/chin-width-incr',.3)),'ck':T2(('cheek/*-cheek-bones-incr',.9)),
 'nw':T2(('nose/nose-scale-horiz-incr',.55),('nose/nose-flaring-incr',.4),('nose/nose-nostrils-width-incr',.3)),'nl':T2(('nose/nose-scale-vert-incr',.6),('nose/nose-scale-depth-incr',.35)),
 'lp':T2(('mouth/mouth-lowerlip-volume-incr',.6),('mouth/mouth-upperlip-volume-incr',.6),('mouth/mouth-upperlip-height-incr',.35),('mouth/mouth-lowerlip-height-incr',.35)),'br':T2(('eyebrows/eyebrows-trans-forward',.7),('eyebrows/eyebrows-trans-down',.3)),
 'fh':T2(('forehead/forehead-scale-vert-incr',.7)),'er':T2(('ears/*-ear-scale-incr',.6),('ears/*-ear-wing-incr',.4)),'fat':T2(('head/head-fat-incr',.5),('cheek/*-cheek-volume-incr',.5),('neck/neck-double-incr',.25)),
 # the finer things people know a face by
 'fr':T2(('head/head-round',.8)),'fv':T2(('head/head-rectangular',.75)),'ft':T2(('head/head-invertedtriangular',.8)),'tm':T2(('forehead/forehead-temple-incr',.7)),
 'ey':T2(('eyes/*-eye-scale-incr',.6)),'eo':T2(('eyes/*-eye-height1-incr',.45),('eyes/*-eye-height2-incr',.6),('eyes/*-eye-height3-incr',.45)),'ew':T2(('eyes/*-eye-trans-out',.55)),'ec':T2(('eyes/*-eye-corner2-up',.7)),
 'nb':T2(('nose/nose-width1-incr',.55),('nose/nose-width2-incr',.6)),'nt':T2(('nose/nose-point-down',.6),('nose/nose-base-down',.25)),'nh':T2(('nose/nose-hump-incr',.6),('nose/nose-curve-convex',.25)),'np':T2(('nose/nose-point-width-incr',.6),('nose/nose-volume-incr',.35)),
 'mw':T2(('mouth/mouth-scale-horiz-incr',.65)),'mu':T2(('mouth/mouth-trans-up',.5)),'jd':T2(('chin/chin-jaw-drop-incr',.6)),'cj':T2(('chin/chin-triangle',.7),('chin/chin-width-incr',-.4)),
 'cv':T2(('cheek/*-cheek-volume-decr',.6),('cheek/*-cheek-inner-decr',.35)),'bu':T2(('eyebrows/eyebrows-trans-up',.6)),'ba':T2(('eyebrows/eyebrows-angle-up',.7)),
 'afr':.6*(tgt('macrodetails/african-male-young')-.6*tgt('macrodetails/caucasian-male-young')-.4*tgt('macrodetails/asian-male-young')),
 'age':T2(('head/head-age-incr',.5)),
 # his face in play, moved live by the game: a blink, a smile, the strain of a finish, a shout
 'x_blink':EX(('eye-*-closure',1.)),'x_smile':EX(('mouth-corner-puller',1.),('mouth-retraction',.35),('mouth-part-later',.28),('eye-*-slit',.35)),
 'x_hard':EX(('eyebrows-*-down',1.),('eye-*-slit',.7),('nose-*-elevation',.6),('mouth-retraction',.7),('mouth-part-later',.45)),'x_open':EX(('mouth-open',.62),('eyebrows-*-up',.6)),
 'big':(tgt('macrodetails/universal-male-young-maxmuscle-maxweight')-tgt('macrodetails/universal-male-young-maxmuscle-averageweight'))*.5,'thin':(tgt('macrodetails/universal-male-young-averagemuscle-minweight')-tgt('macrodetails/universal-male-young-maxmuscle-averageweight'))*.5}
PN=list(CT);MO={k:G(P0+CT[k],ref=(P0+CT[k] if k in('big','thin') else P0))-G0 for k in PN}
for k in PN:
    if k not in('big','thin'):MO[k][G0[:,1]<1.44]=0
# ------- geometry helpers
def subdiv(V,F,A):
    """each triangle in four; A: list of per-vertex arrays carried along"""
    e={};V=list(V);A=[list(a) for a in A]
    def mid(i,j):
        k=(min(i,j),max(i,j))
        if k not in e:
            e[k]=len(V);V.append((V[i]+V[j])/2)
            for a in A:a.append((a[i]+a[j])/2)
        return e[k]
    o=[]
    for a,b,c in F:x,y,z=mid(a,b),mid(b,c),mid(c,a);o+=[(a,x,z),(x,b,y),(z,y,c),(x,y,z)]
    return np.array(V),np.array(o),[np.array(a) for a in A]
def clip(V,F,d,A):
    """the part where d>0, cut cleanly along d=0"""
    e={};V=list(V);d=list(d);A=[list(a) for a in A]
    def cut(i,j):
        k=(min(i,j),max(i,j))
        if k not in e:
            t=d[i]/(d[i]-d[j]);e[k]=len(V);V.append(V[i]+(V[j]-V[i])*t);d.append(0.)
            for a in A:a.append(a[i]+(a[j]-a[i])*t)
        return e[k]
    o=[]
    for f in F:
        s=[d[i]>0 for i in f]
        if all(s):o.append(tuple(f));continue
        if not any(s):continue
        r=[]
        for q in range(3):
            i,j=f[q],f[(q+1)%3]
            if s[q]:r.append(i)
            if s[q]!=s[(q+1)%3]:r.append(cut(i,j))
        for q in range(1,len(r)-1):o.append((r[0],r[q],r[q+1]))
    return np.array(V),np.array(o),np.array(d),[np.array(a) for a in A]
def compact(F,*A):
    u,i=np.unique(F,return_inverse=True);return i.reshape(-1,3),[a[u] for a in A]
def normals(V,F):
    n=np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]);o=np.zeros_like(V)
    for k in range(3):np.add.at(o,F[:,k],n)
    return o/np.maximum(1e-12,np.linalg.norm(o,axis=1,keepdims=True))
import scipy.sparse as sp
def lap(V,F,it,w=.5,fixed=None):
    n=len(V);i=np.concatenate([F[:,0],F[:,1],F[:,2]]*2);j=np.concatenate([F[:,1],F[:,2],F[:,0],F[:,2],F[:,0],F[:,1]]);M=sp.csr_matrix((np.ones(len(i)),(i,j)),(n,n));M.data[:]=1;M=sp.diags(1/np.maximum(1,np.asarray(M.sum(1)).ravel()))@M;X=V.copy()
    for _ in range(it):
        Y=X*(1-w)+w*(M@X)
        if fixed is not None:Y=X+(Y-X)*fixed[:,None]
        X=Y
    return X
ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((np.asarray(x,float)-a)/(b-a),0,1))
bF=tri(body)
def region(f):
    c=G0[bF].mean(1);m=f(c[:,0],c[:,1],c[:,2]);F,(V,W2,i)=compact(bF[m],G0,FM.WT,np.arange(NV));return V,F,W2,i
parts={}
def add(name,V,F,Wv,edge=None,near=None,uv=None,mor=None,dup=None):parts[name]=dict(V=V,F=F,W=Wv,edge=edge,near=near,uv=uv,mor=mor,dup=dup)
def dj(V):   # inside the jersey (metres to the nearest opening, about)
    x,y,z=np.abs(V[:,0]),V[:,1],V[:,2]
    # arm hole: from the strap's outer edge, scooping in and round to the side seam under the arm
    e=np.interp(y,[1.27,1.300,1.325,1.350,1.385,1.42,1.46,1.52],[.30,.205,.176,.158,.144,.136,.133,.133]);arm=(e-x)*np.interp(y,[1.29,1.33],[.75,1.])
    # neck: a scoop, deeper in front, the strap about 5 cm wide
    f=ss(-.05,.015,z);w=.079;q=np.clip(x/w,0,1);c=1-np.sqrt(np.clip(1-q**2.4,0,1));yn=f*(1.418+.10*c)+(1-f)*(1.480+.045*c);nk=yn-y;nk=np.where(x>w,np.maximum(nk,(x-w)),nk)
    return np.minimum(np.minimum(arm,nk),y-.985)
def cloth(V,F,W2,d,off,it,name,sub=1):
    ids=np.arange(len(V)).astype(float)
    for _ in range(sub):V,F,(W2,)=subdiv(V,F,[W2])
    V=lap(V,F,2);V,F,D,(W2,)=clip(V,F,d(V),[W2]);F,(V,D,W2)=compact(F,V,D,W2)
    n=normals(V,F);n=lap(n,F,6);n/=np.linalg.norm(n,axis=1,keepdims=True);X=V+n*(off+(.0075*ss(1.41,1.455,V[:,1])[:,None] if name=='jersey' else 0));fx=np.clip(D/.02,.0,1);X=lap(X,F,it,.5,fx);W2=lap(W2,F,1 if name=='jersey' else 4);return X,F,W2/W2.sum(1,keepdims=True),D
V,F,W2,_=region(lambda x,y,z:(y>.93)&(y<1.60)&(np.abs(x)<.24))
X,F,W2,D=cloth(V,F,W2,dj,.0105,10,'jersey');add('jersey',X,F,W2,np.clip(D/.06,0,1));JD=D
def dsh(V):return np.minimum(1.060-V[:,1],V[:,1]-.585)
V,F,W2,_=region(lambda x,y,z:(y>.50)&(y<1.12)&(np.abs(x)<.30))
W2=W2.copy();lg=[NI['LeftLeg'],NI['RightLeg']];W2[:,NI['LeftUpLeg']]+=W2[:,lg[0]];W2[:,NI['RightUpLeg']]+=W2[:,lg[1]];W2[:,lg]=0
X,F,W2,D=cloth(V,F,W2,dsh,.0165,16,'shorts');add('shorts',X,F,W2,np.clip(D/.06,0,1))
def band(name,f,d,off,near=False):
    V,F,W2,_=region(f);X,F,W2,D=cloth(V,F,W2,d,off,2,name);add(name,X,F,W2)
AX=np.abs
band('sleeve',lambda x,y,z:(AX(x)>.2)&(AX(x)<.73),lambda V:np.minimum(AX(V[:,0])-.235,.700-AX(V[:,0])),.0035)
band('wristband',lambda x,y,z:(AX(x)>.58)&(AX(x)<.74),lambda V:np.minimum(AX(V[:,0])-.632,.690-AX(V[:,0])),.0075)
band('legsleeve',lambda x,y,z:(y>.05)&(y<.85),lambda V:np.minimum(V[:,1]-.12,.78-V[:,1]),.004)
band('kneesleeve',lambda x,y,z:(y>.36)&(y<.72),lambda V:np.minimum(V[:,1]-.43,.65-V[:,1]),.0055)
band('socks',lambda x,y,z:(y>.0)&(y<.40),lambda V:np.minimum(V[:,1]-.055,.255-V[:,1]),.0055)
hb=lambda V:(lambda yc:.021-AX(V[:,1]-yc))(1.722-.028*ss(.06,-.10,V[:,2]));band('headband',lambda x,y,z:(y>1.62)&(AX(x)<.13),hb,.0065)
# ------- what shows of him: under the cloth, inside the shoes and behind the lips there's nothing
c=G0[bF].mean(1);hid=(dj(c)>np.where(c[:,1]>1.36,.060,.026))&(c[:,1]>1.02)|((c[:,1]<1.03)&(c[:,1]>.635)&(AX(c[:,0])<.35))|(c[:,1]<.075)
hv=G0;inner=(AX(c[:,0])<.035)&(c[:,1]>1.555)&(c[:,1]<1.66)&(c[:,2]<.045)&(AX(c[:,0])<.03)&(c[:,2]>-.03)
tF=tri(bt);keep=~(hid|inner);bK=bF[keep];tK=tF[keep]
key,inv=np.unique(np.stack([bK.ravel(),tK.ravel()],1),axis=0,return_inverse=True);F=inv.reshape(-1,3)
u=np.unique(key[:,0]);first={};order=[];rest=[]
for i,(v,t) in enumerate(key):
    if v not in first:first[v]=len(order);order.append(i)
    else:rest.append(i)
perm=np.array(order+rest);ip=np.empty(len(perm),int);ip[perm]=np.arange(len(perm));F=ip[F];kv=key[perm];dup=np.array([first[v] for v in kv[:,0]]);uv=TX[kv[:,1]]
ng=normals(G0,bF);un=np.maximum(ss(-.002,.010,dj(G0))*(G0[:,1]>1.02),ss(-.004,.012,dsh(G0))*(G0[:,1]<1.05)*(AX(G0[:,0])<.35));GS=G0-ng*(un*.0095)[:,None]      # (skin under cloth sits back from it)
cvr=np.maximum(np.where(G0[:,1]>1.0,dj(G0),-1),np.where((G0[:,1]<1.08)&(AX(G0[:,0])<.35),dsh(G0),-1));add('human',GS[kv[:,0]],F,FM.WT[kv[:,0]],np.clip(cvr/.06+.5,0,1)[kv[:,0]],None,uv,{k:MO[k][kv[:,0]] for k in PN},dup);HID=kv[:len(order),0];print('human',len(kv),len(F))
def prox(name,path,npz,extra=None):
    ev,Wp,Fp,tx,ft,ref=proxy(path,npz);b=G(P0,ev(P0),Wp,P0);Fp=tri(Fp) if Fp.shape[1]==4 else Fp;ft=tri(ft) if ft.shape[1]==4 else ft
    if name=='eyes':q=tx[ft].mean(1);q=~((q[:,0]>.85)&(q[:,1]<.2));Fp,ft=Fp[q],ft[q]      # (the clear cornea: the gloss is the material's)
    key,inv=np.unique(np.stack([Fp.ravel(),ft.ravel()],1),axis=0,return_inverse=True);Wp=np.zeros_like(Wp);Wp[:,NI['Head']]=1
    if extra is not None:b=extra(b)
    add(name,b[key[:,0]],inv.reshape(-1,3),Wp[key[:,0]],None,None,tx[key[:,1]],{k:(G(P0,ev(P0+CT[k]),Wp,P0)-G(P0,ev(P0),Wp,P0))[key[:,0]] for k in PN if k not in('big','thin')})
prox('eyes',DD+'eyes/high-poly/high-poly.mhclo',DD+'eyes/high-poly/high-poly.npz')
prox('lashes',DD+'eyelashes/eyelashes01/eyelashes01.mhclo',DD+'eyelashes/eyelashes01/eyelashes01.npz')
_t=glob.glob(DD+'teeth/teeth_base/*.mhclo')[0];prox('teeth',_t,_t[:-5]+'npz')
def teeth():
    """only what shows between the lips, few triangles; how white each point is goes in `edge` (a tooth, or the gum)"""
    import fast_simplification as fsm;p=parts['teeth'];im=cv2.cvtColor(cv2.imread(DD+'teeth/materials/teeth.png'),cv2.COLOR_BGR2RGB)/255.;h,w=im.shape[:2]
    c=im[np.clip(((1-p['uv'][:,1])*h).astype(int),0,h-1),np.clip((p['uv'][:,0]*w).astype(int),0,w-1)];white=np.clip((c[:,1]/np.maximum(c[:,0],.05)-.55)/.3,0,1)
    f=p['F'][p['V'][p['F']][:,:,2].min(1)>.052];q,inv=np.unique(p['V'].round(6),axis=0,return_inverse=True);inv=inv.ravel();a=np.zeros(len(q));a[inv]=np.arange(len(inv));f=inv[f];us=np.unique(f);mp=np.zeros(len(q),int);mp[us]=np.arange(len(us))
    v,g=fsm.simplify(q[us].astype(np.float32),mp[f].astype(np.int32),target_reduction=.62,agg=3);n=cKDTree(p['V']).query(v)[1];nv=len(v)
    t=np.linspace(0,2*np.pi,17)[:16];disc=np.concatenate([[[0,1.594,.050]],np.stack([.036*np.cos(t),1.594+.031*np.sin(t),.050-.006*np.cos(t)**2],1)]);dF=np.array([[nv,nv+1+i,nv+1+(i+1)%16] for i in range(16)]);z=np.zeros((17,3))      # (the dark at the back of the mouth)
    add('teeth',np.concatenate([v.astype(float),disc]),np.concatenate([g.astype(int),dF]),np.concatenate([p['W'][n],np.repeat(p['W'][n][:1],17,0)]),np.concatenate([white[n],np.zeros(17)]),None,None,{k:np.concatenate([d[n],z+(0 if k[:2]=='x_' else d[n].mean(0))]) for k,d in p['mor'].items()});print('teeth',len(v),len(g),'white',white.mean().round(2))
teeth()
for k,n in(('brow_a',9),('brow_b',10),('brow_c',12)):
    q=glob.glob(DD+f'eyebrows/eyebrow{n:03d}/*.npz')[0];prox(k,q[:-3]+'mhclo',q)
import mh;_g=mh.GA;mh.GA='/tmp/keepassets/';old,oh=mh.athlete();mh.GA=_g
s=old['shoes'];Ws=np.zeros((len(s['pos']),len(N)));[Ws.__setitem__((np.arange(len(Ws)),s['ji'][:,k]),Ws[np.arange(len(Ws)),s['ji'][:,k]]+s['jw'][:,k]) for k in range(4)];import fast_simplification as fsm;sv,sf=fsm.simplify(s['pos'].astype(np.float32),s['idx'].astype(np.int32),target_reduction=.68,agg=3);add('shoes',sv.astype(float),sf.astype(int),Ws[cKDTree(s['pos']).query(sv)[1]])
# ------- the bodies of cloth follow his build: each point with the skin beneath it
kd=cKDTree(G0[u]);ku=u
for n in('jersey','shorts','sleeve','wristband','legsleeve','kneesleeve','socks','headband'):
    p=parts[n];dd,ii=kd.query(p['V'],k=4);w=1/(dd+1e-4);w/=w.sum(1,keepdims=True);ks=('big','thin') if n!='headband' else [k for k in PN if k not in('big','thin')]
    p['mor']={k:(MO[k][ku[ii]]*w[...,None]).sum(1) for k in ks}
if __name__=='__main__':
    import pickle;pickle.dump(dict(parts=parts,G0=G0,u=u,HID=HID,PN=PN,MO=MO,bF=bF),open('b.pkl','wb'))
    for k,p in parts.items():print(k,len(p['V']),len(p['F']),p['V'].min(0).round(3),p['V'].max(0).round(3))
