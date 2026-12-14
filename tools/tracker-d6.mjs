// Rebuild the tracker strip with Playwright and Chrome: node tools/tracker-d6.mjs
// Each frame uses the Tension Clock's actual casting, face shader and studio.
// A shared image keeps the sheet, samples and docks free of WebGL contexts.
import { createRequire } from "node:module";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, sep } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = fileURLToPath(new URL("../", import.meta.url));
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    const path = resolve(root, "." + decodeURIComponent(url.pathname));
    if (url.origin !== "http://tracker.test" || !path.startsWith(root + "scripts" + sep)) return route.abort();
    return route.fulfill({ path });
  });
  await page.goto("http://tracker.test/scripts/core/util.mjs");
  const data = await page.evaluate(async () => {
    const base = "/scripts/features/clocks-tracker/tension/dice/";
    const THREE = await import(base + "three.mjs");
    const { createLook } = await import(base + "look.mjs");
    const { smoother } = await import(base + "math.mjs");
    const size = 128, frames = 32;
    const strip = document.createElement("canvas");
    strip.width = size * frames;
    strip.height = size;
    const ctx = strip.getContext("2d");
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setSize(size * 2, size * 2);
    renderer.toneMapping = THREE.NeutralToneMapping;
    const look = createLook(renderer);
    const scene = new THREE.Scene(), die = look.die();
    const camera = new THREE.OrthographicCamera(-.89, .89, .89, -.89, .1, 20);
    camera.position.set(0, 8, 5);
    camera.lookAt(0, 0, 0);
    const key = new THREE.DirectionalLight(0xffffff, 1.9);
    key.position.set(-5, 12, 7);
    const rim = new THREE.DirectionalLight(new THREE.Color(.8, .87, 1), .9);
    rim.position.set(8, 5, -9);
    scene.add(die, key, rim);
    for (let i = 0; i < frames; i++) {
      const t = i / (frames - 1);
      const spin = Math.PI * 2 * smoother(t * 1.3);
      const land = t > .72 ? Math.sin((t - .72) * 22) * (1 - t) * .5 : 0;
      die.rotation.set(spin + land, .53 + spin, -.1, "YXZ");
      renderer.render(scene, camera);
      ctx.drawImage(renderer.domElement, i * size, 0, size, size);
    }
    look.dispose();
    renderer.dispose();
    if (!ctx.getImageData(64, 64, 1, 1).data[3]) throw Error("The die did not render");
    return strip.toDataURL("image/webp", .96).split(",")[1];
  });
  await writeFile(resolve(root, "assets/tension-clock/tracker-d6.webp"), Buffer.from(data, "base64"));
} finally {
  await browser.close();
}
