import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const png = (source: string) => ({ name: "cape.png", mimeType: "image/png", buffer: Buffer.from(source.split(",")[1]!, "base64") });
async function setup(page: Page) {
  await page.addInitScript(() => Object.defineProperty(window, "showSaveFilePicker", { value: undefined }));
  await page.route("**/src/App.tsx*", async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace("viewerRef.current = viewer;", "window.__capeViewer = viewer; viewerRef.current = viewer;") });
  });
  await page.route("**/src/lib/sceneRenderer.ts*", async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace("viewer.playerObject.visible = false;", "window.__capeViewer = viewer; viewer.playerObject.visible = false;") });
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Create New File", exact: true })).toBeVisible();
  return page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#5577aa"; ctx.fillRect(0, 0, 64, 64);
    const source = canvas.toDataURL();
    canvas.width = 10; canvas.height = 16;
    ctx.fillStyle = "#e01030"; ctx.fillRect(0, 0, 10, 16);
    ctx.fillStyle = "#ffff00"; ctx.fillRect(0, 0, 3, 5);
    ctx.fillStyle = "#00ff00"; ctx.fillRect(7, 11, 3, 5);
    const cape = canvas.toDataURL();
    // @ts-expect-error Browser source module.
    const lib = await import("/src/lib/scene.ts");
    const skin = { source, label: "Cape test", origin: "upload", detail: "Test", modelPreference: "default" };
    const avatar = lib.createSceneAvatar(skin);
    return { skin, cape, scene: lib.createEditorScene(avatar) };
  });
}
async function openFile(page: Page, data: unknown) {
  await page.locator('input[accept=".mcpose,application/json"]').setInputFiles({ name: "Cape test.mcpose", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)) });
}
async function save(page: Page) {
  await page.getByRole("button", { name: "File", exact: true }).click();
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  return JSON.parse(await readFile((await (await pending).path())!, "utf8"));
}
async function capeCount(page: Page) {
  return page.evaluate(() => {
    let count = 0;
    (window as any).__capeViewer?.scene.traverseVisible((object: any) => {
      if (object.name === "cape" && object.map) count++;
    });
    return count;
  });
}

for (const mode of ["simple", "advanced"] as const) {
  test(`${mode}: cape validation, upload, export, save/import and removal`, async ({ page }, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    const { skin, cape, scene } = await setup(page);
    scene.camera.position = [0, 1, -4];
    if (mode === "advanced") scene.avatars.push({ ...scene.avatars[0], id: "second-avatar", name: "Without cape", position: [2, 0, 0] });
    await openFile(page, { version: 2, skin, editorMode: mode, ...(mode === "advanced" ? { scene } : {}) });
    await page.getByRole("button", { name: "Document", exact: true }).click();
    const modal = page.getByRole("dialog", { name: "Document", exact: true });
    await modal.getByRole("button", { name: "Cape", exact: true }).click();
    await modal.getByLabel("Cape texture PNG").setInputFiles(png(skin.source));
    await expect(modal.getByRole("alert")).toHaveText("Cape textures must be exactly 10 × 16 pixels.");
    await expect(modal.getByAltText("Cape texture")).toHaveCount(0);
    await modal.getByLabel("Cape texture PNG").setInputFiles(png(cape));
    await expect(modal.getByAltText("Cape texture")).toBeVisible();
    await expect(modal.getByRole("alert")).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`${mode}-cape-upload.png`) });
    await modal.getByRole("button", { name: "Close document modal" }).click();
    await expect.poll(() => capeCount(page)).toBe(1);
    await page.evaluate(() => {
      const viewer = (window as any).__capeViewer;
      viewer.camera.position.set(0, viewer.controls.target.y, -65);
      viewer.camera.lookAt(viewer.controls.target);
      viewer.controls.update();
      viewer.render();
    });
    await page.screenshot({ path: testInfo.outputPath(`${mode}-cape-rear.png`) });
    const saved = await save(page);
    expect(mode === "simple" ? saved.skin.cape : saved.scene.avatars[0].skin.cape).toBe(cape);
    if (mode === "advanced") expect(saved.scene.avatars[1].skin.cape).toBeUndefined();
    await openFile(page, saved);
    await expect.poll(() => capeCount(page)).toBe(1);
    await page.getByRole("button", { name: "Share", exact: true }).click();
    await page.getByRole("button", { name: "Generate Link", exact: true }).first().click();
    const link = page.locator("textarea.share-link-field").first();
    await expect(link).toBeVisible();
    const sharedUrl = new URL(await link.inputValue());
    await page.goto("about:blank");
    await page.goto(`/${sharedUrl.hash}`);
    await expect.poll(() => capeCount(page)).toBe(1);
    if (mode === "simple") await page.evaluate(() => {
      const viewer = (window as any).__capeViewer;
      viewer.camera.position.set(0, viewer.controls.target.y, -65);
      viewer.camera.lookAt(viewer.controls.target);
      viewer.controls.update();
    });
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await page.getByRole("menuitem", { name: "Image", exact: true }).click();
    await expect(page.getByAltText("Export preview", { exact: true })).toBeVisible();
    await expect.poll(() => page.getByAltText("Export preview", { exact: true }).evaluate((image: HTMLImageElement) => {
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
      if (!canvas.width || !canvas.height) return 0;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let red = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i]! > 150 && pixels[i + 1]! < 70 && pixels[i + 2]! < 100 && pixels[i + 3]! > 200) red++;
      }
      return red;
    })).toBeGreaterThan(100);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByRole("button", { name: "Document", exact: true }).click();
    await modal.getByRole("button", { name: "Cape", exact: true }).click();
    await modal.getByRole("button", { name: "Remove cape", exact: true }).click();
    await expect(modal.getByAltText("Cape texture")).toHaveCount(0);
    await modal.getByRole("button", { name: "Close document modal" }).click();
    await expect.poll(() => capeCount(page)).toBe(0);
    await page.keyboard.press("Control+z");
    await expect.poll(() => capeCount(page)).toBe(1);
    expect(errors).toEqual([]);
  });
}

test("Capes fit every rig, arm model, skin format, layer mode and rendering style", async ({ page }) => {
  test.setTimeout(180000);
  const { skin, cape } = await setup(page);
  const results = await page.evaluate(async ({ skin, cape }) => {
    // @ts-expect-error Browser source module.
    const lib = await import("/src/lib/scene.ts");
    // @ts-expect-error Browser source module.
    const avatars = await import("/src/lib/sceneAvatar.ts");
    // @ts-expect-error Browser source module.
    const { createCapeAtlas } = await import("/src/lib/capeTexture.ts");
    // @ts-expect-error Browser source module.
    const { applyAvatarType } = await import("/src/utils/editor.ts");
    const failures: string[] = [];
    let combinations = 0;
    const legacy = document.createElement("canvas"); legacy.width = 64; legacy.height = 32;
    legacy.getContext("2d")!.fillRect(0, 0, 64, 32);
    for (const source of [skin.source, legacy.toDataURL()])
      for (const avatarType of ["default", "bobblehead", "advanced", "stylized"])
        for (const modelPreference of ["default", "slim", "auto-detect"])
          for (const layer of ["hidden", "flat", "3d"]) {
            const a = lib.createSceneAvatar({ ...skin, source, cape, modelPreference }, { avatarType, showOuterLayer: layer !== "hidden", showOuterLayerIn3d: layer === "3d" });
            const runtime = await avatars.buildSceneAvatar(a);
            try {
              for (const stylized of [false, true]) {
                runtime.setStylized(stylized);
                avatars.updateSceneAvatar(runtime, { ...a, pose: { ...a.pose, bodyPitch: 25, bodyYaw: 30, spineBend: 20 } });
                runtime.root.updateMatrixWorld(true);
                const c = runtime.playerObject.cape;
                const label = `${avatarType}/${modelPreference}/${layer}/${stylized}`;
                if (!c.visible || !c.map || !c.parent || c.parent === runtime.playerObject || !c.matrixWorld.elements.every(Number.isFinite)) failures.push(label);
                avatars.updateSceneAvatar(runtime, { ...a, parts: { torso: { visible: false, locked: false } } });
                if (c.children[0].visible) failures.push(`${label}: hidden torso cape still visible`);
                avatars.updateSceneAvatar(runtime, a);
                if (!c.children[0].visible) failures.push(`${label}: restored cape hidden`);
                combinations++;
              }
              // The Simple editor reuses the same player when changing avatar types.
              for (const next of ["default", "advanced", "bobblehead", "stylized", "default"]) {
                applyAvatarType(runtime, next);
                runtime.root.updateMatrixWorld(true);
                if (!runtime.playerObject.cape.parent?.visible) failures.push(`reparent/${next}`);
              }
            } finally { runtime.dispose(); }
          }
    const atlas = await createCapeAtlas(cape);
    const context = atlas.getContext("2d")!;
    return { failures, combinations, topLeft: [...context.getImageData(1, 1, 1, 1).data], bottomRight: [...context.getImageData(21, 16, 1, 1).data] };
  }, { skin, cape });
  expect(results.failures).toEqual([]);
  expect(results.combinations).toBe(144);
  expect(results.topLeft).toEqual([255, 255, 0, 255]);
  expect(results.bottomRight).toEqual([0, 255, 0, 255]);
});
