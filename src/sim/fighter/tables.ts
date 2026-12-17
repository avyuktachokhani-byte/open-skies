/**
 * Mach-number tables for the fighter aerodynamics (design.md 2.2): values at Mach knots joined by
 * a monotone piecewise-cubic Hermite interpolant (PCHIP, Fritsch & Carlson 1980, "Monotone
 * piecewise cubic interpolation", SIAM J. Numer. Anal. 17(2)). PCHIP never overshoots: the drag
 * peak cannot dip or bulge between knots and the lift slope cannot ring. Values are held constant
 * beyond the first and last knot.
 *
 * Every table of one aircraft shares its Mach knots, so they are evaluated together: one interval
 * search per call, results written into `values`. Built once; `evaluate()` allocates nothing.
 */

export class MachTableSet {
  /** Results of the last `evaluate()`, one per column, in the order given to the constructor. */
  readonly values: Float64Array;
  private readonly x: Float64Array;
  /** Column-major values: column j, knot i at y[j * n + i]. */
  private readonly y: Float64Array;
  /** Tangent (dy/dM) at every knot, laid out like `y`. */
  private readonly m: Float64Array;
  private readonly n: number;
  private readonly columns: number;

  constructor(mach: readonly number[], columns: readonly (readonly number[])[]) {
    const n = mach.length;
    if (n < 2) throw new Error('MachTableSet: needs at least two knots');
    if (columns.length === 0) throw new Error('MachTableSet: needs at least one column');
    for (let i = 0; i < n; i++) {
      if (!Number.isFinite(mach[i])) throw new Error('MachTableSet: Mach knots must be finite');
      if (i > 0 && !(mach[i] > mach[i - 1])) throw new Error('MachTableSet: Mach knots must increase strictly');
    }
    this.n = n;
    this.columns = columns.length;
    this.x = Float64Array.from(mach);
    this.y = new Float64Array(n * columns.length);
    this.m = new Float64Array(n * columns.length);
    this.values = new Float64Array(columns.length);
    for (let j = 0; j < columns.length; j++) {
      const column = columns[j];
      if (column.length !== n) throw new Error('MachTableSet: every column needs one value per knot');
      for (let i = 0; i < n; i++) {
        if (!Number.isFinite(column[i])) throw new Error('MachTableSet: values must be finite');
        this.y[j * n + i] = column[i];
      }
      pchipTangents(this.x, column, this.m, j * n);
    }
  }

  /** Interpolates every column at `mach` (clamped to the first and last knot) into `values`. */
  evaluate(mach: number): void {
    const x = this.x;
    const n = this.n;
    const y = this.y;
    const out = this.values;
    if (!(mach > x[0]) || mach >= x[n - 1]) {
      const i = mach >= x[n - 1] ? n - 1 : 0;
      for (let j = 0; j < this.columns; j++) out[j] = y[j * n + i];
      return;
    }
    // Binary search for the interval x[lo] <= mach < x[lo + 1].
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (x[mid] <= mach) lo = mid;
      else hi = mid;
    }
    const h = x[lo + 1] - x[lo];
    const t = (mach - x[lo]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = (t3 - 2 * t2 + t) * h;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = (t3 - t2) * h;
    const m = this.m;
    for (let j = 0; j < this.columns; j++) {
      const k = j * n + lo;
      out[j] = h00 * y[k] + h10 * m[k] + h01 * y[k + 1] + h11 * m[k + 1];
    }
  }
}

/** PCHIP tangents of one column, written into `out` from `offset`. */
function pchipTangents(x: Float64Array, y: readonly number[], out: Float64Array, offset: number): void {
  const n = x.length;
  const h = new Float64Array(n - 1);
  const d = new Float64Array(n - 1);
  for (let k = 0; k < n - 1; k++) {
    h[k] = x[k + 1] - x[k];
    d[k] = (y[k + 1] - y[k]) / h[k];
  }
  if (n === 2) {
    out[offset] = d[0];
    out[offset + 1] = d[0];
    return;
  }
  // Interior tangents: zero at a local extremum, else the weighted harmonic mean of the secants.
  for (let k = 1; k < n - 1; k++) {
    if (d[k - 1] * d[k] <= 0) {
      out[offset + k] = 0;
    } else {
      const w1 = 2 * h[k] + h[k - 1];
      const w2 = h[k] + 2 * h[k - 1];
      out[offset + k] = (w1 + w2) / (w1 / d[k - 1] + w2 / d[k]);
    }
  }
  // End tangents: one-sided three-point formula, clipped to keep the interpolant monotone.
  out[offset] = endTangent(h[0], h[1], d[0], d[1]);
  out[offset + n - 1] = endTangent(h[n - 2], h[n - 3], d[n - 2], d[n - 3]);
}

function endTangent(h0: number, h1: number, d0: number, d1: number): number {
  let m = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
  if (m * d0 <= 0) m = 0;
  else if (d0 * d1 <= 0 && Math.abs(m) > Math.abs(3 * d0)) m = 3 * d0;
  return m;
}
