"""Create Forma's four miniature studio objects. Requires Blender 4.3.
FORMA_ICONS=public/art blender -b -t 3 -P scripts/render-icons.py
"""
import bpy, math, os, random
from math import pi,cos,sin,radians
from mathutils import Vector,Matrix
root=os.getenv('FORMA_ICONS','/tmp/forma-icons')
os.makedirs(root,exist_ok=True)
size=int(os.getenv('FORMA_PIXELS','600'))
spp=int(os.getenv('FORMA_SPP','52'))
random.seed(7)
black='#0d1015';rubber='#232629';graphite='#414448';metal='#999da6';chrome='#d1d4da';white='#f7f5ed'
lime='#bcfa69';amber='#ff925e';violet='#ad96ff';blue='#63c8fc'
def rgb(s):
 return tuple(pow(int(s[i:i+2],16)/255,2.18) for i in (1,3,5))
def make(c,rough=.4,metal=0,coat=.0):
 if type(c)!=str:return c
 key=(c,rough,metal,coat)
 if key in materials:return materials[key]
 m=bpy.data.materials.new(c)
 m.use_nodes=True
 shader=m.node_tree.nodes['Principled BSDF']
 shader.inputs['Base Color'].default_value=(*rgb(c),1)
 shader.inputs['Roughness'].default_value=rough
 shader.inputs['Metallic'].default_value=metal
 shader.inputs['Coat Weight'].default_value=coat
 materials[key]=m
 return m
def add(data,at=(0,0,0),c=None,r=(0,0,0)):
 o=bpy.data.objects.new('Part',data)
 scene.collection.objects.link(o)
 if c is not None:
  o.data.materials.append(make(c))
  o.parent=assembly
 o.location=at;o.rotation_euler=r
 return o
def bevel(o,b,segments=4):
 if b:
  mod=o.modifiers.new('Fillet','BEVEL')
  mod.width=b;mod.segments=segments;mod.harden_normals=True
  o.modifiers.new('Normals','WEIGHTED_NORMAL')
 return o
def mesh(v,f,at,c,b=0,r=(0,0,0)):
 data=bpy.data.meshes.new('Machined')
 data.from_pydata(v,[],f)
 data.update()
 o=add(data,at,c,r)
 return bevel(o,b)
def prism(pts,d,at,c,b=0,angle=0):
 n=len(pts);v=[(x,y,z) for z in (-d/2,d/2) for x,y in pts]
 f=[tuple(reversed(range(n))),tuple(range(n,2*n))]
 for k in range(n):f.append((k,(k+1)%n,(k+1)%n+n,k+n))
 return mesh(v,f,at,c,b,(0,0,radians(angle)))
def plate(x,y,z,w,h,d,c,r=.04,b=.02,angle=0):
 r=max(.0001,min(r,w*.499,h*.499))
 pts=[]
 for i,(u,v) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)]):
  for j in range(10):
   a=i*pi/2+j*pi/18
   pts.append(((w/2-r)*u+r*cos(a),(h/2-r)*v+r*sin(a)))
 return prism(pts,d,(x,y,z),c,min(b,d*.45,r*.6),angle)
def disc(x,y,z,r,d,c,b=.012,n=96):
 return prism([(r*cos(2*pi*k/n),r*sin(2*pi*k/n)) for k in range(n)],d,(x,y,z),c,min(b,d*.42,r*.24))
def ring(x,y,z,r,t,c,rx=0,sy=1):
 nu=76;nv=12
 v=[];f=[]
 for i in range(nu):
  a=i*2*pi/nu
  for j in range(nv):
   p=j*2*pi/nv
   v.append(((r+t*cos(p))*cos(a),(r+t*cos(p))*sin(a)*sy,t*sin(p)))
   f.append((i*nv+j,((i+1)%nu)*nv+j,((i+1)%nu)*nv+(j+1)%nv,i*nv+(j+1)%nv))
 o=mesh(v,f,(x,y,z),c,0,(radians(rx),0,0))
 for p in o.data.polygons:p.use_smooth=True
 return o
def text(txt,x,y,z,size,c,align='CENTER',angle=0,bold=False):
 f=bpy.data.curves.new('Print','FONT')
 f.body=txt;f.align_x=align;f.align_y='CENTER';f.size=size
 font='/usr/share/fonts/truetype/dejavu/'+('DejaVuSans-Bold.ttf' if bold else 'DejaVuSansMono.ttf')
 if os.path.isfile(font):f.font=bpy.data.fonts.load(font,check_existing=True)
 f.resolution_u=6
 return add(f,(x,y,z),c,(0,0,radians(angle)))
def screw(x,y,z,r=.044):
 disc(x,y,z,r*1.2,.012,black)
 disc(x,y,z+.008,r,.015,nickel)
 for a in (0,90):plate(x,y,z+.016,1.5*r,r/4,.005,graphite,.004,0,angle=a+24)
def studio():
 # C60 cassette, with a transparent timing window and exposed star hubs.
 plate(0,0,-.045,3.58,2.28,.34,lime,.175,.048)
 plate(0,0,-.05,3.584,2.284,.021,make('#86b849',.4),.176,.003)
 plate(0,.18,.135,3.21,1.55,.032,black,.115,.012)
 plate(0,.19,.153,3.13,1.46,.013,make('#2b2f2d',.33),.08,.004)
 plate(0,.675,.168,3.07,.42,.03,make('#e7f9c2'),.078,.009)
 plate(-1.31,.674,.189,.31,.31,.03,black,.044)
 text('A',-1.31,.677,.207,.29,lime,bold=True)
 text('FORMA',-1.024,.671,.196,.255,black,align='LEFT',bold=True)
 text('TYPE  I     60',1.375,.68,.193,.191,black,align='RIGHT')
 for k,c in enumerate((lime,'#97c842','#75933d')):plate(0,-.43+.065*k,.175,3.045,.04,.016,c,.018,.006)
 plate(0,.048,.177,2.54,.704,.05,black,.349,.017)
 plate(0,.048,.211,1.54,.461,.045,'#6f755e',.075,.01)
 for k in range(13):plate((k-6)*.081,.048,.24,.014,.092 if k%3 else .223,.01,lime,.005)
 for k in (-1,1):
  x=k*.925
  disc(x,.048,.241,.346,.065,black)
  ring(x,.048,.279,.31,.02,nickel)
  disc(x,.048,.266,.266,.061,'#e1e4d6')
  disc(x,.048,.298,.19,.017,'#161916')
  for j in range(6):
   a=j*60
   plate(x+.176*cos(radians(a)),.048+.176*sin(radians(a)),.314,.103,.067,.028,'#e1e4d6',.011,.008,angle=a)
  plate(k*1.48,.049,.183,.069,.4,.02,lime,.028)
  for y in (-.995,.995):screw(k*1.64,y,.136)
 # Head recess
 prism([(-1.25,-.24),(1.25,-.24),(1.06,.24),(-1.06,.24)],.125,(0,-.892,.186),make('#a6e04b',.48),.034)
 for x in (-.885,-.392,.392,.885):
  disc(x,-.949,.254,.083,.028,black)
  disc(x,-.949,.27,.058,.009,graphite)
 screw(0,-.77,.25)
 for k in (-1,1):
  for j in range(11):plate(k*1.654,-.5+j*.085,.138,.153,.029,.038,'#b1ed56',.013,.012)
def photo():
 plate(0,0,0,3.33,2.04,.93,make(amber,.32,0,.25),.26,.08)
 plate(0,.36,.469,3.23,.03,.022,make('#b55432',.34),.015,.007)
 plate(-1.305,-.218,.50,.45,1.22,.172,make('#e26737',.42),.146,.066)
 for j in range(6):plate(-1.459+j*.061,-.222,.595,.022,.91,.023,make('#fc8449',.4),.01,.007)
 plate(-1.15,.675,.492,.74,.374,.08,rubber,.097,.028)
 plate(-1.15,.675,.547,.618,.264,.05,'#fff9dd',.052,.016)
 for k in range(14):plate(-1.415+k*.04,.675,.583,.013,.21,.023,chrome,.005)
 plate(1.132,.674,.48,.65,.431,.066,graphite,.092,.026)
 plate(1.132,.674,.54,.543,.333,.081,glass,.079,.035)
 ring(1.132,.674,.594,.101,.016,nickel)
 disc(1.132,.674,.58,.095,.015,black)
 disc(-.536,.691,.488,.094,.074,black)
 disc(-.536,.691,.541,.053,.031,'#a2ef88')
 plate(-1.084,1.033,.009,.594,.116,.56,black,.057,.043)
 plate(-1.084,1.129,.009,.5,.122,.454,nickel,.059,.04)
 # Lens mount, machined barrel and glass.
 x=.19;y=-.118
 for z,r,d,c in [(.514,.857,.15,nickel),(.623,.804,.163,black),(.733,.77,.214,graphite),(.869,.726,.168,black),(.963,.648,.039,graphite),(.994,.583,.056,black),(1.027,.463,.041,nickel),(1.058,.421,.065,rubber),(1.092,.375,.082,glass),(1.145,.278,.056,make('#172d44',.14,.68,.48)),(1.176,.18,.038,glass)]:
  disc(x,y,z,r,d,c,.023)
 for j in range(94):
  a=j*2*pi/94
  plate(x+.757*cos(a),y+.757*sin(a),.771,.06,.031,.209,rubber,.015,.007,angle=j*360/94)
 for r in (.722,.601,.511,.36,.293,.206):ring(x,y,1.004 if r>.59 else 1.026 if r>.45 else 1.141 if r>.29 else 1.178,r,.008,nickel if r==.722 else '#374351')
 disc(x-.1,y+.114,1.209,.082,.012,'#919ec1')
 disc(x-.011,y+.207,1.212,.036,.012,white)
 disc(x+.156,y-.115,1.2,.033,.012,'#b583ca')
 text('F/2.8',-1.226,-.913,.477,.12,black)
 text('FORMA',1.292,-.77,.478,.164,black,bold=True)
 for k in range(3):disc(1.386,-.02-.1*k,.49,.024,.04,graphite)
def video():
 # Production slate hinge. Upper jaw rotates around the metal pin.
 plate(0,-.315,0,3.02,1.867,.231,make(violet,.39,0,.1),.167,.048)
 plate(0,-.404,.124,2.719,1.25,.026,rubber,.063,.007)
 for j in (-1,1):plate(j*.443,-.539,.144,.018,.839,.015,white,.008)
 for y in (-.698,-.097):plate(0,y,.146,2.58,.018,.016,white,.008)
 for k,txt in enumerate(['SCENE','TAKE','FPS']):
  x=(k-1)*.88
  text(txt,x,-.801,.156,.128,white)
  text(['07','02','24'][k],x,-.397,.156,.449,violet,bold=True)
 text('F O R M A   /   P R O D U C T I O N',0,.051,.156,.129,white)
 for j in range(2):
  angle=17*j
  a=radians(angle)
  cx=-1.36+1.36*cos(a);cy=.424+.405*j+sin(a)*1.36
  plate(cx,cy,.135,3.106,.387,.335,black,.042,.027,angle)
  for k in range(5):
   u=-1.096+k*.548
   slant=(.114 if j else -.114)
   pts=[(p*cos(a)-q*sin(a),p*sin(a)+q*cos(a)) for p,q in [(-.158-slant,-.181),(.158-slant,-.181),(.158+slant,.181),(-.158+slant,.181)]]
   prism(pts,.014,(cx+u*cos(a),cy+u*sin(a),.305),white if k!=4 else violet,.004)
 prism([(-.207,-.43),(.214,-.43),(.214,-.11),(.112,.345),(-.205,.376)],.112,(-1.334,.669,.376),graphite,.035)
 for y in (.41,.866):screw(-1.35,y,.44,.077)
def board():
 # Wire-bound book with a fan of paper stock.
 plate(-.16,.05,-.169,2.397,2.648,.168,make('#216ea7'),.185,.039,angle=7)
 for j in range(11):plate(-.16,.058,-.08+j*.022,2.31,2.59,.025,['#f0eadd','#c6ceda','#e8e7dc'][j%3],.108,.007,angle=7)
 plate(-.16,.05,.179,2.399,2.648,.109,blue,.176,.023,angle=7)
 for j in range(7):
  x=-1.21+j*.293;y=1.115+j*.036
  disc(x,y,.251,.059,.03,black)
  ring(x,y+.187,.257,.188,.029,nickel,90)
 # Two cards with swatches, attached to the notebook at the lower corner.
 for j,(x,y,a,c) in enumerate([(.364,-.064,-19,amber),(.055,-.131,-8,lime),(-.369,-.122,6,white)]):
  z=.309+j*.102
  plate(x,y,z,1.518,1.776,.084,c,.109,.02,a)
  def xy(u,v):
   t=radians(a)
   return x+u*cos(t)-v*sin(t),y+u*sin(t)+v*cos(t)
  if j==2:
   for n,col in enumerate([blue,violet,'#ff8056',lime]):
    px,py=xy(-.456+n*.305,.302)
    plate(px,py,z+.058,.281,.854,.043,col,.027,.009,a)
   for k in range(3):
    width=1.194 if k!=2 else .811
    px,py=xy(-.603+width/2,-.279-k*.094)
    plate(px,py,z+.054,width,.036,.022,rubber,.017,.007,a)
   px,py=xy(.29,-.662)
   text('F / 04',px,py,z+.067,.172,black,angle=a,bold=True)
 disc(-.846,-.832,.599,.129,.064,nickel)
 disc(-.846,-.832,.64,.058,.061,graphite)
def light(loc,energy,size,color=(1,1,1)):
 data=bpy.data.lights.new('Softbox','AREA')
 data.energy=energy;data.shape='DISK';data.size=size;data.color=color
 l=add(data,loc)
 l.rotation_euler=(Vector((0,0,0))-l.location).to_track_quat('-Z','Y').to_euler()
for make_model,rotation,scale in [(studio,(22,-20,-12),4.22),(photo,(20,23,9),4.47),(video,(17,-23,-10),4.17),(board,(16,-22,-10),4.14)]:
 name=make_model.__name__
 if os.getenv('FORMA_ICON',name)!=name:continue
 bpy.ops.wm.read_factory_settings(use_empty=True)
 scene=bpy.context.scene
 scene.render.engine='CYCLES'
 scene.render.resolution_x=scene.render.resolution_y=size
 scene.render.resolution_percentage=100
 scene.render.film_transparent=True
 scene.render.image_settings.color_mode='RGBA'
 scene.render.image_settings.file_format='PNG'
 scene.cycles.samples=spp
 scene.cycles.use_denoising=False
 scene.cycles.max_bounces=5
 scene.view_settings.view_transform='Khronos PBR Neutral'
 scene.view_settings.exposure=-.93
 scene.world=bpy.data.worlds.new('Backdrop')
 scene.world.use_nodes=True
 scene.world.node_tree.nodes['Background'].inputs[0].default_value=(.27,.29,.34,1.)
 camera=add(bpy.data.cameras.new('Portrait'),(0,0,10))
 camera.data.type='ORTHO';camera.data.ortho_scale=scale
 scene.camera=camera
 light((-3,4,6),595,5,(1,.95,.87))
 light((4,-1,3),226,3,(.79,.91,1))
 light((0,4,-1),412,3)
 light((-4,-3,1),125,4,(1,.92,.88))
 materials={}
 assembly=add(None)
 assembly.rotation_euler=tuple(map(radians,rotation))
 nickel=make(chrome,.234,.88)
 glass=make('#0b1127',.125,.55,.65)
 make_model()
 scene.render.filepath=os.path.join(root,name+'.png')
 bpy.ops.render.render(write_still=True)
