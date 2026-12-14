import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

for (const mode of ["simple", "advanced"] as const) {
  test(`${mode} exports posed, textured geometry to Blender and FBX`, async ({ page }, info) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Create New File" })).toBeVisible();
    const data = await page.evaluate(async (mode) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 64;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#217acc";
      for (const [x,y,w,h] of [[0,0,32,16],[0,16,56,16],[16,48,32,16]]) ctx.fillRect(x!,y!,w!,h!);
      ctx.fillStyle = "#ff2222";
      ctx.fillRect(40,8,4,3);
      ctx.fillStyle = "#00ff88";
      ctx.fillRect(44,8,4,3);
      const source = canvas.toDataURL();
      canvas.width = 10;
      canvas.height = 16;
      ctx.fillStyle = "#ffa500";
      ctx.fillRect(0,0,10,16);
      const skin = { source, cape: canvas.toDataURL(), origin: "upload", label: "Hero", modelPreference: "slim" };
      // @ts-expect-error Vite browser module
      const lib = await import("/src/lib/scene.ts");
      const avatar = lib.createSceneAvatar(skin, { avatarType: mode === "advanced" ? "stylized" : "default", showOuterLayerIn3d: true });
      avatar.pose.headYaw = 35;
      avatar.pose.headPitch = 15;
      avatar.pose.headRoll = -20;
      avatar.pose.leftArmPitch = 65;
      avatar.pose.leftElbowPitch = 30;
      avatar.heldItems.rightArm = { presetId: "apple" };
      const scene = lib.createEditorScene(avatar);
      scene.models.push(lib.createSceneModel("Test prop", {
        model: { textures: { base: "test" }, elements: [{
          from: [0,0,0], to: [16,16,16],
          faces: Object.fromEntries(["north","east","south","west","up","down"].map(face => [face, { texture: "#base" }])),
        }] },
        textures: { test: source },
      }));
      scene.avatars.push(lib.createSceneAvatar({ ...skin, cape: undefined }, {
        name: "Second", position: [2,0,1], parts: { leftLeg: { visible: false } },
      }), lib.createSceneAvatar(skin, {name: "Invisible", visible: false}));
      return { ...avatar, version: 2, editorMode: mode, scene: mode === "advanced" ? scene : null };
    }, mode);
    await page.locator('input[accept=".mcpose,application/json"]').setInputFiles({
      name: "Example.mcpose", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)),
    });
    const button = page.getByRole("button", { name: "Export", exact: true });
    await button.click();
    await expect(page.getByRole("menuitem", { name: "Image" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu", { name: "Export type" })).toHaveCount(0);
    for (const [label, ext] of [["Blender","glb"],["FBX","fbx"]] as const) {
      await button.click();
      const pending = page.waitForEvent("download", {timeout: 20000});
      await page.getByRole("menuitem", { name: label, exact: true }).click();
      const file = await pending;
      expect(file.suggestedFilename()).toMatch(new RegExp("\\." + ext + "$"));
      await file.saveAs(info.outputPath(mode + "." + ext));
      const bytes = await readFile(await file.path());
      expect(bytes.includes(Buffer.from([137,80,78,71,13,10,26,10]))).toBe(true);
      if (ext === "fbx") {
        expect(bytes.subarray(0,18).toString()).toBe("Kaydara FBX Binary");
        expect(bytes.includes(Buffer.from("voxel"))).toBe(true);
      } else {
        expect(bytes.subarray(0,4).toString()).toBe("glTF");
        const gltf = JSON.parse(bytes.subarray(20,20 + bytes.readUInt32LE(12)).toString());
        expect(gltf.images.every((image: any) => image.bufferView !== undefined)).toBe(true);
        const voxel = gltf.nodes.find((node: any) => node.name?.includes("voxel"));
        const primitive = gltf.meshes[voxel.mesh].primitives[0];
        expect(gltf.accessors[primitive.attributes.POSITION].count).toBeGreaterThan(36);
        expect(primitive.attributes.TEXCOORD_0).toBeDefined();
        expect(gltf.materials[primitive.material].pbrMetallicRoughness.baseColorTexture).toBeDefined();
        expect(gltf.nodes.some((node: any) => node.name === "Second")).toBe(mode === "advanced");
        expect(gltf.nodes.some((node: any) => node.name === "Invisible")).toBe(false);
        expect(gltf.nodes.some((node: any) => node.name === "Test prop")).toBe(mode === "advanced");
        expect(gltf.nodes.some((node: any) => node.name === "rightArm-held-item-group")).toBe(true);
      }
    }
  });
}
