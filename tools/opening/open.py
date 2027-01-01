"""The app's opening, path traced: python3 open.py OUT size spp first last step   (Blender's bpy, scipy). The film: 1320, 8 samples, frames 0-149 on black, then
   ffmpeg -framerate 60 -i %04d.png -c:v libx264 -preset slow -tune animation -crf 23 -profile:v high -level 5.1 -bf 2 -pix_fmt yuv420p -movflags +faststart open.mp4
Polished metal is what it reflects: the picture on the coin is turned into real relief (bevelled letters, half-round gold
lines), finished as mirror silver, gold and black lacquer, in a dark studio with long soft lights drawn below (studio())."""
import bpy, math, sys, os
import numpy as np
from mathutils import Euler
from scipy import ndimage as nd
from PIL import Image
OUT,SZ,SPP,A0,A1,ST=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),int(sys.argv[4]),int(sys.argv[5]),int(sys.argv[6])
os.makedirs(OUT,exist_ok=True); bpy.ops.wm.read_factory_settings(use_empty=True); S=bpy.context.scene; C=S.collection
# ---- the picture (red: the gold lines, green: the letters, blue: the small words cut into them), at twice the size of the film with clean edges
Q=2800
T=Image.open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'coin.webp')).convert('RGB').resize((Q,Q),Image.BICUBIC)
def crisp(a,s,w=.07): a=nd.gaussian_filter(np.asarray(a,np.float32)/255,s); return np.clip((a-.5)/(2*w)+.5,0,1)
r,g,b=T.split(); R=crisp(r,3.); G=crisp(g,2.2); bb=np.asarray(b,np.float32)*1.45; B=crisp(np.clip(bb,0,255),1.5,.14)*(G>0)
R=R*(1-G)
CUT=.912; Ri=.925/CUT
# ---- relief, in picture points: bevelled letters, round lines, the words sunk in
dG=nd.distance_transform_edt(G>.5); dR=nd.distance_transform_edt(R>.5); dB=nd.distance_transform_edt(B>.5)
yy,xx=np.mgrid[0:Q,0:Q]; X=(xx+.5)/Q*2-1; Y=1-(yy+.5)/Q*2; rr=np.hypot(X,Y)
bev=17.; k=np.clip(dG/bev,0,1); hG=24*np.sqrt(np.clip(1-(1-k)**2,0,1))+np.where(G>.5,6,0)*np.clip(dG/2,0,1)
wR=np.where(rr>.84,34.,9.); k=np.clip(dR/wR,0,1); hR=np.where(rr>.84,26.,11.)*np.sqrt(np.clip(1-(1-k)**2,0,1))
k=np.clip(dB/5.,0,1); hR=nd.gaussian_filter(hR.astype(np.float32),3.2); H=np.maximum(hG,hR)-8*k
H=nd.gaussian_filter(H.astype(np.float32),1.3)
gy,gx=np.gradient(H); nx=-gx; ny=gy
# (nothing made by hand is perfectly flat: a slight swell toward the edge, so the lights run across the faces)
sw=np.where(G>.5,.36,np.where(R>.5,.22,.10)); sw=nd.gaussian_filter(sw.astype(np.float32),2); nx=nx+X*sw; ny=ny+Y*sw
# (and the letters' faces are brushed, very finely, across)
rng=np.random.default_rng(4); br=nd.gaussian_filter1d(rng.normal(size=(Q,Q)).astype(np.float32),60,axis=1); br/=br.std(); ny=ny+br*.0045*np.clip(dG/bev,0,1)
nz=np.ones_like(nx); l=np.sqrt(nx*nx+ny*ny+1); N=np.stack([nx/l*.5+.5,ny/l*.5+.5,nz/l*.5+.5],-1).astype(np.float32)
Hm=np.maximum(hG*.0009,hR*.0006)
def mesh(name,V,F,uv=None):
    m=bpy.data.meshes.new(name); m.from_pydata(V,[],F)
    if uv is not None:
        a=m.uv_layers.new(name="u"); idx=np.empty(len(m.loops),dtype=np.int32); m.loops.foreach_get("vertex_index",idx); a.data.foreach_set("uv",uv[idx].astype(np.float32).ravel())
    m.polygons.foreach_set("use_smooth",[True]*len(m.polygons)); o=bpy.data.objects.new(name,m); C.objects.link(o); return o
def face():
    # the disc itself is smooth; the relief is in the normals (exact to the pixel), so no edge is ever jagged
    nr,ns=48,360; V=[(0,0,.058)]; U=[(.5,.5)]; F=[]
    for i in range(1,nr+1):
        q=CUT*i/nr
        for j in range(ns): a=2*math.pi*j/ns; V.append((q*Ri*math.cos(a),q*Ri*math.sin(a),.058)); U.append((q*math.cos(a)/2+.5,q*math.sin(a)/2+.5))
    for j in range(ns): F.append((0,1+j,1+(j+1)%ns))
    for i in range(nr-1):
        for j in range(ns): a=1+i*ns; F.append((a+j,a+ns+j,a+ns+(j+1)%ns,a+(j+1)%ns))
    return mesh("face",V,F,np.array(U))
def lathe(name,P,seg=720):
    k=len(P); V=[];F=[]
    for i in range(seg):
        a=2*math.pi*i/seg; V+=[(x*math.cos(a),x*math.sin(a),z) for x,z in P]
    for i in range(seg):
        for j in range(k): j2=(j+1)%k; i2=(i+1)%seg; F.append((i*k+j,i2*k+j,i2*k+j2,i*k+j2))
    return mesh(name,V,F)
def rounded(r0,r1,h,c,n=6):
    P=[]
    for cx,cz,a0 in((r1-c,h-c,0),(r0+c,h-c,90),(r0+c,-h+c,180),(r1-c,-h+c,270)):
        for i in range(n+1): a=math.radians(a0+90*i/n); P.append((cx+c*math.cos(a),cz+c*math.sin(a)))
    return P
def M(name): m=bpy.data.materials.new(name); m.use_nodes=True; return m,m.node_tree.nodes,m.node_tree.links,m.node_tree.nodes["Principled BSDF"]
def img(n,arr,name):
    h,w=arr.shape[:2]; im=bpy.data.images.new(name,w,h,float_buffer=True); im.colorspace_settings.name="Non-Color"; a=np.ones((h,w,4),np.float32); a[...,:arr.shape[2]]=arr; im.pixels.foreach_set(a[::-1].ravel()); im.pack(); t=n.new("ShaderNodeTexImage" if name!="studio" else "ShaderNodeTexEnvironment"); t.image=im; 
    if name!="studio": t.interpolation="Cubic"
    return t
def gold(n,l):
    tc=n.new("ShaderNodeTexCoord"); s=n.new("ShaderNodeSeparateXYZ"); l.new(tc.outputs["Object"],s.inputs[0]); m=n.new("ShaderNodeMath"); m.operation="SUBTRACT"; l.new(s.outputs[1],m.inputs[0]); l.new(s.outputs[0],m.inputs[1])
    rg=n.new("ShaderNodeMapRange"); rg.inputs[1].default_value=-1.1; rg.inputs[2].default_value=1.1; l.new(m.outputs[0],rg.inputs[0]); cr=n.new("ShaderNodeValToRGB"); l.new(rg.outputs[0],cr.inputs[0])
    cr.color_ramp.elements[0].color=(.80,.42,.07,1); cr.color_ramp.elements[1].color=(1.,.80,.38,1); e=cr.color_ramp.elements.new(.5); e.color=(.95,.62,.17,1); return cr.outputs[0]
m1,n,l,p=M("face"); t=img(n,np.stack([R,G,B],-1).astype(np.float32),"mask"); s=n.new("ShaderNodeSeparateColor"); l.new(t.outputs[0],s.inputs[0]); tn=img(n,N,"normal"); nm=n.new("ShaderNodeNormalMap"); l.new(tn.outputs[0],nm.inputs[1]); l.new(nm.outputs[0],p.inputs["Normal"]); l.new(nm.outputs[0],p.inputs["Coat Normal"])
def mix(a,b,f,kind="RGBA"):
    x=n.new("ShaderNodeMix"); x.data_type=kind; ia,ib,o=(6,7,2) if kind=="RGBA" else (2,3,0); l.new(f,x.inputs[0])
    for i,v in((ia,a),(ib,b)):
        if hasattr(v,"links"): l.new(v,x.inputs[i])
        else: x.inputs[i].default_value=v
    return x.outputs[o]
sil=mix((.97,.97,.985,1),(.045,.045,.05,1),s.outputs[2]); col=mix(mix((.004,.004,.005,1),gold(n,l),s.outputs[0]),sil,s.outputs[1]); l.new(col,p.inputs["Base Color"])
l.new(mix(mix(0.,1.,s.outputs[0],"FLOAT"),1.,s.outputs[1],"FLOAT"),p.inputs["Metallic"]); l.new(mix(mix(.55,.10,s.outputs[0],"FLOAT"),mix(.13,.4,s.outputs[2],"FLOAT"),s.outputs[1],"FLOAT"),p.inputs["Roughness"])
# (black lacquer: a clear coat over the disc, none over the metal)
l.new(mix(0.,.5,s.outputs[0],"FLOAT"),p.inputs["Specular IOR Level"]); cw=n.new("ShaderNodeMath"); cw.operation="MAXIMUM"; l.new(s.outputs[0],cw.inputs[0]); l.new(s.outputs[1],cw.inputs[1]); l.new(mix(1.,0.,cw.outputs[0],"FLOAT"),p.inputs["Coat Weight"]); p.inputs["Coat Roughness"].default_value=.045; p.inputs["Coat IOR"].default_value=1.38
# holographic silver: mirror silver whose reflections split into soft colours as it turns
m3,n,l,p=M("holo"); ge=n.new("ShaderNodeNewGeometry"); tc=n.new("ShaderNodeTexCoord"); vt=n.new("ShaderNodeVectorTransform"); vt.vector_type="NORMAL"; vt.convert_from="WORLD"; vt.convert_to="CAMERA"; l.new(ge.outputs["Normal"],vt.inputs[0])
sp=n.new("ShaderNodeSeparateXYZ"); l.new(vt.outputs[0],sp.inputs[0]); so=n.new("ShaderNodeSeparateXYZ"); l.new(tc.outputs["Object"],so.inputs[0]); at=n.new("ShaderNodeMath"); at.operation="ARCTAN2"; l.new(so.outputs[1],at.inputs[0]); l.new(so.outputs[0],at.inputs[1])
def ma(op,a,b):
    x=n.new("ShaderNodeMath"); x.operation=op
    for i,v in((0,a),(1,b)):
        if hasattr(v,"links"): l.new(v,x.inputs[i])
        else: x.inputs[i].default_value=v
    return x.outputs[0]
shift=n.new("ShaderNodeValue"); h=ma("ADD",ma("ADD",ma("MULTIPLY",at.outputs[0],.3183),ma("ADD",ma("MULTIPLY",sp.outputs[0],.9),ma("MULTIPLY",sp.outputs[1],.7))),shift.outputs[0]); hs=n.new("ShaderNodeCombineColor"); hs.mode="HSV"; l.new(ma("FRACT",h,0.),hs.inputs[0]); hs.inputs[1].default_value=.30; hs.inputs[2].default_value=1.; l.new(hs.outputs[0],p.inputs["Base Color"]); p.inputs["Metallic"].default_value=1; p.inputs["Roughness"].default_value=.07
coin=bpy.data.objects.new("coin",None); C.objects.link(coin); ringE=bpy.data.objects.new("ringE",None); C.objects.link(ringE)
f=face(); f.data.materials.append(m1); f.parent=coin; f2=bpy.data.objects.new("back",f.data); C.objects.link(f2); f2.parent=coin; f2.rotation_euler=(0,math.pi,0)
m4,n4,l4,p4=M("edge"); l4.new(gold(n4,l4),p4.inputs["Base Color"]); p4.inputs["Metallic"].default_value=1; p4.inputs["Roughness"].default_value=.12
rim=lathe("rim",rounded(CUT*Ri-.004,CUT*Ri+.008,.064,.005)); rim.data.materials.append(m4); rim.parent=coin
ring=lathe("ring",rounded(.953,1.0,.056,.0232,14)); ring.data.materials.append(m3); ring.parent=ringE
cam=bpy.data.cameras.new("c"); co=bpy.data.objects.new("c",cam); C.objects.link(co); co.location=(0,0,6.2); cam.sensor_width=36; cam.lens=36*6.2/2.25; S.camera=co
# ---- the studio, all round (degrees: az 0 is the camera's side, right is plus; el up is plus): long soft lights in the dark
def studio():
    h,w=512,1024; el=90-(np.arange(h)+.5)/h*180; az=(np.arange(w)+.5)/w*360-180; A,E=np.meshgrid(az,el); im=np.zeros((h,w,3),np.float32)+np.array([.030,.031,.036],np.float32)
    st=lambda x,a,b:np.clip((x-a)/(b-a),0,1)**2*(3-2*np.clip((x-a)/(b-a),0,1))
    def box(a0,a1,e0,e1,s,c,ramp=None):
        k=st(A,a0-s,a0+s)*(1-st(A,a1-s,a1+s))*st(E,e0-s,e0+s)*(1-st(E,e1-s,e1+s)); k=k if ramp is None else k*ramp; im[...]+=k[...,None]*np.array(c,np.float32)
    box(-64,52,3,15,1.3,(1.25,1.24,1.22),.55+.45*st(E,3,14)); box(-60,46,20,50,3,(1.9,1.86,1.78))      # two long ones over the camera, a dark gap between: chrome's horizon
    box(-7,-2,-40,50,1.,(1.5,1.55,1.7))                                            # a thin upright one: the glint that crosses the letters
    box(-58,-37,-30,5,2.,(1.25,1.35,1.6)); box(30,38,-46,6,1.6,(2.4,2.05,1.55))      # a cool one low on the left, a warm strip on the right
    box(-34,30,-44,-13,5.,(.95,.90,.84))                                          # what the floor gives back
    box(-96,-84,-60,60,2,(5.,5.2,5.8)); box(84,98,-60,60,2,(5.6,5.1,4.4)); box(-180,-150,-30,40,5,(1.6,1.6,1.7)); box(150,180,-30,40,5,(1.6,1.6,1.7)); box(-180,180,66,84,5,(2.4,2.4,2.4))
    return im
w=bpy.data.worlds.new("w"); S.world=w; w.use_nodes=True; n=w.node_tree.nodes; l=w.node_tree.links; e=img(n,studio(),"studio"); tc=n.new("ShaderNodeTexCoord"); s1=n.new("ShaderNodeSeparateXYZ"); mp=n.new("ShaderNodeMapping"); mp.vector_type="POINT"; l.new(tc.outputs["Generated"],mp.inputs[0]); l.new(mp.outputs[0],s1.inputs[0]); c1=n.new("ShaderNodeCombineXYZ"); neg=n.new("ShaderNodeMath"); neg.operation="MULTIPLY"; neg.inputs[1].default_value=-1; l.new(s1.outputs[0],neg.inputs[0]); l.new(neg.outputs[0],c1.inputs[1]); l.new(s1.outputs[2],c1.inputs[0]); l.new(s1.outputs[1],c1.inputs[2]); l.new(c1.outputs[0],e.inputs[0]); l.new(e.outputs[0],n["Background"].inputs[0]); w.cycles_visibility.camera=False
S.render.engine="CYCLES"; cy=S.cycles; cy.samples=SPP; cy.use_denoising=True; cy.denoising_prefilter="ACCURATE"; cy.max_bounces=4; cy.use_adaptive_sampling=True; cy.adaptive_threshold=.03; cy.sample_clamp_indirect=6; S.render.resolution_x=S.render.resolution_y=SZ; S.render.film_transparent=True; S.view_settings.view_transform="Standard"; S.render.image_settings.file_format="PNG"; S.render.image_settings.color_mode="RGBA"; S.render.image_settings.compression=15; S.render.use_persistent_data=True; S.render.use_motion_blur=False
FPS=60; N=150
def out(x): x=min(1,max(0,x)); return 1-(1-x)**3.2
def io(x): x=min(1,max(0,x)); return x*x*(3-2*x)
for i in range(A0,A1+1,ST):
    t=i/FPS; fn=f"{OUT}/{i:04d}.png"
    if os.path.exists(fn): continue
    k=out(t/1.75); coin.rotation_euler=Euler((math.radians(-16)*(1-k),math.radians(-560)*(1-k),0)); ringE.rotation_euler=Euler((math.radians(500)*(1-k),math.radians(38)*(1-k),math.radians(60)*(1-k)))
    z=.80+.20*out(t/1.3); coin.scale=ringE.scale=(z,z,z); shift.outputs[0].default_value=.35*t
    # (the last second: the studio's lights glide across the still coin)
    s2=io((t-1.15)/1.3); mp.inputs[2].default_value=(math.radians(9*math.sin(math.pi*s2)),math.radians(-42*(1-s2)),0)
    S.render.filepath=fn; bpy.ops.render.render(write_still=True)
