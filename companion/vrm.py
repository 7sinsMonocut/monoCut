"""Write a character as a VRM 1.0 file: a glTF binary with a skeleton, faces to pull and parts that swing."""
import json
import struct

import numpy

KINDS = {"float32": 5126, "uint32": 5125, "uint16": 5123, "uint8": 5121}


class File:
    def __init__(self):
        self.data, self.views, self.reads = bytearray(), [], []

    def view(self, raw, target=None):
        self.data += b"\0" * (-len(self.data) % 4)
        self.views.append({"buffer": 0, "byteOffset": len(self.data), "byteLength": len(raw), **({"target": target} if target else {})})
        self.data += raw
        return len(self.views) - 1

    def read(self, values, shape, target=None, ends=False, sparse=False):
        """An accessor for an array. With `sparse`, only rows that are not zero are kept."""
        values = numpy.ascontiguousarray(values)
        out = {"componentType": KINDS[values.dtype.name], "count": len(values), "type": shape}
        if ends:
            out.update(min=values.min(0).reshape(-1).tolist(), max=values.max(0).reshape(-1).tolist())
        rows = numpy.flatnonzero(numpy.abs(values).max(1) > 0) if sparse else ()
        if sparse and 0 < len(rows) < len(values) / 2:
            out["sparse"] = {"count": len(rows), "indices": {"bufferView": self.view(rows.astype("uint32").tobytes()), "componentType": 5125}, "values": {"bufferView": self.view(values[rows].tobytes())}}
        elif not sparse or len(rows):
            out["bufferView"] = self.view(values.tobytes(), target)
        self.reads.append(out)
        return len(self.reads) - 1


def write(path, name, bones, meshes, pictures, materials, expressions, springs, colliders, author="", about=""):
    """`bones` is a list of (name, parent number or -1, place, humanoid name or None), parents first.

    `meshes` holds dicts: name, points, normals, uv, joints, weights, faces, material, and `morphs` as {name: moves}.
    `pictures` are PNG or JPEG files as bytes. `expressions` is {name: {morph name: weight}}.
    `springs` holds dicts: name, joints (bone numbers, the last one is the tip), stiffness, drag, gravity, radius.
    `colliders` holds (bone number, shape).
    """
    f = File()
    nodes, places = [], numpy.array([b[2] for b in bones], dtype="float32")
    for i, (label, parent, place, _) in enumerate(bones):
        start = places[parent] if parent >= 0 else numpy.zeros(3, "float32")
        node = {"name": label, "translation": (places[i] - start).astype(float).round(6).tolist()}
        children = [j for j, b in enumerate(bones) if b[1] == i]
        nodes.append({**node, **({"children": children} if children else {})})
    back = numpy.tile(numpy.eye(4, dtype="float32"), (len(bones), 1, 1))
    back[:, 3, :3] = -places  # Written column by column.
    skin = {"joints": list(range(len(bones))), "inverseBindMatrices": f.read(back.reshape(-1, 16), "MAT4"), "skeleton": 0}
    out, where = [], {}
    for mesh in meshes:
        part = {"attributes": {
            "POSITION": f.read(mesh["points"].astype("float32"), "VEC3", 34962, True),
            "NORMAL": f.read(mesh["normals"].astype("float32"), "VEC3", 34962),
            "TEXCOORD_0": f.read(mesh["uv"].astype("float32"), "VEC2", 34962),
            "JOINTS_0": f.read(mesh["joints"].astype("uint16"), "VEC4", 34962),
            "WEIGHTS_0": f.read(mesh["weights"].astype("float32"), "VEC4", 34962),
        }, "indices": f.read(mesh["faces"].astype("uint32").reshape(-1, 1), "SCALAR", 34963), "material": mesh["material"]}
        morphs = mesh.get("morphs") or {}
        if morphs:
            part["targets"] = [{"POSITION": f.read(m.astype("float32"), "VEC3", None, True, True)} for m in morphs.values()]
        out.append({"name": mesh["name"], "primitives": [part], **({"extras": {"targetNames": list(morphs)}, "weights": [0] * len(morphs)} if morphs else {})})
        for i, key in enumerate(morphs):
            where.setdefault(key, []).append((len(nodes), i))
        nodes.append({"name": mesh["name"], "mesh": len(out) - 1, "skin": 0})
    images = [{"bufferView": f.view(raw), "mimeType": "image/png" if raw[:4] == b"\x89PNG" else "image/jpeg"} for raw in pictures]
    preset = {}
    for key, pulls in expressions.items():
        binds = [{"node": n, "index": i, "weight": w} for morph, w in pulls.items() if morph != "binary" for n, i in where.get(morph, [])]
        if binds:
            preset[key] = {"morphTargetBinds": binds, "isBinary": bool(pulls.get("binary"))}
    human = {b[3]: {"node": i} for i, b in enumerate(bones) if b[3]}
    head = human["head"]["node"]
    gltf = {
        "asset": {"version": "2.0", "generator": "monoCut"},
        "scene": 0, "scenes": [{"nodes": [0] + list(range(len(bones), len(nodes)))}],
        "nodes": nodes, "meshes": out, "skins": [skin], "images": images,
        "samplers": [{"magFilter": 9729, "minFilter": f, "wrapS": 33071, "wrapT": 33071} for f in (9987, 9729)],
        "textures": [{"source": i, "sampler": int(any(m["picture"] == i and m.get("plain") for m in materials))} for i in range(len(images))],
        "materials": [{
            "name": m["name"], "doubleSided": m.get("double", False), "alphaMode": m.get("alpha", "OPAQUE"),
            "pbrMetallicRoughness": {"baseColorTexture": {"index": m["picture"]}, "metallicFactor": 0, "roughnessFactor": 1},
            "extensions": {"KHR_materials_unlit": {}, "VRMC_materials_mtoon": {
                "specVersion": "1.0", "transparentWithZWrite": False, "renderQueueOffsetNumber": m.get("order", 0),
                "shadeColorFactor": m.get("shade", [0.8, 0.76, 0.84]), "shadeMultiplyTexture": {"index": m["picture"]},
                "shadingShiftFactor": m.get("shift", -0.1), "shadingToonyFactor": m.get("toony", 0.9), "giEqualizationFactor": 0.9,
                "outlineWidthMode": "worldCoordinates" if m.get("line") else "none", "outlineWidthFactor": m.get("line", 0),
                "outlineColorFactor": m.get("ink", [0.05, 0.04, 0.06]), "outlineLightingMixFactor": 1,
            }},
        } for m in materials],
        "bufferViews": f.views, "accessors": f.reads, "buffers": [{"byteLength": len(f.data)}],
        "extensionsUsed": ["KHR_materials_unlit", "VRMC_materials_mtoon", "VRMC_vrm", "VRMC_springBone"],
        "extensions": {
            "VRMC_vrm": {
                "specVersion": "1.0",
                "meta": {
                    "name": name, "version": "1", "authors": [author or "Made with monoCut"], "licenseUrl": "https://vrm.dev/licenses/1.0/",
                    "avatarPermission": "onlyAuthor", "allowExcessivelyViolentUsage": False, "allowExcessivelySexualUsage": False,
                    "commercialUsage": "personalNonProfit", "allowPoliticalOrReligiousUsage": False, "allowAntisocialOrHateUsage": False,
                    "creditNotation": "required", "allowRedistribution": False, "modification": "prohibited",
                    **({"copyrightInformation": about} if about else {}),
                },
                "humanoid": {"humanBones": human},
                "firstPerson": {"meshAnnotations": [{"node": len(bones) + i, "type": "auto"} for i in range(len(meshes))]},
                "expressions": {"preset": preset},
                "lookAt": {"type": "expression", "offsetFromHeadBone": [0, 0.06, 0.08], **{k: {"inputMaxValue": 90, "outputScale": 1} for k in ("rangeMapHorizontalInner", "rangeMapHorizontalOuter", "rangeMapVerticalDown", "rangeMapVerticalUp")}},
            },
            "VRMC_springBone": {
                "specVersion": "1.0",
                "colliders": [{"node": b, "shape": s} for b, s in colliders],
                "colliderGroups": [{"name": "body", "colliders": list(range(len(colliders)))}] if colliders else [],
                "springs": [{
                    "name": s["name"], "colliderGroups": [0] if colliders else [],
                    "joints": [{"node": j, "hitRadius": s.get("radius", 0.02), "stiffness": s.get("stiffness", 1), "gravityPower": s.get("gravity", 0), "gravityDir": [0, -1, 0], "dragForce": s.get("drag", 0.4)} for j in s["joints"]],
                } for s in springs],
            },
        },
    }
    if not springs:
        gltf["extensions"].pop("VRMC_springBone")
        gltf["extensionsUsed"].remove("VRMC_springBone")
    assert nodes[head]
    text = json.dumps(gltf, ensure_ascii=False, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    f.data += b"\0" * (-len(f.data) % 4)
    with open(path, "wb") as to:
        to.write(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(f.data)))
        to.write(struct.pack("<I4s", len(text), b"JSON") + text)
        to.write(struct.pack("<I4s", len(f.data), b"BIN\0") + f.data)
