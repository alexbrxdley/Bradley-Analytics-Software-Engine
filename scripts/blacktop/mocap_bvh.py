import numpy as np,re
def quat(ax,a):
    s=np.sin(a/2);return np.stack([ax[0]*s,ax[1]*s,ax[2]*s,np.cos(a/2)],-1)
def qm(a,b):
    ax,ay,az,aw=np.moveaxis(a,-1,0);bx,by,bz,bw=np.moveaxis(b,-1,0)
    return np.stack([aw*bx+ax*bw+ay*bz-az*by,aw*by-ax*bz+ay*bw+az*bx,aw*bz+ax*by-ay*bx+az*bw,aw*bw-ax*bx-ay*by-az*bz],-1)
def qi(a): return a*np.array([-1,-1,-1,1.])
def qr(q,v):
    v=np.broadcast_to(np.concatenate([v,np.zeros(v.shape[:-1]+(1,))],-1),np.broadcast_shapes(q.shape,v.shape[:-1]+(4,)));return qm(qm(q,v),qi(q))[...,:3]
class B:
    def __init__(s,f):
        t=open(f).read().split();s.names=[];s.par=[];s.off=[];s.ch=[];st=[];i=0;s.end={}
        while t[i]!='MOTION':
            w=t[i]
            if w in('ROOT','JOINT'): s.names.append(t[i+1]);s.par.append(st[-1] if st else -1);cur=len(s.names)-1;s.off.append(None);s.ch.append([]);i+=2;pend=cur
            elif w=='End': pend=-2;i+=2
            elif w=='{': st.append(pend if pend!=-2 else -2);i+=1
            elif w=='}': st.pop();i+=1
            elif w=='OFFSET':
                o=[float(x) for x in t[i+1:i+4]]
                if st[-1]==-2: s.end[st[-2]]=o
                else: s.off[st[-1]]=o
                i+=4
            elif w=='CHANNELS': n=int(t[i+1]);s.ch[st[-1]]=t[i+2:i+2+n];i+=2+n
            else:i+=1
        n=int(t[i+2]);s.dt=float(t[i+5]);D=np.array(t[i+6:],dtype=np.float32).reshape(n,-1);s.n=n
        s.off=np.array(s.off);c=0;N=len(s.names);s.L=np.zeros((n,N,4));s.L[...,3]=1;s.root=np.zeros((n,3))
        for j in range(N):
            q=np.zeros((n,4));q[:,3]=1
            for h in s.ch[j]:
                v=D[:,c];c+=1
                if h.endswith('position'): 
                    if j==0:s.root[:,'XYZ'.index(h[0])]=v
                else: q=qm(q,quat(np.eye(3)['XYZ'.index(h[0])],np.radians(v)))
            s.L[:,j]=q
        s.W=np.zeros_like(s.L);s.P=np.zeros((n,N,3))
        for j in range(N):
            p=s.par[j]
            if p<0:s.W[:,j]=s.L[:,j];s.P[:,j]=s.root
            else:s.W[:,j]=qm(s.W[:,p],s.L[:,j]);s.P[:,j]=s.P[:,p]+qr(s.W[:,p],s.off[j][None])
