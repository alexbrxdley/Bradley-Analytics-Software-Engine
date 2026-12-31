"""The app's opening, path traced: python3 open.py OUT size spp first last step"""
import bpy, math, sys, os
import numpy as np
from mathutils import Vector, Euler
OUT,SZ,SPP,A0,A1,ST=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),int(sys.argv[4]),int(sys.argv[5]),int(sys.argv[6])
os.makedirs(OUT,exist_ok=True); bpy.ops.wm.read_factory_settings(use_empty=True); S=bpy.context.scene; C=S.collection
from PIL import Image, ImageFilter
T=Image.open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'coin.webp')).convert('RGB').resize((1400,1400),Image.LANCZOS)
r,g,b=T.split(); soft=lambda im,k:np.asarray(im.filter(ImageFilter.GaussianBlur(k)),dtype=np.float32)/255
R,G,B=soft(r,1.2),soft(g,1.2),np.clip(soft(b,.6)*1.5,0,1)
H=np.maximum(R*.020,G*.034-B*np.minimum(1,G)*.010)

CUT=.912   # the picture's own gold ring ends here: nothing of the disc is drawn past it
Ri=.925/CUT
def mesh(name,V,F,uv=None,smooth=True):
    m=bpy.data.meshes.new(name); m.from_pydata(V,[],F)
    if uv is not None:
        l=m.uv_layers.new(name="u"); idx=np.empty(len(m.loops),dtype=np.int32); m.loops.foreach_get("vertex_index",idx); l.data.foreach_set("uv",uv[idx].astype(np.float32).ravel())
    if smooth: m.polygons.foreach_set("use_smooth",[True]*len(m.polygons))
    o=bpy.data.objects.new(name,m); C.objects.link(o); return o
def face():
    n=700; xs=np.linspace(-1,1,n); X,Y=np.meshgrid(xs,xs); rr=np.hypot(X,Y); px=np.clip(((X+1)/2*1399).round().astype(int),0,1399); py=np.clip(((1-Y)/2*1399).round().astype(int),0,1399)
    Z=H[py,px]+.052; 
    sq=np.where(rr>CUT,CUT/np.maximum(rr,1e-6),1); X=X*sq; Y=Y*sq      # (the points just past the edge are pulled onto it: a perfectly round cut)
    V=np.stack([X*Ri,Y*Ri,Z],-1).reshape(-1,3); uv=np.stack([(X+1)/2,(Y+1)/2],-1).reshape(-1,2)
    ok=(rr<=CUT+.0045); I=np.arange(n*n).reshape(n,n); q=ok[:-1,:-1]&ok[1:,:-1]&ok[:-1,1:]&ok[1:,1:]
    F=np.stack([I[:-1,:-1][q],I[:-1,1:][q],I[1:,1:][q],I[1:,:-1][q]],-1)
    return mesh("face",V.tolist(),F.tolist(),uv)
def lathe(name,P,seg=360):
    k=len(P); V=[];F=[]
    for i in range(seg):
        a=2*math.pi*i/seg
        for (x,z) in P: V.append((x*math.cos(a),x*math.sin(a),z))
    for i in range(seg):
        for j in range(k):
            j2=(j+1)%k; i2=(i+1)%seg; F.append((i*k+j,i2*k+j,i2*k+j2,i*k+j2))
    return mesh(name,V,F)
def rounded(r0,r1,h,c,n=6):
    P=[]
    for cx,cz,a0 in((r1-c,h-c,0),(r0+c,h-c,90),(r0+c,-h+c,180),(r1-c,-h+c,270)):
        for i in range(n+1):
            a=math.radians(a0+90*i/n); P.append((cx+c*math.cos(a),cz+c*math.sin(a)))
    return P
def M(name): m=bpy.data.materials.new(name); m.use_nodes=True; return m,m.node_tree.nodes,m.node_tree.links,m.node_tree.nodes["Principled BSDF"]
def img(n,arr,name):
    h,w=arr.shape[:2]; im=bpy.data.images.new(name,w,h,float_buffer=True); im.colorspace_settings.name="Non-Color"; a=np.ones((h,w,4),np.float32); a[...,:arr.shape[2]]=arr; im.pixels.foreach_set(a[::-1].ravel()); im.pack(); t=n.new("ShaderNodeTexImage"); t.image=im; return t
def gold(n,l):
    # the logo's own gold: light at the top left, deeper at the bottom right
    tc=n.new("ShaderNodeTexCoord"); s=n.new("ShaderNodeSeparateXYZ"); l.new(tc.outputs["Object"],s.inputs[0]); m=n.new("ShaderNodeMath"); m.operation="SUBTRACT"; l.new(s.outputs[1],m.inputs[0]); l.new(s.outputs[0],m.inputs[1])
    rg=n.new("ShaderNodeMapRange"); rg.inputs[1].default_value=-1.1; rg.inputs[2].default_value=1.1; l.new(m.outputs[0],rg.inputs[0]); cr=n.new("ShaderNodeValToRGB"); l.new(rg.outputs[0],cr.inputs[0])
    cr.color_ramp.elements[0].color=(.60,.32,.022,1); cr.color_ramp.elements[1].color=(.98,.76,.30,1); e=cr.color_ramp.elements.new(.5); e.color=(.83,.53,.10,1); return cr.outputs[0]
m1,n,l,p=M("face"); t=img(n,np.stack([R,G,B],-1),"mask"); s=n.new("ShaderNodeSeparateColor"); l.new(t.outputs[0],s.inputs[0])
def mix(a,b,f,kind="RGBA"):
    x=n.new("ShaderNodeMix"); x.data_type=kind; ia,ib,o=(6,7,2) if kind=="RGBA" else (2,3,0); l.new(f,x.inputs[0])
    for i,v in((ia,a),(ib,b)):
        if hasattr(v,"links"): l.new(v,x.inputs[i])
        else: x.inputs[i].default_value=v
    return x.outputs[o]
gr=gold(n,l)
words=mix((.86,.86,.86,1),(.20,.20,.205,1),s.outputs[2])
col=mix(mix((.0135,.0135,.014,1),gr,s.outputs[0]),words,s.outputs[1]); l.new(col,p.inputs["Base Color"])
l.new(mix(mix(.0,1.,s.outputs[0],"FLOAT"),0.,s.outputs[1],"FLOAT"),p.inputs["Metallic"])
l.new(mix(mix(.46,.20,s.outputs[0],"FLOAT"),.38,s.outputs[1],"FLOAT"),p.inputs["Roughness"]); p.inputs["Specular IOR Level"].default_value=.28
l.new(mix((0,0,0,1),mix((1,1,1,1),(.12,.12,.12,1),s.outputs[2]),s.outputs[1]),p.inputs["Emission Color"]); p.inputs["Emission Strength"].default_value=.34
m2,n,l,p=M("gold"); l.new(gold(n,l),p.inputs["Base Color"]); p.inputs["Metallic"].default_value=1; p.inputs["Roughness"].default_value=.16
# holographic silver: polished silver whose reflections split into soft colours as it turns
m3,n,l,p=M("holo"); ge=n.new("ShaderNodeNewGeometry"); tc=n.new("ShaderNodeTexCoord"); vt=n.new("ShaderNodeVectorTransform"); vt.vector_type="NORMAL"; vt.convert_from="WORLD"; vt.convert_to="CAMERA"; l.new(ge.outputs["Normal"],vt.inputs[0])
sp=n.new("ShaderNodeSeparateXYZ"); l.new(vt.outputs[0],sp.inputs[0]); so=n.new("ShaderNodeSeparateXYZ"); l.new(tc.outputs["Object"],so.inputs[0])
at=n.new("ShaderNodeMath"); at.operation="ARCTAN2"; l.new(so.outputs[1],at.inputs[0]); l.new(so.outputs[0],at.inputs[1])
def ma(op,a,b):
    x=n.new("ShaderNodeMath"); x.operation=op
    for i,v in((0,a),(1,b)):
        if hasattr(v,"links"): l.new(v,x.inputs[i])
        else: x.inputs[i].default_value=v
    return x.outputs[0]
shift=n.new("ShaderNodeValue"); h=ma("ADD",ma("ADD",ma("MULTIPLY",at.outputs[0],.3183),ma("ADD",ma("MULTIPLY",sp.outputs[0],.9),ma("MULTIPLY",sp.outputs[1],.7))),shift.outputs[0]); hf=ma("FRACT",h,0.)
hs=n.new("ShaderNodeCombineColor"); hs.mode="HSV"; l.new(hf,hs.inputs[0]); hs.inputs[1].default_value=.52; hs.inputs[2].default_value=.97; l.new(hs.outputs[0],p.inputs["Base Color"]); l.new(hs.outputs[0],p.inputs["Emission Color"]); p.inputs["Emission Strength"].default_value=.16; p.inputs["Metallic"].default_value=1; p.inputs["Roughness"].default_value=.24; p.inputs["Coat Weight"].default_value=.5; p.inputs["Coat Roughness"].default_value=.03
coin=bpy.data.objects.new("coin",None); C.objects.link(coin); ringE=bpy.data.objects.new("ringE",None); C.objects.link(ringE)
f=face(); f.data.materials.append(m1); f.parent=coin; f2=bpy.data.objects.new("back",f.data); C.objects.link(f2); f2.parent=coin; f2.rotation_euler=(0,math.pi,0)
m4,n4,l4,p4=M("edge"); p4.inputs["Base Color"].default_value=(.03,.03,.032,1); p4.inputs["Metallic"].default_value=1; p4.inputs["Roughness"].default_value=.32
rim=lathe("rim",rounded(CUT*Ri-.002,CUT*Ri+.006,.0735,.0035)); rim.data.materials.append(m4); rim.parent=coin
ring=lathe("ring",rounded(.955,1.0,.052,.0215,10)); ring.data.materials.append(m3); ring.parent=ringE
cam=bpy.data.cameras.new("c"); co=bpy.data.objects.new("c",cam); C.objects.link(co); co.location=(0,0,6.2); cam.lens=85; cam.sensor_width=36; S.camera=co; cam.sensor_width=36; cam.lens=36*6.2/2.25
def area(loc,size,power,color=(1,1,1),sy=None):
    d=bpy.data.lights.new("a","AREA"); d.energy=power; d.size=size; d.color=color
    if sy: d.shape="RECTANGLE"; d.size_y=sy
    o=bpy.data.objects.new("a",d); C.objects.link(o); o.location=loc; o.rotation_euler=(Vector((0,0,0))-Vector(loc)).to_track_quat("-Z","Y").to_euler(); return o
area((-1.5,3.6,4.2),3.4,250,(1,.985,.95),1.6); area((-4.4,.3,2.6),1.1,120,(.80,.88,1),4); area((4.4,-.4,2.4),.9,120,(1,.88,.70),4); area((0,-4,2.5),4,40,(1,1,1),.8); key=area((0,.6,6.6),6.4,95,(1,1,1))
sweep=area((-6,1.5,4),.7,0,(1,.98,.94),6)
w=bpy.data.worlds.new("w"); S.world=w; w.use_nodes=True; w.node_tree.nodes["Background"].inputs[0].default_value=(.05,.052,.06,1); w.node_tree.nodes["Background"].inputs[1].default_value=1
S.render.engine="CYCLES"; cy=S.cycles; cy.samples=SPP; cy.use_denoising=True; cy.max_bounces=5; cy.use_adaptive_sampling=True; S.render.resolution_x=S.render.resolution_y=SZ; S.render.film_transparent=True; S.view_settings.view_transform="Standard"; S.render.image_settings.file_format="PNG"; S.render.image_settings.color_mode="RGBA"; S.render.use_persistent_data=True; S.render.use_motion_blur=False
for o in bpy.data.objects:
    if o.type=="LIGHT": o.visible_camera=False
FPS=60; N=150
def out(x): x=min(1,max(0,x)); return 1-(1-x)**3.2
def io(x): x=min(1,max(0,x)); return x*x*(3-2*x)
for i in range(A0,A1+1,ST):
    t=i/FPS; fn=f"{OUT}/{i:04d}.png"
    if os.path.exists(fn): continue
    e=out(t/1.75); coin.rotation_euler=Euler((math.radians(-16)*(1-e),math.radians(-560)*(1-e),0)); ringE.rotation_euler=Euler((math.radians(500)*(1-e),math.radians(38)*(1-e),math.radians(60)*(1-e)))
    k=.80+.20*out(t/1.3); coin.scale=ringE.scale=(k,k,k); shift.outputs[0].default_value=.35*t
    s2=io((t-1.45)/.85); x=-5.5+11*s2; sweep.location=(x,1.2+.25*x,4.2); sweep.rotation_euler=(Vector((0,0,0))-sweep.location).to_track_quat("-Z","Y").to_euler(); sweep.data.energy=210*math.sin(math.pi*s2)
    S.render.filepath=fn; bpy.ops.render.render(write_still=True)
