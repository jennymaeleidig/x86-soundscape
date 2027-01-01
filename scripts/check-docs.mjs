import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ignored = new Set([
  "node_modules",
  "dist",
  "tmp",
  ".git",
  ".angular",
  ".playwright-mcp",
]);
const markdownFiles = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignored.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith(".md"))
      markdownFiles.push(path.relative(root, full));
  }
}
walk(root);

function slug(heading) {
  return heading
    .toLowerCase()
    .replace(/`/g, "")
    .replace(/[^\w\- ]/g, "")
    .replace(/ /g, "-");
}

function anchors(file) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  const result = new Set();
  for (const match of text.matchAll(/^#{1,6}\s+(.+)$/gm))
    result.add(slug(match[1]));
  return result;
}

function validate(schema, value, where) {
  if (!schema || typeof schema !== "object") return;
  if (schema.anyOf) {
    const matches = schema.anyOf.some((option) => {
      try {
        validate(option, value, where);
        return true;
      } catch {
        return false;
      }
    });
    if (!matches) throw new Error(`${where}: does not match anyOf`);
    return;
  }
  if (schema.type === "string" && typeof value !== "string")
    throw new Error(`${where}: expected string`);
  if (
    schema.type === "number" &&
    (typeof value !== "number" || !Number.isFinite(value))
  )
    throw new Error(`${where}: expected number`);
  if (schema.type === "integer" && !Number.isInteger(value))
    throw new Error(`${where}: expected integer`);
  if (schema.type === "boolean" && typeof value !== "boolean")
    throw new Error(`${where}: expected boolean`);
  if (schema.type === "array") {
    if (!Array.isArray(value)) throw new Error(`${where}: expected array`);
    if (schema.minItems !== undefined && value.length < schema.minItems)
      throw new Error(`${where}: too short`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems)
      throw new Error(`${where}: too long`);
    if (
      schema.items === false &&
      value.length > (schema.prefixItems?.length ?? 0)
    )
      throw new Error(`${where}: extra items`);
    for (let i = 0; i < value.length; i += 1) {
      const itemSchema =
        schema.prefixItems?.[i] ??
        (schema.items === false ? undefined : schema.items);
      if (itemSchema) validate(itemSchema, value[i], `${where}[${i}]`);
    }
  }
  if (schema.type === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value))
      throw new Error(`${where}: expected object`);
    for (const key of schema.required ?? []) {
      if (!(key in value)) throw new Error(`${where}: missing ${key}`);
    }
    const properties = schema.properties ?? {};
    for (const [key, item] of Object.entries(value)) {
      if (!(key in properties)) {
        if (schema.additionalProperties === false)
          throw new Error(`${where}: unknown field ${key}`);
      } else validate(properties[key], item, `${where}.${key}`);
    }
  }
  if (schema.enum && !schema.enum.includes(value))
    throw new Error(`${where}: invalid enum ${String(value)}`);
}

const failures = [];
for (const file of markdownFiles) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  const own = anchors(file);
  for (const match of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    const target = match[1];
    if (/^(https?:|mailto:)/.test(target)) continue;
    const [targetPath, fragment] = target.split("#");
    let resolved = file;
    if (targetPath) {
      resolved = path.normalize(path.join(path.dirname(file), targetPath));
      if (!fs.existsSync(path.join(root, resolved))) {
        failures.push(`${file}: missing link target ${target}`);
        continue;
      }
    }
    if (fragment && (resolved.endsWith(".md") || resolved === file)) {
      const set = resolved === file ? own : anchors(resolved);
      if (!set.has(fragment.toLowerCase()))
        failures.push(`${file}: missing anchor #${fragment} in ${resolved}`);
    }
  }
  for (const match of text.matchAll(/```json\n([\s\S]*?)```/g)) {
    try {
      JSON.parse(match[1]);
    } catch (error) {
      failures.push(`${file}: invalid JSON code block: ${error.message}`);
    }
  }
}

const manifestPath = "src/assets/automation-capabilities.json";
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, manifestPath), "utf8"),
);
const apiPath = "docs/automation-api.md";
const apiText = fs.readFileSync(path.join(root, apiPath), "utf8");
const actionPaths = Object.keys(manifest.actions);
const entryNames = [...apiText.matchAll(/^#{3,4} `([^`]+)`$/gm)].map(
  (match) => match[1],
);
const eventNames = ["x86:ready", "x86:command", "x86:error"];
for (const action of actionPaths) {
  if (!entryNames.includes(action))
    failures.push(`${apiPath}: missing entry for action ${action}`);
}
for (const event of eventNames) {
  if (!entryNames.includes(event))
    failures.push(`${apiPath}: missing entry for event ${event}`);
}
for (const entry of entryNames) {
  if (!actionPaths.includes(entry) && !eventNames.includes(entry))
    failures.push(`${apiPath}: entry ${entry} is not an action path or event`);
}
for (const match of apiText.matchAll(/```json\n([\s\S]*?)```/g)) {
  try {
    validate(
      manifest.layoutDefinitionSchema,
      JSON.parse(match[1]),
      `${apiPath} json block`,
    );
  } catch (error) {
    failures.push(error.message);
  }
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(
  `Docs check passed: ${markdownFiles.length} markdown files, ${actionPaths.length} actions, ${entryNames.length} entries.`,
);
