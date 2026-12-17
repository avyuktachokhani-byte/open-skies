/**
 * Turns a CockpitLayout into three.js objects:
 *   - the SHELL: cab + static structure + visible airframe, one vertex-coloured mesh (1 draw call);
 *   - one mesh per instrument SURFACE, textured with that surface's canvas (the painters draw
 *     on it; CockpitSystem uploads it at the surface's refresh rate);
 *   - one mesh per moving PART, hung from a chain of joints (one joint per motion);
 *   - one mesh for all LABELS, drawn once into a shared atlas texture.
 * Everything is in the cockpit frame (frames.ts). `dispose()` releases every GPU resource.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  SRGBColorSpace,
  type Material,
} from 'three';
import { font } from '../instruments/draw';
import type { CockpitLayout, FaceSpec, LabelSpec, PartSpec, SurfaceSpec } from '../layouts/types';
import { facetNormal, facetPoint } from '../layouts/types';
import { buildCab } from './cab';
import { MeshKit } from './kit';

export interface BuiltSurface {
  spec: SurfaceSpec;
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  texture: CanvasTexture;
  material: MeshLambertMaterial | MeshBasicMaterial;
  /** Self-lit displays (true) or printed dials lit by the cockpit light (false). */
  selfLit: boolean;
  /** Seconds until the next repaint is due. */
  dueInS: number;
  /** Readings key of the last paint ('' = never painted). */
  lastKey: string;
  paints: number;
}

export interface BuiltPart {
  spec: PartSpec;
  /** One joint per motion, outermost first. */
  joints: Object3D[];
  /** Latest motion amounts (radians or metres), for tests. */
  amounts: number[];
}

export interface BuiltCockpit {
  layout: CockpitLayout;
  root: Group;
  shellMaterial: MeshLambertMaterial;
  labelMaterial: MeshLambertMaterial | null;
  surfaces: BuiltSurface[];
  parts: BuiltPart[];
  /**
   * The helmet-mounted display quad, in CAMERA space (the cockpit system parents it to the
   * camera); its surface is the last entry of `surfaces`.
   */
  hmd: Mesh | null;
  /** Triangles in the shell, parts and faces. */
  triangles: number;
  dispose(): void;
}

/** Faces are lifted this far off their panel so they never z-fight with it, metres. */
const FACE_LIFT_M = 0.0015;
const DISC_SEGMENTS = 40;
/** Pixel height of a label line in the atlas. */
const LABEL_PX = 48;
const ATLAS_WIDTH = 1024;

function faceGeometry(face: FaceSpec, canvasWidth: number, canvasHeight: number, out: { pos: number[]; uv: number[]; normal: number[] }): void {
  const [rx, ry, rw, rh] = face.rect;
  const n = facetNormal(face.facet);
  const uvOf = (px: number, py: number): [number, number] => [px / canvasWidth, 1 - py / canvasHeight];
  const push = (u: number, v: number, px: number, py: number) => {
    const p = facetPoint(face.facet, face.u + u, face.v + v, FACE_LIFT_M);
    out.pos.push(p[0], p[1], p[2]);
    out.normal.push(n[0], n[1], n[2]);
    const [tu, tv] = uvOf(px, py);
    out.uv.push(tu, tv);
  };
  if (face.shape === 'circle') {
    const radius = face.width / 2;
    const cxPx = rx + rw / 2;
    const cyPx = ry + rh / 2;
    for (let i = 0; i < DISC_SEGMENTS; i += 1) {
      const a0 = (i / DISC_SEGMENTS) * Math.PI * 2;
      const a1 = ((i + 1) / DISC_SEGMENTS) * Math.PI * 2;
      push(0, 0, cxPx, cyPx);
      push(Math.cos(a0) * radius, Math.sin(a0) * radius, cxPx + (Math.cos(a0) * rw) / 2, cyPx - (Math.sin(a0) * rh) / 2);
      push(Math.cos(a1) * radius, Math.sin(a1) * radius, cxPx + (Math.cos(a1) * rw) / 2, cyPx - (Math.sin(a1) * rh) / 2);
    }
    return;
  }
  const hw = face.width / 2;
  const hh = face.height / 2;
  // Two triangles, counter-clockwise seen from the pilot.
  push(-hw, -hh, rx, ry + rh);
  push(hw, -hh, rx + rw, ry + rh);
  push(hw, hh, rx + rw, ry);
  push(-hw, -hh, rx, ry + rh);
  push(hw, hh, rx + rw, ry);
  push(-hw, hh, rx, ry);
}

function texturedGeometry(data: { pos: number[]; uv: number[]; normal: number[] }): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(data.pos), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(data.normal), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(data.uv), 2));
  geometry.computeBoundingSphere();
  return geometry;
}

function canvasTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 4;
  return texture;
}

interface PlacedLabel {
  label: LabelSpec;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Packs the labels into rows of an atlas canvas and draws them. */
function drawLabelAtlas(labels: readonly LabelSpec[], createCanvas: (w: number, h: number) => HTMLCanvasElement): { canvas: HTMLCanvasElement; placed: PlacedLabel[] } {
  const measureCanvas = createCanvas(8, 8);
  const measure = measureCanvas.getContext('2d');
  if (measure === null) {
    throw new Error('2D canvas is unavailable');
  }
  const placed: PlacedLabel[] = [];
  const lineH = Math.round(LABEL_PX * 1.4);
  let x = 0;
  let y = 0;
  for (const label of labels) {
    measure.font = font(LABEL_PX, label.bold === false ? 'normal' : 'bold');
    const w = Math.ceil(measure.measureText(label.text).width + LABEL_PX * 0.5);
    if (x + w > ATLAS_WIDTH) {
      x = 0;
      y += lineH;
    }
    placed.push({ label, x, y, w, h: lineH });
    x += w + 2;
  }
  const height = 2 ** Math.ceil(Math.log2(Math.max(64, y + lineH)));
  const canvas = createCanvas(ATLAS_WIDTH, height);
  const g = canvas.getContext('2d');
  if (g === null) {
    throw new Error('2D canvas is unavailable');
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const p of placed) {
    if (p.label.background !== undefined) {
      g.fillStyle = p.label.background;
      g.fillRect(p.x, p.y, p.w, p.h);
    }
    g.font = font(LABEL_PX, p.label.bold === false ? 'normal' : 'bold');
    g.fillStyle = p.label.color;
    g.fillText(p.label.text, p.x + p.w / 2, p.y + p.h / 2 + 2);
  }
  return { canvas, placed };
}

function labelGeometry(placed: readonly PlacedLabel[], atlasWidth: number, atlasHeight: number): BufferGeometry {
  const data = { pos: [] as number[], uv: [] as number[], normal: [] as number[] };
  for (const p of placed) {
    const { label } = p;
    // The cap height is about 0.7 of the font size; the line box is 1.4 font sizes.
    const h = (label.height / 0.7) * 1.4;
    const w = (h * p.w) / p.h;
    const face: FaceSpec = {
      id: label.text,
      roles: [],
      rect: [p.x, p.y, p.w, p.h],
      facet: label.facet,
      u: label.u,
      v: label.v,
      width: w,
      height: h,
      shape: 'rect',
    };
    faceGeometry(face, atlasWidth, atlasHeight, data);
  }
  // Labels sit a little above the faces they may overlap.
  return texturedGeometry(data);
}

/**
 * Builds the cockpit.
 * @param createCanvas makes a canvas of a given size (document.createElement in the browser).
 */
export function buildCockpit(layout: CockpitLayout, createCanvas: (w: number, h: number) => HTMLCanvasElement): BuiltCockpit {
  const root = new Group();
  root.name = `cockpit-${layout.aircraft}`;
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const textures: CanvasTexture[] = [];
  let triangles = 0;

  // Shell.
  const kit = new MeshKit();
  buildCab(kit, layout.cab);
  layout.build(kit);
  const shellGeometry = kit.toGeometry();
  triangles += kit.triangles;
  // Double-sided: the cab is seen from inside and the visible airframe from outside.
  const shellMaterial = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  geometries.push(shellGeometry);
  materials.push(shellMaterial);
  const shell = new Mesh(shellGeometry, shellMaterial);
  shell.name = 'shell';
  root.add(shell);

  // Instrument surfaces.
  const surfaces: BuiltSurface[] = [];
  for (const spec of layout.surfaces) {
    const canvas = createCanvas(spec.canvasWidth, spec.canvasHeight);
    const context = canvas.getContext('2d');
    if (context === null) {
      throw new Error('2D canvas is unavailable');
    }
    const texture = canvasTexture(canvas);
    const selfLit = spec.painter !== 'analog' && spec.painter !== 'flanker';
    const material =
      spec.transparent === true
        ? // HUD combiner: collimated light on clear glass, added to the world behind it.
          new MeshBasicMaterial({ map: texture, toneMapped: false, transparent: true, depthWrite: false, side: DoubleSide })
        : selfLit
          ? new MeshBasicMaterial({ map: texture, toneMapped: false })
          : new MeshLambertMaterial({ map: texture, emissiveMap: texture, emissive: new Color(0xffe8c0), emissiveIntensity: 0 });
    const data = { pos: [] as number[], uv: [] as number[], normal: [] as number[] };
    for (const face of spec.faces) {
      faceGeometry(face, spec.canvasWidth, spec.canvasHeight, data);
    }
    const geometry = texturedGeometry(data);
    triangles += data.pos.length / 9;
    geometries.push(geometry);
    materials.push(material);
    textures.push(texture);
    const mesh = new Mesh(geometry, material);
    mesh.name = `surface-${spec.id}`;
    if (spec.transparent === true) {
      mesh.renderOrder = 2;
    }
    root.add(mesh);
    surfaces.push({ spec, canvas, context, texture, material, selfLit, dueInS: 0, lastKey: '', paints: 0 });
  }

  // Helmet-mounted display: a quad 1 m ahead of the eyes in camera space, drawn over everything.
  let hmd: Mesh | null = null;
  if (layout.hmd !== undefined) {
    const h = layout.hmd;
    const width = 2 * Math.tan((h.widthDeg * Math.PI) / 360);
    const height = 2 * Math.tan((h.heightDeg * Math.PI) / 360);
    const spec: SurfaceSpec = {
      id: 'hmd',
      painter: h.painter,
      canvasWidth: h.canvasWidth,
      canvasHeight: h.canvasHeight,
      hz: h.hz,
      transparent: true,
      faces: [
        {
          id: h.face,
          roles: [],
          rect: [0, 0, h.canvasWidth, h.canvasHeight],
          facet: { centre: [0, 0, -1], right: [1, 0, 0], up: [0, 1, 0], width, height },
          u: 0,
          v: 0,
          width,
          height,
          shape: 'rect',
        },
      ],
    };
    const canvas = createCanvas(spec.canvasWidth, spec.canvasHeight);
    const context = canvas.getContext('2d');
    if (context === null) {
      throw new Error('2D canvas is unavailable');
    }
    const texture = canvasTexture(canvas);
    const material = new MeshBasicMaterial({ map: texture, toneMapped: false, transparent: true, depthTest: false, depthWrite: false });
    const data = { pos: [] as number[], uv: [] as number[], normal: [] as number[] };
    faceGeometry(spec.faces[0], spec.canvasWidth, spec.canvasHeight, data);
    const geometry = texturedGeometry(data);
    triangles += data.pos.length / 9;
    geometries.push(geometry);
    materials.push(material);
    textures.push(texture);
    hmd = new Mesh(geometry, material);
    hmd.name = 'hmd';
    hmd.renderOrder = 10;
    hmd.frustumCulled = false;
    surfaces.push({ spec, canvas, context, texture, material, selfLit: true, dueInS: 0, lastKey: '', paints: 0 });
  }

  // Moving parts.
  const parts: BuiltPart[] = [];
  for (const spec of layout.parts) {
    const partKit = new MeshKit();
    spec.build(partKit);
    const geometry = partKit.toGeometry();
    triangles += partKit.triangles;
    geometries.push(geometry);
    const pivot = new Object3D();
    pivot.name = `part-${spec.id}`;
    pivot.position.set(spec.pivot[0], spec.pivot[1], spec.pivot[2]);
    root.add(pivot);
    const joints: Object3D[] = [];
    let parent: Object3D = pivot;
    for (let i = 0; i < spec.motions.length; i += 1) {
      const joint = new Object3D();
      parent.add(joint);
      joints.push(joint);
      parent = joint;
    }
    const mesh = new Mesh(geometry, shellMaterial);
    mesh.name = `part-mesh-${spec.id}`;
    parent.add(mesh);
    parts.push({ spec, joints, amounts: spec.motions.map(() => 0) });
  }

  // Labels.
  let labelMaterial: MeshLambertMaterial | null = null;
  if (layout.labels.length > 0) {
    const { canvas, placed } = drawLabelAtlas(layout.labels, createCanvas);
    const texture = canvasTexture(canvas);
    textures.push(texture);
    labelMaterial = new MeshLambertMaterial({
      map: texture,
      transparent: true,
      alphaTest: 0.08,
      depthWrite: false,
      emissiveMap: texture,
      emissive: new Color(0xffe8c0),
      emissiveIntensity: 0,
    });
    materials.push(labelMaterial);
    const geometry = labelGeometry(placed, canvas.width, canvas.height);
    triangles += placed.length * 2;
    geometries.push(geometry);
    const mesh = new Mesh(geometry, labelMaterial);
    mesh.name = 'labels';
    mesh.renderOrder = 1;
    root.add(mesh);
  }

  return {
    layout,
    root,
    shellMaterial,
    labelMaterial,
    surfaces,
    parts,
    hmd,
    triangles,
    dispose() {
      root.removeFromParent();
      hmd?.removeFromParent();
      for (const geometry of geometries) {
        geometry.dispose();
      }
      for (const material of materials) {
        material.dispose();
      }
      for (const texture of textures) {
        texture.dispose();
      }
    },
  };
}
