import sys
import bpy

separator = sys.argv.index("--")
input_glb, output_glb = sys.argv[separator + 1 : separator + 3]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=input_glb)
meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
if not meshes:
    raise RuntimeError("visual.glb contains no mesh objects")


def pbr_material(name, color, roughness, metallic=0.0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    material.diffuse_color = (*color, 1.0)
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1.0)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    return material


# This intentionally stays a restrained, original tactical-map palette. The
# preview gate exists so art direction can change before any expensive bake.
materials = [
    pbr_material("Floor_Concrete", (0.31, 0.38, 0.38), 0.92),
    pbr_material("Wall_Plaster", (0.64, 0.65, 0.61), 0.86),
    pbr_material("Ramp_Concrete", (0.39, 0.47, 0.46), 0.9),
    pbr_material("Underside_Shadow", (0.19, 0.24, 0.25), 0.95),
]

for obj in meshes:
    obj.data.materials.clear()
    for material in materials:
        obj.data.materials.append(material)

    mesh = obj.data
    normal_matrix = obj.matrix_world.to_3x3()
    world_normals = [
        (normal_matrix @ polygon.normal).normalized() for polygon in mesh.polygons
    ]

    for polygon in obj.data.polygons:
        world_normal = world_normals[polygon.index]
        if world_normal.z > 0.72:
            polygon.material_index = 0
        elif world_normal.z < -0.55:
            polygon.material_index = 3
        elif abs(world_normal.z) < 0.28:
            polygon.material_index = 1
        else:
            polygon.material_index = 2

bpy.ops.export_scene.gltf(
    filepath=output_glb,
    export_format="GLB",
    export_materials="EXPORT",
    export_texcoords=True,
)
