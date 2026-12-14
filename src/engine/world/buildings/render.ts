/**
 * Draws building meshes with Cesium: one `Primitive` per mesh chunk, positions in the tile frame
 * and the frame placed on the globe by the primitive's model matrix (relative-to-centre
 * rendering: the GPU only sees metres from the tile centre, so nothing jitters).
 *
 * The appearance is our own: Cesium's stock appearances light geometry from the eye (a
 * headlight), whereas buildings must be lit by the sun. Facades get direct sunlight by Lambert,
 * sky light that is stronger on roofs, dim night light, and the same atmospheric fog the globe
 * and models get. Shadows are cast and received through Cesium's shadow map when the quality
 * tier turns shadows on.
 */
import {
  Appearance,
  BoundingSphere,
  Cartesian3,
  ComponentDatatype,
  CullFace,
  Geometry,
  GeometryAttribute,
  GeometryAttributes,
  GeometryInstance,
  Matrix4,
  Primitive,
  PrimitiveType,
  ShadowMode,
} from 'cesium';
import type { MeshChunk } from './build';
import type { TileFrame } from './tiles';

const VERTEX_SHADER = /* glsl */ `
in vec3 position;
in vec3 normal;
in vec4 color;
in float batchId;

out vec3 v_positionEC;
out vec3 v_normalEC;
out vec3 v_upEC;
out vec4 v_color;
out vec3 v_positionWC;
out vec3 v_rayleighColor;
out vec3 v_mieColor;
out float v_atmosphereOpacity;

void main()
{
    vec4 p = vec4(position, 1.0);
    v_positionEC = (czm_modelView * p).xyz;
    v_normalEC = czm_normal * normal;
    // The tile frame's z axis is the local vertical.
    v_upEC = czm_normal * vec3(0.0, 0.0, 1.0);
    v_color = color;
    v_positionWC = (czm_model * p).xyz;
    vec3 lightDirection = czm_getDynamicAtmosphereLightDirection(v_positionWC, czm_atmosphereDynamicLighting);
    czm_computeGroundAtmosphereScattering(v_positionWC, lightDirection, v_rayleighColor, v_mieColor, v_atmosphereOpacity);
    gl_Position = czm_modelViewProjection * p;
}
`;

const FRAGMENT_SHADER = /* glsl */ `
in vec3 v_positionEC;
in vec3 v_normalEC;
in vec3 v_upEC;
in vec4 v_color;
in vec3 v_positionWC;
in vec3 v_rayleighColor;
in vec3 v_mieColor;
in float v_atmosphereOpacity;

void main()
{
    vec3 normalEC = normalize(v_normalEC);
    vec3 upEC = normalize(v_upEC);
    vec3 toSun = czm_lightDirectionEC;
    // Sine of the sun's elevation at this building.
    float sunHeight = dot(upEC, toSun);
    float daylight = smoothstep(-0.15, 0.1, sunHeight);
    float direct = max(dot(normalEC, toSun), 0.0) * smoothstep(-0.03, 0.08, sunHeight);
    // Sky and bounce light: a roof sees the whole sky, a wall half of it plus the lit street.
    float skyView = 0.5 + 0.5 * dot(normalEC, upEC);
    vec3 ambient = mix(vec3(0.09, 0.1, 0.13), vec3(0.50, 0.53, 0.58), daylight) * (0.7 + 0.3 * skyView);
    vec3 colour = v_color.rgb * (ambient + czm_lightColor * direct * 0.6);

    // Atmospheric fog, as the globe and models get it.
    vec3 lightDirection = czm_getDynamicAtmosphereLightDirection(v_positionWC, czm_atmosphereDynamicLighting);
    vec3 rayleigh = czm_applyHSBShift(v_rayleighColor, czm_atmosphereHsbShift, true);
    vec3 mie = czm_applyHSBShift(v_mieColor, czm_atmosphereHsbShift, true);
    vec3 fogColor = czm_computeAtmosphereColor(v_positionWC, lightDirection, rayleigh, mie, v_atmosphereOpacity).rgb;
    if (czm_atmosphereDynamicLighting != 0.0) {
        fogColor *= clamp(dot(normalize(czm_viewerPositionWC), lightDirection), czm_fogMinimumBrightness, 1.0);
    }
#ifndef HDR
    fogColor = czm_inverseGamma(czm_pbrNeutralTonemapping(fogColor));
#endif
    colour = czm_fog(length(v_positionEC), colour, fogColor, czm_fogVisualDensityScalar);
    out_FragColor = vec4(colour, 1.0);
}
`;

/** The appearance every building primitive shares (opaque, closed: back faces are culled). */
export function createBuildingsAppearance(): Appearance {
  return new Appearance({
    translucent: false,
    closed: true,
    vertexShaderSource: VERTEX_SHADER,
    fragmentShaderSource: FRAGMENT_SHADER,
    renderState: {
      depthTest: { enabled: true },
      depthMask: true,
      cull: { enabled: true, face: CullFace.BACK },
    },
  });
}

/** Matrix from the tile frame (east, north, up metres) to ECEF. */
export function tileModelMatrix(frame: TileFrame): Matrix4 {
  const m = frame.enu;
  const [ox, oy, oz] = frame.origin;
  // Matrix4's constructor takes rows; the columns are the east, north and up axes and the origin.
  return new Matrix4(m[0], m[3], m[6], ox, m[1], m[4], m[7], oy, m[2], m[5], m[8], oz, 0, 0, 0, 1);
}

export function shadowModeFor(shadows: boolean): ShadowMode {
  return shadows ? ShadowMode.ENABLED : ShadowMode.DISABLED;
}

/**
 * A primitive for one mesh chunk. Built synchronously on its first render: the arrays are
 * ready-made, so Cesium only copies them into GPU buffers (no geometry processing).
 */
export function createChunkPrimitive(
  chunk: MeshChunk,
  modelMatrix: Matrix4,
  appearance: Appearance,
  shadows: ShadowMode,
): Primitive {
  const attributes = new GeometryAttributes();
  attributes.position = new GeometryAttribute({
    componentDatatype: ComponentDatatype.FLOAT,
    componentsPerAttribute: 3,
    values: chunk.positions,
  });
  attributes.normal = new GeometryAttribute({
    componentDatatype: ComponentDatatype.BYTE,
    componentsPerAttribute: 3,
    normalize: true,
    values: chunk.normals,
  });
  attributes.color = new GeometryAttribute({
    componentDatatype: ComponentDatatype.UNSIGNED_BYTE,
    componentsPerAttribute: 4,
    normalize: true,
    values: chunk.colours,
  });
  const [cx, cy, cz, radius] = chunk.boundingSphere;
  const geometry = new Geometry({
    attributes,
    indices: chunk.indices,
    primitiveType: PrimitiveType.TRIANGLES,
    boundingSphere: new BoundingSphere(new Cartesian3(cx, cy, cz), radius),
  });
  return new Primitive({
    geometryInstances: new GeometryInstance({ geometry }),
    appearance,
    modelMatrix,
    asynchronous: false,
    compressVertices: false,
    vertexCacheOptimize: false,
    interleave: false,
    releaseGeometryInstances: true,
    allowPicking: false,
    cull: true,
    shadows,
  });
}
