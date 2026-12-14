/**
 * SEAM: the one place where gameplay subsystems are attached to a freshly created Engine.
 *
 * Today there is no aircraft, so the only subsystem is the pre-flight idle camera. The flight
 * phase replaces the body of `registerGameSystems`: register input, the flight model, ground
 * probing, the aircraft renderers and the chase / cockpit cameras here (in that order; see
 * the ordering note in src/engine/Engine.ts) and drop the idle camera.
 *
 * This module is loaded with the engine chunk (it imports Cesium), never during server rendering.
 */
import type { Engine } from '@/engine/Engine';
import { IdleOrbitCamera } from '@/engine/world/IdleOrbitCamera';
import { IDLE_CAMERA } from '@/lib/config';

export function registerGameSystems(engine: Engine): void {
  engine.register(new IdleOrbitCamera(engine.viewer.camera, IDLE_CAMERA));
}
