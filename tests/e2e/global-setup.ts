import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";

/** Génère les vidéos de test si elles sont absentes (FFmpeg requis). */
export default function globalSetup(): void {
  if (!existsSync("tests/fixtures/alpha.webm")) {
    execFileSync("node", ["scripts/make-fixtures.mjs"], { stdio: "inherit" });
  }
}
