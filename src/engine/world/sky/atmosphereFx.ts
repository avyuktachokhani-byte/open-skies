/**
 * One full-screen post-process pass that gives the picture its weather and time of day:
 *   - aerial perspective: distance haze by Koschmieder's law (extinction 3.912 / visibility),
 *     with a hazy boundary layer under clearer air (the haze thins as the line of sight climbs
 *     out of it, so mountain tops and the zenith stay clear while the horizon goes milky);
 *   - cloud: the line of sight's path through a cloud slab (the overcast deck) and through the
 *     cumulus cloud the camera is in, so flying into cloud whites out the view;
 *   - grade: night darkening with a blue tint, dusk warmth, overcast greying.
 * It reads the scene's depth buffer, so it fogs terrain, buildings, landmarks and aircraft
 * alike. Cost: one texture fetch of colour and one of depth per pixel.
 */
import { Cartesian3, Cartesian4, PostProcessStage, type PostProcessStageCollection } from 'cesium';

const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D colorTexture;
uniform sampler2D depthTexture;
uniform vec3 u_upEC;
uniform vec3 u_hazeColor;
uniform vec4 u_haze;
uniform vec4 u_cloud;
uniform vec3 u_cloudColor;
uniform vec3 u_grade;
uniform float u_desaturate;

in vec2 v_textureCoordinates;

// Length of the first d metres of a ray (vertical rate s = sin(elevation)) spent below a
// horizontal plane 'top' metres above the camera.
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
  vec4 eye = czm_windowToEyeCoordinates(gl_FragCoord.xy, rawDepth);
  eye /= eye.w;
  vec3 ray = eye.xyz;
  float len = length(ray);
  vec3 dir = len > 0.0 ? ray / len : vec3(0.0, 0.0, -1.0);
  float s = dot(dir, u_upEC);
  float d = sky ? u_haze.w : len;

  float inHaze = pathBelow(u_haze.z, s, d);
  // The sky already shows the clear air above (Cesium's sky atmosphere): only the hazy layer
  // still between the camera and the sky veils it, a little less than it veils the ground.
  float tau = sky ? 0.7 * u_haze.x * inHaze : u_haze.x * inHaze + u_haze.y * (d - inHaze);
  float cloudPath = pathBelow(u_cloud.z, s, d) - pathBelow(u_cloud.y, s, d);
  float tauCloud = u_cloud.x * cloudPath + u_cloud.w * min(d, 600.0);

  vec3 c = color.rgb;
  c = mix(c, u_hazeColor, 1.0 - exp(-tau));
  c = mix(c, u_cloudColor, 1.0 - exp(-tauCloud));
  float luminance = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, vec3(luminance), u_desaturate);
  out_FragColor = vec4(c * u_grade, color.a);
}
`;

/** Everything the pass needs for one frame. Distances in metres, extinctions in 1/m. */
export interface AtmosphereFxParams {
  /** Local "up" in the camera's eye coordinates (unit vector). */
  upEC: { x: number; y: number; z: number };
  hazeColor: [number, number, number];
  /** Extinction inside the hazy boundary layer. */
  hazeExtinction: number;
  /** Extinction above it. */
  aloftExtinction: number;
  /** Top of the haze layer, metres above (+) or below (-) the camera. */
  hazeTopAboveCameraM: number;
  /** Path length the sky is treated as having, metres. */
  skyDistanceM: number;
  /** Extinction inside the cloud slab (0 = no slab). */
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
    hazeColor: [0.75, 0.8, 0.88],
    hazeExtinction: 0,
    aloftExtinction: 0,
    hazeTopAboveCameraM: 0,
    skyDistanceM: 0,
    slabExtinction: 0,
    slabBottomAboveCameraM: 0,
    slabTopAboveCameraM: 0,
    localCloudExtinction: 0,
    cloudColor: [0.8, 0.8, 0.82],
    grade: [1, 1, 1],
    desaturate: 0,
  };
}

/** Koschmieder: extinction coefficient (1/m) for a meteorological visibility (2 % contrast). */
export function extinctionForVisibility(visibilityM: number): number {
  return 3.912 / Math.max(visibilityM, 1);
}

export class AtmosphereFx {
  readonly params: AtmosphereFxParams = createAtmosphereFxParams();
  private readonly stage: PostProcessStage;

  constructor(private readonly stages: PostProcessStageCollection) {
    const p = this.params;
    // Uniform values are read from `params` every frame, through objects reused frame to frame.
    const up = new Cartesian3();
    const haze = new Cartesian3();
    const hazeLayer = new Cartesian4();
    const cloud = new Cartesian4();
    const cloudColor = new Cartesian3();
    const grade = new Cartesian3();
    this.stage = new PostProcessStage({
      name: 'open-skies-atmosphere',
      fragmentShader: FRAGMENT_SHADER,
      uniforms: {
        u_upEC: () => Cartesian3.fromElements(p.upEC.x, p.upEC.y, p.upEC.z, up),
        u_hazeColor: () => Cartesian3.fromElements(p.hazeColor[0], p.hazeColor[1], p.hazeColor[2], haze),
        u_haze: () =>
          Cartesian4.fromElements(p.hazeExtinction, p.aloftExtinction, p.hazeTopAboveCameraM, p.skyDistanceM, hazeLayer),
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
