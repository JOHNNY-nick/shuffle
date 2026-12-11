// NF-02 : le JavaScript livré doit peser moins de 80 Ko gzip.
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const BUDGET = 80 * 1024;
const dir = "dist/assets";
let total = 0;
for (const f of readdirSync(dir).filter((n) => n.endsWith(".js"))) {
  const size = gzipSync(readFileSync(`${dir}/${f}`), { level: 9 }).length;
  total += size;
  console.log(`${f.padEnd(40)} ${(size / 1024).toFixed(1)} Ko gzip`);
}
console.log(`Total JS : ${(total / 1024).toFixed(1)} Ko gzip (budget ${String(BUDGET / 1024)} Ko)`);
if (total > BUDGET) {
  console.error("✗ Budget dépassé (NF-02)");
  process.exit(1);
}
console.log("✓ Budget respecté");
