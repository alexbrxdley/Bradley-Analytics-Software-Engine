import pickle,json,struct,base64,numpy as np,sys
from bake_mocap import mirror,fix,FPS,NB
C,BN,RP=pickle.load(open('c.pkl','rb'));clips=[];body=bytearray()
C['layup_m']=(fix(mirror(C['layup'][0])),)+C['layup'][1:]
for n,c in C.items():
    L=c[0];hy=c[1].copy();nf=len(L)
    if len(c)>3: hy=hy-np.clip(c[3],0,None)*(1 if n in('jumper','layup','layup_m','shot2') else 0)
    hp=np.zeros((nf,3),np.float32);hp[:,1]=hy;hp[:,2]=1.8
    d={'name':n,'frames':nf,'v':[round(float(x),2) for x in c[2]],'rot':len(body)};body+=np.round(L.reshape(-1)*32767).astype(np.int16).tobytes();d['hips']=len(body);body+=hp.tobytes();clips.append(d)
h={'fps':FPS,'n':NB,'clips':clips};hb=json.dumps(h).encode()
while(4+len(hb))%4:hb+=b' '
o=base64.b64encode(struct.pack('<I',len(hb))+hb+bytes(body)).decode();open(sys.argv[1],'w').write(o);print(len(o),[c['name'] for c in clips])
