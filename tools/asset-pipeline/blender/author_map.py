import math
import sys
import bpy
from mathutils.kdtree import KDTree

separator = sys.argv.index("--")
input_glb, output_glb, lightmap_png = sys.argv[separator + 1 : separator + 4]
resolution = int(sys.argv[separator + 4])
samples = int(sys.argv[separator + 5])
margin_pixels = int(sys.argv[separator + 6])

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=input_glb)
meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
if not meshes:
    raise RuntimeError("visual.glb contains no mesh objects")

lightmap = bpy.data.images.new(
    "MapLightmap",
    width=resolution,
    height=resolution,
    alpha=False,
    float_buffer=False,
)
for obj in meshes:
    # STL/glTF import leaves every triangle disconnected. Unwrapping that mesh
    # directly creates one lightmap island per triangle and visible seams. Weld
    # a temporary proxy for UV topology, then transfer its coherent UVs back to
    # the untouched render mesh so no source triangles are removed.
    proxy = obj.copy()
    proxy.data = obj.data.copy()
    proxy.name = f"{obj.name}_LightmapProxy"
    bpy.context.collection.objects.link(proxy)
    bpy.ops.object.select_all(action="DESELECT")
    proxy.select_set(True)
    bpy.context.view_layer.objects.active = proxy
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.0001)
    bpy.ops.object.mode_set(mode="OBJECT")
    while len(proxy.data.uv_layers) < 2:
        proxy.data.uv_layers.new(name="LightmapUV")
    proxy.data.uv_layers.active_index = 1
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    # Keep enough empty texels between islands for the bake dilation and every
    # generated mip. The former 0.001 gap was only ~2 px at 2048 and allowed
    # unrelated surfaces to bleed into one another.
    island_margin = max(0.004, (margin_pixels * 2) / resolution)
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=island_margin)
    bpy.ops.object.mode_set(mode="OBJECT")

    while len(obj.data.uv_layers) < 2:
        obj.data.uv_layers.new(name="LightmapUV")
    obj.data.uv_layers.active_index = 1

    proxy_tree = KDTree(len(proxy.data.vertices))
    for vertex in proxy.data.vertices:
        proxy_tree.insert(vertex.co, vertex.index)
    proxy_tree.balance()
    original_to_proxy_vertex = {}
    for vertex in obj.data.vertices:
        _, proxy_index, distance = proxy_tree.find(vertex.co)
        if distance > 0.00011:
            raise RuntimeError(f"Lightmap proxy vertex is {distance} m from its source")
        original_to_proxy_vertex[vertex.index] = proxy_index

    proxy_uv = proxy.data.uv_layers[1]
    proxy_faces = {}
    for polygon in proxy.data.polygons:
        uv_by_position = {}
        for loop_index in polygon.loop_indices:
            loop = proxy.data.loops[loop_index]
            uv_by_position[loop.vertex_index] = proxy_uv.data[loop_index].uv.copy()
        proxy_faces.setdefault(tuple(sorted(polygon.vertices)), uv_by_position)

    destination_uv = obj.data.uv_layers[1]
    unmatched_faces = 0
    for polygon in obj.data.polygons:
        proxy_vertices = tuple(original_to_proxy_vertex[index] for index in polygon.vertices)
        uv_by_position = proxy_faces.get(tuple(sorted(proxy_vertices)))
        if uv_by_position is None:
            unmatched_faces += 1
            for loop_index in polygon.loop_indices:
                destination_uv.data[loop_index].uv = (0.5, 0.5)
            continue
        for loop_index in polygon.loop_indices:
            loop = obj.data.loops[loop_index]
            proxy_index = original_to_proxy_vertex[loop.vertex_index]
            destination_uv.data[loop_index].uv = uv_by_position[proxy_index]

    print(f"LIGHTMAP_UV_TRANSFER unmatched_degenerate_faces={unmatched_faces}")
    if unmatched_faces > max(200, len(obj.data.polygons) * 0.01):
        raise RuntimeError(f"Lightmap UV transfer missed {unmatched_faces} non-degenerate faces")
    bpy.data.objects.remove(proxy, do_unlink=True)

    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    if not obj.data.materials:
        material = bpy.data.materials.new(f"{obj.name}_PBR")
        material.use_nodes = True
        obj.data.materials.append(material)
    for material in obj.data.materials:
        material.use_nodes = True
        image_node = material.node_tree.nodes.new("ShaderNodeTexImage")
        image_node.name = "LightmapBakeTarget"
        image_node.image = lightmap
        material.node_tree.nodes.active = image_node
    obj.select_set(False)

world = bpy.context.scene.world or bpy.data.worlds.new("World")
bpy.context.scene.world = world
world.color = (0.065, 0.075, 0.08)
bpy.ops.object.light_add(type="SUN", location=(0, 8, 0))
bpy.context.object.data.energy = 3.0
# Blender sun lights point down local -Z. Keep this close to overhead so the
# authored tactical spaces remain readable instead of receiving long skewed shadows.
bpy.context.object.rotation_euler = (math.radians(8), 0, math.radians(12))
bpy.ops.object.select_all(action="DESELECT")

bpy.context.scene.render.engine = "CYCLES"
bpy.context.scene.cycles.samples = samples
bpy.context.scene.cycles.use_denoising = True
bpy.context.scene.cycles.max_bounces = 4
bpy.context.scene.cycles.diffuse_bounces = 3
bpy.context.scene.cycles.glossy_bounces = 2
bpy.context.scene.render.bake.margin = margin_pixels

device = "CPU"
try:
    preferences = bpy.context.preferences.addons["cycles"].preferences
    preferences.compute_device_type = "METAL"
    preferences.get_devices()
    gpu_devices = [entry for entry in preferences.devices if entry.type != "CPU"]
    if gpu_devices:
        for entry in preferences.devices:
            entry.use = entry in gpu_devices
        bpy.context.scene.cycles.device = "GPU"
        device = ",".join(entry.name for entry in gpu_devices)
except Exception as error:
    print(f"LIGHTMAP_GPU_FALLBACK {error}")

print(
    f"LIGHTMAP_BAKE resolution={resolution} samples={samples} "
    f"margin={margin_pixels} device={device}"
)
for index, obj in enumerate(meshes):
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.bake(
        type="COMBINED",
        margin=margin_pixels,
        use_clear=index == 0,
    )
    obj.select_set(False)

lightmap.filepath_raw = lightmap_png
lightmap.file_format = "PNG"
lightmap.save()
bpy.ops.export_scene.gltf(filepath=output_glb, export_format="GLB", export_texcoords=True)
