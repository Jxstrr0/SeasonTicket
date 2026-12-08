/**
 * The 22 players on the 3D pitch. Each is a clone of the footballer in players.glb: a
 * MakeHuman body (CC0, fitted to the office's Quaternius skeleton by
 * scripts/assets/players-body.py, 1.11.0.0) wearing a kit modelled over it in Blender
 * (scripts/assets/players-kit.py), on the same skeleton, running the Universal Animation
 * Library's gaits (CC0). Each vertex says which part of the kit it is and a shader colours it
 * in the club's colours (and the eyes and brows); hair and skin come from a hash of the
 * player's id, so a player looks the same every match.
 *
 * Gaits blend by ground speed: idle, walk, jog, sprint. The three running clips share one
 * stride phase, so blending between them never puts the legs out of step. Actions (kicks,
 * headers, dives and the rest, from actions.ts) are laid over the gaits bone by bone.
 *
 * The motion layer (1.10.0.0) sits between the two: a player turns on a spring rather than
 * at a fixed rate, leans as he speeds up or slows and banks into his turns, turns his chest
 * and head towards the ball, backpedals (facing the ball, the gait run backwards) when he
 * drops off slowly with the ball in front of him, and a man running with the ball knocks
 * it ahead of him once a stride instead of carrying it glued to his toes.
 */
import {
  AnimationClip,
  AnimationMixer,
  BufferAttribute,
  type BufferGeometry,
  Color,
  Group,
  LoopRepeat,
  Matrix4,
  MeshLambertMaterial,
  Skeleton,
  VectorKeyframeTrack,
  type AnimationAction,
  type Bone,
  type Object3D,
  type PerspectiveCamera,
  type SkinnedMesh,
} from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import tuning from '../../data/tuning/match3d.json';
import type { Assets } from '../assets';
import { restoreBoneNames, splitTrack } from '../rig';
import { lightGeometries } from './lod';
import { Move, Pose, Rig, goalRole, holdPose, type MoveContext } from './actions';
import { ACT, type KitColours, type MatchFrame3D, type MatchScene3D } from './types';

const P = tuning.players;
const MO = P.motion;
const DR = P.dribble;
const A = tuning.actions;
const DEG = Math.PI / 180;
const K = tuning.kit;
const L = tuning.looks;
const LOD = tuning.lod;
const HAIR_IDS = ['hair_buzzed', 'hair_simpleparted', 'hair_long', 'hair_beard'];
/** Stadium space: x along the pitch from the centre spot, z towards the main stand. */
const HALF_X = 52.5;
const HALF_Z = 34;

export interface PlayerTemplates {
  body: Object3D;
  hair: Map<string, SkinnedMesh[]>;
  idle: AnimationClip;
  /** A keeper's set position. */
  crouch: AnimationClip;
  gaits: { clip: AnimationClip; speed: number; stride: number }[];
  /** Bones the clips move; the rest are put back to rest under each action. */
  animated: Set<string>;
  /** A lighter version of each body and hair geometry, for players far away. */
  light: Map<BufferGeometry, BufferGeometry>;
  /** Hair that can ride on the body's own skeleton (same bones, same bind pose). */
  sharesSkeleton: Set<SkinnedMesh>;
}

/** The two dressed bodies in players.glb; a player keeps the one for his job. */
const BODY_MESH = { outfield: 'kit_outfield', keeper: 'kit_keeper' };

/**
 * Moves `hair` onto `body`'s skeleton when it can ride it: the bones it hangs from, bound in
 * the same pose. The hair was bound from its own place in the file, so its bind matrices
 * differ from the body's by one fixed transform; its vertices are moved by that, and its bone
 * indices rewritten when the bones come in another order. Changes `hair` in place.
 */
function shareSkeleton(hair: SkinnedMesh, body: SkinnedMesh): boolean {
  const g = hair.geometry;
  const idx = g.getAttribute('skinIndex');
  const weight = g.getAttribute('skinWeight');
  // Only the bones the hair hangs from need to match (in practice just the head).
  const used = new Set<number>();
  for (let v = 0; v < idx.count; v++) {
    for (let c = 0; c < 4; c++) if (weight.getComponent(v, c) > 0) used.add(idx.getComponent(v, c));
  }
  const order = new Map(body.skeleton.bones.map((b, i) => [b.name, i]));
  const map: number[] = [];
  const fix = new Matrix4();
  const m = new Matrix4();
  let first = true;
  for (let i = 0; i < hair.skeleton.bones.length; i++) {
    const j = order.get(hair.skeleton.bones[i].name);
    map.push(j ?? 0);
    if (!used.has(i)) continue;
    if (j === undefined) return false;
    // The body's bind, undone, then the hair's: the same for every bone, or the poses differ.
    m.copy(body.skeleton.boneInverses[j]).invert().multiply(hair.skeleton.boneInverses[i]);
    if (first) fix.copy(m);
    else if (m.elements.some((v, k) => Math.abs(v - fix.elements[k]) > 1e-3)) return false;
    first = false;
  }
  if (first) return false;
  // Packed (quantized) positions can't hold the moved vertices: unpack them first.
  for (const name of ['position', 'normal']) {
    const at = g.getAttribute(name);
    if (!at) continue;
    const f = new Float32Array(at.count * 3);
    for (let v = 0; v < at.count; v++) {
      f[v * 3] = at.getX(v);
      f[v * 3 + 1] = at.getY(v);
      f[v * 3 + 2] = at.getZ(v);
    }
    g.setAttribute(name, new BufferAttribute(f, 3));
  }
  // Skinned in the world, a vertex v of the hair lands where the body's binding puts
  // (body bind)⁻¹ · fix · (hair bind) · v.
  g.applyMatrix4(m.copy(body.bindMatrix).invert().multiply(fix).multiply(hair.bindMatrix));
  hair.bindMatrix.copy(body.bindMatrix);
  hair.bindMatrixInverse.copy(body.bindMatrix).invert();
  if (map.some((j, i) => j !== i)) {
    for (let v = 0; v < idx.count; v++) {
      idx.setXYZW(v, map[idx.getX(v)], map[idx.getY(v)], map[idx.getZ(v)], map[idx.getW(v)]);
    }
    idx.needsUpdate = true;
  }
  return true;
}

/** Pushes every vertex of `g` out along its normal by `d` metres. */
function puff(g: BufferGeometry, d: number): void {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  if (!nor || !d) return;
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(i, pos.getX(i) + nor.getX(i) * d, pos.getY(i) + nor.getY(i) * d, pos.getZ(i) + nor.getZ(i) * d);
  }
  pos.needsUpdate = true;
}

/** Loads the body, hair and gaits once per view. */
export async function loadPlayerTemplates(assets: Assets): Promise<PlayerTemplates> {
  const [players, people, anims] = await Promise.all([
    assets.model('assets/match/players.glb'),
    assets.model('assets/office/people.glb'),
    assets.model('assets/match/anims.glb'),
  ]);
  players.scene.updateMatrixWorld(true);
  people.scene.updateMatrixWorld(true);
  restoreBoneNames(people);
  const body = players.scene.getObjectByName('player');
  if (!body) throw new Error('players.glb is missing player');
  const bones = new Set<string>();
  const bodies: SkinnedMesh[] = [];
  body.traverse((o) => {
    if ((o as Bone).isBone) bones.add(o.name);
    if ((o as SkinnedMesh).isSkinnedMesh) bodies.push(o as SkinnedMesh);
  });
  for (const name of Object.values(BODY_MESH)) {
    if (!bodies.some((m) => m.name === name)) throw new Error(`players.glb is missing ${name}`);
  }
  const hair = new Map<string, SkinnedMesh[]>();
  for (const id of HAIR_IDS) {
    const list: SkinnedMesh[] = [];
    people.scene.getObjectByName(id)?.traverse((o) => {
      if ((o as SkinnedMesh).isSkinnedMesh) list.push(o as SkinnedMesh);
    });
    // The beard was cut for the office's face; the footballer's jaw is a little fuller.
    if (id === 'hair_beard') for (const h of list) puff(h.geometry, K.beardOut);
    hair.set(id, list);
  }
  // Both bodies are on one skeleton.
  const bodyMesh = bodies[0];
  const sharesSkeleton = new Set<SkinnedMesh>();
  const geos: BufferGeometry[] = bodies.map((m) => m.geometry);
  for (const list of hair.values()) {
    for (const h of list) {
      geos.push(h.geometry);
      if (shareSkeleton(h, bodyMesh)) sharesSkeleton.add(h);
    }
  }
  // Without the simplifier every player keeps the full body.
  const light = await lightGeometries(geos, LOD.ratio, LOD.error).catch(() => new Map<BufferGeometry, BufferGeometry>());
  const animated = new Set<string>();
  const clip = (name: string): AnimationClip => {
    const src = anims.animations.find((a) => a.name === name);
    if (!src) throw new Error(`match anims are missing ${name}`);
    const tracks = [];
    for (const t of src.tracks) {
      const [node, prop] = splitTrack(t.name);
      if (!bones.has(node)) continue;
      if (prop === 'quaternion') {
        tracks.push(t);
        animated.add(node);
      }
      else if (prop === 'position' && /pelvis/i.test(node)) {
        // Keep the bob, drop any drift: the engine moves the player.
        const v = t.values.slice();
        for (let i = 3; i < v.length; i += 3) {
          v[i] = v[0];
          v[i + 2] = v[2];
        }
        tracks.push(new VectorKeyframeTrack(t.name, Array.from(t.times), Array.from(v)));
      }
    }
    return new AnimationClip(name, src.duration, tracks);
  };
  const gaits = P.gaits.map((g) => {
    const c = clip(g.clip);
    return { clip: c, speed: g.speed, stride: g.speed * c.duration };
  });
  return { body, hair, idle: clip(P.idle), crouch: clip(P.crouch), gaits, animated, light, sharesSkeleton };
}

/** Small seeded hash so the same id always gives the same looks. */
function seeded(text: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  let x = h >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

function pick<T>(r: () => number, list: readonly T[]): T {
  return list[Math.floor(r() * list.length) % list.length];
}

/** A number as a GLSL float literal (a bare "1" is an int there). */
const glf = (n: number): string => n.toFixed(4);

/** Which part of the kit a vertex is: the red of its colour in players.glb (PART in players-kit.py). */
const KIT_VERT = /* glsl */ `
  attribute vec4 color;
  varying float vPart;
  varying float vShade;
`;

const KIT_FRAG = /* glsl */ `
  varying float vPart;
  varying float vShade;
  uniform vec3 uSkin; uniform vec3 uShirt; uniform vec3 uTrim; uniform vec3 uShorts;
  uniform vec3 uSocks; uniform vec3 uBoots; uniform vec3 uHands; uniform vec3 uSole;
  uniform vec3 uEye; uniform vec3 uIris; uniform vec3 uBrow;
`;

const KIT_PAINT = /* glsl */ `
  {
    int part = int(vPart + 0.5);
    vec3 c = uSkin;
    if (part == 1) c = uShirt;
    else if (part == 2) c = uTrim;
    else if (part == 3) c = uShorts;
    else if (part == 4) c = uSocks;
    else if (part == 5) c = uBoots;
    else if (part == 6) c = uHands;
    else if (part == 7) c = uSole;
    else if (part == 8) c = uEye;
    else if (part == 9) c = uIris;
    else if (part == 10) c = uBrow;
    // The soft shadow baked into the model: under the arms, between the legs, inside hems.
    diffuseColor.rgb = c * mix(${glf(K.shadow)}, 1.0, vShade);
  }
`;

interface Look {
  skin: string;
  hairColor: string;
  style: string[];
  left: boolean;
}

function lookFor(id: string): Look {
  const r = seeded(id);
  const skin = pick(r, L.skinTones);
  const hairColor = pick(r, L.hairColors);
  const style = pick(r, L.styles);
  return { skin, hairColor, style, left: r() < A.leftFooted };
}

class Player {
  readonly root = new Group();
  private readonly mixer: AnimationMixer;
  private readonly idle: AnimationAction;
  private readonly crouch: AnimationAction;
  private readonly gaits: AnimationAction[];
  private readonly rig: Rig;
  /** Actions playing or about to, in start order. */
  private readonly moves: Move[] = [];
  private readonly ctx: MoveContext = { x: 0, z: 0, heading: 0, left: false };
  private readonly still = new Pose();
  private crouchW = 0;
  private readonly bones = new Map<string, Bone>();
  private readonly body: Object3D;
  private readonly kit: MeshLambertMaterial;
  private readonly hairMat: MeshLambertMaterial;
  private readonly uniforms: Record<string, { value: Color | number }>;
  private hair: SkinnedMesh[] = [];
  /** The body's skeleton, which the hair rides on when it can. */
  private skeleton: Skeleton | null = null;
  /** Each mesh with its full and light geometry. */
  private readonly parts: { mesh: SkinnedMesh; full: BufferGeometry; light: BufferGeometry }[] = [];
  private isLight = false;
  private person = '';
  private heading = 0;
  /** How fast he is turning (radians a second), for the turning spring. */
  private turning = 0;
  private speed = 0;
  private phase = 0;
  /** Strides since he got going, so each dribble touch can go a little to one side or the other. */
  private strides = 0;
  private placed = false;
  /** His speed last frame, and his speeding up (m/s/s, stadium x and z), smoothed. */
  private lastVx = 0;
  private lastVz = 0;
  private accX = 0;
  private accZ = 0;
  /** Lean forward and bank to his left (degrees), as drawn. */
  private lean = 0;
  private bank = 0;
  /** Backpedalling: facing the ball while he drops off, legs running backwards. */
  private back = false;
  /** His chest-and-head turn towards the ball (radians, to his left), as drawn. */
  private look = 0;
  /** How much the ball is out ahead of him on his dribble (0 to 1). */
  dribbleW = 0;
  private readonly motion = new Pose();

  constructor(
    private readonly t: PlayerTemplates,
    readonly keeper: boolean,
  ) {
    this.body = cloneSkinned(t.body);
    this.body.position.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
    this.root.add(this.body);
    this.uniforms = {
      uSkin: { value: new Color() },
      uShirt: { value: new Color() },
      uTrim: { value: new Color() },
      uShorts: { value: new Color() },
      uSocks: { value: new Color() },
      uBoots: { value: new Color(K.boots) },
      uHands: { value: new Color(K.gloves) },
      uSole: { value: new Color(K.sole) },
      uEye: { value: new Color(K.eye) },
      uIris: { value: new Color(K.iris) },
      uBrow: { value: new Color() },
    };
    let kit: MeshLambertMaterial | null = null;
    const drop: Object3D[] = [];
    this.body.traverse((o) => {
      if ((o as Bone).isBone) this.bones.set(o.name, o as Bone);
      const m = o as SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      // The other job's body.
      if (m.name !== (keeper ? BODY_MESH.keeper : BODY_MESH.outfield)) {
        drop.push(m);
        return;
      }
      m.frustumCulled = false;
      this.skeleton ??= m.skeleton;
      this.addPart(m, m.geometry);
      kit ??= this.kitMaterial();
      m.material = kit;
    });
    for (const o of drop) o.removeFromParent();
    if (!kit) throw new Error('the player has no body mesh');
    this.kit = kit;
    this.hairMat = new MeshLambertMaterial({ color: '#000000' });
    const src = t.hair.get('hair_buzzed')?.[0]?.material as { map?: MeshLambertMaterial['map'] } | undefined;
    if (src?.map) this.hairMat.map = src.map;

    // Before any clip runs, while the bones are in the rest pose.
    this.rig = new Rig(this.body, this.bones, t.animated);
    this.mixer = new AnimationMixer(this.body);
    this.idle = this.mixer.clipAction(t.idle).setLoop(LoopRepeat, Infinity);
    this.idle.play();
    this.crouch = this.mixer.clipAction(t.crouch).setLoop(LoopRepeat, Infinity);
    this.crouch.setEffectiveWeight(0);
    this.crouch.play();
    this.gaits = t.gaits.map((g) => {
      const a = this.mixer.clipAction(g.clip).setLoop(LoopRepeat, Infinity);
      // Running clips are driven by the shared stride phase, not the mixer's clock.
      a.timeScale = 0;
      a.setEffectiveWeight(0);
      a.play();
      return a;
    });
    // Players start their idle at different points, so they don't sway together.
    this.idle.time = Math.random() * t.idle.duration;
  }

  private addPart(mesh: SkinnedMesh, full: BufferGeometry): void {
    const light = this.t.light.get(full);
    if (!light) return;
    this.parts.push({ mesh, full, light });
    if (this.isLight) mesh.geometry = light;
  }

  get light(): boolean {
    return this.isLight;
  }

  /** Light (far away) or full body. */
  detail(light: boolean): void {
    if (light === this.isLight) return;
    this.isLight = light;
    for (const p of this.parts) p.mesh.geometry = light ? p.light : p.full;
  }

  private kitMaterial(): MeshLambertMaterial {
    const mat = new MeshLambertMaterial({ color: '#ffffff' });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${KIT_VERT}`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = color.r * 255.0;\nvShade = color.g;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${KIT_FRAG}`)
        .replace('#include <color_fragment>', `#include <color_fragment>\n${KIT_PAINT}`);
    };
    mat.customProgramCacheKey = () => 'match-kit';
    return mat;
  }

  /** Dresses the player for person `id` in `kit`. */
  dress(id: string, kit: KitColours): void {
    const u = this.uniforms;
    (u.uShirt.value as Color).set(kit.shirt);
    (u.uTrim.value as Color).set(kit.trim);
    (u.uShorts.value as Color).set(kit.shorts);
    (u.uSocks.value as Color).set(kit.socks);
    if (id === this.person) return;
    this.person = id;
    const look = lookFor(id || 'nobody');
    this.ctx.left = look.left;
    (u.uSkin.value as Color).set(look.skin);
    this.hairMat.color.set(look.hairColor).multiplyScalar(1.6);
    (u.uBrow.value as Color).set(look.hairColor);
    const old = new Set(this.hair);
    for (const h of old) h.removeFromParent();
    for (let i = this.parts.length - 1; i >= 0; i--) if (old.has(this.parts[i].mesh)) this.parts.splice(i, 1);
    this.hair = [];
    for (const hid of look.style) {
      for (const h of this.t.hair.get(hid) ?? []) {
        const hair = h.clone() as SkinnedMesh;
        // Riding on the body's skeleton saves working out the same bones twice a frame.
        if (this.skeleton && this.t.sharesSkeleton.has(h)) hair.bind(this.skeleton, h.bindMatrix);
        else hair.bind(new Skeleton(h.skeleton.bones.map((b) => this.bones.get(b.name) ?? b), h.skeleton.boneInverses), h.bindMatrix);
        this.addPart(hair, h.geometry);
        hair.material = this.hairMat;
        hair.frustumCulled = false;
        this.body.add(hair);
        this.hair.push(hair);
      }
    }
  }

  /** Starts `move` when its time comes. */
  add(move: Move): void {
    let i = this.moves.length;
    while (i > 0 && this.moves[i - 1].start > move.start) i--;
    this.moves.splice(i, 0, move);
  }

  clearMoves(): void {
    this.moves.length = 0;
  }

  /**
   * Moves to pitch point (px, py), running at (vx, vy), facing the ball when standing.
   * `ms` is the match clock, for actions; `hold` is 1 when he has the ball in his hands and 2
   * when it is over his head for a throw-in; `set` when a keeper should crouch ready.
   */
  update(dt: number, px: number, py: number, vx: number, vy: number, ballX: number, ballZ: number, snap: boolean, ms: number, hold: number, set: boolean): void {
    const x = px - HALF_X;
    const z = py - HALF_Z;
    this.root.position.set(x, 0, z);
    const s = Math.hypot(vx, vy);
    const fresh = snap || !this.placed;
    // The frames' speeds already change smoothly (motionCurve.ts); this only takes the edge off.
    this.speed = fresh ? s : this.speed + (s - this.speed) * (1 - Math.exp(-dt * 12));
    // Speeding up and slowing, for the lean.
    if (fresh || dt <= 0) {
      this.accX = this.accZ = 0;
    } else {
      const k = 1 - Math.exp(-dt / MO.accTau);
      this.accX += ((vx - this.lastVx) / dt - this.accX) * k;
      this.accZ += ((vy - this.lastVz) / dt - this.accZ) * k;
    }
    this.lastVx = vx;
    this.lastVz = vy;
    const runDir = Math.atan2(vx, vy);
    const ballDir = Math.atan2(ballX - x, ballZ - z);
    // Backpedalling: slow, with the ball well behind the way he is going (he is dropping off).
    const behind = Math.abs(wrapAngle(ballDir - runDir)) / DEG;
    const backNow = !hold && s > P.faceRunAt && s < MO.backpedalBelow && behind > (this.back ? MO.backpedalLeave : MO.backpedalEnter);
    this.back = backNow;
    let target = s > P.faceRunAt ? (backNow ? runDir + Math.PI : runDir) : ballDir;

    // The actions under way, which may turn him or move his whole body.
    for (let i = this.moves.length - 1; i >= 0; i--) if (this.moves[i].end < ms) this.moves.splice(i, 1);
    const c = this.ctx;
    c.x = x;
    c.z = z;
    c.heading = this.heading;
    let lock = false;
    let calm = 0;
    let crouch = set ? A.crouchSet : 0;
    const body = this.body;
    let lift = 0;
    let bx = 0;
    let bz = 0;
    let pitch = 0;
    let roll = 0;
    let acting = 0;
    let spineBusy = 0;
    const poses: Pose[] = [];
    for (const mv of this.moves) {
      if (mv.start > ms) break;
      const p = mv.at(ms, c);
      poses.push(p);
      if (p.bodyW > 0) {
        const w = p.bodyW;
        lift += (p.lift - lift) * w;
        bx += (p.x - bx) * w;
        bz += (p.z - bz) * w;
        pitch += (p.bodyPitch - pitch) * w;
        roll += (p.bodyRoll - roll) * w;
        acting = Math.max(acting, w);
      }
      spineBusy = Math.max(spineBusy, p.spineW);
      if (p.faceW > 0) {
        if (p.lock) {
          lock = true;
          calm = Math.max(calm, p.faceW);
          target = p.face;
        } else target = blendAngle(target, p.face, p.faceW);
      }
      crouch = Math.max(crouch, p.crouch);
    }
    if (fresh || lock) {
      this.heading = target;
      this.turning = 0;
    } else {
      // A critically damped spring: he starts and ends a turn smoothly, never snapping round.
      const kk = MO.turnStiffness;
      let left = dt;
      while (left > 1e-6) {
        const h = Math.min(left, 1 / 60);
        left -= h;
        const diff = wrapAngle(target - this.heading);
        this.turning += (kk * kk * diff - 2 * kk * this.turning) * h;
        if (this.turning > MO.maxTurn) this.turning = MO.maxTurn;
        else if (this.turning < -MO.maxTurn) this.turning = -MO.maxTurn;
        this.heading += this.turning * h;
      }
      this.heading = wrapAngle(this.heading);
    }
    this.placed = true;
    this.root.rotation.y = this.heading;

    // Lean into speeding up and slowing, bank into turns: his speeding up in his own frame,
    // forward along his facing and to his left (a curving run speeds him up sideways).
    const sh = Math.sin(this.heading);
    const ch = Math.cos(this.heading);
    const fwdAcc = this.accX * sh + this.accZ * ch;
    const leftAcc = this.accX * ch - this.accZ * sh;
    const free = 1 - acting;
    // Running backwards he sits back a little, against the running clip's forward lean.
    const leanTo = fresh ? 0 : (clampAbs(fwdAcc * MO.accelLean, MO.maxLean) - (this.back ? MO.backLean : 0)) * free;
    const bankTo = fresh ? 0 : clampAbs(leftAcc * MO.bankPer, MO.maxBank) * free * Math.min(1, this.speed / 3);
    const kl = fresh ? 1 : 1 - Math.exp(-dt * 10);
    this.lean += (leanTo - this.lean) * kl;
    this.bank += (bankTo - this.bank) * kl;
    body.position.set(bx, lift, bz);
    body.rotation.set((pitch + this.lean) * DEG, 0, -(roll + this.bank) * DEG);
    this.crouchW = fresh ? crouch : this.crouchW + (crouch - this.crouchW) * (1 - Math.exp(-dt * 6));

    // Chest and head turn towards the ball; a sprinter mostly looks where he is going.
    const sprint = Math.min(1, Math.max(0, (this.speed - 4) / 3));
    const lookTo = hold ? 0 : wrapAngle(ballDir - this.heading) * (1 - sprint * (1 - MO.lookSprint));
    const maxLook = (MO.lookSpine + MO.lookNeck) * DEG;
    const lookW = fresh ? 1 : 1 - Math.exp(-dt * MO.lookRate);
    this.look += (clampAbs(lookTo, maxLook) - this.look) * lookW;

    this.rig.rest();
    this.animate(dt, 1 - calm, this.back ? -1 : 1);
    if (hold) {
      holdPose(this.still, hold === 2);
      this.rig.apply(this.still);
    }
    const lw = 1 - Math.max(spineBusy, calm);
    if (lw > 0.01) {
      const m = this.motion;
      m.reset();
      const deg = this.look / DEG;
      const chest = clampAbs(deg, MO.lookSpine);
      m.spineW = lw;
      m.yaw = chest;
      m.look = clampAbs(deg - chest, MO.lookNeck);
      // A man on the ball keeps an eye on it.
      m.nod = this.dribbleW * 12;
      this.rig.apply(m);
    }
    for (const p of poses) this.rig.apply(p);
  }

  /**
   * Where the ball sits on his dribble (stadium space), knocked ahead once a stride, given
   * the engine's spot for it (ex, ez); `w` is how much of the dribble shows (it eases back to
   * the engine's spot round a kick or a touch).
   */
  dribble(ex: number, ez: number, w: number, out: { x: number; z: number }): void {
    const t = (((this.phase - DR.touchPhase) % 1) + 1) % 1;
    // Out fast after the touch, then he runs on to it.
    const out1 = t < DR.peak ? 1 - (1 - t / DR.peak) ** 2 : 1 - smooth01((t - DR.peak) / (1 - DR.peak));
    const ahead = DR.near + DR.perSpeed * this.speed * out1;
    const side = (this.strides % 2 === 0 ? 1 : -1) * DR.side * out1;
    const sh = Math.sin(this.heading);
    const ch = Math.cos(this.heading);
    const dx = this.root.position.x + sh * ahead + ch * side;
    const dz = this.root.position.z + ch * ahead - sh * side;
    out.x = ex + (dx - ex) * w;
    out.z = ez + (dz - ez) * w;
  }

  /** Runs the gaits; `moving` scales his speed down while he is on the ground or diving, `dir` -1 runs them backwards. */
  private animate(dt: number, moving: number, dir: number): void {
    const g = this.t.gaits;
    const s = this.speed * moving;
    let idleW = 0;
    const w = [0, 0, 0];
    if (s <= P.standAt) idleW = 1;
    else if (s < g[0].speed) {
      const f = (s - P.standAt) / (g[0].speed - P.standAt);
      idleW = 1 - f;
      w[0] = f;
    } else if (s >= g[g.length - 1].speed) w[g.length - 1] = 1;
    else {
      for (let i = 0; i < g.length - 1; i++) {
        if (s >= g[i].speed && s < g[i + 1].speed) {
          const f = (s - g[i].speed) / (g[i + 1].speed - g[i].speed);
          w[i] = 1 - f;
          w[i + 1] = f;
        }
      }
    }
    // Strides per second: ground speed over the blended stride length.
    let stride = 0;
    let sum = 0;
    for (let i = 0; i < g.length; i++) {
      stride += w[i] * g[i].stride;
      sum += w[i];
    }
    if (sum > 0) {
      stride /= sum;
      const ground = Math.min(Math.max(s, P.timeScale[0] * g[0].speed), P.timeScale[1] * g[g.length - 1].speed);
      const next = this.phase + dir * (ground / stride) * dt;
      if (next >= 1 || next < 0) this.strides += 1;
      this.phase = ((next % 1) + 1) % 1;
    }
    const up = 1 - this.crouchW;
    this.idle.setEffectiveWeight(idleW * up);
    this.crouch.setEffectiveWeight(this.crouchW);
    for (let i = 0; i < this.gaits.length; i++) {
      const a = this.gaits[i];
      a.setEffectiveWeight(w[i] * up);
      a.time = this.phase * g[i].clip.duration;
    }
    this.mixer.update(dt);
  }

  set visible(v: boolean) {
    this.root.visible = v;
    if (!v) {
      this.placed = false;
      this.moves.length = 0;
    }
  }

  /** Where the keeper holds the ball (stadium space). */
  hands(out: { x: number; y: number; z: number }): void {
    out.x = this.root.position.x + Math.sin(this.heading) * P.heldBall.forward;
    out.z = this.root.position.z + Math.cos(this.heading) * P.heldBall.forward;
    out.y = P.heldBall.height;
  }

  /** Where a throw-in taker holds the ball, over his head. */
  overhead(out: { x: number; y: number; z: number }): void {
    out.x = this.root.position.x + Math.sin(this.heading) * 0.05;
    out.z = this.root.position.z + Math.cos(this.heading) * 0.05;
    out.y = 2.05;
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.body);
    this.kit.dispose();
    this.hairMat.dispose();
    this.root.removeFromParent();
  }
}

export class Squads {
  readonly root = new Group();
  private readonly players: Player[] = [];
  private shown = '';
  /** The newest cue handed out. */
  private lastCue = 0;

  constructor(t: PlayerTemplates, private scene: MatchScene3D) {
    this.root.name = 'players';
    for (let i = 0; i < 22; i++) {
      const p = new Player(t, i % 11 === 0);
      p.visible = false;
      this.players.push(p);
      this.root.add(p.root);
    }
  }

  setScene(scene: MatchScene3D): void {
    this.scene = scene;
    this.shown = '';
  }

  /** Places everyone for frame `f`, `dt` match seconds after the last one. */
  update(f: MatchFrame3D, dt: number, snap: boolean): void {
    const ballX = f.ballX - HALF_X;
    const ballZ = f.ballY - HALF_Z;
    // Re-dress only when someone new comes on.
    let key = '';
    for (let i = 0; i < 22; i++) key += `${f.who[i]},`;
    const redress = key !== this.shown;
    this.shown = key;
    if (snap) {
      // After a seek, start over with whatever is still to play.
      for (const p of this.players) p.clearMoves();
      this.lastCue = 0;
    }
    this.handOut(f);
    const ownerSide = f.owner >= 0 ? (f.owner < 11 ? 0 : 1) : -1;
    for (let i = 0; i < 22; i++) {
      const p = this.players[i];
      const on = f.on[i] === 1;
      p.visible = on;
      if (!on) continue;
      const side = i < 11 ? 0 : 1;
      if (redress) p.dress(this.scene.people[f.who[i]] ?? '', p.keeper ? this.scene.keepers[side] : this.scene.kits[side]);
      const hold = f.owner === i ? (f.inHands ? 1 : f.overhead ? 2 : 0) : 0;
      let set = false;
      if (p.keeper && ownerSide >= 0 && ownerSide !== side && Math.hypot(f.vx[i], f.vy[i]) < A.setBelow) {
        // His goal is the nearer one; the ball is close enough to it to be a threat.
        const goalX = f.px[i] < 52.5 ? 0 : 105;
        set = Math.hypot(f.ballX - goalX, f.ballY - 34) < A.setWithin;
      }
      p.update(dt, f.px[i], f.py[i], f.vx[i], f.vy[i], ballX, ballZ, snap, f.matchMs, hold, set);
    }
  }

  /** Gives each new cue to the players it is for. */
  private handOut(f: MatchFrame3D): void {
    for (const c of f.cues) {
      if (c.id <= this.lastCue) continue;
      this.lastCue = c.id;
      if (c.kind === ACT.GOAL) {
        for (let i = 0; i < 22; i++) {
          if (f.on[i] !== 1) continue;
          const role = goalRole(c, i, Math.hypot(f.px[i] - c.x, f.py[i] - c.y));
          if (role) this.add(i, new Move(c, role, (i * 0.37) % 1), f.matchMs);
        }
      } else if (c.player >= 0 && c.player < 22) this.add(c.player, new Move(c), f.matchMs);
    }
  }

  private add(i: number, mv: Move, ms: number): void {
    if (mv.end < ms) return;
    this.players[i].add(mv);
  }

  /**
   * Light bodies for the players shown small by `camera` on a view `heightPx` CSS pixels
   * tall, or for everyone when `always`.
   */
  detail(camera: PerspectiveCamera, heightPx: number, always: boolean): void {
    // A player's height on screen is k over his distance from the camera.
    const k = (1.8 * heightPx * camera.zoom) / (2 * Math.tan((camera.fov * DEG) / 2));
    const c = camera.position;
    for (const p of this.players) {
      if (!p.root.visible) continue;
      if (always) {
        p.detail(true);
        continue;
      }
      const at = p.root.position;
      const h = k / Math.max(0.1, Math.hypot(at.x - c.x, 0.9 - c.y, at.z - c.z));
      p.detail(h < LOD.heightPx * (p.light ? LOD.backAt : 1));
    }
  }

  /**
   * Where to draw a ball at player i's feet (stadium space): knocked ahead on his dribble,
   * or at the engine's spot (ex, ez) while he stands, kicks or has only just got it.
   */
  dribble(i: number, ex: number, ez: number, f: MatchFrame3D, dt: number, out: { x: number; z: number }): void {
    const p = this.players[i];
    for (const q of this.players) if (q !== p) q.dribbleW = 0;
    if (!p) {
      out.x = ex;
      out.z = ez;
      return;
    }
    // Round a kick, touch or tackle by him the ball sits where the engine has it.
    let near = false;
    for (const c of f.cues) {
      if (c.player !== i || c.kind === ACT.GOAL || c.kind === ACT.CHANCE) continue;
      if (f.matchMs >= c.atMs - DR.fadeBefore * 1000 && f.matchMs <= c.atMs + DR.fadeAfter * 1000) near = true;
    }
    const sp = Math.hypot(f.vx[i], f.vy[i]);
    const want = near ? 0 : Math.min(1, Math.max(0, (sp - DR.from) / (DR.full - DR.from)));
    // Fades out quickly before a kick, comes in steadily after he gets it.
    const rate = want < p.dribbleW ? 1 / Math.max(0.05, DR.fadeBefore * 0.6) : DR.rampRate;
    p.dribbleW += (want - p.dribbleW) * Math.min(1, rate * dt);
    p.dribble(ex, ez, smooth01(p.dribbleW), out);
  }

  /** Nobody is running with the ball: every dribble starts again from the engine's spot. */
  noDribble(): void {
    for (const p of this.players) p.dribbleW = 0;
  }

  /** The keeper's hands, for a ball he is holding. */
  hands(i: number, out: { x: number; y: number; z: number }): void {
    this.players[i]?.hands(out);
  }

  /** A throw-in taker's hands, over his head. */
  overhead(i: number, out: { x: number; y: number; z: number }): void {
    this.players[i]?.overhead(out);
  }

  dispose(): void {
    for (const p of this.players) p.dispose();
    this.players.length = 0;
    this.root.removeFromParent();
  }
}

/** An angle put between -pi and pi. */
function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function clampAbs(v: number, max: number): number {
  return v > max ? max : v < -max ? -max : v;
}

/** Smooth step from 0 to 1. */
function smooth01(u: number): number {
  return u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u);
}

/** Angle a turned towards b by weight w, the short way round. */
function blendAngle(a: number, b: number, w: number): number {
  return a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * w;
}
