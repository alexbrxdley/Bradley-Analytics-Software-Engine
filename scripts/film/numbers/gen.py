import cv2,numpy as np,glob,json,random,sys,os
from PIL import Image,ImageDraw,ImageFont
from multiprocessing import Pool
S=48
FN=[]
for f in glob.glob('/usr/share/fonts/**/*.ttf',recursive=True)+glob.glob('/usr/share/fonts/**/*.otf',recursive=True):
    n=os.path.basename(f).lower()
    if any(k in n for k in('emoji','symbol','math','mono','cjk','arab','thai','dingbat','music','icons','script','cursive','braille')):continue
    if any(k in n for k in('bold','black','heavy','condensed','oswald','anton','bebas','impact','league','graduate','cond','semibold','extrabold')) and 'italic' not in n and 'oblique' not in n: FN.append(f)
def glyph(font,txt,h=80,sq=1.):
    ft=ImageFont.truetype(font,110);b=ft.getbbox(txt);w=b[2]-b[0];hh=b[3]-b[1]
    if w<8 or hh<30:return None
    im=Image.new('L',(w+4,hh+4));ImageDraw.Draw(im).text((2-b[0],2-b[1]),txt,font=ft,fill=255);a=np.array(im);return cv2.resize(a,(max(6,int(a.shape[1]*h/a.shape[0]*sq)),h),interpolation=cv2.INTER_AREA)
def oct_digit(d,h=80,t=None):
    # block athletic digits: straight strokes with cut corners (what most NBA jerseys use)
    w=int(h*random.uniform(.5,.68));t=t or int(h*random.uniform(.16,.24));c=int(t*random.uniform(.3,.9));im=np.zeros((h,w),np.uint8)
    seg={'0':'abcdef','1':'','2':'abged','3':'abgcd','4':'fgbc','5':'afgcd','6':'afgedc','7':'abc','8':'abcdefg','9':'abcdfg'}[d];m=h//2
    R={'a':(0,0,w,t),'d':(0,h-t,w,h),'g':(0,m-t//2,w,m+t//2),'f':(0,0,t,m),'b':(w-t,0,w,m),'e':(0,m,t,h),'c':(w-t,m,w,h)}
    if d=='1':
        x=w//2;im[:,x-t//2:x+t//2+1]=255;cv2.fillPoly(im,[np.array([[x-t//2,0],[x-t//2-t,t],[x-t//2-t,t+t//2],[x-t//2,t]])],255)
        if random.random()<.6:im[h-t:,x-t:x+t]=255
        return im[:,max(0,x-t-t//2):min(w,x+t+t//2)]
    if d=='7' and random.random()<.6: im[:t]=255;cv2.line(im,(w-t//2,t//2),(int(w*.35),h),255,t)
    else:
        for s in seg:x0,y0,x1,y1=R[s];im[y0:y1,x0:x1]=255
        if d=='4' and random.random()<.5:
            im[:]=0;im[:,w-t-t//2:w-t//2]=255;im[int(h*.6):int(h*.6)+t]=255;cv2.line(im,(w-t,0),(t//2,int(h*.65)),255,t)
    for (x,y),(a,b) in {(0,0):(1,1),(w-1,0):(-1,1),(0,h-1):(1,-1),(w-1,h-1):(-1,-1)}.items():
        cv2.fillPoly(im,[np.array([[x,y],[x+a*c,y],[x,y+b*c]])],0)
    return im
def num_mask(t):
    h=80
    if random.random()<.45:
        ds=[oct_digit(c) for c in t]
    else:
        f=random.choice(FN);sq=random.uniform(.8,1.15);ds=[glyph(f,c,sq=sq if c!='1' else 1) for c in t]
        if any(d is None for d in ds):return num_mask(t)
    g=random.randint(2,12);W=sum(d.shape[1] for d in ds)+g*(len(ds)-1);o=np.zeros((h,W),np.uint8);x=0
    for d in ds:o[:,x:x+d.shape[1]]=cv2.resize(d,(d.shape[1],h));x+=d.shape[1]+g
    return o
def word_mask(n,h=20):
    f=random.choice(FN);t=''.join(random.choice('ABCDEFGHIJKLMNOPRSTUVWYZ') for _ in range(n));return glyph(f,t,h)
JC=[(245,245,245),(235,235,240),(250,250,250),(40,90,20),(30,30,170),(160,60,20),(120,40,30),(40,40,40),(25,25,25),(20,20,200),(90,30,60),(0,160,230),(30,110,230),(130,50,85),(60,60,60),(200,190,120),(150,90,0),(50,30,110),(180,140,60),(200,200,200)]
SK=[(60,80,120),(40,55,85),(90,120,170),(130,165,215),(30,40,60),(150,180,225)]
BG=None
def bgs():
    global BG
    if BG is None:
        BG=[]
        for c in('c3','c4','d1','n1','n2','n3','g1','g2'):
            fs=sorted(glob.glob(f'/home/claude/w/clips/{c}/*.jpg'));
            for f in fs[::max(1,len(fs)//10)][:10]:
                im=cv2.imread(f)
                if im is not None: BG.append(im)
    return BG
def back(P):
    im=random.choice(bgs());h,w=im.shape[:2];q=random.randint(30,130);x=random.randint(0,w-q-1);y=random.randint(0,h-q-1);return cv2.resize(im[y:y+q,x:x+q],(P,P),interpolation=cv2.INTER_LINEAR)
def person(P,num,cx,scale,jc=None):
    """RGBA-like (img,alpha) of a torso with a number, drawn flat then warped; returns the visible part of the number"""
    T=np.zeros((P,P,3),np.float32);A=np.zeros((P,P),np.float32)
    jc=np.array(jc if jc is not None else random.choice(JC),float);lum=jc.mean()
    nc=np.array(random.choice([c for c in JC+[(255,255,255)]*4+[(20,20,20)]*3 if abs(np.mean(c)-lum)>45]),float)
    W=int(P*random.uniform(.40,.54));H=int(P*.86);J=np.zeros((H,W,3),np.float32)+jc.astype(np.float32);Al=np.ones((H,W),np.float32)
    # arm holes, neck
    aw=int(W*random.uniform(.08,.2));ah=int(H*random.uniform(.2,.34));pts=lambda q:[np.array(q)]
    cv2.ellipse(Al,(0,int(ah*.4)),(aw,ah),0,0,360,0,-1);cv2.ellipse(Al,(W,int(ah*.4)),(aw,ah),0,0,360,0,-1);cv2.ellipse(Al,(W//2,0),(int(W*.2),int(H*random.uniform(.02,.09))),0,0,360,0,-1)
    if random.random()<.4:
        tc=random.choice(JC);k=random.randint(1,4);J[:, :k]=tc;J[:,-k:]=tc
    y0=.26
    if num is not None:
        m=num_mask(num);nh=int(H*random.uniform(.24,.40));nw=min(int(W*(.84 if len(num)>1 else .42)),int(m.shape[1]*nh/m.shape[0]*random.uniform(.85,1.1)));m=cv2.resize(m,(max(3,nw),nh),interpolation=cv2.INTER_AREA).astype(np.float32)/255
        ny=int(H*random.uniform(.30,.44));nx=(W-nw)//2+random.randint(-2,2)
        if random.random()<.5:
            k=random.choice([3,5]);oc=np.array(random.choice(JC),float);e=cv2.dilate(cv2.copyMakeBorder(m,4,4,4,4,cv2.BORDER_CONSTANT),np.ones((k,k)));put(J,e,nx-4,ny-4,oc)
        put(J,m,nx,ny,nc);y0=ny/H
    if random.random()<.8:
        w=word_mask(random.randint(4,11),int(max(6,H*random.uniform(.06,.13))))
        if w is not None:
            ww=min(W-4,w.shape[1]);w=cv2.resize(w,(ww,w.shape[0])).astype(np.float32)/255;yy=int(H*(y0-.02))-w.shape[0]-random.randint(0,5);put(J,w,(W-ww)//2,max(0,yy),nc)
    if random.random()<.5: J[int(H*.80):int(H*.80)+random.randint(3,10)]=random.choice(JC)
    # folds of cloth
    n=cv2.resize(np.random.randn(6,5).astype(np.float32),(W,H),interpolation=cv2.INTER_CUBIC)*random.uniform(3,16);J+=n[...,None];J+=np.linspace(random.uniform(-35,35),random.uniform(-35,35),W)[None,:,None]
    # turned away: narrower, digits foreshortened on one side; leaning
    turn=random.uniform(0,1)**1.4;sx=1-.55*turn;side=random.choice([-1,1]);a=np.deg2rad(random.gauss(0,13));sh=random.gauss(0,.14)
    src=np.float32([[0,0],[W,0],[W,H],[0,H]]);per=.10*turn
    q=np.float32([[-W/2*sx,-H*.42],[W/2*sx,-H*.42],[W/2*sx,H*.58],[-W/2*sx,H*.58]]);
    k=1 if side>0 else 0
    for i in((1,2) if side>0 else (0,3)): q[i,1]*=1-per*2
    q[:,0]+=q[:,1]*sh;R=np.float32([[np.cos(a),-np.sin(a)],[np.sin(a),np.cos(a)]]);q=q@R.T*scale;q+=[cx,P*.46]
    # curve round the body
    if turn>.15:
        u=np.linspace(-1,1,W);g=.9*turn;v=(np.sin(u*1.2*g+side*g*.5)-np.sin(-1.2*g+side*g*.5))/(np.sin(1.2*g+side*g*.5)-np.sin(-1.2*g+side*g*.5));mx=np.interp(np.linspace(0,1,W),v if v[1]>v[0] else np.linspace(0,1,W),np.arange(W)).astype(np.float32)
        mp=np.tile(mx,(H,1));my=np.tile(np.arange(H,dtype=np.float32)[:,None],(1,W));J=cv2.remap(J,mp,my,cv2.INTER_LINEAR)
    M=cv2.getPerspectiveTransform(src,q);return cv2.warpPerspective(J,M,(P,P),flags=cv2.INTER_AREA),cv2.warpPerspective(Al,M,(P,P)),jc,q
def put(J,m,x,y,c):
    H,W=J.shape[:2];x0=max(0,x);y0=max(0,y);x1=min(W,x+m.shape[1]);y1=min(H,y+m.shape[0])
    if x1<=x0 or y1<=y0:return
    a=m[y0-y:y1-y,x0-x:x1-x,None];J[y0:y1,x0:x1]=J[y0:y1,x0:x1]*(1-a)+np.array(c,np.float32)*a
def comp(I,t,a):return I*(1-a[...,None])+t*a[...,None]
def sample():
    P=128;I=back(P).astype(np.float32);r=random.random();lab=None
    if r<.12:   # no player at all
        pass
    else:
        if r<.27: num=None
        else: num=str(random.randint(0,99)) if random.random()<.72 else str(random.randint(0,9))
        if num is not None and random.random()<.02: num='00'
        sc=random.uniform(.92,1.42);skin=random.choice(SK)
        # someone behind or beside, with a number of his own at the edge
        if random.random()<.35:
            t,a,_,_=person(P,str(random.randint(0,99)),random.choice([random.uniform(-10,18),random.uniform(P-18,P+10)]),random.uniform(.8,1.1));I=comp(I,t,a)
        cx=P/2+random.gauss(0,9)
        cv2.ellipse(I,(int(cx+random.gauss(0,5)),int(P*random.uniform(-.02,.06))),(int(P*.11),int(P*.15)),0,0,360,skin,-1)   # head/neck
        cv2.ellipse(I,(int(cx),int(P*.16)),(int(P*.30),int(P*.10)),0,0,360,skin,-1)
        t,a,jc,q=person(P,num,cx,sc);I=comp(I,t,a);lab=num;cov=0
        nx,ny=cx,P*.44;half=P*.15*sc
        for _ in range(random.choice([0,1,1,2])):   # his arms, or another's
            x0=cx+random.choice([-1,1])*random.uniform(.18,.34)*P;y0=random.uniform(.12,.3)*P;ang=random.uniform(-.5,.5) if random.random()<.75 else random.uniform(-2.2,2.2);l=random.uniform(.3,.7)*P;x1=x0+np.sin(ang)*l;y1=y0+np.cos(ang)*l;w=int(P*random.uniform(.07,.13))
            mk=np.zeros((P,P),np.uint8);cv2.line(mk,(int(x0),int(y0)),(int(x1),int(y1)),1,w);I=np.where(mk[...,None]>0,np.array(skin,np.float32)+random.uniform(-18,18),I)
            cov+=mk[int(ny-half):int(ny+half),int(max(0,nx-half)):int(nx+half)].mean()
        if random.random()<.22:   # a man in front
            t,a,_,_=person(P,None,cx+random.choice([-1,1])*random.uniform(.2,.6)*P,random.uniform(.9,1.25));I=comp(I,t,a);cov+=a[int(ny-half):int(ny+half),int(max(0,nx-half)):int(nx+half)].mean()
        wid=np.hypot(*(q[1]-q[0]))/P
        if lab is not None and (cov>.33 or (len(lab)>1 and (cov>.2 or wid<.20)) or wid<.13): return sample()
    # the crop: about where the real ones are taken, then the camera: small, smeared, compressed
    z=random.uniform(.86,1.12);dx,dy=random.gauss(0,5),random.gauss(0,7);M=np.float32([[S/P*z,0,S/2-(P/2+dx)*S/P*z],[0,S/P*z,S/2-(P/2+dy)*S/P*z]])
    if random.random()<.45:
        k=random.randint(2,11);K=np.zeros((k,k),np.float32);an=random.uniform(0,np.pi);cv2.line(K,(int(k/2-np.cos(an)*k/2),int(k/2-np.sin(an)*k/2)),(int(k/2+np.cos(an)*k/2),int(k/2+np.sin(an)*k/2)),1,1);K/=max(1e-6,K.sum());I=cv2.filter2D(I,-1,K)
    n=random.choice([24,30,36,42,48,60,80]);I=cv2.resize(cv2.GaussianBlur(I,(0,0),random.uniform(.4,1.6)),(n,n),interpolation=cv2.INTER_AREA);I=I+np.random.randn(n,n,1)*random.uniform(0,5)
    I=np.clip(I*random.uniform(.5,1.2)+random.uniform(-15,15),0,255).astype(np.uint8)
    if random.random()<.7:I=cv2.imdecode(cv2.imencode('.jpg',I,[1,random.randint(35,92)])[1],1)
    I=cv2.resize(I,(P,P),interpolation=cv2.INTER_LINEAR);G=cv2.cvtColor(cv2.warpAffine(I,M,(S,S),flags=cv2.INTER_AREA,borderMode=cv2.BORDER_REPLICATE),cv2.COLOR_BGR2GRAY)
    if lab is None:y=(0,0,0)
    elif len(lab)==1:y=(1,int(lab),0)
    else:y=(2,int(lab[0]),int(lab[1]))
    return G,y
def many(a):
    sd,n=a;random.seed(sd);np.random.seed(sd);cv2.setNumThreads(1);X=np.zeros((n,S,S),np.uint8);Y=np.zeros((n,3),np.int64)
    for i in range(n):X[i],Y[i]=sample()
    return X,Y
if __name__=='__main__':
    N=int(sys.argv[1]);k=2000
    with Pool(2) as p:R=p.map(many,[(int(sys.argv[2])+i,k) for i in range(N//k)],chunksize=1)
    np.savez(sys.argv[3],x=np.concatenate([r[0] for r in R]),y=np.concatenate([r[1] for r in R]))
