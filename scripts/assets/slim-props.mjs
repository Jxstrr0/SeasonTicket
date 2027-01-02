// Makes public/assets/office/props.glb lighter without the source art, in place:
//
//   node slim-props.mjs [in.glb] [out.glb]
//
// 1. Throws away the pieces the office never shows (the plant's ground, the flat football).
// 2. Thins the meshes the camera only sees from across the room (ERROR: how far a surface may move).
// 3. Drops the largest picture of each texture (half the size each way) except the ones you sit right
//    behind (KEEP). A KTX2 file already holds the smaller sizes, so nothing is compressed
//    twice and toktx is not needed.
//
// build-office.mjs runs this at the end of its props step. Running it again on its own output
// would halve the textures again, so it stops when there is nothing at full size to drop.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { statSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, dequantize, meshopt, prune, simplifyPrimitive, weldPrimitive } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const UNUSED = ['potted_plant_04_ground', 'football_deflated'];
/** Textures that stay at full size: what fills the screen from the owner's chair. */
const KEEP = /^(classic_laptop_diff|metal_office_desk_(diff|metal)|desk_lamp_arm_01_diff|clipboard_diff|hanging_picture_frame_02_artwork_diff)/;
const FULL = 512;
/** Bump maps of the small things across the room, which drop a size too (256 to 128). */
const FAR_BUMPS = /^(football|wall_clock|modern_ceiling_lamp_01|hanging_picture_frame_02|modern_coffee_table_01|wooden_display_shelves_01)_.*nor/;
/** Most a surface may move, as a share of the mesh's own size. */
const ERROR = 0.0015;

/** Left as modelled: on these flat and polished faces a thinner mesh changes how the light falls. */
const WHOLE = ['metal_office_desk', 'desk_lamp_arm_01', 'wooden_display_shelves_01'];

/** The same KTX2 file without its largest level. */
export function dropTopLevel(src) {
  const b = Buffer.from(src);
  const levels = b.readUInt32LE(40);
  if (levels < 2) return b;
  const scheme = b.readUInt32LE(44);
  const dfd = b.subarray(b.readUInt32LE(48), b.readUInt32LE(48) + b.readUInt32LE(52));
  const kvd = b.subarray(b.readUInt32LE(56), b.readUInt32LE(56) + b.readUInt32LE(60));
  const sgdAt = Number(b.readBigUInt64LE(64));
  let sgd = b.subarray(sgdAt, sgdAt + Number(b.readBigUInt64LE(72)));
  // ETC1S keeps one 20-byte note per level after its 20-byte header, largest level first.
  if (scheme === 1) sgd = Buffer.concat([sgd.subarray(0, 20), sgd.subarray(40)]);
  const kept = [];
  for (let i = 1; i < levels; i++) {
    const at = 80 + i * 24;
    const offset = Number(b.readBigUInt64LE(at));
    const length = Number(b.readBigUInt64LE(at + 8));
    kept.push({ data: b.subarray(offset, offset + length), raw: b.readBigUInt64LE(at + 16) });
  }
  const head = Buffer.alloc(80 + kept.length * 24);
  b.copy(head, 0, 0, 80);
  head.writeUInt32LE(Math.max(1, b.readUInt32LE(20) >> 1), 20);
  head.writeUInt32LE(Math.max(1, b.readUInt32LE(24) >> 1), 24);
  head.writeUInt32LE(kept.length, 40);
  const parts = [head];
  let at = head.length;
  const put = (data, align) => {
    const pad = (align - (at % align)) % align;
    if (pad) parts.push(Buffer.alloc(pad));
    const start = at + pad;
    parts.push(data);
    at = start + data.length;
    return start;
  };
  head.writeUInt32LE(put(dfd, 4), 48);
  if (kvd.length) head.writeUInt32LE(put(kvd, 4), 56);
  if (sgd.length) {
    head.writeBigUInt64LE(BigInt(put(sgd, 8)), 64);
    head.writeBigUInt64LE(BigInt(sgd.length), 72);
  }
  // Level data is stored smallest first.
  for (let i = kept.length - 1; i >= 0; i--) {
    const start = put(kept[i].data, scheme === 0 ? 16 : 1);
    head.writeBigUInt64LE(BigInt(start), 80 + i * 24);
    head.writeBigUInt64LE(BigInt(kept[i].data.length), 88 + i * 24);
    head.writeBigUInt64LE(kept[i].raw, 96 + i * 24);
  }
  return Buffer.concat(parts);
}

export async function slimProps(file, out = file) {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  const doc = await io.read(file);
  const root = doc.getRoot();
  const big = root.listTextures().filter((t) => {
    const bump = /_nor_|_gl_normal/.test(t.getName());
    if (bump) return FAR_BUMPS.test(t.getName()) && t.getSize()?.[0] === FULL / 2;
    return !KEEP.test(t.getName()) && t.getSize()?.[0] === FULL;
  });
  if (!big.length) throw new Error('props.glb is already slim: build it from the source art first');
  for (const node of root.listNodes()) if (UNUSED.includes(node.getName())) node.dispose();
  await doc.transform(prune({ keepLeaves: true }));
  for (const t of root.listTextures()) if (big.includes(t)) t.setImage(dropTopLevel(t.getImage()));
  await doc.transform(dequantize());
  const whole = new Set();
  for (const node of root.listNodes()) if (WHOLE.includes(node.getName())) node.traverse((n) => whole.add(n.getMesh()));
  let before = 0;
  let after = 0;
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      before += prim.getIndices().getCount() / 3;
      if (!whole.has(mesh)) {
        weldPrimitive(prim, {});
        simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: 0, error: ERROR });
      }
      after += prim.getIndices().getCount() / 3;
    }
  }
  await doc.transform(dedup(), prune({ keepLeaves: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const was = statSync(file).size;
  await io.write(out, doc);
  console.log(`props.glb ${(was / 1024).toFixed(0)} to ${(statSync(out).size / 1024).toFixed(0)} KB, ${before} to ${after} triangles`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const here = resolve(dirname(fileURLToPath(import.meta.url)), '../../public/assets/office');
  const file = resolve(process.argv[2] ?? join(here, 'props.glb'));
  await slimProps(file, resolve(process.argv[3] ?? file));
}
