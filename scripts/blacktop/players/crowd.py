import numpy as np,json,base64,struct,fast_simplification as fs
from scipy.spatial import cKDTree
b=base64.b64decode(open('/tmp/keepassets/crowd.txt').read());n0=struct.unpack('<I',b[:4])[0];h=json.loads(b[4:4+n0]);base=(4+n0+3)&~3;n=h['count']
pos=np.frombuffer(b,np.float32,n*3,base).reshape(-1,3);nr=np.frombuffer(b,np.int8,n*4,base+n*12).reshape(-1,4);at=np.frombuffer(b,np.uint8,n*8,base+n*16).reshape(-1,8);idx=np.frombuffer(b,np.uint32 if h['idx32'] else np.uint16,h['tris']*3,base+n*24).reshape(-1,3).astype(int)
print(np.unique(at[:,0],return_counts=True))
P,A,N,F=[],[],[],[];o=0
tid=at[idx,0];part=np.array([np.bincount(t).argmax() for t in tid])
for k in np.unique(part):
    f=idx[part==k];u,i=np.unique(f,return_inverse=True);v=pos[u];f=i.reshape(-1,3)
    if len(f)>60:v2,f2=fs.simplify(v.astype(np.float32),f.astype(np.int32),target_reduction=.70,agg=4)
    else:v2,f2=v,f
    j=u[cKDTree(v).query(v2)[1]];a=at[j].copy();a[:,0]=k;P.append(v2);A.append(a);N.append(nr[j]);F.append(f2+o);o+=len(v2)
P=np.concatenate(P).astype(np.float32);A=np.concatenate(A);N=np.concatenate(N);F=np.concatenate(F).astype(np.uint16);print(len(P),len(F))
hd=dict(h,count=len(P),tris=len(F),idx32=False);q=json.dumps(hd,separators=(',',':')).encode();q+=b' '*((-(4+len(q)))%4);d=struct.pack('<I',len(q))+q+P.tobytes()+N.astype(np.int8).tobytes()+A.astype(np.uint8).tobytes()+F.tobytes()
open('/home/claude/v2/site/docs/games/blacktop/assets/crowd.txt','wb').write(base64.b64encode(d));print(len(d))
