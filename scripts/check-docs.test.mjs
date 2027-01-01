import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { anchors, checkDocs, slug, validate } from './check-docs.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function createFixtureRepo({ manifest, apiDoc, extraDocs = {} }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-docs-test-'));
  fs.mkdirSync(path.join(dir, 'src/assets'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });

  const defaultManifest = {
    actions: {
      applyLayout: {},
      getState: {},
    },
    layoutDefinitionSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        windows: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['id'],
            properties: {
              id: { type: 'string', enum: ['about', 'weather'] },
            },
          },
        },
      },
    },
  };

  const defaultApiDoc = [
    '# Automation API',
    '',
    '### `x86:ready`',
    '### `x86:command`',
    '### `x86:error`',
    '',
    '#### `applyLayout`',
    '',
    '```json',
    '{ "windows": [{ "id": "about" }] }',
    '```',
    '',
    '#### `getState`',
    '',
    'Returns the current state.',
    '',
  ].join('\n');

  fs.writeFileSync(
    path.join(dir, 'src/assets/automation-capabilities.json'),
    JSON.stringify(manifest ?? defaultManifest, null, 2),
  );
  fs.writeFileSync(path.join(dir, 'docs/automation-api.md'), apiDoc ?? defaultApiDoc);

  for (const [relPath, content] of Object.entries(extraDocs)) {
    const fullPath = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content);
  }

  return dir;
}

test('slug strips Markdown link syntax and normalizes headings', () => {
  assert.equal(slug('See [Details](details.md) now'), 'see-details-now');
  assert.equal(slug('Workspace state (team `JEN`)'), 'workspace-state-team-jen');
  assert.equal(slug('  `applyLayout`  '), 'applylayout');
});

test('anchors tracks duplicate heading suffixes and ignores fenced code comments', () => {
  const md = [
    '# Notes',
    '',
    '```bash',
    '# Fake Heading',
    '```',
    '',
    '~~~sh   ',
    '## Another Fake',
    '~~~   ',
    '',
    '## Notes',
    '### Notes',
    '',
  ].join('\n');

  const result = anchors(md);
  assert.equal(result.has('notes'), true);
  assert.equal(result.has('notes-1'), true);
  assert.equal(result.has('notes-2'), true);
  assert.equal(result.has('fake-heading'), false);
  assert.equal(result.has('another-fake'), false);
});

test('validate enforces sibling keywords alongside anyOf', () => {
  const schema = {
    anyOf: [
      { type: 'object', properties: { a: { type: 'string' } } },
      { type: 'object', properties: { b: { type: 'number' } } },
    ],
    required: ['id'],
  };

  assert.doesNotThrow(() => validate(schema, { id: 'ok', a: 'x' }, 'root'));
  assert.throws(
    () => validate(schema, { a: 'x' }, 'root'),
    /root: missing id/,
  );
});

test('validate allows harmless metadata keywords and rejects unsupported schema keywords', () => {
  const validSchema = {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'Example',
    description: 'Harmless metadata fields',
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Display name' },
    },
    required: ['name'],
  };
  assert.doesNotThrow(() => validate(validSchema, { name: 'test' }, 'meta'));

  assert.throws(
    () => validate({ type: 'string', pattern: '^[a-z]+$' }, 'abc', 'pat'),
    /unsupported schema keyword "pattern"/,
  );

  assert.throws(
    () =>
      validate(
        {
          anyOf: [
            { type: 'string', minLength: 2 },
            { type: 'number' },
          ],
        },
        42,
        'nested',
      ),
    /unsupported schema keyword "minLength"/,
  );
});

test('checkDocs catches CRLF invalid JSON code blocks (false negative 1)', (t) => {
  const dir = createFixtureRepo({
    extraDocs: {
      'docs/crlf.md': '# CRLF\r\n\r\n```json   \r\n{ invalid json }\r\n```   \r\n',
    },
  });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const { failures } = checkDocs(dir);
  assert.ok(
    failures.some((msg) => msg.includes('docs/crlf.md') && msg.includes('invalid JSON code block')),
    `Expected CRLF invalid JSON failure, got: ${failures.join('; ')}`,
  );
});

test('checkDocs catches tilde-fenced invalid JSON code blocks', (t) => {
  const dir = createFixtureRepo({
    extraDocs: {
      'docs/tilde.md': '# Tilde\n\n~~~json  \n{ "bad": }\n~~~  \n',
    },
  });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const { failures } = checkDocs(dir);
  assert.ok(
    failures.some((msg) => msg.includes('docs/tilde.md') && msg.includes('invalid JSON code block')),
    `Expected tilde invalid JSON failure, got: ${failures.join('; ')}`,
  );
});

test('checkDocs rejects broken anchor masked by bash # comment in code block (false negative 2)', (t) => {
  const dir = createFixtureRepo({
    extraDocs: {
      'docs/script.md': [
        '# Guide',
        '',
        'See [fake](#fake-heading).',
        '',
        '```bash',
        '# Fake Heading',
        'echo hi',
        '```',
        '',
      ].join('\n'),
    },
  });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const { failures } = checkDocs(dir);
  assert.ok(
    failures.some((msg) => msg.includes('missing anchor #fake-heading')),
    `Expected missing anchor failure, got: ${failures.join('; ')}`,
  );
});

test('checkDocs enforces anyOf sibling required keyword during layout validation (false negative 3)', (t) => {
  const dir = createFixtureRepo({
    manifest: {
      actions: { applyLayout: {}, getState: {} },
      layoutDefinitionSchema: {
        anyOf: [
          { type: 'object', properties: { mode: { type: 'string' } } },
          { type: 'object', properties: { count: { type: 'number' } } },
        ],
        required: ['version'],
      },
    },
    apiDoc: [
      '# Automation API',
      '### `x86:ready`',
      '### `x86:command`',
      '### `x86:error`',
      '#### `applyLayout`',
      '```json',
      '{ "mode": "split" }',
      '```',
      '#### `getState`',
    ].join('\n'),
  });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const { failures } = checkDocs(dir);
  assert.ok(
    failures.some((msg) => msg.includes('missing version')),
    `Expected missing version failure, got: ${failures.join('; ')}`,
  );
});

test('checkDocs ignores link-like syntax inside inline and fenced code (false positive 1)', (t) => {
  const dir = createFixtureRepo({
    extraDocs: {
      'docs/code-links.md': [
        '# Code Examples',
        '',
        'Call `handlers[name](arg)` or ``nested `handlers[k](v)` call`` safely.',
        '',
        '```ts',
        'const result = handlers[name](arg);',
        '```',
        '',
        'Also check [`Code Examples`](#code-examples) still works.',
        '',
      ].join('\n'),
    },
  });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const { failures } = checkDocs(dir);
  assert.deepEqual(failures, []);
});

test('checkDocs accepts links to duplicate heading suffixes like #notes-1 (false positive 2)', (t) => {
  const dir = createFixtureRepo({
    extraDocs: {
      'docs/dup.md': [
        '# Overview',
        '',
        'Jump to [first](#notes), [second](#notes-1), and [third](#notes-2).',
        '',
        '## Notes',
        'First notes.',
        '',
        '## Notes',
        'Second notes.',
        '',
        '## Notes',
        'Third notes.',
        '',
      ].join('\n'),
    },
  });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const { failures } = checkDocs(dir);
  assert.deepEqual(failures, []);
});

test('checkDocs scopes layoutDefinitionSchema validation to the applyLayout section (false positive 3)', (t) => {
  const dir = createFixtureRepo({
    apiDoc: [
      '# Automation API',
      '### `x86:ready`',
      '### `x86:command`',
      '### `x86:error`',
      '',
      '#### `applyLayout`',
      '',
      '```json',
      '{ "windows": [{ "id": "about" }] }',
      '```',
      '',
      '#### `getState`',
      '',
      '```json',
      '{ "ready": true, "nonLayoutField": 123 }',
      '```',
      '',
    ].join('\n'),
  });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const { failures } = checkDocs(dir);
  assert.deepEqual(failures, []);
});

test('checkDocs still rejects invalid layout JSON inside the applyLayout section', (t) => {
  const dir = createFixtureRepo({
    apiDoc: [
      '# Automation API',
      '### `x86:ready`',
      '### `x86:command`',
      '### `x86:error`',
      '',
      '#### `applyLayout`',
      '',
      '```json',
      '{ "unknownField": true }',
      '```',
      '',
      '#### `getState`',
    ].join('\n'),
  });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const { failures } = checkDocs(dir);
  assert.ok(
    failures.some((msg) => msg.includes('unknown field unknownField')),
    `Expected unknown field failure, got: ${failures.join('; ')}`,
  );
});

test('checkDocs passes on the repository baseline docs', () => {
  const result = checkDocs(repoRoot);
  assert.deepEqual(result.failures, []);
  assert.ok(result.markdownFiles.length > 0);
  assert.ok(result.actionPaths.length > 0);
  assert.ok(result.entryNames.length > 0);
});
