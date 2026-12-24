// Standalone, loopback-only preview. Run with node apps/website/prototypes/route-header/serve.mjs.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";

const files = new Map([
  ["/", "./index.html"],
  ["/demo-trip.json", "./demo-trip.json"],
  ["/prototype.js", "./prototype.js"],
  ["/prototype.css", "./prototype.css"],
  ["/design-system.css", "../../src/styles/travel-club-design-system.css"],
]);
const assets = {
  brand: ["TC_Logo_Editorial_Signature_Cream.svg", "travel-club-navy.svg"],
  photos: ["thailand-islands.jpg", "bangkok-night.jpg", "task-bangkok-wat-arun.jpg", "test1-thailand-train-32259208.jpg"],
  fonts: ["lato-regular-latin.woff2", "lato-bold-latin.woff2", "lato-cyrillic-medium.ttf", "lato-cyrillic-semibold.ttf", "lato-cyrillic-regular.ttf", "lato-cyrillic-bold.ttf"],
};
for (const [folder, names] of Object.entries(assets)) {
  for (const name of names) {
    const path = `/website/assets/${folder}/${name}`;
    files.set(path, `../../public${path}`);
  }
}
const contentTypes = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".ttf": "font/ttf",
};
createServer(async (request, response) => {
  const file = files.get(request.url.split("?")[0]);
  if (!file) return response.writeHead(404).end();
  try {
    const body = await readFile(new URL(file, import.meta.url));
    response.writeHead(200, {
      "Content-Type": contentTypes[extname(file)],
      "X-Robots-Tag": "noindex, nofollow",
      "Cache-Control": "no-store",
    }).end(body);
  } catch {
    response.writeHead(404).end();
  }
}).listen(3219, "127.0.0.1", () => console.log("Route header prototype: http://127.0.0.1:3219/"));
