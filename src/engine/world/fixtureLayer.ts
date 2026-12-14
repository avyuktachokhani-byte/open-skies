/**
 * Draws the fixture world (see fixture.ts for the layout) and registers its collision boxes.
 */
import {
  BoxGeometry,
  Cartesian3,
  Color,
  ColorGeometryInstanceAttribute,
  GeometryInstance,
  GridImageryProvider,
  ImageryLayer,
  PerInstanceColorAppearance,
  Primitive,
  Rectangle,
  ShadowMode,
  SingleTileImageryProvider,
  Transforms,
} from 'cesium';
import { BoxCollisionSource } from './collision';
import { FIXTURE, FIXTURE_SOURCE_NAME, fixtureBoxes, fixturePoint } from './fixture';
import type { WorldLayer, WorldLayerContext } from './layers';

/** Metres per pixel of the painted runway. */
const RUNWAY_PIXEL_M = 1;

/** Paints the runway (asphalt, edge lines, dashed centreline, threshold bars), west end at the left. */
function paintRunway(): HTMLCanvasElement {
  const { runway } = FIXTURE;
  const length = (runway.eastEndEastM - runway.westEndEastM) / RUNWAY_PIXEL_M;
  const width = runway.widthM / RUNWAY_PIXEL_M;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(length);
  canvas.height = Math.round(width);
  const context = canvas.getContext('2d');
  if (context === null) {
    throw new Error('The fixture runway could not be painted: no 2D canvas context.');
  }
  context.fillStyle = '#3b3d40';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#f2f2ee';
  context.fillRect(0, 1, canvas.width, 1);
  context.fillRect(0, canvas.height - 2, canvas.width, 1);
  for (let x = 90; x < canvas.width - 90; x += 60) {
    context.fillRect(x, canvas.height / 2 - 0.5, 30, 1);
  }
  for (const start of [12, canvas.width - 12 - 30]) {
    for (let y = 5; y < canvas.height - 6; y += 4.5) {
      context.fillRect(start, y, 30, 2);
    }
  }
  return canvas;
}

/**
 * Draws the fixture scene and registers its collision boxes. Added by the World in the fixture
 * variant only (it is not in the WORLD_LAYERS registry).
 */
export class FixtureLayer implements WorldLayer {
  readonly name = 'fixture';
  private cleanup: (() => void)[] = [];

  start(ctx: WorldLayerContext): void {
    const { scene, imageryLayers } = ctx.viewer;

    // A tinted grid over the whole globe, so motion over the featureless ground is visible.
    const grid = new ImageryLayer(
      new GridImageryProvider({
        cells: 4,
        color: new Color(1, 1, 1, 0.35),
        glowColor: new Color(1, 1, 1, 0.05),
        glowWidth: 2,
        backgroundColor: Color.fromCssColorString('#5d7f4e'),
      }),
    );
    imageryLayers.add(grid);
    this.cleanup.push(() => imageryLayers.remove(grid, true));

    const { runway } = FIXTURE;
    const southWest = fixturePoint(runway.westEndEastM, -runway.widthM / 2);
    const northEast = fixturePoint(runway.eastEndEastM, runway.widthM / 2);
    const painted = paintRunway();
    const strip = new ImageryLayer(
      new SingleTileImageryProvider({
        url: painted.toDataURL('image/png'),
        tileWidth: painted.width,
        tileHeight: painted.height,
        rectangle: new Rectangle(southWest.lonRad, southWest.latRad, northEast.lonRad, northEast.latRad),
      }),
    );
    imageryLayers.add(strip);
    this.cleanup.push(() => imageryLayers.remove(strip, true));

    const boxes = fixtureBoxes();
    const solids = new Primitive({
      geometryInstances: boxes.map((solid) => {
        const height = solid.topM - solid.bottomM;
        const centre = Cartesian3.fromRadians(solid.lonRad, solid.latRad, solid.bottomM + height / 2);
        return new GeometryInstance({
          geometry: BoxGeometry.fromDimensions({
            dimensions: new Cartesian3(solid.sizeXM, solid.sizeYM, height),
            vertexFormat: PerInstanceColorAppearance.VERTEX_FORMAT,
          }),
          modelMatrix: Transforms.eastNorthUpToFixedFrame(centre),
          attributes: { color: ColorGeometryInstanceAttribute.fromColor(Color.fromCssColorString(solid.color)) },
        });
      }),
      appearance: new PerInstanceColorAppearance({ translucent: false, closed: true }),
      // Built on the main thread so the boxes exist from the first frame on.
      asynchronous: false,
      shadows: ShadowMode.ENABLED,
    });
    scene.primitives.add(solids);
    this.cleanup.push(() => {
      scene.primitives.remove(solids);
    });

    this.cleanup.push(ctx.ground.addSource(new BoxCollisionSource(FIXTURE_SOURCE_NAME, boxes)));
  }

  frame(): void {}

  dispose(): void {
    for (const undo of this.cleanup.splice(0).reverse()) {
      undo();
    }
  }
}
