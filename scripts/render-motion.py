"""Rebuild the silent loop used by the video sample in Blender 4.3.
FORMA_FRAMES=/tmp/drift blender -b -t 3 -P scripts/render-motion.py
ffmpeg -framerate 24 -i /tmp/drift/%04d.png -an -c:v libvpx-vp9 -crf 22 -b:v 0 -pix_fmt yuv420p public/art/drift.webm
"""
import math, os
from math import sin,cos,pi
import bpy
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.render.engine='CYCLES'
scene.render.resolution_percentage=int(os.getenv('FORMA_SCALE','100'))
scene.render.resolution_x=1280
scene.render.resolution_y=720
scene.render.fps=24
scene.cycles.samples=int(os.getenv('FORMA_SPP','32'))
scene.cycles.use_denoising=False
scene.cycles.max_bounces=3
scene.cycles.diffuse_bounces=1
scene.cycles.glossy_bounces=2
scene.render.use_persistent_data=True
scene.render.image_settings.file_format='PNG'
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.world=bpy.data.worlds.new('Night')
scene.world.use_nodes=True
scene.world.cycles.sampling_method='NONE'
world=scene.world.node_tree
world.nodes['Background'].inputs[0].default_value=(.014,.011,.028,1.)
nodes=world.nodes
noise=nodes.new('ShaderNodeTexNoise')
noise.inputs['Scale'].default_value=1.1
noise.inputs['Detail'].default_value=1.
sky=nodes.new('ShaderNodeValToRGB')
sky.color_ramp.elements[0].position=.38
sky.color_ramp.elements[0].color=(.001,.002,.01,1.)
sky.color_ramp.elements[1].position=.63
sky.color_ramp.elements[1].color=(.58,.56,.86,1.)
cam_only=nodes.new('ShaderNodeMixRGB')
cam_only.inputs[2].default_value=(.014,.011,.028,1.)
def wire(a,b):
    world.links.new(a,b)
wire(nodes.new('ShaderNodeTexCoord').outputs['Generated'],noise.inputs['Vector'])
wire(noise.outputs['Fac'],sky.inputs[0])
wire(sky.outputs[0],cam_only.inputs[1])
wire(nodes.new('ShaderNodeLightPath').outputs['Is Camera Ray'],cam_only.inputs[0])
wire(cam_only.outputs[0],nodes['Background'].inputs[0])
scene.frame_end=160
frames=os.getenv('FORMA_FRAMES','/tmp/drift')
os.makedirs(frames,exist_ok=True)
scene.render.filepath=frames+'/'
def attach(o):
    scene.collection.objects.link(o)
    return o
def face(o,target=Vector((0,0,0))):
    o.rotation_euler=(target-o.location).to_track_quat('-Z','Y').to_euler()
cam=attach(bpy.data.objects.new('Lens',bpy.data.cameras.new('Camera')))
cam.location=(0,-12,1.6)
cam.data.lens=44
face(cam)
scene.camera=cam
def light(name,pos,color,x,y,power):
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata([(-x/2,-y/2,0),(x/2,-y/2,0),(x/2,y/2,0),(-x/2,y/2,0)],[],[(0,1,2,3)])
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    tree=m.node_tree
    n=tree.nodes.new('ShaderNodeEmission')
    n.inputs[0].default_value=(*color,1.)
    n.inputs[1].default_value=power/(x*y*18)
    tree.links.new(n.outputs[0],tree.nodes['Material Output'].inputs[0])
    m.cycles.emission_sampling='NONE'
    mesh.materials.append(m)
    o=attach(bpy.data.objects.new(name,mesh))
    o.visible_camera=False
    o.visible_shadow=False
    o.location=pos
    face(o)
light('A',(0.2,-2,4.0),(1,0.98,.93),6,2,440)
light('B',(-3.6,-1,.6),(.48,.38,1),7,.4,270)
light('C',(3.4,1,.4),(1,.31,.12),6,2,535)
light('D',(-.4,4,2),(.44,.13,1),4,3,740)
light('E',(1,-3,-1),(.69,.96,1),4,.25,205)
light('F',(-1,0,-4),(.18,.17,1),4,1.5,338)
light('G',(-4,1,-1),(.24,.78,1),6,1,450)
light('H',(2,-4,0),(.55,.4,1),2,4,85)
mat=bpy.data.materials.new('Polished alloy')
mat.use_nodes=True
shader=mat.node_tree.nodes['Principled BSDF']
shader.inputs['Base Color'].default_value=(.72,.7,.84,1)
shader.inputs['Metallic'].default_value=1.
shader.inputs['Roughness'].default_value=.065
shader.inputs['Coat Weight'].default_value=.5
shader.inputs['Coat Roughness'].default_value=.07
def curve(t):
    radial=1.53+.415*cos(3*t)
    return Vector((radial*cos(2*t),.61*sin(3*t),radial*sin(2*t)))
N=512
K=72
verts=[]
faces=[]
for i in range(N):
    t=2*pi*i/N
    pt=curve(t)
    T=(curve(t+.001)-curve(t-.001)).normalized()
    B=T.cross(Vector((0,1,0))).normalized()
    A=T.cross(B)
    for j in range(K):
        phi=2*pi*j/K
        twist=2*t+.5*sin(t*3+.32)
        u=.535*cos(phi)
        v=.22*sin(phi)
        coeff=1+.108*sin(5*phi+5*t)+.022*sin(12*phi-14*t)
        verts.append(pt+coeff*(A*(u*cos(twist)-v*sin(twist))+B*(v*cos(twist)+u*sin(twist))))
        faces.append((i*K+j,((i+1)%N)*K+j,((i+1)%N)*K+(j+1)%K,i*K+(j+1)%K))
mesh=bpy.data.meshes.new('Helix')
mesh.from_pydata(verts,[],faces)
mesh.update()
for p in mesh.polygons:p.use_smooth=True
mesh.materials.append(mat)
object=attach(bpy.data.objects.new('Drift',mesh))
def pose(scene):
    t=2*pi*(scene.frame_current-1)/160
    object.rotation_euler=(.28+.36*sin(t),t,.18+.45*cos(t))
    object.scale=(1.03+.04*sin(t*2),1,1.0+.035*cos(t*2))
    object.location=(.19*cos(t),0,.08*sin(2*t))
bpy.app.handlers.frame_change_pre.append(pose)
if os.getenv('FORMA_STILL'):
    scene.frame_set(int(os.getenv('FORMA_STILL')))
    scene.render.filepath=frames+'/preview.png'
    bpy.ops.render.render(write_still=True)
else:
    scene.render.use_overwrite=False
    bpy.ops.render.render(animation=True)
