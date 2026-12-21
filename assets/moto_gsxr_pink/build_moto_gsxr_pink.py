"""
Master Builder for Pink Suzuki GSX-R Custom Sportbike (Blender 3.6)
Orchestrates Parts 1, 2, 3 + Studio Lighting & Camera.
"""
import os
import sys
import math
import importlib
import bpy
from mathutils import Vector

SCRIPT_DIR = r"c:\Users\GABI\Documents\Gta casabo\assets\moto_gsxr_pink"
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import build_part1_chassis
import build_part2_bodywork
import build_part3_details


def clear_scene():
    if bpy.context.mode != 'OBJECT':
        try:
            bpy.ops.object.mode_set(mode='OBJECT')
        except Exception:
            pass
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for col in list(bpy.data.collections):
        bpy.data.collections.remove(col)
    for me in list(bpy.data.meshes):
        bpy.data.meshes.remove(me)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat)
    for lt in list(bpy.data.lights):
        bpy.data.lights.remove(lt)
    for cam in list(bpy.data.cameras):
        bpy.data.cameras.remove(cam)


def setup_studio(col_studio):
    scene = bpy.context.scene
    # Use BLENDER_EEVEE (Blender 3.6) with smooth reflections & bloom
    try:
        scene.render.engine = 'BLENDER_EEVEE'
    except TypeError:
        pass
    if hasattr(scene, 'eevee'):
        scene.eevee.use_ssr = True
        scene.eevee.use_ssr_refraction = True
        scene.eevee.use_gtao = True
        scene.eevee.gtao_distance = 0.25
        scene.eevee.taa_render_samples = 64

    scene.view_settings.view_transform = 'Filmic'
    scene.view_settings.look = 'Medium High Contrast'
    scene.view_settings.exposure = 0.0

    # Pure crisp white studio backdrop for camera, rich medium-contrast studio sky for glossy reflections!
    world = scene.world or bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld')
    mix = nt.nodes.new('ShaderNodeMixShader')
    lp = nt.nodes.new('ShaderNodeLightPath')
    bg_cam = nt.nodes.new('ShaderNodeBackground')
    bg_cam.inputs['Color'].default_value = (1.0, 1.0, 1.0, 1.0)
    bg_cam.inputs['Strength'].default_value = 1.0
    bg_env = nt.nodes.new('ShaderNodeBackground')
    bg_env.inputs['Color'].default_value = (0.58, 0.60, 0.64, 1.0)
    bg_env.inputs['Strength'].default_value = 0.72
    nt.links.new(lp.outputs['Is Camera Ray'], mix.inputs['Fac'])
    nt.links.new(bg_env.outputs['Background'], mix.inputs[1])
    nt.links.new(bg_cam.outputs['Background'], mix.inputs[2])
    nt.links.new(mix.outputs['Shader'], out.inputs['Surface'])

    # Soft studio area lights (key, fill, overhead softbox, rim)
    def add_area(name, loc, target, energy, size_x, size_y, color=(1.0, 1.0, 1.0)):
        ldata = bpy.data.lights.new(name, type='AREA')
        ldata.energy = energy
        ldata.shape = 'RECTANGLE'
        ldata.size = size_x
        ldata.size_y = size_y
        ldata.color = color
        lob = bpy.data.objects.new(name, ldata)
        lob.location = Vector(loc)
        direction = Vector(target) - Vector(loc)
        lob.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
        col_studio.objects.link(lob)
        return lob

    add_area("Key_Softbox_Right", (-3.2, -1.6, 2.4), (0.0, 0.0, 0.55), 320.0, 2.8, 1.6, (1.0, 0.98, 0.97))
    add_area("Fill_Softbox_Left", ( 3.2, -1.2, 2.0), (0.0, 0.0, 0.55), 220.0, 2.8, 1.6, (0.96, 0.98, 1.0))
    add_area("Top_Studio_Strip",  ( 0.0,  0.0, 3.4), (0.0, 0.0, 0.55), 260.0, 1.4, 3.2, (1.0, 1.0, 1.0))
    add_area("Rim_Back_Light",    (-1.6,  3.0, 1.8), (0.0, 0.1, 0.60), 180.0, 2.0, 1.2, (1.0, 0.99, 1.0))

    # Hero 3/4 Camera looking at right side (-X) and front (-Y)
    cdata = bpy.data.cameras.new("Hero_Camera")
    cdata.lens = 65.0
    cam = bpy.data.objects.new("Hero_Camera", cdata)
    cam.location = Vector((-2.65, -2.05, 1.12))
    cam.rotation_euler = (Vector((0.0, 0.0, 0.56)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    col_studio.objects.link(cam)
    scene.camera = cam


def build_all():
    importlib.reload(build_part1_chassis)
    importlib.reload(build_part2_bodywork)
    importlib.reload(build_part3_details)

    clear_scene()

    col_moto = bpy.data.collections.new("Moto_GSXR_Pink")
    bpy.context.scene.collection.children.link(col_moto)

    mats, obs1 = build_part1_chassis.build_part1(col_moto)
    obs2 = build_part2_bodywork.build_part2(mats, col_moto)
    obs3 = build_part3_details.build_part3(mats, col_moto)

    col_studio = bpy.data.collections.new("Studio")
    bpy.context.scene.collection.children.link(col_studio)
    setup_studio(col_studio)

    # Compute overall bounding box of the motorcycle
    all_moto = obs1 + obs2 + obs3
    min_v = Vector((1e9, 1e9, 1e9))
    max_v = Vector((-1e9, -1e9, -1e9))
    total_faces = 0
    for ob in all_moto:
        if ob.type != 'MESH':
            continue
        total_faces += len(ob.data.polygons)
        for corner in ob.bound_box:
            wc = ob.matrix_world @ Vector(corner)
            min_v.x = min(min_v.x, wc.x); max_v.x = max(max_v.x, wc.x)
            min_v.y = min(min_v.y, wc.y); max_v.y = max(max_v.y, wc.y)
            min_v.z = min(min_v.z, wc.z); max_v.z = max(max_v.z, wc.z)
    sz = max_v - min_v
    print(f"=== MOTO BUILT: {len(all_moto)} objects, {total_faces} polygons ===")
    print(f"BBox Min: ({min_v.x:.3f}, {min_v.y:.3f}, {min_v.z:.3f}) | Max: ({max_v.x:.3f}, {max_v.y:.3f}, {max_v.z:.3f})")
    print(f"Size (WxLxH): {sz.x:.3f}m x {sz.y:.3f}m x {sz.z:.3f}m")


if __name__ == "__main__":
    build_all()
