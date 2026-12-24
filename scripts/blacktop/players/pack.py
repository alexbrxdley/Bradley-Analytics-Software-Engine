import pickle,json,base64,struct,numpy as np,cv2,glob,sys
from scipy.spatial import cKDTree
from mh import *;import fit as FM
d=pickle.load(open('b.pkl','rb'));P=d['parts'];PN=d['PN'];HID=d['HID'];V2='/home/claude/v2/site/docs/games/blacktop/assets/';ORIG='/tmp/keepassets/'
import os,shutil
if not os.path.isdir(ORIG):shutil.copytree(V2,ORIG)
def nrm(V,F,g=None):
    n=np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]);o=np.zeros_like(V);G=F if g is None else g[F]
    for k in range(3):np.add.at(o,G[:,k],n)
    if g is not None:o=o[g]
    return o/np.maximum(1e-12,np.linalg.norm(o,axis=1,keepdims=True))
class Blob:
    def __init__(s):s.b=bytearray()
    def put(s,a):
        while len(s.b)%4:s.b+=b'\0'
        o=len(s.b);s.b+=a.tobytes();return o
def mesh(B,name,p,extra={}):
    V=p['V'];F=p['F'].astype(int);lo=V.min(0);sc=np.maximum(1e-6,V.max(0)-lo);m=dict(name=name,count=len(V),tris=len(F),lo=lo.tolist(),scale=sc.tolist())
    m['pos']=B.put(np.round((V-lo)/sc*65535).astype(np.uint16));N=p.get('N');N=nrm(V,F,p.get('dup')) if N is None else N
    m['nrm']=B.put(np.concatenate([np.round(N*127),np.zeros((len(V),1))],1).astype(np.int8))
    ji=np.argsort(-p['W'],1)[:,:4];jw=np.take_along_axis(p['W'],ji,1);jw=jw/jw.sum(1,keepdims=True);q=np.floor(jw*255).astype(int);q[:,0]+=255-q.sum(1);ji=np.where(q>0,ji,0);m['ji']=B.put(ji.astype(np.uint8));m['jw']=B.put(q.astype(np.uint8))
    m['idx32']=False;assert len(V)<65536;m['idx']=B.put(F.astype(np.uint16).ravel())
    if p.get('edge') is not None:m['edge']=B.put(np.round(np.clip(p['edge'],0,1)*255).astype(np.uint8))
    if p.get('uv') is not None:u=p['uv'];m['uv']=B.put(np.round(np.clip(np.stack([u[:,0],u[:,1]],1),0,1)*65535).astype(np.uint16))
    if p.get('dup') is not None:m['dup']=B.put(p['dup'].astype(np.uint16))
    if p.get('near') is not None:m['near']=B.put(p['near'].astype(np.uint16))
    if p.get('mor'):
        m['mor']={}
        for k,D in p['mor'].items():
            i=np.where(np.abs(D).max(1)>1.5e-4)[0]
            if len(i)==0:continue
            s=float(np.abs(D[i]).max())/127;m['mor'][k]=dict(n=len(i),s=s,i=B.put(i.astype(np.uint16)),d=B.put(np.round(D[i]/s).astype(np.int8)))
    return m
def write(path,hdr,B):
    h=json.dumps(hdr,separators=(',',':')).encode();h+=b' '*((-(4+len(h)))%4);open(path,'wb').write(base64.b64encode(struct.pack('<I',len(h))+h+bytes(B.b)));print(path.split('/')[-1],os.path.getsize(path)//1024,'KB')
B=Blob();ms=[mesh(B,k,p) for k,p in P.items()];write(V2+'athlete.txt',dict(bones=FM.N,params=PN,meshes=ms),B)
# ---- the hair styles, moved from the old head onto this one
def rd(f):
    b=base64.b64decode(open(f).read());n=struct.unpack('<I',b[:4])[0];h=json.loads(b[4:4+n]);return b,h,(4+n+3)&~3
def meshes(f):
    b,h,base=rd(f)
    for m in h['meshes']:
        n=m['count'];yield h,m,dict(V=np.array(m['lo'])+np.frombuffer(b,np.uint16,n*3,base+m['pos']).reshape(-1,3)/65535*np.array(m['scale']),N=np.frombuffer(b,np.int8,n*4,base+m['nrm']).reshape(-1,4)[:,:3]/127.,F=np.frombuffer(b,np.uint32 if m['idx32'] else np.uint16,m['tris']*3,base+m['idx']).reshape(-1,3),ji=np.frombuffer(b,np.uint8,n*4,base+m['ji']).reshape(-1,4),jw=np.frombuffer(b,np.uint8,n*4,base+m['jw']).reshape(-1,4)/255.)
oh=[p for _,m,p in meshes(ORIG+'athlete.txt') if m['name']=='head'][0]['V'];hu=P['human'];nh=hu['V'][:len(HID)]
C=np.array([0,1.700,-.008])
def radial(H,ear):
    H=H[(H[:,1]>1.55)];q=H-C;r=np.linalg.norm(q,axis=1);u=q/r[:,None];
    if ear:m=~((np.abs(H[:,0])>.074)&(H[:,1]<1.685)&(np.abs(H[:,2])<.035));u,r=u[m],r[m]
    t=cKDTree(u)
    def f(U):dd,i=t.query(U,k=8);w=np.exp(-(dd/.06)**2)+1e-6;return (r[i]*w).sum(1)/w.sum(1)
    return f
Ro=radial(oh,True);Rn=radial(nh,True);kd=cKDTree(nh)
for f in sorted(glob.glob(ORIG+'var/hair_*.txt')):
    B=Blob();ms=[]
    for h,m,p in meshes(f):
        V=p['V'];q=V-C;r=np.linalg.norm(q,axis=1);u=q/r[:,None];V=C+u*np.maximum(r+(Rn(u)-Ro(u)),Rn(u)*.98)[:,None];W=np.zeros((len(V),len(FM.N)))
        for k in range(4):np.add.at(W,(np.arange(len(V)),p['ji'][:,k]),p['jw'][:,k])
        ms.append(mesh(B,m['name'],dict(V=V,F=p['F'],W=W,N=p['N'],near=kd.query(V)[1])))
    write(V2+'var/'+f.split('/')[-1],dict(bones=FM.N,params=PN,meshes=ms),B)
for f in('beard_big','beard_full','headband','kneesleeve','legsleeve','sleeve','wristband'):
    q=V2+f'var/{f}.txt'
    if os.path.exists(q):os.remove(q)
# ---- skin: the photo as a ratio of its own middle tone, so any player's tone can be laid on it; hair, brows and what's under the shorts taken out
S='/home/claude/v3/mh/deb/usr/share/makehuman/data/skins/textures/'
hv=hu['V'];uv=hu['uv'];F=hu['F'].astype(int);n=2048
pos=np.zeros((n,n,3),np.float32);mask=np.zeros((n,n),np.uint8)
allF=np.concatenate([FV[GRP==0][:,[0,1,2]],FV[GRP==0][:,[0,2,3]]]);allT=np.concatenate([FT[GRP==0][:,[0,1,2]],FT[GRP==0][:,[0,2,3]]]);G0=d['G0']
for f,t in zip(allF,allT):
    a=TX[t]*[n,-n]+[0,n];x0,y0=np.floor(a.min(0)).astype(int)-1;x1,y1=np.ceil(a.max(0)).astype(int)+2;x0=max(0,x0);y0=max(0,y0);x1=min(n,x1);y1=min(n,y1)
    X,Y=np.meshgrid(np.arange(x0,x1)+.5,np.arange(y0,y1)+.5);v0,v1=a[1]-a[0],a[2]-a[0];den=v0[0]*v1[1]-v1[0]*v0[1]
    if abs(den)<1e-9:continue
    u=((X-a[0,0])*v1[1]-(Y-a[0,1])*v1[0])/den;v=((Y-a[0,1])*v0[0]-(X-a[0,0])*v0[1])/den;k=(u>-.02)&(v>-.02)&(u+v<1.02);g=G0[f];pos[y0:y1,x0:x1][k]=(g[0]+(g[1]-g[0])*u[...,None]+(g[2]-g[0])*v[...,None])[k];mask[y0:y1,x0:x1][k]=255
ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
x,y,z=np.abs(pos[...,0]),pos[...,1],pos[...,2];a=np.arctan2(x,z);hd=(y>1.545)&(x<.13)
hl=np.interp(a,[0,.5,.9,1.05,1.3,1.42,1.8,2.0,3.2],[1.722,1.715,1.700,1.670,1.632,1.655,1.665,1.61,1.575]);scalp=np.where(hd,ss(-.012,.012,y-hl),0)
ear=(x>.071)&(y<1.68)&(y>1.61)&(np.abs(z)<.032);scalp[ear]=0
brow=np.where(hd,np.exp(-((y-1.683)/.0065)**4)*ss(.008,.014,x)*ss(.070,.060,x)*(z>.05),0)
pub=np.where((y>.86)&(y<1.03)&(x<.20)&(z>-.3),1.,0)
lin=lambda c:np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4);enc=lambda l:np.where(l<=.0031308,l*12.92,1.055*l**(1/2.4)-.055)
for nm,out,tone in(('young_darkskinned_male_diffuse','skin_d',None),('young_lightskinned_male_diffuse','skin_l',None)):
    im=cv2.imread(S+nm+'.png');print(im.shape);im=cv2.resize(im,(n,n),interpolation=cv2.INTER_LANCZOS4);L=lin(im[...,::-1].astype(np.float32)/255)
    arm=(mask>0)&(y<1.40)&(y>1.10)&(x<.12)&(z>0);mean=np.median(L[arm],0);fore=(mask>0)&(y>1.695)&(y<1.712)&(x<.04)&(z>.05);fm=np.median(L[fore],0);print(nm,mean,fm)
    big=L.copy();m=((mask>0)&hd&(scalp<.05)&(brow<.05)&~ear).astype(np.float32)[...,None];low=cv2.GaussianBlur(L*m,(0,0),60)/np.maximum(1e-4,cv2.GaussianBlur(m[...,0],(0,0),60))[...,None]
    hi=L/np.maximum(1e-4,cv2.GaussianBlur(L,(0,0),5));k=np.clip(scalp,0,1)[...,None];flat=.6*fm+.4*low;rs=np.random.RandomState(2);nz=1+cv2.GaussianBlur(rs.randn(n,n).astype(np.float32),(0,0),1.2)[...,None]*.10+cv2.GaussianBlur(rs.randn(n,n).astype(np.float32),(0,0),14)[...,None]*1.2;L=L*(1-k)+flat*nz*k
    eb=(x>.055)&(y<1.70)&(y>1.60)&(np.abs(z)<.055);dk=ss(.62,.35,(L/fm).mean(-1))*eb;dk=cv2.GaussianBlur(cv2.dilate(dk.astype(np.float32),np.ones((5,5))),(0,0),2.5)[...,None]*eb[...,None];L=L*(1-dk)+flat*.85*nz*dk
    bl=cv2.GaussianBlur(np.where((brow<.02)[...,None]&hd[...,None],L,0),(0,0),16)/np.maximum(1e-3,cv2.GaussianBlur(((brow<.02)&hd).astype(np.float32),(0,0),16))[...,None];k=np.clip(brow*1.3,0,1)[...,None];L=L*(1-k)+bl*nz*k
    pk=cv2.GaussianBlur(pub.astype(np.float32),(0,0),6)[...,None];L=L*(1-pk)+mean*pk
    # head and body photographed apart: brought to one tone
    hk=np.clip(ss(1.50,1.575,y),0,1)[...,None]*(mask>0)[...,None]*(x<.14)[...,None];R=L/(mean*(1-hk)+(.35*mean+.65*fm)*hk);out_=np.where((mask>0)[...,None],R,1.)
    lu=out_.mean(-1,keepdims=True);out_=lu*np.maximum(out_/np.maximum(lu,1e-4),1e-4)**.62;out_=np.where(out_>1.5,1.5+(out_-1.5)*.45,out_);ed=cv2.dilate(mask,np.ones((3,3)));fill=cv2.GaussianBlur(out_*(mask>0)[...,None],(0,0),7)/np.maximum(1e-3,cv2.GaussianBlur((mask>0).astype(np.float32),(0,0),7))[...,None];out_=np.where((mask>0)[...,None],out_,np.where(cv2.GaussianBlur((mask>0).astype(np.float32),(0,0),7)[...,None]>.002,fill,1.))
    q=np.round(enc(np.clip(out_/3,0,1))*255).astype(np.uint8);cv2.imwrite(V2+out+'.webp',q[...,::-1],[cv2.IMWRITE_WEBP_QUALITY,92]);print(out,os.path.getsize(V2+out+'.webp')//1024,'KB')
    cv2.imwrite('/tmp/'+out+'.jpg',cv2.resize(q[...,::-1],(700,700)))
E=DE='/home/claude/v3/mh/deb/usr/share/makehuman/data/'
e=cv2.imread(DE+'eyes/materials/brown_eye.png')[...,:3];cv2.imwrite(V2+'eye.webp',cv2.resize(e,(512,512),interpolation=cv2.INTER_AREA),[cv2.IMWRITE_WEBP_QUALITY,84])
A=[cv2.imread(glob.glob(DE+q)[0],-1) for q in('eyebrows/eyebrow009/*.png','eyebrows/eyebrow010/*.png','eyebrows/eyebrow012/*.png','eyelashes/eyelashes01/*.png')];print([a.shape for a in A])
t=np.zeros((512,2048),np.uint8)
for i,a in enumerate(A):t[:,i*512:i*512+512]=cv2.resize(a[...,3],(512,512),interpolation=cv2.INTER_AREA)
cv2.imwrite(V2+'brows.webp',t,[cv2.IMWRITE_WEBP_QUALITY,85]);print('brows',os.path.getsize(V2+'brows.webp')//1024,'eye',os.path.getsize(V2+'eye.webp')//1024)
