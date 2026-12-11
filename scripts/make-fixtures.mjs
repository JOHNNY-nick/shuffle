// Génère les vidéos de test (2 s, 320×180) avec FFmpeg — aucun binaire lourd dans le dépôt.
// WebM VP8/VP9 : lisible par Chromium (Playwright, sans codecs propriétaires), Firefox et WebKit.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";

const dir = "tests/fixtures";
mkdirSync(dir, { recursive: true });

const clips = [
  ["alpha.webm", "testsrc=d=2:s=320x180:r=25", "libvpx"],
  ["bravo.webm", "testsrc2=d=2:s=320x180:r=25", "libvpx-vp9"],
  ["charlie.webm", "smptebars=d=2:s=320x180:r=25", "libvpx"],
  ["delta.webm", "mandelbrot=s=320x180:r=25,trim=duration=2", "libvpx"],
];

for (const [name, source, codec] of clips) {
  const out = `${dir}/${name}`;
  if (existsSync(out)) continue;
  execFileSync(
    "ffmpeg",
    [
      "-loglevel",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      source,
      "-c:v",
      codec,
      "-b:v",
      "200k",
      "-an",
      out,
    ],
    { stdio: "inherit" },
  );
  console.log(`✓ ${out}`);
}

// Fichier corrompu : extension vidéo, contenu invalide (test de F-41 / menace T10).
writeFileSync(`${dir}/corrompu.webm`, Buffer.from("ceci n'est pas une vidéo".repeat(64)));
console.log(`✓ ${dir}/corrompu.webm`);
