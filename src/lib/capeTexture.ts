import { loadImage } from "skinview-utils";

/** Expand a single cape face into the atlas used by Minecraft's cape model. */
export async function createCapeAtlas(source: string): Promise<HTMLCanvasElement> {
  const image = await loadImage(source);
  if (image.width !== 10 || image.height !== 16) {
    throw new Error("Cape textures must be exactly 10 × 16 pixels.");
  }
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 32;
  const context = canvas.getContext("2d")!;
  context.imageSmoothingEnabled = false;
  context.drawImage(image, 1, 1);
  context.drawImage(image, 12, 1);
  // Extend the edge pixels around the thin sides, top and bottom.
  context.drawImage(image, 0, 0, 1, 16, 0, 1, 1, 16);
  context.drawImage(image, 9, 0, 1, 16, 11, 1, 1, 16);
  context.drawImage(image, 0, 0, 10, 1, 1, 0, 10, 1);
  context.drawImage(image, 0, 15, 10, 1, 11, 0, 10, 1);
  return canvas;
}

export async function readCapeTexture(file: File): Promise<string> {
  if (!file.name.toLowerCase().endsWith(".png")) {
    throw new Error("Upload a PNG cape texture.");
  }
  const url = URL.createObjectURL(file);
  try {
    const atlas = await createCapeAtlas(url);
    const canvas = document.createElement("canvas");
    canvas.width = 10;
    canvas.height = 16;
    canvas.getContext("2d")!.drawImage(atlas, 1, 1, 10, 16, 0, 0, 10, 16);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}
