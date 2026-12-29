"""
Blender Headless Python Script: 魔法の杖AR (Magic Wand AR)
Generates PBR-textured GLB assets for:
  1. Arcane Sentinel Golem (assets/golem.glb)
  2. Ornate Crystal Wand (assets/wand.glb)

Usage (when Blender 3.6+ / 4.x is installed):
  blender --background --python scripts/blender_models.py

Note: In environments where Blender is unavailable, game.html falls back
automatically to high-detail Three.js procedural PBR generation with
Sobel normal maps, roughness maps, and articulated meshes.
"""

import math
import os
import bpy
import bmesh
from mathutils import Vector, Euler


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_material(name, base_color, metallic=0.0, roughness=0.5, emission=(0, 0, 0, 1), emission_strength=0.0, noise_scale=12.0, bump_strength=0.25):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness

    if "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    elif "Emission" in bsdf.inputs:
        bsdf.inputs["Emission"].default_value = emission

    tex_coord = nodes.new("ShaderNodeTexCoord")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = noise_scale
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Roughness"].default_value = 0.65

    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.3
    ramp.color_ramp.elements[1].position = 0.75

    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_strength

    links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])
    links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def add_bevel(obj, width=0.025, segments=2):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"


def fix_yup(root):
    # Script authored in Three.js-style (x, up, depth); Blender is (x, y, z)
    # and the glTF exporter maps Blender (x,y,z) -> glTF (x, z, -y).
    # Move each part to Blender (x, -depth, up) so glTF ends up Y-up,
    # front facing +Z. Verified 2026-12-28 trial (head y=0.85, eyes z=+0.24).
    for obj in root.children:
        x, y, z = obj.location
        obj.location = (x, -z, y)
        sx, sy, sz = obj.scale
        if obj.name.startswith("Arm_"):
            obj.scale = (sx, sz, sy)
        if obj.name == "ArcaneHalo":
            obj.rotation_euler = Euler((math.pi / 2, 0, 0))


def bake_material_textures(root, size=512):
    """Bake each material's procedural noise into base-color + normal images
    so the GLB carries real textures (glTF exporter embeds them)."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 16
    scene.cycles.device = "CPU"
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.use_pass_color = True
    scene.render.bake.margin = 8
    mats = {}
    for obj in root.children:
        if obj.type == "MESH" and obj.data.materials:
            mats.setdefault(obj.data.materials[0].name, (obj.data.materials[0], obj))
    for name, (mat, obj) in mats.items():
        nodes = mat.node_tree.nodes
        links = mat.node_tree.links
        bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
        for suffix, bake_type, non_color in (("base", "DIFFUSE", False), ("normal", "NORMAL", True)):
            img = bpy.data.images.new(f"{name}_{suffix}", size, size, alpha=False)
            if non_color:
                img.colorspace_settings.name = "Non-Color"
            tex = nodes.new("ShaderNodeTexImage")
            tex.image = img
            tex.name = f"Baked_{suffix}"
            nodes.active = tex
            bpy.ops.object.select_all(action="DESELECT")
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.bake(type=bake_type)
            img.pack()
            if suffix == "base":
                links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
            else:
                nmap = nodes.new("ShaderNodeNormalMap")
                links.new(tex.outputs["Color"], nmap.inputs["Color"])
                for link in list(bsdf.inputs["Normal"].links):
                    links.remove(link)
                links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
        print(f"baked textures for {name} via {obj.name}")


def build_golem(out_path):
    clear_scene()
    stone_mat = make_pbr_material(
        "ObsidianStone", (0.11, 0.13, 0.18, 1.0), metallic=0.12, roughness=0.72, noise_scale=14.0, bump_strength=0.35
    )
    bronze_mat = make_pbr_material(
        "AntiqueBronze", (0.68, 0.50, 0.24, 1.0), metallic=0.88, roughness=0.32, noise_scale=22.0, bump_strength=0.15
    )
    core_mat = make_pbr_material(
        "ArcaneCore", (0.98, 0.58, 0.20, 1.0), metallic=0.0, roughness=0.15,
        emission=(1.0, 0.52, 0.15, 1.0), emission_strength=4.5, noise_scale=6.0, bump_strength=0.05
    )

    root = bpy.data.objects.new("GolemRoot", None)
    bpy.context.collection.objects.link(root)

    # Torso core crystal
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.28, location=(0, 0.15, 0))
    core = bpy.context.active_object
    core.name = "CoreCrystal"
    core.data.materials.append(core_mat)
    core.parent = root

    # Armored chest shell (faceted stone)
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.48, depth=0.85, location=(0, 0.20, 0))
    torso = bpy.context.active_object
    torso.name = "TorsoArmor"
    torso.scale = (1.15, 0.85, 1.0)
    add_bevel(torso, 0.03, 2)
    torso.data.materials.append(stone_mat)
    torso.parent = root

    # Bronze shoulder pauldrons
    for side, sx in [("L", -0.68), ("R", 0.68)]:
        bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.28, depth=0.36, location=(sx, 0.45, 0))
        pauldron = bpy.context.active_object
        pauldron.name = f"Pauldron_{side}"
        pauldron.rotation_euler = Euler((0.2, 0, -0.45 if sx < 0 else 0.45))
        add_bevel(pauldron, 0.02, 2)
        pauldron.data.materials.append(bronze_mat)
        pauldron.parent = root

        # Floating forearm gauntlet
        bpy.ops.mesh.primitive_cube_add(size=0.34, location=(sx * 1.18, -0.05, 0.18))
        arm = bpy.context.active_object
        arm.name = f"Arm_{side}"
        arm.scale = (0.68, 1.35, 0.72)
        add_bevel(arm, 0.025, 2)
        arm.data.materials.append(stone_mat)
        arm.parent = root

    # Helmeted head + glowing visor eyes
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.24, depth=0.38, location=(0, 0.85, 0.04))
    head = bpy.context.active_object
    head.name = "Head"
    add_bevel(head, 0.02, 2)
    head.data.materials.append(stone_mat)
    head.parent = root

    for side, ex in [("L", -0.09), ("R", 0.09)]:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.045, location=(ex, 0.87, 0.24))
        eye = bpy.context.active_object
        eye.name = f"Eye_{side}"
        eye.data.materials.append(core_mat)
        eye.parent = root

    # Floating arcane halo ring behind shoulders
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.72, minor_radius=0.035, major_segments=32, minor_segments=10, location=(0, 0.42, -0.25)
    )
    halo = bpy.context.active_object
    halo.name = "ArcaneHalo"
    halo.data.materials.append(bronze_mat)
    halo.parent = root

    fix_yup(root)
    bake_material_textures(root)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", use_selection=False)


def build_wand(out_path):
    clear_scene()
    wood_mat = make_pbr_material(
        "DarkWalnut", (0.14, 0.08, 0.05, 1.0), metallic=0.05, roughness=0.58, noise_scale=28.0, bump_strength=0.28
    )
    gold_mat = make_pbr_material(
        "GildedBrass", (0.86, 0.68, 0.28, 1.0), metallic=0.92, roughness=0.24, noise_scale=18.0, bump_strength=0.10
    )
    orb_mat = make_pbr_material(
        "FocusCrystal", (0.45, 0.85, 1.0, 1.0), metallic=0.0, roughness=0.08,
        emission=(0.35, 0.78, 1.0, 1.0), emission_strength=3.5, noise_scale=8.0, bump_strength=0.04
    )

    root = bpy.data.objects.new("WandRoot", None)
    bpy.context.collection.objects.link(root)

    # Tapered shaft along +Y
    bpy.ops.mesh.primitive_cone_add(vertices=16, radius1=0.028, radius2=0.013, depth=0.62, location=(0, 0.31, 0))
    shaft = bpy.context.active_object
    shaft.name = "WandShaft"
    shaft.data.materials.append(wood_mat)
    shaft.parent = root

    # Ornate collar & pommel
    bpy.ops.mesh.primitive_torus_add(major_radius=0.024, minor_radius=0.008, location=(0, 0.59, 0))
    collar = bpy.context.active_object
    collar.name = "Collar"
    collar.rotation_euler = Euler((math.pi / 2, 0, 0))
    collar.data.materials.append(gold_mat)
    collar.parent = root

    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.032, location=(0, 0.0, 0))
    pommel = bpy.context.active_object
    pommel.name = "Pommel"
    pommel.data.materials.append(gold_mat)
    pommel.parent = root

    # 4 prongs cradling tip crystal
    for i in range(4):
        ang = i * (math.pi / 2)
        px = math.cos(ang) * 0.024
        pz = math.sin(ang) * 0.024
        bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=0.006, radius2=0.002, depth=0.085, location=(px, 0.64, pz))
        prong = bpy.context.active_object
        prong.name = f"Prong_{i}"
        prong.rotation_euler = Euler((-math.sin(ang) * 0.25, 0, math.cos(ang) * 0.25))
        prong.data.materials.append(gold_mat)
        prong.parent = root

    # Faceted crystal orb at tip
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.038, location=(0, 0.665, 0))
    orb = bpy.context.active_object
    orb.name = "TipCrystal"
    orb.data.materials.append(orb_mat)
    orb.parent = root

    fix_yup(root)
    bake_material_textures(root)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", use_selection=False)


if __name__ == "__main__":
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    build_golem(os.path.join(base_dir, "assets", "golem.glb"))
    build_wand(os.path.join(base_dir, "assets", "wand.glb"))
    print("Exported golem.glb and wand.glb successfully.")
