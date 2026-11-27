// The published install command serves `public/install.sh`. It is a symlink to
// the one installer the repository actually uses, so this check exists to make
// sure nobody replaces it with a copy that can then drift.
import {readFile, realpath, lstat} from 'node:fs/promises';
import {deepStrictEqual, equal} from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {dirname, join, relative} from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const asset = join(here, '..', 'public', 'install.sh');
const expected = join(here, '..', '..', 'node', 'install.sh');

const stats = await lstat(asset);
if (!stats.isSymbolicLink()) {
  throw new Error('relay/public/install.sh must be a symlink to node/install.sh');
}

const [assetTarget, installer] = await Promise.all([realpath(asset), realpath(expected)]);
if (assetTarget !== installer) {
  throw new Error(
    `relay/public/install.sh resolves to ${relative(process.cwd(), assetTarget)}, expected node/install.sh`,
  );
}

const script = await readFile(asset, 'utf8');
if (!script.startsWith('#!/bin/sh')) {
  throw new Error('the served installer does not start with a shebang');
}

// The catalog is what every node reads to find models; a malformed one takes
// `cantor pull` down for everybody at once.
const catalogDir = join(here, '..', 'public', 'catalog');
const catalog = JSON.parse(await readFile(join(catalogDir, 'v2.json'), 'utf8'));
const legacy = JSON.parse(await readFile(join(catalogDir, 'v1.json'), 'utf8'));
equal(legacy.schema, catalog.schema);
deepStrictEqual(legacy.models.filter(m => m.name !== 'yue2'), catalog.models.filter(m => m.name !== 'yue2'));
for (const variant of legacy.models.find(m => m.name === 'yue2').variants) {
  deepStrictEqual(variant.components.map(c => c.role), ['lm', 'vae']);
  deepStrictEqual(variant.capabilities, []);
  deepStrictEqual(variant.acts, []);
}
if (catalog.schema !== 1) {
  throw new Error(`catalog schema must be 1, found ${catalog.schema}`);
}
if (!Array.isArray(catalog.models)) {
  throw new Error('catalog.models must be an array');
}
for (const model of catalog.models) {
  for (const variant of model.variants ?? []) {
    for (const component of variant.components ?? []) {
      if (!/^sha256:[0-9a-f]{64}$/.test(component.blob ?? '')) {
        throw new Error(
          `${model.name}:${variant.tag} component ${component.role} has a malformed blob digest`,
        );
      }
    }
  }
}

// A repeated object URL must always describe the same bytes. Models may select
// a different file for the same role at another quality tier (for example an
// F16 versus F32 VAE), while genuinely shared objects still deduplicate by
// their identical URL, digest, and byte count.
const sharedObject = new Map();
for (const model of catalog.models) {
  for (const variant of model.variants ?? []) {
    for (const component of variant.components ?? []) {
      const key = component.url;
      const identity = `${component.blob}/${component.bytes}`;
      const seen = sharedObject.get(key);
      if (seen && seen !== identity) {
        throw new Error(
          `${key} has conflicting identities across variants - shared-blob dedup is broken`,
        );
      }
      sharedObject.set(key, identity);
    }
  }
}

// The backends manifest. Same reasoning as the catalog: a node that cannot
// parse this cannot load an engine at all. Absent is allowed - it ships after
// the catalog - but present and malformed is not.
const backendsPath = join(here, '..', 'public', 'backends', 'v1.json');
let backends = null;
try {
  backends = JSON.parse(await readFile(backendsPath, 'utf8'));
} catch (err) {
  if (err.code !== 'ENOENT') throw err;
}
if (backends) {
  if (backends.schema !== 1) {
    throw new Error(`backends schema must be 1, found ${backends.schema}`);
  }
  if (!Array.isArray(backends.engines)) {
    throw new Error('backends.engines must be an array');
  }
  for (const engine of backends.engines) {
    if (!Number.isInteger(engine.abi)) {
      throw new Error(`engine ${engine.name} has a non-integer abi`);
    }
    for (const b of engine.backends ?? []) {
      const where = `${engine.name}/${b.backend}-${b.arch}`;
      if (!/^[0-9a-f]{64}$/.test(b.sha256 ?? '')) {
        throw new Error(`${where} has a malformed sha256`);
      }
      if (!Number.isInteger(b.bytes) || b.bytes <= 0) {
        throw new Error(`${where} has a missing or non-positive byte count`);
      }
      if (!/^https:\/\//.test(b.url ?? '')) {
        throw new Error(`${where} url must be https`);
      }
    }
  }
}

console.log('assets ok: public/install.sh -> node/install.sh');
console.log(`catalog ok: schema ${catalog.schema}, ${catalog.models.length} model(s)`);
for (const model of catalog.models) {
  for (const variant of model.variants ?? []) {
    console.log(`  ${model.name}:${variant.tag} (${(variant.components ?? []).length} components)`);
  }
}
if (backends) {
  const n = backends.engines.reduce((a, e) => a + (e.backends ?? []).length, 0);
  console.log(`backends ok: schema ${backends.schema}, ${n} artifact(s)`);
} else {
  console.log('backends: absent (not yet published)');
}
