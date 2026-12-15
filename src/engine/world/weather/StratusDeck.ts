/**
 * The overcast deck: two cloud surfaces around the player, a grey textured underside at the
 * cloud base and a bright, lumpy top at the cloud tops, with the inside handled by the
 * atmosphere pass (sky/atmosphereFx.ts) as a white-out. Each surface is a Cesium rectangle
 * about 250 km across at a fixed height, drawn with a procedural (fractal noise) material so it
 * has texture, re-centred under the player as they travel. Mountains higher than the deck
 * poke through it (the globe depth-tests against it).
 *
 * The noise pattern is anchored to latitude / longitude, not to the rectangle, so re-centring
 * does not make the clouds jump.
 */
import {
  Cartesian4,
  Color,
  EllipsoidSurfaceAppearance,
  GeometryInstance,
  Material,
  Primitive,
  Rectangle,
  RectangleGeometry,
  ShadowMode,
  type PrimitiveCollection,
} from 'cesium';
import type { Rgb } from '../sky/grading';

/** Half the deck's extent north-south, degrees (about 133 km). */
const HALF_SIZE_DEG = 1.2;
/** Re-centre when the player is this far from the deck's centre, degrees of latitude. */
const RECENTRE_DEG = 0.45;
/** Triangle size of the surfaces, radians (about 2 km: the sag of the chord stays under 0.1 m). */
const GRANULARITY_RAD = 0.0003;
/** The noise pattern repeats every this many degrees (keeps shader coordinates small). */
const PATTERN_PERIOD_DEG = 8;
/** Noise features per degree of latitude (one lump every 3-4 km). */
const FEATURES_PER_DEG = 32;

const MATERIAL_SOURCE = /* glsl */ `
uniform vec4 litColor;
uniform vec4 shadeColor;
uniform vec4 frame;
uniform float opacity;
uniform float lumpiness;

float deckHash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}

float deckNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(deckHash(i), deckHash(i + vec2(1.0, 0.0)), u.x),
             mix(deckHash(i + vec2(0.0, 1.0)), deckHash(i + vec2(1.0, 1.0)), u.x), u.y);
}

float deckFbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int octave = 0; octave < 5; octave++) {
    value += amplitude * deckNoise(p);
    p = p * 2.03 + vec2(17.0, 9.0);
    amplitude *= 0.5;
  }
  return value;
}

czm_material czm_getMaterial(czm_materialInput materialInput) {
  czm_material material = czm_getDefaultMaterial(materialInput);
  // frame.xy: pattern coordinates of the rectangle's south-west corner; frame.zw: its size.
  vec2 p = frame.xy + materialInput.st * frame.zw;
  float n = deckFbm(p);
  float shade = smoothstep(0.25, 0.75, n);
  material.diffuse = mix(shadeColor.rgb, litColor.rgb, mix(0.5, shade, lumpiness));
  material.alpha = opacity * smoothstep(0.0, 0.25, n + 0.2);
  return material;
}
`;

interface Surface {
  primitive: Primitive;
  material: Material;
}

export class StratusDeck {
  private bottom: Surface | null = null;
  private top: Surface | null = null;
  private centreLat = Number.NaN;
  private centreLon = Number.NaN;
  private baseM = Number.NaN;
  private topM = Number.NaN;
  private readonly frame = { x: 0, y: 0, z: 0, w: 0 };

  constructor(private readonly primitives: PrimitiveCollection) {}

  /** Ellipsoidal heights of the base and the tops, metres. */
  get baseHeight(): number {
    return this.baseM;
  }

  get topHeight(): number {
    return this.topM;
  }

  /**
   * Keeps the deck around the player at the given heights and colours.
   * @param bottomColour colour of the underside; @param topColour of the sunlit tops.
   */
  update(latDeg: number, lonDeg: number, baseM: number, topM: number, bottomColour: Rgb, topColour: Rgb): void {
    const recentre =
      this.bottom === null ||
      Math.abs(latDeg - this.centreLat) > RECENTRE_DEG ||
      Math.abs(wrap180(lonDeg - this.centreLon)) * Math.cos((latDeg * Math.PI) / 180) > RECENTRE_DEG ||
      Math.abs(baseM - this.baseM) > 25 ||
      Math.abs(topM - this.topM) > 25;
    if (recentre) {
      this.rebuild(latDeg, lonDeg, baseM, topM);
    }
    if (this.bottom !== null && this.top !== null) {
      setColour(this.bottom.material, 'litColor', bottomColour, 1);
      setColour(this.bottom.material, 'shadeColor', bottomColour, 0.82);
      setColour(this.top.material, 'litColor', topColour, 1);
      setColour(this.top.material, 'shadeColor', topColour, 0.72);
    }
  }

  dispose(): void {
    this.removeSurfaces();
  }

  private rebuild(latDeg: number, lonDeg: number, baseM: number, topM: number): void {
    this.removeSurfaces();
    this.centreLat = latDeg;
    this.centreLon = lonDeg;
    this.baseM = baseM;
    this.topM = topM;

    const south = Math.max(latDeg - HALF_SIZE_DEG, -89.5);
    const north = Math.min(latDeg + HALF_SIZE_DEG, 89.5);
    const cos = Math.max(Math.cos((latDeg * Math.PI) / 180), 0.05);
    const halfLon = Math.min(HALF_SIZE_DEG / cos, 60);
    const west = lonDeg - halfLon;
    const east = lonDeg + halfLon;

    // Pattern coordinates: degrees scaled to features, east-west shrunk by cos(lat) (quantised
    // so it does not change between nearby re-centrings), wrapped to a small period.
    const cosStep = Math.round(cos * 20) / 20 || 0.05;
    this.frame.x = wrapPeriod(west * cosStep) * FEATURES_PER_DEG;
    this.frame.y = wrapPeriod(south) * FEATURES_PER_DEG;
    this.frame.z = (east - west) * cosStep * FEATURES_PER_DEG;
    this.frame.w = (north - south) * FEATURES_PER_DEG;

    const rectangle = Rectangle.fromDegrees(west, south, east, north);
    this.bottom = this.createSurface(rectangle, baseM, 0.97, 0.35);
    this.top = this.createSurface(rectangle, topM, 0.995, 1);
  }

  private createSurface(rectangle: Rectangle, heightM: number, opacity: number, lumpiness: number): Surface {
    const material = new Material({
      translucent: true,
      fabric: {
        type: 'OpenSkiesCloudDeck',
        uniforms: {
          litColor: new Color(1, 1, 1, 1),
          shadeColor: new Color(0.8, 0.8, 0.8, 1),
          frame: new Cartesian4(this.frame.x, this.frame.y, this.frame.z, this.frame.w),
          opacity,
          lumpiness,
        },
        source: MATERIAL_SOURCE,
      },
    });
    const primitive = new Primitive({
      geometryInstances: new GeometryInstance({
        geometry: new RectangleGeometry({
          rectangle,
          height: heightM,
          granularity: GRANULARITY_RAD,
          vertexFormat: EllipsoidSurfaceAppearance.VERTEX_FORMAT,
        }),
      }),
      appearance: new EllipsoidSurfaceAppearance({
        material,
        aboveGround: true,
        flat: true,
        translucent: true,
        faceForward: true,
      }),
      asynchronous: false,
      shadows: ShadowMode.DISABLED,
    });
    this.primitives.add(primitive);
    return { primitive, material };
  }

  private removeSurfaces(): void {
    for (const surface of [this.bottom, this.top]) {
      if (surface !== null && !surface.primitive.isDestroyed()) {
        this.primitives.remove(surface.primitive);
      }
    }
    this.bottom = null;
    this.top = null;
  }
}

function setColour(material: Material, uniform: 'litColor' | 'shadeColor', colour: Rgb, factor: number): void {
  const target = (material.uniforms as Record<string, Color>)[uniform];
  target.red = colour[0] * factor;
  target.green = colour[1] * factor;
  target.blue = colour[2] * factor;
  target.alpha = 1;
}

function wrap180(degrees: number): number {
  return degrees - 360 * Math.floor((degrees + 180) / 360);
}

function wrapPeriod(degrees: number): number {
  return degrees - PATTERN_PERIOD_DEG * Math.floor(degrees / PATTERN_PERIOD_DEG);
}
