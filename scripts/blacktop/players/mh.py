"""Blacktop's players from MakeHuman's public-domain (CC0) human: shape it, stand it on the game's skeleton."""
import numpy as np,json,base64,struct
D='/home/claude/v3/mh/deb/usr/share/makehuman/data/';GA='/home/claude/v2/site/docs/games/blacktop/assets/'
B=np.load(D+'3dobjs/base.npz',allow_pickle=True);T=np.load(D+'targets.npz',allow_pickle=True)
C0=B['coord'].astype(np.float64);FV=B['fvert'].astype(int);FT=B['fuvs'].astype(int);TX=B['texco'].astype(np.float64);GRP=B['group']
fg=B['fgstr'].tobytes().decode('latin1');ix=list(B['fgidx'])+[len(fg)];GN=[fg[ix[i]:ix[i+1]] for i in range(len(ix)-1)]
def tgt(name):
    i=T[f'targets/{name}.index'].astype(int);v=T[f'targets/{name}.vector'].astype(np.float64)*1e-3;d=np.zeros_like(C0);d[i]=v;return d
def shape(af=.5,ca=.4,asn=.1,mus=1.,wt=0.):
    """af/ca/asn: the face's makeup; mus: 0.5 average .. 1 most"""
    d=af*tgt('macrodetails/african-male-young')+ca*tgt('macrodetails/caucasian-male-young')+asn*tgt('macrodetails/asian-male-young')
    m=(mus-.5)*2;w='averageweight'
    d+=m*tgt(f'macrodetails/universal-male-young-maxmuscle-{w}')+(1-m)*tgt(f'macrodetails/universal-male-young-averagemuscle-{w}');return d
SK=json.load(open(D+'rigs/game_engine.mhskel'));WG=json.load(open(D+'rigs/default_weights.mhw'))['weights']
def rig():
    b=base64.b64decode(open(GA+'rig.txt').read());n=struct.unpack('<I',b[:4])[0];h=json.loads(b[4:4+n]);base=(4+n+3)&~3
    I=np.frombuffer(b,np.float32,len(h['bones'])*16,base+h['ibm']).reshape(-1,4,4).transpose(0,2,1);J={x['name']:np.linalg.inv(I[i])[:3,3] for i,x in enumerate(h['bones'])};return h,J,[x['name'] for x in h['bones']]
def readheader(f):
    b=base64.b64decode(open(f).read());n=struct.unpack('<I',b[:4])[0];h=json.loads(b[4:4+n]);return b,h,(4+n+3)&~3
def athlete():
    b,h,base=readheader(GA+'athlete.txt');o={}
    for m in h['meshes']:
        n=m['count'];q=np.frombuffer(b,np.uint16,n*3,base+m['pos']).reshape(-1,3);o[m['name']]=dict(pos=np.array(m['lo'])+q/65535*np.array(m['scale']),ji=np.frombuffer(b,np.uint8,n*4,base+m['ji']).reshape(-1,4),jw=np.frombuffer(b,np.uint8,n*4,base+m['jw']).reshape(-1,4)/255.,idx=np.frombuffer(b,np.uint32 if m['idx32'] else np.uint16,m['tris']*3,base+m['idx']).reshape(-1,3),m=m)
        if 'edge' in m:o[m['name']]['edge']=np.frombuffer(b,np.uint8,n,base+m['edge'])/255.
    return o,h
if __name__=='__main__':
    print(len(GN),GN[:20]);h,J,N=rig()
    for k in('Hips','Spine','Spine1','Spine2','Neck','Head','HeadTop_End','LeftEye','LeftShoulder','LeftArm','LeftForeArm','LeftHand','LeftHandMiddle1','LeftHandThumb1','LeftUpLeg','LeftLeg','LeftFoot','LeftToeBase'):print(k,J[k].round(3))
    print(list(SK),list(SK['bones'])[:60]);jt=SK['joints'];print(len(WG),list(WG)[:20])
    P=C0+shape();
    for k in('pelvis','spine_01','spine_02','spine_03','neck_01','head','clavicle_l','upperarm_l','lowerarm_l','hand_l','thigh_l','calf_l','foot_l','ball_l'):
        b=SK['bones'][k];print(k,P[jt[b['head']]].mean(0).round(2),P[jt[b['tail']]].mean(0).round(2))
    A,_=athlete();
    for k,v in A.items():print(k,v['pos'].min(0).round(3),v['pos'].max(0).round(3))
