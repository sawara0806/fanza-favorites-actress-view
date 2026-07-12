import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const extensionDir = path.join(root, "extension");
const manifest = JSON.parse(fs.readFileSync(path.join(extensionDir, "manifest.json"), "utf8"));
const distDir = path.join(root, "dist");
const stageDir = path.join(distDir, `.stage-${manifest.version}`);
const zipName = `fanza-favorites-actress-view-v${manifest.version}.zip`;
const zipPath = path.join(distDir, zipName);

const extensionFiles = [
  "manifest.json",
  "content.js",
  "content.css",
  "icons/icon16.png",
  "icons/icon32.png",
  "icons/icon48.png",
  "icons/icon128.png"
];

fs.mkdirSync(distDir, { recursive: true });
fs.rmSync(stageDir, { recursive: true, force: true });
fs.rmSync(zipPath, { force: true });
fs.mkdirSync(stageDir, { recursive: true });

for (const relativePath of extensionFiles) {
  const source = path.join(extensionDir, relativePath);
  const destination = path.join(stageDir, relativePath);
  if (!fs.existsSync(source)) throw new Error(`Missing extension file: ${relativePath}`);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
}

const result = spawnSync("zip", ["-q", "-r", zipPath, "."], {
  cwd: stageDir,
  encoding: "utf8"
});
fs.rmSync(stageDir, { recursive: true, force: true });

if (result.status !== 0) {
  throw new Error(result.stderr || "Failed to create extension ZIP.");
}

console.log(path.relative(root, zipPath));
