import {
  BufferGeometry, CanvasTexture, Float32BufferAttribute, Group, Mesh,
  MeshStandardMaterial, NearestFilter, Scene, SRGBColorSpace,
  type Object3D, type Texture,
} from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { SceneAvatar, SceneModel } from "./scene";
import { buildSceneAvatar } from "./sceneAvatar";
import { buildSceneModel } from "./sceneModel";

type Format = "glb" | "fbx";

// Each unsculpted voxel consists of six faces with six vertices each.
// The front face carries the original pixel without viewport shading.
function voxelPalette(source: BufferGeometry, geometry: BufferGeometry) {
  const colors = source.getAttribute("color");
  const palette = new Map<number, number>();
  const indices = new Uint32Array(colors.count);
  for (let i = 0; i < colors.count; i++) {
    const sample = source.userData.sculptedAvatar ? i : i - i % 36 + 24;
    const rgba = [colors.getX(sample), colors.getY(sample), colors.getZ(sample), colors.getW(sample)]
      .reduce((n, channel) => (n << 8) | Math.round(channel * 255), 0);
    if (!palette.has(rgba)) palette.set(rgba, palette.size);
    indices[i] = palette.get(rgba)!;
  }
  const canvas = document.createElement("canvas");
  const size = Math.ceil(Math.sqrt(palette.size));
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d")!;
  const pixels = context.createImageData(size, size);
  for (const [rgba, i] of palette) {
    pixels.data.set([rgba >>> 24, rgba >>> 16 & 255, rgba >>> 8 & 255, rgba & 255], i * 4);
  }
  context.putImageData(pixels, 0, 0);
  const uv = new Float32BufferAttribute(new Float32Array(indices.length * 2), 2);
  indices.forEach((index, i) => uv.setXY(i, (index % size + 0.5) / size, 1 - (Math.floor(index / size) + 0.5) / size));
  geometry.setAttribute("uv", uv);
  return canvas;
}

function textureFor(image: HTMLImageElement | HTMLCanvasElement, name: string, format: Format) {
  // FBX readers often default to linear filtering. Give each source pixel
  // multiple identical samples to keep the skin crisp around UV seams.
  const scale = format === "fbx" ? Math.max(1, Math.min(8, Math.floor(512 / Math.max(image.width, image.height)))) : 1;
  const canvas = document.createElement("canvas");
  canvas.width = image.width * scale;
  canvas.height = image.height * scale;
  const context = canvas.getContext("2d")!;
  context.imageSmoothingEnabled = false;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const map = new CanvasTexture(canvas);
  map.name = name;
  map.colorSpace = SRGBColorSpace;
  map.magFilter = map.minFilter = NearestFilter;
  return map;
}

// Strip runtime references and shader attributes while retaining local pivots.
function modelTree(format: Format) {
  const textures = new Map<Texture | HTMLCanvasElement, Texture>();
  const materials = new Map<MeshStandardMaterial, MeshStandardMaterial>();
  function copy(source: Object3D): Object3D | null {
    if (!source.visible) return null;
    let node: Object3D;
    if (source instanceof Mesh) {
      const original: BufferGeometry = source.geometry;
      const geometry = new BufferGeometry();
      for (const key of ["position", "normal", "uv"]) {
        if (original.hasAttribute(key)) geometry.setAttribute(key, original.getAttribute(key));
      }
      geometry.setIndex(original.index);
      geometry.groups = original.groups.map(group => ({ ...group }));
      const palette = original.hasAttribute("color") ? voxelPalette(original, geometry) : null;
      function material(input: MeshStandardMaterial) {
        const cached = materials.get(input);
        if (cached && !palette) return cached;
        const key = palette ?? input.map;
        if (!key) throw new Error("A model texture is missing. Reload the model and try again.");
        let map = textures.get(key);
        if (!map) {
          const label = palette ? "Voxels" : "Texture";
          map = textureFor(palette ?? input.map!.image, label + "_" + (textures.size + 1), format);
          textures.set(key, map);
        }
        const result = new MeshStandardMaterial({
          name: map.name + (input.transparent ? "_cutout" : "_solid"),
          map, side: input.side, roughness: 1, metalness: 0,
          transparent: input.transparent, alphaTest: input.alphaTest,
        });
        if (format === "fbx" && input.transparent) result.alphaMap = map;
        materials.set(input, result);
        return result;
      }
      const surface = Array.isArray(source.material) ? source.material.map(material) : material(source.material);
      // Share coincident vertices without joining UV seams or hard normals.
      node = new Mesh(palette ? mergeVertices(geometry, 1e-6) : geometry, surface);
    } else {
      node = new Group();
    }
    const part = source.userData.scenePart;
    node.name = source.name || (source instanceof Mesh ? source.parent?.name || part || "Surface" : "Joint");
    if (part && (source.name === "inner" || source.name === "outer")) node.name = part + "-" + source.name;
    node.position.copy(source.position);
    node.quaternion.copy(source.quaternion);
    if (format === "fbx") {
      // FBX XYZ uses fixed axes, equivalent to intrinsic ZYX in Three.
      node.rotation.reorder("ZYX");
      node.userData.fbxRotationOrder = 0;
    }
    node.scale.copy(source.scale);
    for (const child of source.children) {
      const cloned = copy(child);
      if (cloned) node.add(cloned);
    }
    return node instanceof Mesh || node.children.length ? node : null;
  }
  return copy;
}

async function encode(scene: Scene, format: Format) {
  if (format === "fbx") {
    const { exportFbx } = await import("three-js-fbx-exporter");
    const bytes = exportFbx(scene, { target: "blender", embedTextures: true });
    return new Blob([bytes.slice()], { type: "application/octet-stream" });
  }
  const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
  const bytes = await new GLTFExporter().parseAsync(scene, { binary: true, trs: true });
  if (!(bytes instanceof ArrayBuffer)) throw new Error("Unable to create the Blender model.");
  return new Blob([bytes], { type: "model/gltf-binary" });
}

export async function downloadModel(format: Format, fileName: string, avatars: SceneAvatar[], models: SceneModel[]) {
  const scene = new Scene();
  const copy = modelTree(format);
  for (const object of [...avatars, ...models]) {
    if (!object.visible) continue;
    const runtime = "skin" in object ? await buildSceneAvatar(object) : await buildSceneModel(object);
    try {
      const root = copy(runtime.root);
      if (!root) continue;
      // One Minecraft block equals one metre.
      root.position.divideScalar(16);
      root.scale.divideScalar(16);
      scene.add(root);
    } finally {
      runtime.dispose();
    }
  }
  if (!scene.children.length) throw new Error("Show an avatar or model before exporting.");
  scene.updateMatrixWorld(true);
  const blob = await encode(scene, format);
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(blob);
  anchor.download = fileName.replace(/\.mcpose$/i, "") + "." + format;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(anchor.href), 30000);
}
