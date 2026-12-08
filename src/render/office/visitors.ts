/**
 * People who walk into the office: the head coach, agents, sponsors,
 * reporters and lenders. Each visitor stands for an unread inbox message;
 * tapping them opens it.
 *
 * The bodies (1.12.0.0) are a MakeHuman man in a suit and tie and a woman in a
 * blouse and skirt (CC0, made by scripts/assets/visitors-body.py), hung on
 * Quaternius' Universal Base Characters skeletons (CC0) and wearing their
 * hair; the moves are from the Universal Animation Library (CC0). Each vertex
 * says which part it is (skin, jacket, shirt, trousers, shoes, tie, eyes,
 * brows) and how light its cloth is, and a small shader colours the parts in
 * the visitor's outfit, so the same suit dresses a lender, an agent or the
 * head coach in club colours.
 */
import {
  AnimationClip,
  AnimationMixer,
  BoxGeometry,
  Color,
  Group,
  LoopRepeat,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Skeleton,
  Vector3,
  type AnimationAction,
  type Bone,
  type Material,
  type SkinnedMesh,
} from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import officeTuning from '../../data/tuning/office.json';
import type { Assets } from '../assets';
import { restoreBoneNames, splitTrack } from '../rig';
import type { OfficeSnapshot, OfficeVisitorCall } from './types';

interface RoleLook {
  label: string;
  walk: string;
  jackets: string[];
  trousers: string;
  shirt: string;
  ties: (string | null)[];
}

const V = officeTuning.visitors;
const ROLES = V.roles as Record<string, RoleLook>;

/** Walk in from the corridor, round the armchair, stop across the desk. */
const PATH_IN: [number, number][] = [
  [2.4, -5.9],
  [2.4, -4.5],
  [-0.55, -2.45],
  [-0.75, -1.45],
];
const DOOR_POINT = new Vector3(2.4, 0, -5);
const DOOR_OPEN = -1.4;

/** Each body's root node in people.glb and the hair it may wear. */
const BODIES = {
  m: { node: 'body_m', hair: ['hair_buzzed', 'hair_simpleparted', 'hair_long'] },
  f: { node: 'body_f', hair: ['hair_long', 'hair_buns', 'hair_simpleparted'] },
} as const;
type BodyKind = keyof typeof BODIES;

/** Small seeded hash so the same message always brings the same person. */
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

/** Each vertex's part (PART in visitors-body.py) is the red of its colour, its cloth's shade the green. */
const CLOTHES_VERT = /* glsl */ `
  attribute vec4 color;
  varying float vPart;
  varying float vShade;
`;

const CLOTHES_FRAG = /* glsl */ `
  varying float vPart;
  varying float vShade;
  uniform vec3 uSkin; uniform vec3 uJacket; uniform vec3 uShirt; uniform vec3 uTrousers;
  uniform vec3 uShoes; uniform vec3 uTie; uniform vec3 uEye; uniform vec3 uIris; uniform vec3 uBrow;
`;

const CLOTHES_PAINT = /* glsl */ `
  {
    int part = int(vPart + 0.5);
    vec3 c = uSkin;
    if (part == 1) c = uJacket;
    else if (part == 2) c = uShirt;
    else if (part == 3) c = uTrousers;
    else if (part == 4) c = uShoes;
    else if (part == 5) c = uTie;
    else if (part == 6) c = uEye;
    else if (part == 7) c = uIris;
    else if (part == 8) c = uBrow;
    diffuseColor.rgb = c * mix(${glf(V.shade[0])}, ${glf(V.shade[1])}, vShade);
  }
`;

interface Template {
  kind: BodyKind;
  body: Object3D;
  boneNames: Set<string>;
}

interface Outfit {
  body: BodyKind;
  hair: string[];
  skin: string;
  hairColor: string;
  jacket: string;
  shirt: string;
  trousers: string;
  tie: string | null;
}

function outfitFor(call: OfficeVisitorCall, snap: OfficeSnapshot): Outfit {
  const r = seeded(call.mailId);
  const look = ROLES[call.role] ?? ROLES.reporter;
  const body: BodyKind = r() < 0.6 ? 'm' : 'f';
  const hair: string[] = [pick(r, BODIES[body].hair)];
  if (body === 'm' && r() < 0.35) hair.push('hair_beard');
  const club = (c: string): string => (c === 'club' ? snap.primary : c === 'club2' ? snap.secondary : c);
  return {
    body,
    hair,
    skin: pick(r, V.skinTones),
    hairColor: pick(r, V.hairColors),
    jacket: club(pick(r, look.jackets)),
    shirt: club(look.shirt),
    trousers: club(look.trousers),
    tie: pick(r, look.ties),
  };
}

type Phase = 'enter' | 'stand' | 'leave' | 'gone';

class Visitor {
  readonly root = new Group();
  readonly hit: Mesh;
  phase: Phase = 'enter';
  private readonly mixer: AnimationMixer;
  private readonly walk: AnimationAction;
  private readonly idle: AnimationAction;
  private readonly materials: Material[] = [];
  private path: [number, number][] = PATH_IN;
  private leg = 1;
  private heading = Math.PI;

  constructor(
    readonly call: OfficeVisitorCall,
    template: Template,
    hairTemplates: Map<string, SkinnedMesh[]>,
    clips: Map<string, AnimationClip>,
    outfit: Outfit,
    hitGeo: BoxGeometry,
    castShadow: boolean,
  ) {
    const body = cloneSkinned(template.body);
    body.position.set(0, 0, 0);
    body.rotation.set(0, 0, 0);
    this.root.add(body);
    this.root.name = `visitor-${call.role}`;

    const bones = new Map<string, Bone>();
    body.traverse((o) => {
      if ((o as Bone).isBone) bones.set(o.name, o as Bone);
      const m = o as SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      m.frustumCulled = false;
      m.castShadow = castShadow;
      m.material = this.clothes(outfit);
    });

    // Hair is skinned to its own copy of the skeleton in the file; rebind it
    // to this body's bones by name.
    for (const id of outfit.hair) {
      for (const h of hairTemplates.get(id) ?? []) {
        const hair = h.clone() as SkinnedMesh;
        const list = h.skeleton.bones.map((b) => bones.get(b.name) ?? b);
        hair.bind(new Skeleton(list, h.skeleton.boneInverses), h.bindMatrix);
        const mat = (h.material as MeshStandardMaterial).clone();
        mat.color = new Color(outfit.hairColor).multiplyScalar(1.6);
        hair.material = mat;
        this.materials.push(mat);
        hair.frustumCulled = false;
        hair.castShadow = castShadow;
        body.add(hair);
      }
    }

    this.hit = new Mesh(hitGeo);
    this.hit.visible = false;
    this.hit.position.y = 0.9;
    this.hit.userData.mailId = call.mailId;
    this.root.add(this.hit);

    this.mixer = new AnimationMixer(body);
    const look = ROLES[call.role] ?? ROLES.reporter;
    const walkClip = clips.get(look.walk) ?? clips.get('Walk_Loop');
    const idleClip = clips.get('Idle_Talking_Loop') ?? clips.get('Idle_Loop');
    if (!walkClip || !idleClip) throw new Error('visitor animations missing');
    this.walk = this.mixer.clipAction(walkClip).setLoop(LoopRepeat, Infinity);
    this.idle = this.mixer.clipAction(idleClip).setLoop(LoopRepeat, Infinity);
    this.walk.play();

    const [x, z] = PATH_IN[0];
    this.root.position.set(x, 0, z);
    this.root.rotation.y = this.heading;
  }

  private clothes(o: Outfit): MeshStandardMaterial {
    const mat = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.75, metalness: 0 });
    const u = {
      uSkin: { value: new Color(o.skin) },
      uJacket: { value: new Color(o.jacket) },
      uShirt: { value: new Color(o.shirt) },
      uTrousers: { value: new Color(o.trousers) },
      uShoes: { value: new Color(V.shoes) },
      // With no tie, the tie is the shirt's placket.
      uTie: { value: new Color(o.tie ?? o.shirt) },
      uEye: { value: new Color(V.eye) },
      uIris: { value: new Color(V.iris) },
      uBrow: { value: new Color(o.hairColor) },
    };
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, u);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${CLOTHES_VERT}`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = color.r * 255.0;\nvShade = color.g;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${CLOTHES_FRAG}`)
        .replace('#include <color_fragment>', `#include <color_fragment>\n${CLOTHES_PAINT}`);
    };
    mat.customProgramCacheKey = () => 'office-visitor-clothes';
    this.materials.push(mat);
    return mat;
  }

  leave(): void {
    if (this.phase === 'leave' || this.phase === 'gone') return;
    this.phase = 'leave';
    this.path = [...PATH_IN].reverse();
    this.leg = 1;
    this.idle.fadeOut(0.3);
    this.walk.reset().fadeIn(0.3).play();
  }

  /** Moves along the path; returns the distance to the door. */
  step(dt: number, camera: Vector3): number {
    this.mixer.update(dt);
    const p = this.root.position;
    let target = this.heading;
    if (this.phase === 'enter' || this.phase === 'leave') {
      let move = V.walkSpeed * dt;
      while (move > 0 && this.leg < this.path.length) {
        const [tx, tz] = this.path[this.leg];
        const dx = tx - p.x;
        const dz = tz - p.z;
        const d = Math.hypot(dx, dz);
        if (d > 1e-4) target = Math.atan2(dx, dz);
        if (d <= move) {
          p.set(tx, 0, tz);
          move -= d;
          this.leg++;
        } else {
          p.x += (dx / d) * move;
          p.z += (dz / d) * move;
          move = 0;
        }
      }
      if (this.leg >= this.path.length) {
        if (this.phase === 'enter') {
          this.phase = 'stand';
          this.walk.fadeOut(0.35);
          this.idle.reset().fadeIn(0.35).play();
        } else {
          this.phase = 'gone';
        }
      }
    }
    if (this.phase === 'stand') target = Math.atan2(camera.x - p.x, camera.z - p.z);
    let diff = target - this.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.heading += diff * Math.min(1, V.turnSpeed * dt);
    this.root.rotation.y = this.heading;
    return Math.hypot(p.x - DOOR_POINT.x, p.z - DOOR_POINT.z);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    for (const m of this.materials) m.dispose();
    this.root.removeFromParent();
  }
}

export interface VisitorLabel {
  mailId: string;
  text: string;
  anchor: Vector3;
}

export class Visitors {
  readonly root = new Group();
  private templates: Promise<{
    bodies: Map<BodyKind, Template>;
    hair: Map<string, SkinnedMesh[]>;
    clips: Map<string, AnimationClip>;
  }> | null = null;
  private current: Visitor | null = null;
  private wanted: { call: OfficeVisitorCall; snap: OfficeSnapshot } | null = null;
  private loadingId = '';
  private readonly hitGeo = new BoxGeometry(0.6, 1.8, 0.45);
  private doorAngle = 0;
  private disposed = false;

  constructor(
    private readonly assets: Assets,
    private readonly door: Object3D,
    private readonly castShadow: boolean,
    private readonly onReady: () => void,
  ) {
    this.root.name = 'visitors';
  }

  private load() {
    this.templates ??= Promise.all([
      this.assets.model('assets/office/people.glb'),
      this.assets.model('assets/office/anims.glb'),
    ]).then(([people, anims]) => {
      people.scene.updateMatrixWorld(true);
      restoreBoneNames(people);
      const bodies = new Map<BodyKind, Template>();
      for (const kind of Object.keys(BODIES) as BodyKind[]) {
        const node = people.scene.getObjectByName(BODIES[kind].node);
        if (!node) throw new Error(`people.glb is missing ${BODIES[kind].node}`);
        const boneNames = new Set<string>();
        node.traverse((o) => {
          if ((o as Bone).isBone) boneNames.add(o.name);
        });
        bodies.set(kind, { kind, body: node, boneNames });
      }
      const hair = new Map<string, SkinnedMesh[]>();
      for (const id of ['hair_buzzed', 'hair_simpleparted', 'hair_long', 'hair_buns', 'hair_beard']) {
        const list: SkinnedMesh[] = [];
        people.scene.getObjectByName(id)?.traverse((o) => {
          if ((o as SkinnedMesh).isSkinnedMesh) list.push(o as SkinnedMesh);
        });
        hair.set(id, list);
      }
      const bones = bodies.get('m')?.boneNames ?? new Set<string>();
      const clips = new Map<string, AnimationClip>();
      for (const clip of anims.animations) {
        const tracks = clip.tracks.filter((t) => {
          const [node, prop] = splitTrack(t.name);
          if (!bones.has(node)) return false;
          return prop === 'quaternion' || (prop === 'position' && /pelvis/i.test(node));
        });
        clips.set(clip.name, new AnimationClip(clip.name, clip.duration, tracks));
      }
      return { bodies, hair, clips };
    });
    return this.templates;
  }

  /** Shows who is visiting now. A different visitor first sends the current one out. */
  set(call: OfficeVisitorCall | null, snap: OfficeSnapshot): void {
    if (call && this.current && this.current.call.mailId === call.mailId && this.current.phase !== 'leave') return;
    this.wanted = call ? { call, snap } : null;
    if (this.current && this.current.phase !== 'gone') {
      if (!call || this.current.call.mailId !== call.mailId) this.current.leave();
      this.onReady();
      return;
    }
    this.spawn();
  }

  private spawn(): void {
    const want = this.wanted;
    if (!want || this.current || this.loadingId === want.call.mailId) return;
    this.loadingId = want.call.mailId;
    this.load()
      .then((t) => {
        this.loadingId = '';
        if (this.disposed || this.current || this.wanted?.call.mailId !== want.call.mailId) return;
        const outfit = outfitFor(want.call, want.snap);
        const template = t.bodies.get(outfit.body);
        if (!template) return;
        this.current = new Visitor(want.call, template, t.hair, t.clips, outfit, this.hitGeo, this.castShadow);
        this.root.add(this.current.root);
        this.onReady();
      })
      .catch((err: unknown) => {
        this.loadingId = '';
        console.warn('office: visitors unavailable', err);
      });
  }

  /** Advances walking and the door. Returns true while anything is moving. */
  update(dt: number, camera: Vector3): boolean {
    let moving = false;
    let doorTarget = 0;
    const v = this.current;
    if (v) {
      const doorDist = v.step(dt, camera);
      moving = true;
      if (v.phase !== 'stand' && doorDist < 1.7) doorTarget = DOOR_OPEN;
      if (v.phase === 'gone') {
        v.dispose();
        this.current = null;
        this.spawn();
      }
    }
    const d = doorTarget - this.doorAngle;
    if (Math.abs(d) > 1e-3) {
      this.doorAngle += d * Math.min(1, dt * 4);
      this.door.rotation.y = this.doorAngle;
      moving = true;
    }
    return moving;
  }

  hits(): Object3D[] {
    return this.current && this.current.phase !== 'leave' ? [this.current.hit] : [];
  }

  label(): VisitorLabel | null {
    const v = this.current;
    if (!v || v.phase !== 'stand') return null;
    const look = ROLES[v.call.role] ?? ROLES.reporter;
    return { mailId: v.call.mailId, text: `${look.label}: ${v.call.title}`, anchor: v.root.position.clone().setY(2.05) };
  }

  dispose(): void {
    this.disposed = true;
    this.current?.dispose();
    this.current = null;
    this.hitGeo.dispose();
  }
}
