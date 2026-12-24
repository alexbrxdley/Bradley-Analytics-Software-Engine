import torch,torch.nn as nn,torch.nn.functional as F,numpy as np,time,sys,os
sys.path.insert(0,'.');torch.set_num_threads(2);torch.manual_seed(1)
def cb(a,b,s=1,g=1):return nn.Sequential(nn.Conv2d(a,b,3,s,1,groups=g,bias=False),nn.BatchNorm2d(b),nn.ReLU(True))
class R(nn.Module):
    def __init__(s,c):super().__init__();s.a=cb(c,c);s.b=nn.Sequential(nn.Conv2d(c,c,3,1,1,bias=False),nn.BatchNorm2d(c))
    def forward(s,x):return F.relu(x+s.b(s.a(x)))
class Net(nn.Module):
    def __init__(s):
        super().__init__();s.f=nn.Sequential(cb(1,16),cb(16,32,2),R(32),cb(32,64,2),R(64),cb(64,128,2),R(128));s.p=nn.Conv2d(128,48,1);s.h=nn.Sequential(nn.Linear(48*36,256),nn.ReLU(True),nn.Dropout(.3),nn.Linear(256,23))
    def forward(s,x):
        m=x.mean((2,3),keepdim=True);sd=((x-m)**2).mean((2,3),keepdim=True).sqrt();x=(x-m)/(sd+8.);return s.h(F.relu(s.p(s.f(x))).flatten(1))
class Out(nn.Module):
    def __init__(s,n):super().__init__();s.n=n
    def forward(s,x):o=s.n(x);return torch.cat([o[:,:3].softmax(1),o[:,3:13].softmax(1),o[:,13:].softmax(1)],1)
def export(net,p):
    net=net.eval();torch.onnx.export(Out(net),torch.zeros(3,1,48,48),p,input_names=['x'],output_names=['p'],dynamic_axes={'x':{0:'n'},'p':{0:'n'}},opset_version=17,dynamo=False);net.train()
def main():
    d=[np.load(f) for f in sys.argv[2:]];X=torch.from_numpy(np.concatenate([q['x'] for q in d]));Y=torch.from_numpy(np.concatenate([q['y'] for q in d]));N=len(X);EP=int(sys.argv[1]);B=256
    net=Net();print(sum(p.numel() for p in net.parameters())//1000,'k',N,flush=True);op=torch.optim.AdamW(net.parameters(),lr=2e-3,weight_decay=.02);T=EP*(N//B);sc=torch.optim.lr_scheduler.OneCycleLR(op,3e-3,T,pct_start=.15);t=time.time();k=0
    for e in range(EP):
        pm=torch.randperm(N);ls=0
        for i in range(N//B):
            ix=pm[i*B:i*B+B];x=X[ix][:,None].float();y=Y[ix];dx,dy=np.random.randint(-3,4,2);x=torch.roll(x,(int(dy),int(dx)),(2,3));x=x*torch.empty(B,1,1,1).uniform_(.7,1.25)+torch.empty(B,1,1,1).uniform_(-15,15)
            if np.random.rand()<.3:x=255-x
            o=net(x);l=F.cross_entropy(o[:,:3],y[:,0],label_smoothing=.03);a=y[:,0]>0;b=y[:,0]==2;l=l+F.cross_entropy(o[a][:,3:13],y[a,1],label_smoothing=.03)+F.cross_entropy(o[b][:,13:],y[b,2],label_smoothing=.03)
            op.zero_grad();l.backward();op.step();sc.step();ls+=l.item();k+=1
            if i%100==0:print(e,i,round(l.item(),3),round(time.time()-t),flush=True)
        print('ep',e,round(ls/(N//B),3),round(time.time()-t),flush=True);torch.save(net.state_dict(),'n.pt')
        try:export(net,'n.onnx')
        except Exception as ex:print('EXPORT',repr(ex)[:300],flush=True);net.train()
        os.system('true');os.system('python3 ev.py n.onnx 48 | head -2')
if __name__=='__main__':main()
