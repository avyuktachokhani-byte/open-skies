/** Scalar curve helpers: monotone cubic interpolation through key points. */

/**
 * Piecewise cubic Hermite interpolation with Fritsch-Carlson monotone tangents (PCHIP).
 * It passes through every key point and never overshoots between them, which is what a
 * fuselage outline traced from a three-view needs.
 */
export function pchip(xs: readonly number[], ys: readonly number[]): (x: number) => number {
  const n = xs.length;
  if (n !== ys.length || n < 2) throw new Error('pchip needs at least two points');
  const h: number[] = [];
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    h.push(xs[i + 1] - xs[i]);
    if (h[i] <= 0) throw new Error('pchip abscissae must increase');
    d.push((ys[i + 1] - ys[i]) / h[i]);
  }
  const m: number[] = new Array<number>(n).fill(0);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) {
      m[i] = 0;
    } else {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const t = (x - xs[i]) / h[i];
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * ys[i] +
      (t3 - 2 * t2 + t) * h[i] * m[i] +
      (-2 * t3 + 3 * t2) * ys[i + 1] +
      (t3 - t2) * h[i] * m[i + 1]
    );
  };
}

/** Piecewise linear interpolation through key points (clamped at the ends). */
export function piecewiseLinear(xs: readonly number[], ys: readonly number[]): (x: number) => number {
  return (x: number) => {
    if (x <= xs[0]) return ys[0];
    const n = xs.length;
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    return ys[i] + ((ys[i + 1] - ys[i]) * (x - xs[i])) / (xs[i + 1] - xs[i]);
  };
}

export function clamp01(t: number): number {
  return Math.min(1, Math.max(0, t));
}

export function smoothstep(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

/** `count` + 1 values from a to b. */
export function linspace(a: number, b: number, count: number): number[] {
  const out: number[] = [];
  for (let i = 0; i <= count; i++) out.push(a + ((b - a) * i) / count);
  return out;
}

/** `count` + 1 values from a to b clustered toward `a` (quadratic), for blunt noses. */
export function clusterStart(a: number, b: number, count: number, power = 2): number[] {
  const out: number[] = [];
  for (let i = 0; i <= count; i++) out.push(a + (b - a) * Math.pow(i / count, power));
  return out;
}

/** Sorted unique values (within `eps`). */
export function uniqueSorted(values: readonly number[], eps = 1e-6): number[] {
  const sorted = [...values].sort((p, q) => p - q);
  const out: number[] = [];
  for (const v of sorted) if (out.length === 0 || v - out[out.length - 1] > eps) out.push(v);
  return out;
}
