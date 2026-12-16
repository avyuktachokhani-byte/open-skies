/**
 * One full-screen post-process pass that gives the picture its weather and time of day:
 *   - aerial perspective: haze by Koschmieder's law, integrated along each line of sight over the
 *     round Earth through a hazy boundary layer and the clear air above it (hazeOptics.ts has
 *     the model and a tested copy of the maths). The sky is hazed by the same air as the ground:
 *     thick along the horizon, thin at the zenith, continuous with view elevation and camera
 *     height, and the sky just above the horizon meets the haze on the most distant terrain;
 *   - cloud: the line of sight's path through a cloud slab (the overcast deck) and through the
 *     cumulus cloud the camera is in, so flying into cloud whites out the view;
 *   - grade: night darkening with a blue tint, dusk warmth, overcast greying;
 *   - dither: half an 8-bit step of noise, so smooth gradients (dusk skies, haze) do not show
 *     the steps of the 8-bit picture.
 * It reads the scene's depth buffer, so it fogs terrain, buildings, landmarks and aircraft
 * alike. Cost per pixel: one colour and one depth fetch; the sky two Chapman evaluations; a
 * surface 2 exponentials per 25 km of distance (one piece for everything within 25 km).
 *
 * Camera-dependent values (local up, camera height) are taken from the camera as it is rendered
 * (`updateCamera`, called by the sky system from the scene's preRender event), never from an
 * earlier state of it in the frame.
 */
import { Cartesian3, Cartesian4, PostProcessStage, type PostProcessStageCollection } from 'cesium';
import { MAX_EXPONENT, MAX_SEGMENTS, SEGMENT_M } from './hazeOptics';

/** Sky pixels count as this far away for the path through a cloud slab the camera is in, metres. */
const SKY_CLOUD_DISTANCE_M = 60_000;

const glslFloat = (value: number): string => (Number.isInteger(value) ? `${value}.0` : `${value}`);

const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D colorTexture;
uniform sampler2D depthTexture;
uniform vec3 u_upEC;
uniform vec3 u_hazeColor;
// x: camera distance from the Earth's centre; y: camera height above the haze reference;
// z: share of the clear-air layer added to the sky.
uniform vec4 u_view;
// x, y: extinction at the reference (1/m) and scale height (m) of the haze layer; z, w: of the clear air.
uniform vec4 u_haze;
uniform vec4 u_cloud;
uniform vec3 u_cloudColor;
uniform vec3 u_grade;
uniform float u_desaturate;

in vec2 v_textureCoordinates;

const float HALF_PI = 1.5707963;
const float MAX_EXPONENT = ${glslFloat(MAX_EXPONENT)};
const float SEGMENT_M = ${glslFloat(SEGMENT_M)};
const int MAX_SEGMENTS = ${MAX_SEGMENTS};
const float SKY_CLOUD_DISTANCE_M = ${glslFloat(SKY_CLOUD_DISTANCE_M)};

// Density relative to the reference ground, clamped against overflow.
float density(float a, float h) {
  return exp(min(-a / h, MAX_EXPONENT));
}

// Schuler's Chapman approximation, ray at or above the horizontal.
float chapmanUp(float r, float mu, float h) {
  float c = sqrt(HALF_PI * r / h);
  return c / ((c - 1.0) * mu + 1.0);
}

// Optical depth of a unit-extinction exponential layer out to space; mu < 0 dips past its lowest point first.
float depthToSpace(float r, float a, float mu, float h) {
  if (mu >= 0.0) {
    return h * density(a, h) * chapmanUp(r, mu, h);
  }
  float drop = r * mu * mu / (1.0 + sqrt(max(1.0 - mu * mu, 0.0)));
  float grazing = 2.0 * h * density(a - drop, h) * sqrt(HALF_PI * (r - drop) / h);
  return max(grazing - h * density(a, h) * chapmanUp(r, -mu, h), 0.0);
}

// Optical depths of two unit-extinction exponential layers (scale heights h) over the first d metres.
vec2 depthAlong(float r, float a, float mu, float d, vec2 h) {
  float pieces = clamp(ceil(d / SEGMENT_M), 1.0, float(MAX_SEGMENTS));
  float pieceM = d / pieces;
  vec2 total = vec2(0.0);
  float previousAltitude = a;
  vec2 previousDensity = vec2(density(a, h.x), density(a, h.y));
  for (int i = 1; i <= MAX_SEGMENTS; i++) {
    if (float(i) > pieces) {
      break;
    }
    float s = pieceM * float(i);
    float rise = 2.0 * r * mu * s + s * s;
    float altitude = a + rise / (r + sqrt(r * r + rise));
    vec2 nextDensity = vec2(density(altitude, h.x), density(altitude, h.y));
    // Integral of the exponential over the piece, by its series where the height hardly changes.
    vec2 x = vec2(altitude - previousAltitude) / h;
    vec2 small = vec2(lessThan(abs(x), vec2(1.0e-3)));
    vec2 exact = pieceM * (previousDensity - nextDensity) / mix(x, vec2(1.0), small);
    vec2 series = pieceM * previousDensity * (1.0 - 0.5 * x);
    total += mix(exact, series, small);
    previousAltitude = altitude;
    previousDensity = nextDensity;
  }
  return total;
}

// Length of the first d metres of a ray (vertical rate s) spent below a horizontal plane 'top'
// metres above the camera: the cloud slab the camera is in.
float pathBelow(float top, float s, float d) {
  if (abs(s) < 1.0e-4) {
    return top > 0.0 ? d : 0.0;
  }
  float t = top / s;
  if (s > 0.0) {
    return top > 0.0 ? clamp(t, 0.0, d) : 0.0;
  }
  return top > 0.0 ? d : clamp(d - t, 0.0, d);
}

void main(void) {
  vec4 color = texture(colorTexture, v_textureCoordinates);
  float rawDepth = texture(depthTexture, v_textureCoordinates).r;
  bool sky = rawDepth >= 1.0 || rawDepth <= 0.0;
  // The view ray through this pixel, taken on the near plane: there its direction is exact
  // (at the far plane, where the sky's depth would put it, 32-bit floats lose it).
  vec4 nearEC = czm_windowToEyeCoordinates(gl_FragCoord.xy, 0.0);
  vec3 dir = normalize(nearEC.xyz / nearEC.w);
  float mu = dot(dir, u_upEC);

  float tau;
  float d;
  if (sky) {
    d = SKY_CLOUD_DISTANCE_M;
    tau = u_haze.x * depthToSpace(u_view.x, u_view.y, mu, u_haze.y) +
      u_view.z * u_haze.z * depthToSpace(u_view.x, u_view.y, mu, u_haze.w);
  } else {
    vec4 eye = czm_windowToEyeCoordinates(gl_FragCoord.xy, rawDepth);
    d = length(eye.xyz / eye.w);
    tau = dot(u_haze.xz, depthAlong(u_view.x, u_view.y, mu, d, u_haze.yw));
  }
  float cloudPath = pathBelow(u_cloud.z, mu, d) - pathBelow(u_cloud.y, mu, d);
  float tauCloud = u_cloud.x * cloudPath + u_cloud.w * min(d, 600.0);

  vec3 c = color.rgb;
  c = mix(c, u_hazeColor, 1.0 - exp(-tau));
  c = mix(c, u_cloudColor, 1.0 - exp(-tauCloud));
  float luminance = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, vec3(luminance), u_desaturate);
  // Interleaved gradient noise (Jimenez 2014): +-half an 8-bit step.
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  out_FragColor = vec4(c * u_grade + (noise - 0.5) / 255.0, color.a);
}
`;

/** Everything the pass needs for one frame. Distances and heights in metres, extinctions in 1/m. */
export interface AtmosphereFxParams {
  /** Local "up" in the camera's eye coordinates (unit vector). */
  upEC: { x: number; y: number; z: number };
  /** Distance of the camera from the Earth's centre (hazeOptics.hazeViewpoint). */
  cameraRadiusM: number;
  /** Camera height above the haze's reference ground. */
  cameraAltitudeM: number;
  hazeColor: [number, number, number];
  /** Haze layer: extinction at the reference ground and scale height (hazeOptics.HazeProfile). */
  hazeExtinction: number;
  hazeScaleHeightM: number;
  /** Clear air: extinction at the reference ground and scale height. */
  aloftExtinction: number;
  aloftScaleHeightM: number;
  /** Share of the clear-air layer added over the sky (Cesium's sky already shows clear air). */
  skyAloftShare: number;
  /** Extinction inside the cloud slab (0 = not in a slab). */
  slabExtinction: number;
  slabBottomAboveCameraM: number;
  slabTopAboveCameraM: number;
  /** Extinction of the cumulus cloud around the camera (0 when outside every cloud). */
  localCloudExtinction: number;
  cloudColor: [number, number, number];
  /** Per-channel multiplier applied last (exposure x tint). */
  grade: [number, number, number];
  /** 0..1 blend towards grey. */
  desaturate: number;
}

export function createAtmosphereFxParams(): AtmosphereFxParams {
  return {
    upEC: { x: 0, y: 1, z: 0 },
    cameraRadiusM: 6_371_000,
    cameraAltitudeM: 0,
    hazeColor: [0.75, 0.8, 0.88],
    hazeExtinction: 0,
    hazeScaleHeightM: 1_000,
    aloftExtinction: 0,
    aloftScaleHeightM: 8_000,
    skyAloftShare: 0,
    slabExtinction: 0,
    slabBottomAboveCameraM: 0,
    slabTopAboveCameraM: 0,
    localCloudExtinction: 0,
    cloudColor: [0.8, 0.8, 0.82],
    grade: [1, 1, 1],
    desaturate: 0,
  };
}

export class AtmosphereFx {
  readonly params: AtmosphereFxParams = createAtmosphereFxParams();
  private readonly stage: PostProcessStage;

  constructor(private readonly stages: PostProcessStageCollection) {
    const p = this.params;
    // Uniform values are read from `params` every frame, through objects reused frame to frame.
    const up = new Cartesian3();
    const haze = new Cartesian3();
    const view = new Cartesian4();
    const hazeLayers = new Cartesian4();
    const cloud = new Cartesian4();
    const cloudColor = new Cartesian3();
    const grade = new Cartesian3();
    this.stage = new PostProcessStage({
      name: 'open-skies-atmosphere',
      fragmentShader: FRAGMENT_SHADER,
      uniforms: {
        u_upEC: () => Cartesian3.fromElements(p.upEC.x, p.upEC.y, p.upEC.z, up),
        u_hazeColor: () => Cartesian3.fromElements(p.hazeColor[0], p.hazeColor[1], p.hazeColor[2], haze),
        u_view: () => Cartesian4.fromElements(p.cameraRadiusM, p.cameraAltitudeM, p.skyAloftShare, 0, view),
        u_haze: () =>
          Cartesian4.fromElements(p.hazeExtinction, p.hazeScaleHeightM, p.aloftExtinction, p.aloftScaleHeightM, hazeLayers),
        u_cloud: () =>
          Cartesian4.fromElements(
            p.slabExtinction,
            p.slabBottomAboveCameraM,
            p.slabTopAboveCameraM,
            p.localCloudExtinction,
            cloud,
          ),
        u_cloudColor: () => Cartesian3.fromElements(p.cloudColor[0], p.cloudColor[1], p.cloudColor[2], cloudColor),
        u_grade: () => Cartesian3.fromElements(p.grade[0], p.grade[1], p.grade[2], grade),
        u_desaturate: () => p.desaturate,
      },
    });
    stages.add(this.stage);
  }

  dispose(): void {
    if (!this.stage.isDestroyed()) {
      // remove() also destroys the stage.
      this.stages.remove(this.stage);
    }
  }
}
