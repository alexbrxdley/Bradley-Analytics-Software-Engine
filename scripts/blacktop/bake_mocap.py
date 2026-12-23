"""Real basketball movement for Blacktop: CMU motion capture (free to use, mocap.cs.cmu.edu) fitted onto the game's skeleton.
python3 bake_mocap.py <cmu data folder> <rig.txt> <out moves.txt>"""
import sys,json,struct,base64;from mocap_bvh import *
D,RIG,OUT=(sys.argv+['','','',''])[1:4] if len(sys.argv)>3 else ('/home/claude/v2/ext/cmu/data','/home/claude/v2/site/docs/games/blacktop/assets/rig.txt','');b=base64.b64decode(open(RIG).read());n=struct.unpack('<I',b[:4])[0];H=json.loads(b[4:4+n]);BN=H['bones'];NB=len(BN);IX={x['name']:i for i,x in enumerate(BN)}
TR=np.array([x['r'] for x in BN],float);TT=np.array([x['t'] for x in BN],float);PAR=[x['parent'] for x in BN]
RW=np.zeros((NB,4));RP=np.zeros((NB,3))
for i in range(NB):
    p=PAR[i];RW[i]=TR[i] if p<0 else qm(RW[p],TR[i]);RP[i]=TT[i] if p<0 else RP[p]+qr(RW[p],TT[i])
MAP={'Hips':'Hips','Spine':'LowerBack','Spine1':'Spine','Spine2':'Spine1','Neck':'Neck','Head':'Head'}
for s in('Left','Right'):
    for k in('Shoulder','Arm','ForeArm','Hand','UpLeg','Leg','Foot','ToeBase'):MAP[s+k]=s+k
CH={'Arm':'ForeArm','ForeArm':'Hand','UpLeg':'Leg','Leg':'Foot'}
def rot_between(a,b):
    a=a/np.linalg.norm(a);b=b/np.linalg.norm(b);c=np.cross(a,b);q=np.append(c,1+a@b);return q/np.linalg.norm(q)
FPS=H['fps']
def load(f):
    m=B(D+'/'+f+'.bvh');st=max(1,round(1/FPS/m.dt));m.P=m.P[2::st];m.W=m.W[2::st];nm=m.names;R=np.zeros((len(nm),3))
    for j in range(1,len(nm)):R[j]=R[m.par[j]]+m.off[j]
    F=len(m.P);J=nm.index;hipr=-R[J('LeftFoot')][1]
    toT=RP[IX['Hips']][1]-RP[IX['LeftFoot']][1];sc=toT/hipr                                    # their leg -> ours (rig units)
    f0=qr(m.W[:,0],np.array([[0,0,1.]]));yaw=np.unwrap(np.arctan2(f0[:,0],f0[:,2]));k=np.hanning(13);k/=k.sum();yaw=np.convolve(np.pad(yaw,6,'edge'),k,'valid')
    un=quat(np.array([0,1.,0]),-yaw)
    W=np.zeros((F,NB,4))
    for i in range(NB):
        nme=BN[i]['name']
        if nme in MAP:
            j=J(MAP[nme]);C=np.array([0,0,0,1.]);side=nme[:5] if nme.startswith('Right') else 'Left'
            for a,c in CH.items():
                if nme in('Left'+a,'Right'+a):
                    s=nme[:-len(a)];C=rot_between(RP[IX[s+c]]-RP[i],R[J(s+c)]-R[J(nme)])
            W[:,i]=qm(un,qm(m.W[:,j],qm(C,RW[i])))
        else: W[:,i]=qm(W[:,PAR[i]],TR[i])
    L=np.zeros_like(W)
    for i in range(NB): L[:,i]=W[:,i] if PAR[i]<0 else qm(qi(W[:,PAR[i]]),W[:,i])
    floor=np.percentile(np.minimum(m.P[:,J('LeftToeBase'),1],m.P[:,J('RightToeBase'),1]),8)
    hip=m.P[:,0]*sc;hy=(m.P[:,0,1]-floor)*sc+RP[IX['LeftToeBase']][1]
    v=np.gradient(m.P[:,0],axis=0)*FPS*sc/100;vf=v[:,0]*np.sin(yaw)+v[:,2]*np.cos(yaw);vl=v[:,0]*np.cos(yaw)-v[:,2]*np.sin(yaw)
    foot=np.minimum(m.P[:,J('LeftToeBase'),1],m.P[:,J('RightToeBase'),1])*sc-floor*sc
    return dict(L=L,W=W,hy=hy,vf=vf,vl=vl,yaw=yaw,foot=foot,F=F)
def fix(L):
    for f in range(1,len(L)):
        s=np.sign((L[f]*L[f-1]).sum(1));s[s==0]=1;L[f]*=s[:,None]
    return L/np.linalg.norm(L,axis=2,keepdims=True)
KEY=[IX[x] for x in('LeftUpLeg','RightUpLeg','LeftLeg','RightLeg','Spine','Spine2','LeftArm','RightArm','Hips')]
def loop(m,a,b,lo,hi,arms=.35,want=None):
    best=None;W=m['W'];w=np.array([1,1,1,1,.6,.6,arms,arms,.8])
    for i in range(max(2,a),min(b,m['F']-lo-3)):
        for j in range(i+lo,min(i+hi,b,m['F']-3)):
            d=sum((w*(1-np.abs((W[i+k][KEY]*W[j+k][KEY]).sum(1)))).sum() for k in(-1,0,1,2))+abs(m['hy'][i]-m['hy'][j])*.02
            if want and not want(np.mean(m['vf'][i:j]),np.mean(m['vl'][i:j])):continue
            if best is None or d<best[0]:best=(d,i,j)
    d,i,j=best;n=j-i;L=fix(m['L'][i:j+1].copy());hy=m['hy'][i:j+1].copy();L2=m['L'][i:j+1]
    # what's left between the end and the start: shared out along the whole loop
    for bn in range(NB):
        e=qm(L[0,bn],qi(L[n,bn]))
        if e[3]<0:e=-e
        an=2*np.arccos(min(1,e[3]));ax=e[:3]/(np.linalg.norm(e[:3])+1e-9)
        for f in range(n+1):L[f,bn]=qm(quat(ax,an*f/n)[None],L[f,bn][None])[0]
    hy+=(hy[0]-hy[n])*np.arange(n+1)/n
    return fix(L),hy,(float(np.mean(m['vf'][i:j])),float(np.mean(m['vl'][i:j]))),round(d,3),(i,j)
def mirror(L):
    M=L.copy()
    for i,x in enumerate(BN):
        nme=x['name'];o=nme.replace('Left','#').replace('Right','Left').replace('#','Right');k=IX.get(o,i)
        M[:,i]=L[:,k]*np.array([1,-1,-1,1.])
    return M
import pickle
if __name__=='__main__':
    C={};c={}
    g=lambda f:c.setdefault(f,None) or c.__setitem__(f,load(f)) or c[f]
    def add(n,r,mir=None):
        L,hy,v,d,ij=r;C[n]=(L,hy,v);print(f"{n:9s} frames {len(L):3d} speed fwd {v[0]:.2f} left {v[1]:.2f} seam {d} {ij} hip {hy.min():.0f}-{hy.max():.0f}")
        if mir:C[mir]=(fix(mirror(L)),hy,(v[0],-v[1]))
    add('d_fwd',loop(g('006/06_02'),80,170,24,44));add('d_back',loop(g('006/06_06'),10,95,24,44))
    add('d_left',loop(g('006/06_08'),25,84,18,40),'d_right')
    m=g('006/06_13');still=[i for i in range(20,m['F']-60) if np.abs(m['vf'][i:i+30]).max()<.6 and np.abs(m['vl'][i:i+30]).max()<.7];a=still[len(still)//2] if still else 150
    best=None
    for s0 in sorted(set(x//15*15 for x in still)):
        r=loop(m,s0,s0+50,18,42)
        if best is None or r[3]+np.mean(r[1])*.004<best[3]+np.mean(best[1])*.004:best=r
    add('d_low',best or loop(m,150,200,18,42))
    add('d_run',loop(g('102/102_05'),2,26,17,24));add('jog',loop(g('102/102_10'),2,23,15,21))
    m=g('102/102_28');add('s_left',loop(m,2,m['F'],11,24,want=lambda f,l:l>1.45 and abs(f)<.8),'s_right')
    v=np.abs(m['vf'])+np.abs(m['vl'])+.03*(m['hy']-m['hy'].min());k=int(np.argmin(v[4:-4]))+4;L=np.repeat(m['L'][k:k+1],12,0);C['s_low']=(L,m['hy'][k]+1.2*np.sin(np.arange(12)/11*2*np.pi),(0,0));print('s_low at',k,'hip',m['hy'][k])
    best=None
    for f in('102/102_22','102/102_23','102/102_24','102/102_25','102/102_26','078/78_24','078/78_28'):
        q=g(f)
        print(f,'fwd',np.round([q['vf'][i:i+12].mean() for i in range(2,q['F']-12,12)],1),'left',np.round([q['vl'][i:i+12].mean() for i in range(2,q['F']-12,12)],1))
    for n,f,a,b in(('spin_l','102/102_11',4,40),('spin_r','102/102_15',2,40),('feint_r','102/102_18',6,54),('feint_l','102/102_19',6,54),('jumper','124/124_05',66,130),('layup','124/124_06',60,112),('shot2','006/06_15',60,120)):
        m=g(f);b=min(b,m['F']-1);C[n]=(fix(m['L'][a:b].copy()),m['hy'][a:b].copy(),(0,0),m['foot'][a:b].copy(),m['yaw'][a:b].copy());print(n,b-a,'foot lift',np.round(m['foot'][a:b:6],0),'yaw',np.round(np.degrees(m['yaw'][a:b:6]-m['yaw'][a])),'hip',np.round(m['hy'][a:b:6]))
    pickle.dump((C,BN,RP),open('c.pkl','wb'))
