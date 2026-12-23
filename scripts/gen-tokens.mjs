// Writes src/styles/tokens.css from the Dart-exported fixture. Run `npm run tokens`
// after re-exporting; tokens.test.ts fails if the file drifts from the fixture.
import { readFileSync, writeFileSync } from "node:fs";
import { buildCss, fixturePath, outPath } from "./tokens.mjs";

writeFileSync(outPath, buildCss(JSON.parse(readFileSync(fixturePath, "utf8"))));
console.log(`wrote ${outPath}`);
