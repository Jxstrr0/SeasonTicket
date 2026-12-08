// Builds the office visitors' bodies in public/assets/office/people.glb: a MakeHuman man and
// woman in suits (visitors-body.py) hung on the two Quaternius skeletons already in the file.
//
//   node build-visitors.mjs extract <work-dir>   people.glb -> <work-dir>/body_m.json, body_f.json
//   python3 visitors-body.py <work-dir>          the two    -> <work-dir>/visitor_m.json, visitor_f.json
//   node build-visitors.mjs pack <work-dir>      the two    -> people.glb (bodies swapped, all else kept)
//
// As with the match players (build-players.mjs), the skeletons never pass through Blender:
// each body keeps its own bones, node for node, so every clip and hair piece fits as before.
// Only the meshes under body_m and body_f change; the hair, its textures and every bone stay.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const here = dirname(fileURLToPath(import.meta.url));
const PEOPLE = resolve(here, '../../public/assets/office/people.glb');
const CLI = join(here, 'node_modules/.bin/gltf-transform');
/** Each body's root node and the name its skinned mesh goes by (build-players.mjs reads body_m's). */
const BODIES = { m: ['body_m', 'SuperHero_Male'], f: ['body_f', 'Superhero_Female'] };

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

// Column-major 4x4 helpers (glTF's layout), as in build-players.mjs.
const mul = (a, b) => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
function invert(m) {
  const a = m.slice();
  const inv = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const at = (x, r, c) => x[c * 4 + r];
  const set = (x, r, c, v) => { x[c * 4 + r] = v; };
  for (let i = 0; i < 4; i++) {
    let p = i;
    for (let r = i + 1; r < 4; r++) if (Math.abs(at(a, r, i)) > Math.abs(at(a, p, i))) p = r;
    for (let c = 0; c < 4; c++) {
      let t = at(a, i, c); set(a, i, c, at(a, p, c)); set(a, p, c, t);
      t = at(inv, i, c); set(inv, i, c, at(inv, p, c)); set(inv, p, c, t);
    }
    const d = at(a, i, i);
    for (let c = 0; c < 4; c++) { set(a, i, c, at(a, i, c) / d); set(inv, i, c, at(inv, i, c) / d); }
    for (let r = 0; r < 4; r++) {
      if (r === i) continue;
      const f = at(a, r, i);
      for (let c = 0; c < 4; c++) { set(a, r, c, at(a, r, c) - f * at(a, i, c)); set(inv, r, c, at(inv, r, c) - f * at(inv, i, c)); }
    }
  }
  return inv;
}

function find(scene, [root, mesh]) {
  const body = scene.listChildren().find((n) => n.getName() === root);
  if (!body) throw new Error(`people.glb has no ${root}`);
  let node = null;
  body.traverse((n) => { if (n.getName() === mesh && n.getMesh()) node = n; });
  if (!node) throw new Error(`${root} has no ${mesh}`);
  return { body, node, skin: node.getSkin() };
}

/** body_<k>.json: each body in its rest pose, in its root's space, with its bones' rest places. */
async function extract(work) {
  const doc = await io.read(PEOPLE);
  const scene = doc.getRoot().listScenes()[0];
  mkdirSync(work, { recursive: true });
  for (const [k, names] of Object.entries(BODIES)) {
    const { body, node, skin } = find(scene, names);
    const toBody = invert(body.getWorldMatrix());
    const joints = skin.listJoints();
    const ibm = skin.getInverseBindMatrices();
    const mats = joints.map((j, i) => mul(toBody, mul(j.getWorldMatrix(), ibm.getElement(i, []))));
    const prim = node.getMesh().listPrimitives()[0];
    const P = prim.getAttribute('POSITION');
    const J = prim.getAttribute('JOINTS_0');
    const W = prim.getAttribute('WEIGHTS_0');
    const positions = [];
    const weights = [];
    for (let v = 0; v < P.getCount(); v++) {
      const p = P.getElement(v, []);
      const j = J.getElement(v, []);
      const w = W.getElement(v, []);
      const sum = w[0] + w[1] + w[2] + w[3] || 1;
      const o = [0, 0, 0];
      const list = [];
      for (let q = 0; q < 4; q++) {
        const wq = w[q] / sum;
        if (wq <= 0) continue;
        list.push([j[q], wq]);
        const m = mats[j[q]];
        for (let r = 0; r < 3; r++) o[r] += wq * (m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
      }
      positions.push(o);
      weights.push(list);
    }
    const bones = {};
    joints.forEach((j) => {
      const m = mul(toBody, j.getWorldMatrix());
      bones[j.getName()] = [m[12], m[13], m[14]];
    });
    writeFileSync(join(work, `body_${k}.json`), JSON.stringify({ joints: joints.map((j) => j.getName()), bones, positions, weights, index: [] }));
    console.log(`body_${k}.json: ${positions.length} vertices, ${joints.length} bones`);
  }
}

/** people.glb with each body's meshes swapped for visitor_<k>.json; the hair and bones untouched. */
async function pack(work) {
  const doc = await io.read(PEOPLE);
  const root = doc.getRoot();
  const scene = root.listScenes()[0];
  const buffer = root.listBuffers()[0];
  const material = doc.createMaterial('visitor').setRoughnessFactor(0.75).setMetallicFactor(0);
  for (const [k, names] of Object.entries(BODIES)) {
    const { body, skin } = find(scene, names);
    const old = [];
    body.traverse((n) => { if (n.getMesh()) old.push(n); });
    for (const n of old) n.dispose();
    // The new vertices stand at rest in the body root's space, so each bone's bind matrix is
    // its rest place undone.
    const toBody = invert(body.getWorldMatrix());
    const joints = skin.listJoints();
    const ibm = new Float32Array(joints.length * 16);
    joints.forEach((j, i) => ibm.set(invert(mul(toBody, j.getWorldMatrix())), i * 16));
    skin.setInverseBindMatrices(doc.createAccessor(`ibm_${k}`).setType('MAT4').setArray(ibm).setBuffer(buffer));
    const src = JSON.parse(readFileSync(join(work, `visitor_${k}.json`), 'utf8'));
    const n = src.positions.length;
    const pos = new Float32Array(n * 3);
    const nor = new Float32Array(n * 3);
    const col = new Uint8Array(n * 4);
    const jnt = new Uint8Array(n * 4);
    const wgt = new Float32Array(n * 4);
    for (let v = 0; v < n; v++) {
      pos.set(src.positions[v], v * 3);
      nor.set(src.normals[v], v * 3);
      col.set(src.colors[v], v * 4);
      const list = src.weights[v].slice().sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = list.reduce((s, x) => s + x[1], 0) || 1;
      list.forEach(([j, w], q) => {
        jnt[v * 4 + q] = j;
        wgt[v * 4 + q] = w / sum;
      });
    }
    const acc = (type, array, normalized = false) => doc.createAccessor().setType(type).setArray(array).setNormalized(normalized).setBuffer(buffer);
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', acc('VEC3', pos))
      .setAttribute('NORMAL', acc('VEC3', nor))
      .setAttribute('COLOR_0', acc('VEC4', col, true))
      .setAttribute('JOINTS_0', acc('VEC4', jnt))
      .setAttribute('WEIGHTS_0', acc('VEC4', wgt))
      .setIndices(acc('SCALAR', n < 65536 ? Uint16Array.from(src.index) : Uint32Array.from(src.index)))
      .setMaterial(material);
    body.addChild(doc.createNode(names[1]).setMesh(doc.createMesh(names[1]).addPrimitive(prim)).setSkin(skin));
    console.log(`${names[0]}: ${n} vertices, ${src.index.length / 3} triangles`);
  }
  await doc.transform(prune({ keepAttributes: true, keepLeaves: true }));
  const tmp = mkdtempSync(join(tmpdir(), 'visitors-'));
  try {
    const a = join(tmp, 'a.glb');
    const b = join(tmp, 'b.glb');
    await io.write(a, doc);
    execFileSync(CLI, ['meshopt', a, b, '--level', 'medium'], { stdio: ['ignore', 'ignore', 'inherit'] });
    copyFileSync(b, PEOPLE);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`people.glb ${(statSync(PEOPLE).size / 1024).toFixed(0)} KB`);
}

const [step, dir] = process.argv.slice(2);
if (!dir || !['extract', 'pack'].includes(step)) {
  console.error('usage: node build-visitors.mjs extract|pack <work-dir>');
  process.exit(1);
}
if (step === 'extract') await extract(resolve(dir));
else await pack(resolve(dir));
