// Generates particle.schema.json from the TypeScript types (ParticleDoc) and writes
// it next to the types. Committed to the repo and shipped in the package; CI
// regenerates and diffs to catch schema drift.
import { createGenerator } from "ts-json-schema-generator";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const typesPath = resolve(__dirname, "../src/format/types.ts");
const outPath = resolve(__dirname, "../src/format/particle.schema.json");

const schema = createGenerator({
  path: typesPath,
  tsconfig: resolve(__dirname, "../tsconfig.build.json"),
  type: "ParticleDoc",
  expose: "export",
  topRef: true,
  additionalProperties: true, // unknown fields are preserved (plan §2.10)
}).createSchema("ParticleDoc");

// Absent-default tolerance (FORMAT_SPEC "Code layers"): `kind` on an emitter layer and
// `offset`/`width`/`height`/`scale` on a code layer may be absent on disk; parse fills them.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const defs = (schema as any).definitions;
const drop = (name: string, keys: string[]): void => {
  defs[name].required = defs[name].required.filter((k: string) => !keys.includes(k));
};
drop("EmitterLayer", ["kind"]);
drop("CodeLayer", ["offset", "width", "height", "scale"]);

// 2-space indent + trailing newline to match repo canonical formatting.
writeFileSync(outPath, JSON.stringify(schema, null, 2) + "\n");
console.log(`wrote ${outPath}`);
