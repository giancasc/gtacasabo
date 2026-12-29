"""
Master Builder for 2025/2026 Ducati Panigale V4 S (7th Generation)
Blender 5.3.1 — Orchestrates Procedural Textures, Parts 1-3, Studio Lighting,
Packed .blend, glTF .glb Export, and 4-View Cycles Verification Renders.

Usage:
  blender -b --python build_ducati_panigale_v4.py -- --render
"""
import os
import sys
import importlib
import bpy
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import generate_textures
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
    scene.view_settings.view_transform = 'AgX'
    try:
        scene.view_settings.look = 'AgX - Punchy'
    except Exception:
        try:
            scene.view_settings.look = 'AgX - Medium High Contrast'
        except Exception:
            pass
    scene.view_settings.exposure = 0.05

    # Clean light-grey photographic cyclorama for camera + rich studio reflection environment
    world = scene.world or bpy.data.worlds.new("DucatiStudioWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld')
    mix = nt.nodes.new('ShaderNodeMixShader')
    lp = nt.nodes.new('ShaderNodeLightPath')
    bg_cam = nt.nodes.new('ShaderNodeBackground')
    bg_cam.inputs['Color'].default_value = (0.86, 0.87, 0.89, 1.0)
    bg_cam.inputs['Strength'].default_value = 1.0
    bg_env = nt.nodes.new('ShaderNodeBackground')
    bg_env.inputs['Color'].default_value = (0.50, 0.53, 0.58, 1.0)
    bg_env.inputs['Strength'].default_value = 0.78
    nt.links.new(lp.outputs['Is Camera Ray'], mix.inputs['Fac'])
    nt.links.new(bg_env.outputs['Background'], mix.inputs[1])
    nt.links.new(bg_cam.outputs['Background'], mix.inputs[2])
    nt.links.new(mix.outputs['Shader'], out.inputs['Surface'])

    # Subtle studio shadow-catcher floor plane at Z = 0.0 (excluded from GLB export!)
    bpy.ops.mesh.primitive_plane_add(size=14.0, location=(0.0, 0.0, 0.0))
    floor = bpy.context.active_object
    floor.name = "Studio_Floor"
    for c in list(floor.users_collection):
        c.objects.unlink(floor)
    col_studio.objects.link(floor)
    mat_fl = bpy.data.materials.new("Studio_Floor_Mat")
    mat_fl.use_nodes = True
    bsdf_f = mat_fl.node_tree.nodes.get("Principled BSDF")
    bsdf_f.inputs['Base Color'].default_value = (0.78, 0.79, 0.82, 1.0)
    bsdf_f.inputs['Roughness'].default_value = 0.35
    bsdf_f.inputs['Specular IOR Level'].default_value = 0.35
    floor.data.materials.append(mat_fl)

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

    # Crisp automotive showroom 4-point softbox lighting
    add_area("Key_Softbox_Right", (-3.4, -1.8, 2.3), (0.0, 0.0, 0.55), 420.0, 3.0, 1.5, (1.0, 0.99, 0.97))
    add_area("Fill_Softbox_Left", ( 3.4, -1.4, 2.0), (0.0, 0.0, 0.55), 260.0, 3.0, 1.6, (0.95, 0.97, 1.0))
    add_area("Top_Studio_Strip",  ( 0.0,  0.0, 3.5), (0.0, 0.0, 0.55), 340.0, 1.2, 3.6, (1.0, 1.0, 1.0))
    add_area("Rim_Back_Light",    (-1.8,  3.2, 1.8), (0.0, 0.1, 0.62), 240.0, 2.2, 1.2, (1.0, 0.98, 0.98))

    cdata = bpy.data.cameras.new("Hero_Camera")
    cdata.lens = 68.0
    cam = bpy.data.objects.new("Hero_Camera", cdata)
    cam.location = Vector((-2.95, -2.30, 1.10))
    cam.rotation_euler = (Vector((0.0, 0.02, 0.56)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    col_studio.objects.link(cam)
    scene.camera = cam


def build_all():
    importlib.reload(generate_textures)
    importlib.reload(build_part1_chassis)
    importlib.reload(build_part2_bodywork)
    importlib.reload(build_part3_details)

    clear_scene()
    generate_textures.generate_all(os.path.join(SCRIPT_DIR, "textures"))

    col_moto = bpy.data.collections.new("Ducati_Panigale_V4_S")
    bpy.context.scene.collection.children.link(col_moto)

    mats, obs1 = build_part1_chassis.build_part1(col_moto)
    obs2 = build_part2_bodywork.build_part2(mats, col_moto)
    obs3 = build_part3_details.build_part3(mats, col_moto)

    col_studio = bpy.data.collections.new("Studio")
    bpy.context.scene.collection.children.link(col_studio)
    setup_studio(col_studio)

    all_moto = obs1 + obs2 + obs3
    min_v = Vector((1e9, 1e9, 1e9))
    max_v = Vector((-1e9, -1e9, -1e9))
    total_faces = 0
    total_tris = 0
    for ob in all_moto:
        if ob.type != 'MESH':
            continue
        me = ob.data
        me.calc_loop_triangles()
        total_faces += len(me.polygons)
        total_tris += len(me.loop_triangles)
        for corner in ob.bound_box:
            wc = ob.matrix_world @ Vector(corner)
            min_v.x = min(min_v.x, wc.x); max_v.x = max(max_v.x, wc.x)
            min_v.y = min(min_v.y, wc.y); max_v.y = max(max_v.y, wc.y)
            min_v.z = min(min_v.z, wc.z); max_v.z = max(max_v.z, wc.z)
    sz = max_v - min_v
    print(f"=== DUCATI PANIGALE V4 S BUILT: {len(all_moto)} objects, {total_faces} polys, {total_tris} tris ===")
    print(f"BBox Min: ({min_v.x:.3f}, {min_v.y:.3f}, {min_v.z:.3f}) | Max: ({max_v.x:.3f}, {max_v.y:.3f}, {max_v.z:.3f})")
    print(f"Size (WxLxH): {sz.x:.3f}m x {sz.y:.3f}m x {sz.z:.3f}m")
    return all_moto


def save_and_export():
    out_models = os.path.join(PROJECT_ROOT, "assets", "models")
    os.makedirs(out_models, exist_ok=True)
    blend_path = os.path.join(SCRIPT_DIR, "ducati_panigale_v4.blend")
    glb_path = os.path.join(out_models, "ducati_panigale_v4.glb")

    # Pack all generated textures into the .blend file so it opens cleanly anywhere in Blender
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print(f"Saved packed .blend: {blend_path}")

    # Export GLB with ONLY the motorcycle meshes (no Studio floor/lights/camera)
    bpy.ops.object.select_all(action='DESELECT')
    col_moto = bpy.data.collections.get("Ducati_Panigale_V4_S")
    if col_moto:
        for ob in col_moto.all_objects:
            if ob.type == 'MESH':
                ob.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format='GLB',
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_materials='EXPORT',
        export_texcoords=True,
        export_normals=True,
    )
    print(f"Exported GLB: {glb_path}")


def render_verification_views(out_dir):
    """Render 4 crisp studio verification views with fast Blender 5.3 EEVEE."""
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 960
    scene.render.resolution_y = 640
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'

    if hasattr(scene, 'eevee'):
        ee = scene.eevee
        if hasattr(ee, 'taa_render_samples'):
            ee.taa_render_samples = 16
        if hasattr(ee, 'use_raytracing'):
            ee.use_raytracing = False
        if hasattr(ee, 'use_gtao'):
            ee.use_gtao = True
        if hasattr(ee, 'use_shadows'):
            ee.use_shadows = True

    cam = scene.camera
    cam.data.lens = 64.0

    views = [
        ("view_hero34.png", Vector((-3.05, -2.40, 1.10)), Vector((0.0,  0.02, 0.56))),
        ("view_side.png",   Vector((-4.25,  0.04, 0.58)), Vector((0.0,  0.04, 0.56))),
        ("view_front.png",  Vector(( 0.00, -3.55, 0.68)), Vector((0.0,  0.00, 0.58))),
        ("view_rear.png",   Vector(( 2.45,  2.80, 1.05)), Vector((0.0,  0.06, 0.58))),
    ]
    os.makedirs(out_dir, exist_ok=True)
    for fname, loc, tgt in views:
        cam.location = loc
        cam.rotation_euler = (tgt - loc).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(out_dir, fname)
        bpy.ops.render.render(write_still=True)
        print(f"Rendered {fname}")

    # Restore hero camera
    cam.location = Vector((-2.95, -2.30, 1.10))
    cam.rotation_euler = (Vector((0.0, 0.02, 0.56)) - cam.location).to_track_quat('-Z', 'Y').to_euler()


if __name__ == "__main__":
    build_all()
    save_and_export()
    if "--render" in sys.argv:
        render_verification_views(os.path.join(SCRIPT_DIR, "renders"))
