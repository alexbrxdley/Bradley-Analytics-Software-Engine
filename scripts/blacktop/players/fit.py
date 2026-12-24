import numpy as np;from mh import *
from scipy.spatial.transform import Rotation as Ro
h,J,N=rig();NI={n:i for i,n in enumerate(N)};S0=.1
MAP={'pelvis':'Hips','spine_01':'Spine','spine_02':'Spine1','spine_03':'Spine2','neck_01':'Neck','head':'Head'}
for a,b in(('l','Left'),('r','Right')):
    MAP.update({f'clavicle_{a}':b+'Shoulder',f'upperarm_{a}':b+'Arm',f'lowerarm_{a}':b+'ForeArm',f'hand_{a}':b+'Hand',f'thigh_{a}':b+'UpLeg',f'calf_{a}':b+'Leg',f'foot_{a}':b+'Foot',f'ball_{a}':b+'ToeBase'})
    for f,g in(('thumb','Thumb'),('index','Index'),('middle','Middle'),('ring','Ring'),('pinky','Pinky')):
        for k in(1,2,3):MAP[f'{f}_0{k}_{a}']=f'{b}Hand{g}{k}'
CH={'Hips':'Spine','Spine':'Spine1','Spine1':'Spine2','Spine2':'Neck','Neck':'Head','Head':'HeadTop_End'}
for b in('Left','Right'):
    CH.update({b+'Shoulder':b+'Arm',b+'Arm':b+'ForeArm',b+'ForeArm':b+'Hand',b+'Hand':b+'HandMiddle1',b+'UpLeg':b+'Leg',b+'Leg':b+'Foot',b+'Foot':b+'ToeBase'})
    for g in('Thumb','Index','Middle','Ring','Pinky'):
        for k in(1,2,3):CH[f'{b}Hand{g}{k}']=f'{b}Hand{g}{k+1}'
def weights():
    W=np.zeros((len(C0),len(N)))
    for g,m in MAP.items():
        refs=SK['bones'][g].get('weights_reference') or SK['bones'][g].get('reference') or []
        for r in refs:
            if r in WG:
                a=np.array(WG[r]);W[a[:,0].astype(int),NI[m]]+=a[:,1]
    return W
WT=weights()
def al(a,b):
    a=a/np.linalg.norm(a);b=b/np.linalg.norm(b);c=np.cross(a,b);d=a@b
    if d>.999999:return np.eye(3)
    s=np.linalg.norm(c);return Ro.from_rotvec(c/s*np.arctan2(s,d)).as_matrix()
def frame(d,u):
    d=d/np.linalg.norm(d);u=u-d*(u@d);u/=np.linalg.norm(u);return np.stack([d,u,np.cross(d,u)],1)
def fit(P):
    """P: MakeHuman coordinates (decimetres) -> the game's rest pose (metres)"""
    jt=SK['joints'];jp={m:P[jt[SK['bones'][g]['head']]].mean(0) for g,m in MAP.items()};tail={m:P[jt[SK['bones'][g]['tail']]].mean(0) for g,m in MAP.items()}
    mid=lambda b,n:P[[i for i in jt[SK['bones'][b]['head']]]].mean(0)
    Q=P*S0;out=np.zeros_like(P);W=WT[:len(P)]/np.maximum(1e-9,WT[:len(P)].sum(1,keepdims=True))
    # trunk, neck, head: up and down only (its own shape kept), hips and shoulders at the game's
    y=P[:,1];yk=[jp['LeftFoot'][1],jp['LeftLeg'][1],jp['LeftUpLeg'][1],jp['LeftArm'][1]];gk=[J['LeftFoot'][1],J['LeftLeg'][1],J['LeftUpLeg'][1],J['LeftArm'][1]]
    ey=P[np.concatenate([jt[k] for k in jt if k.startswith('eye') and k.endswith('head')])].mean(0) if any(k.startswith('eye') for k in jt) else None
    R={};O={}   # rotation and point pairs
    sh=S0
    zs=J['LeftArm'][2]+.028-jp['LeftArm'][2]*S0     # (the shoulder joint of the game sits a little far back)
    Tr=np.stack([Q[:,0],np.interp(y,yk,gk),Q[:,2]+zs],1);lo=y<yk[0];Tr[lo,1]=gk[0]+(y[lo]-yk[0])*S0;hi=y>yk[-1];Tr[hi,1]=gk[-1]+(y[hi]-yk[-1])*S0
    trunk=['Hips','Spine','Spine1','Spine2','Neck','Head'];tw=W[:,[NI[b] for b in trunk]].sum(1)
    out+=Tr*tw[:,None]
    for sd,b in((1,'Left'),(-1,'Right')):
        up=jp[b+'ForeArm']-jp[b+'Arm'];lw=jp[b+'Hand']-jp[b+'ForeArm'];hin=np.cross(up,lw);gx=np.array([sd,0,0.]);gh=np.cross(gx,[0,0,1.])
        Ru=frame(gx,gh)@frame(up,hin).T;Rf=frame(gx,gh)@frame(lw,hin).T
        hd=jp[b+'HandMiddle1']-jp[b+'Hand'];ac=jp[b+'HandIndex1']-jp[b+'HandPinky1'];Rh=frame(J[b+'HandMiddle1']-J[b+'Hand'],np.array([0,0,1.]))@frame(hd,ac).T
        rel=Ro.from_matrix(Rh@Rf.T).as_rotvec();tw_=rel@gx        # how far the wrist is turned from the elbow
        def seg(bn,R0,ps=None,twist=0.):
            a0=jp[bn];g0=J[bn].copy();a1=jp.get(CH[bn],tail[bn]);
            if bn.endswith('3') and 'Hand' in bn:a1=tail[bn]
            g1=J[CH[bn]];L0=np.linalg.norm(a1-a0);L1=np.linalg.norm(g1-g0);d=(g1-g0)/L1
            v=(P-a0)@R0.T;ax=v@d;per=v-ax[:,None]*d;s=S0 if ps is None else ps
            if twist:
                t=np.clip(ax/L0,0,1.)*twist;per=Ro.from_rotvec(gx[None]*t[:,None]).apply(per)
            axm=np.where(ax<0,ax*s,np.where(ax>L0,L1+(ax-L0)*s,ax/L0*L1));return g0+d*axm[:,None]+per*s
        add=lambda bn,v:out.__iadd__(v*W[:,NI[bn]][:,None])
        # the collar bone: with the trunk, reaching for the arm
        dl=J[b+'Arm']-(np.array([jp[b+'Arm'][0]*S0,J[b+'Arm'][1],jp[b+'Arm'][2]*S0+zs]));add(b+'Shoulder',Tr+dl*np.clip((P[:,:1]*sd-.23*1)/(abs(jp[b+'Arm'][0])-.23),0,1))
        add(b+'Arm',seg(b+'Arm',Ru));add(b+'ForeArm',seg(b+'ForeArm',Rf,None,tw_))
        # hand and fingers
        ps=S0;add(b+'Hand',seg(b+'Hand',Rh,ps))
        for g in('Thumb','Index','Middle','Ring','Pinky'):
            for k in(1,2,3):
                bn=f'{b}Hand{g}{k}';a1=jp.get(f'{b}Hand{g}{k+1}',tail[bn]);R1=al(Rh@(a1-jp[bn]),J[CH[bn]]-J[bn])@Rh;add(bn,seg(bn,R1,ps))
        for bn in(b+'UpLeg',b+'Leg'):
            a1=jp[CH[bn]];add(bn,seg(bn,al(a1-jp[bn],J[CH[bn]]-J[bn])))
        for bn in(b+'Foot',b+'ToeBase'):
            v=(P-jp[b+'Foot'])*S0;add(bn,J[b+'Foot']+v)
    return out,W,jp,Tr
if __name__=='__main__':
    P=C0+shape();out,W,jp,Tr=fit(P);body=FV[GRP==0];u=np.unique(body);print(len(u),len(body),out[u].min(0).round(3),out[u].max(0).round(3),'w0',(W[u].sum(1)<.99).sum())
    np.savez('fit.npz',p=out,w=W)
    import view;view.show(out,body,'/tmp/fit.jpg')
