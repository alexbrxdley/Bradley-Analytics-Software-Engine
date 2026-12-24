"""real players' crops mixed in: ft.py train-clips(c1/c2/c1+c2) out ; the label is the man's own number, trusted only where the reader, taught on drawn jerseys, finds it at least possible"""
import sys;tr_,out=sys.argv[1].split('+'),sys.argv[2];sys.argv=['x']
from ev import *;import torch;from tr import *
torch.manual_seed(3);np.random.seed(3)
net=Net();net.load_state_dict(torch.load('n.pt'));net.eval();X=[];Y=[];ims={}
with torch.no_grad():
    for c,f,b,tm,num in data():
        if c not in tr_:continue
        if (c,f) not in ims:ims={(c,f):cv2.imread(f'/home/claude/w/clips/{c}/{f+1:04d}.jpg')}
        im=ims[(c,f)]
        if im is None:continue
        for sc in range(3):
            w,h=b[2]-b[0],b[3]-b[1];bb=[b[0]+np.random.randn()*.03*w,b[1]+np.random.randn()*.02*h,b[2]+np.random.randn()*.03*w,b[3]+np.random.randn()*.02*h];q=np.stack([cv2.cvtColor(z,cv2.COLOR_BGR2GRAY) for z in crops(im,bb,48)]);o=Out(net)(torch.from_numpy(q)[:,None].float()).numpy();p=np.mean([dec(v).get(num,0) if num else v[0] for v in o]);no=o[:,0].mean()
            if num is None:
                if tm is None and no>.3:X.append(q[sc]);Y.append((0,0,0))
            elif p>.03:X.append(q[sc]);Y.append((len(num),int(num[0]),int(num[1]) if len(num)>1 else 0))
            elif no>.85:X.append(q[sc]);Y.append((0,0,0))
X=torch.from_numpy(np.stack(X));Y=torch.tensor(Y);print('real',len(X),(Y[:,0]>0).sum().item(),flush=True)
d=np.load('a.npz');SX=torch.from_numpy(d['x']);SY=torch.from_numpy(d['y']);net.train();op=torch.optim.AdamW(net.parameters(),lr=4e-4,weight_decay=.02);n=360
for k in range(n):
    for g in op.param_groups:g['lr']=4e-4*(1-k/n)+1e-5
    a=torch.randint(0,len(SX),(128,));r=torch.randint(0,len(X),(64,));x=torch.cat([SX[a],X[r]])[:,None].float();y=torch.cat([SY[a],Y[r]]);dx,dy=np.random.randint(-3,4,2);x=torch.roll(x,(int(dy),int(dx)),(2,3))*torch.empty(192,1,1,1).uniform_(.7,1.25)+torch.empty(192,1,1,1).uniform_(-15,15);o=net(x);i=y[:,0]>0;j=y[:,0]==2
    l=F.cross_entropy(o[:,:3],y[:,0],label_smoothing=.02)+F.cross_entropy(o[i][:,3:13],y[i,1],label_smoothing=.02)+F.cross_entropy(o[j][:,13:],y[j,2],label_smoothing=.02);op.zero_grad();l.backward();op.step()
    if k%100==0:print(k,round(l.item(),3),flush=True)
torch.save(net.state_dict(),out+'.pt');export(net,out+'.onnx')
