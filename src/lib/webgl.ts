/** WebGL capability probe used by the shell before any engine code is downloaded. */

export interface WebGLSupport {
  /** True when the browser can create a WebGL2 or WebGL1 context. */
  available: boolean;
  /** True when WebGL2 specifically is available (the engine prefers it and falls back to WebGL1). */
  webgl2: boolean;
}

function tryContext(canvas: HTMLCanvasElement, kind: 'webgl2' | 'webgl'): boolean {
  try {
    const gl = canvas.getContext(kind, { failIfMajorPerformanceCaveat: false });
    if (!gl) {
      return false;
    }
    // Release the probe context straight away so it does not count against the browser's limit.
    (gl as WebGLRenderingContext).getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks whether this browser can render the 3D world. Each context type is probed on its own
 * canvas because a canvas is permanently bound to the first context type it hands out.
 */
export function detectWebGL(doc: Document = document): WebGLSupport {
  const webgl2 = tryContext(doc.createElement('canvas'), 'webgl2');
  const available = webgl2 || tryContext(doc.createElement('canvas'), 'webgl');
  return { available, webgl2 };
}
