import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ignored = new Set(['node_modules', 'dist', 'tmp', '.git', '.angular', '.playwright-mcp']);

const SUPPORTED_SCHEMA_KEYWORDS = new Set([
  'anyOf',
  'type',
  'enum',
  'minItems',
  'maxItems',
  'items',
  'prefixItems',
  'required',
  'properties',
  'additionalProperties',
]);

const METADATA_SCHEMA_KEYWORDS = new Set([
  '$schema',
  '$id',
  '$comment',
  'title',
  'description',
  'default',
  'examples',
  'readOnly',
  'writeOnly',
  'deprecated',
]);

const SUPPORTED_SCHEMA_TYPES = new Set([
  'string',
  'number',
  'integer',
  'boolean',
  'array',
  'object',
]);

class UnsupportedSchemaKeywordError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UnsupportedSchemaKeywordError';
  }
}

function normalizeNewlines(text) {
  return text.replace(/\r\n?/g, '\n');
}

function parseOpeningFence(line) {
  const match = /^[ ]{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if (!match) return null;
  const fence = match[1];
  const info = match[2];
  if (fence[0] === '`' && info.includes('`')) return null;
  return { char: fence[0], len: fence.length, info: info.trim() };
}

function isClosingFence(line, fence) {
  const match = /^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
  return Boolean(match && match[1][0] === fence.char && match[1].length >= fence.len);
}

function stripFencedCodeBlocks(text) {
  const lines = normalizeNewlines(text).split('\n');
  const out = [];
  let fence = null;
  for (const line of lines) {
    if (fence) {
      if (isClosingFence(line, fence)) fence = null;
      continue;
    }
    const opened = parseOpeningFence(line);
    if (opened) {
      fence = opened;
      continue;
    }
    out.push(line);
  }
  return out.join('\n');
}

function extractJsonCodeBlocks(text) {
  const lines = normalizeNewlines(text).split('\n');
  const blocks = [];
  let fence = null;
  let isJson = false;
  let current = [];
  for (const line of lines) {
    if (fence) {
      if (isClosingFence(line, fence)) {
        if (isJson) blocks.push(current.join('\n'));
        fence = null;
        isJson = false;
        current = [];
      } else if (isJson) {
        current.push(line);
      }
      continue;
    }
    const opened = parseOpeningFence(line);
    if (opened) {
      fence = opened;
      const lang = opened.info.split(/\s+/)[0]?.toLowerCase() ?? '';
      isJson = lang === 'json';
      current = [];
    }
  }
  if (fence && isJson) {
    blocks.push(current.join('\n'));
  }
  return blocks;
}

function stripInlineCode(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === '`') {
      let end = i;
      while (end < text.length && text[end] === '`') end += 1;
      const ticks = text.slice(i, end);
      let search = end;
      let closeIdx = -1;
      while (search < text.length) {
        const found = text.indexOf(ticks, search);
        if (found === -1) break;
        const beforeOk = found === 0 || text[found - 1] !== '`';
        const afterPos = found + ticks.length;
        const afterOk = afterPos >= text.length || text[afterPos] !== '`';
        if (beforeOk && afterOk) {
          closeIdx = afterPos;
          break;
        }
        search = found + 1;
      }
      if (closeIdx !== -1) {
        i = closeIdx;
        continue;
      }
      out += ticks;
      i = end;
      continue;
    }
    out += text[i];
    i += 1;
  }
  return out;
}

function extractHeadingSection(text, headingText) {
  const lines = normalizeNewlines(text).split('\n');
  let fence = null;
  let sectionLevel = null;
  const sectionLines = [];
  for (const line of lines) {
    if (fence) {
      if (sectionLevel !== null) sectionLines.push(line);
      if (isClosingFence(line, fence)) fence = null;
      continue;
    }
    const opened = parseOpeningFence(line);
    if (opened) {
      fence = opened;
      if (sectionLevel !== null) sectionLines.push(line);
      continue;
    }
    const headingMatch = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const title = headingMatch[2].replace(/^`|`$/g, '');
      if (sectionLevel === null) {
        if (title === headingText) {
          sectionLevel = level;
        }
        continue;
      }
      if (level <= sectionLevel) {
        break;
      }
    }
    if (sectionLevel !== null) {
      sectionLines.push(line);
    }
  }
  return sectionLines.join('\n');
}

export function slug(heading) {
  return heading
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .trim()
    .toLowerCase()
    .replace(/`/g, '')
    .replace(/[^\w\- ]/g, '')
    .replace(/ /g, '-');
}

export function anchors(text) {
  const cleaned = stripFencedCodeBlocks(text);
  const counts = new Map();
  const result = new Set();
  for (const match of cleaned.matchAll(/^#{1,6}\s+(.+)$/gm)) {
    const base = slug(match[1]);
    let count = counts.get(base) ?? 0;
    let candidate = count === 0 ? base : `${base}-${count}`;
    while (result.has(candidate)) {
      count += 1;
      candidate = `${base}-${count}`;
    }
    counts.set(base, count + 1);
    result.add(candidate);
  }
  return result;
}

export function validate(schema, value, where) {
  if (!schema || typeof schema !== 'object') return;
  for (const key of Object.keys(schema)) {
    if (!SUPPORTED_SCHEMA_KEYWORDS.has(key) && !METADATA_SCHEMA_KEYWORDS.has(key)) {
      throw new UnsupportedSchemaKeywordError(`${where}: unsupported schema keyword "${key}"`);
    }
  }
  if (schema.type !== undefined && !SUPPORTED_SCHEMA_TYPES.has(schema.type)) {
    throw new UnsupportedSchemaKeywordError(
      `${where}: unsupported schema type ${JSON.stringify(schema.type)}`,
    );
  }
  if (schema.anyOf) {
    const matches = schema.anyOf.some((option) => {
      try {
        validate(option, value, where);
        return true;
      } catch (error) {
        if (error instanceof UnsupportedSchemaKeywordError) throw error;
        return false;
      }
    });
    if (!matches) throw new Error(`${where}: does not match anyOf`);
  }
  if (schema.type === 'string' && typeof value !== 'string') throw new Error(`${where}: expected string`);
  if (schema.type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) throw new Error(`${where}: expected number`);
  if (schema.type === 'integer' && !Number.isInteger(value)) throw new Error(`${where}: expected integer`);
  if (schema.type === 'boolean' && typeof value !== 'boolean') throw new Error(`${where}: expected boolean`);
  if (schema.type === 'array' && !Array.isArray(value)) throw new Error(`${where}: expected array`);
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) throw new Error(`${where}: too short`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) throw new Error(`${where}: too long`);
    if (schema.items === false && value.length > (schema.prefixItems?.length ?? 0)) throw new Error(`${where}: extra items`);
    for (let i = 0; i < value.length; i += 1) {
      const itemSchema = schema.prefixItems?.[i] ?? (schema.items === false ? undefined : schema.items);
      if (itemSchema) validate(itemSchema, value[i], `${where}[${i}]`);
    }
  }
  if (schema.type === 'object' && (typeof value !== 'object' || value === null || Array.isArray(value))) {
    throw new Error(`${where}: expected object`);
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    for (const key of schema.required ?? []) {
      if (!(key in value)) throw new Error(`${where}: missing ${key}`);
    }
    const properties = schema.properties ?? {};
    for (const [key, item] of Object.entries(value)) {
      if (!(key in properties)) {
        if (schema.additionalProperties === false) throw new Error(`${where}: unknown field ${key}`);
        if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
          validate(schema.additionalProperties, item, `${where}.${key}`);
        }
      } else {
        validate(properties[key], item, `${where}.${key}`);
      }
    }
  }
  if (schema.enum && !schema.enum.includes(value)) throw new Error(`${where}: invalid enum ${String(value)}`);
}

export function checkDocs(rootDir = defaultRoot) {
  const markdownFiles = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ignored.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.md')) markdownFiles.push(path.relative(rootDir, full));
    }
  }
  walk(rootDir);

  const anchorCache = new Map();
  function anchorsForFile(file) {
    if (!anchorCache.has(file)) {
      const text = fs.readFileSync(path.join(rootDir, file), 'utf8');
      anchorCache.set(file, anchors(text));
    }
    return anchorCache.get(file);
  }

  const failures = [];
  for (const file of markdownFiles) {
    const text = fs.readFileSync(path.join(rootDir, file), 'utf8');
    const own = anchorsForFile(file);
    const linkScanText = stripInlineCode(stripFencedCodeBlocks(text));
    for (const match of linkScanText.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      const target = match[1];
      if (/^(https?:|mailto:)/.test(target)) continue;
      const [targetPath, fragment] = target.split('#');
      let resolved = file;
      if (targetPath) {
        resolved = path.normalize(path.join(path.dirname(file), targetPath));
        if (!fs.existsSync(path.join(rootDir, resolved))) {
          failures.push(`${file}: missing link target ${target}`);
          continue;
        }
      }
      if (fragment && (resolved.endsWith('.md') || resolved === file)) {
        const set = resolved === file ? own : anchorsForFile(resolved);
        if (!set.has(fragment.toLowerCase())) failures.push(`${file}: missing anchor #${fragment} in ${resolved}`);
      }
    }
    for (const jsonBlock of extractJsonCodeBlocks(text)) {
      try {
        JSON.parse(jsonBlock);
      } catch (error) {
        failures.push(`${file}: invalid JSON code block: ${error.message}`);
      }
    }
  }

  const manifestPath = 'src/assets/automation-capabilities.json';
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, manifestPath), 'utf8'));
  const apiPath = 'docs/automation-api.md';
  const apiText = fs.readFileSync(path.join(rootDir, apiPath), 'utf8');
  const actionPaths = Object.keys(manifest.actions);
  const apiStripped = stripFencedCodeBlocks(apiText);
  const entryNames = [...apiStripped.matchAll(/^#{3,4} `([^`]+)`$/gm)].map((match) => match[1]);
  const eventNames = ['x86:ready', 'x86:command', 'x86:error'];
  for (const action of actionPaths) {
    if (!entryNames.includes(action)) failures.push(`${apiPath}: missing entry for action ${action}`);
  }
  for (const event of eventNames) {
    if (!entryNames.includes(event)) failures.push(`${apiPath}: missing entry for event ${event}`);
  }
  for (const entry of entryNames) {
    if (!actionPaths.includes(entry) && !eventNames.includes(entry)) failures.push(`${apiPath}: entry ${entry} is not an action path or event`);
  }
  const applyLayoutSection = extractHeadingSection(apiText, 'applyLayout');
  for (const jsonBlock of extractJsonCodeBlocks(applyLayoutSection)) {
    try {
      validate(manifest.layoutDefinitionSchema, JSON.parse(jsonBlock), `${apiPath} json block`);
    } catch (error) {
      failures.push(error.message);
    }
  }

  return { failures, markdownFiles, actionPaths, entryNames };
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const { failures, markdownFiles, actionPaths, entryNames } = checkDocs(defaultRoot);
  if (failures.length > 0) {
    console.error(failures.join('\n'));
    process.exit(1);
  }
  console.log(`Docs check passed: ${markdownFiles.length} markdown files, ${actionPaths.length} actions, ${entryNames.length} entries.`);
}
