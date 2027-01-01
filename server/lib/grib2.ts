/**
 * Reads the GRIB2 files NWS publishes its gridded forecast (NDFD) in. Covers
 * what those files use: Mercator grids, and simple or complex packing with or
 * without spatial differencing. Anything else throws instead of guessing.
 * Octet numbers in comments are from WMO FM 92 GRIB2.
 */
export interface GribField {
  category: number;
  parameter: number;
  /** ISO UTC the values are valid for. */
  time: string;
  cols: number;
  rows: number;
  /** Corners. Rows are returned south to north, columns west to east. */
  south: number;
  north: number;
  west: number;
  east: number;
  /** Unpacks the values: null where the file marks them missing. */
  values: () => (number | null)[];
}

const be = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
/** GRIB stores negatives as a sign bit plus size, not two's complement. */
const signed = (v: number, bits: number) => (v >= 2 ** (bits - 1) ? -(v - 2 ** (bits - 1)) : v);

class Bits {
  private bit = 0;
  constructor(private b: Uint8Array) {}
  read(n: number): number {
    let v = 0;
    for (let left = n; left > 0; ) {
      const at = this.bit & 7;
      const take = Math.min(8 - at, left);
      const byte = this.b[this.bit >> 3];
      if (byte === undefined) throw new Error('GRIB data is cut short');
      v = v * 2 ** take + ((byte >> (8 - at - take)) & ((1 << take) - 1));
      this.bit += take;
      left -= take;
    }
    return v;
  }
  align() {
    this.bit = (this.bit + 7) & ~7;
  }
}

export function readGrib(file: Uint8Array): GribField[] {
  const out: GribField[] = [];
  let p = 0;
  while ((p = indexOfGrib(file, p)) !== -1) {
    const len = Number(be(file).getBigUint64(p + 8));
    if (file[p + 7] !== 2 || p + len > file.length) throw new Error('GRIB message is cut short');
    out.push(message(file.subarray(p, p + len)));
    p += len;
  }
  return out;
}

function indexOfGrib(f: Uint8Array, from: number): number {
  for (let i = from; i + 16 <= f.length; i++) if (f[i] === 71 && f[i + 1] === 82 && f[i + 2] === 73 && f[i + 3] === 66) return i;
  return -1;
}

function message(m: Uint8Array): GribField {
  const s: Record<number, Uint8Array> = {};
  for (let p = 16; p + 5 <= m.length - 4; ) {
    const len = be(m).getUint32(p);
    if (len < 5) throw new Error('GRIB section is broken');
    s[m[p + 4]] = m.subarray(p, p + len);
    p += len;
  }
  for (const n of [1, 3, 4, 5, 6, 7]) if (!s[n]) throw new Error(`GRIB section ${n} is missing`);
  const [id, grid, prod] = [be(s[1]), be(s[3]), be(s[4])];
  if (grid.getUint16(12) !== 10) throw new Error(`GRIB grid ${grid.getUint16(12)} is not supported`);
  const unitMs = ({ 0: 60_000, 1: 3_600_000, 2: 86_400_000 } as Record<number, number>)[prod.getUint8(17)];
  if (!unitMs) throw new Error('GRIB time unit is not supported');
  const ref = Date.UTC(id.getUint16(12), id.getUint8(14) - 1, id.getUint8(15), id.getUint8(16), id.getUint8(17), id.getUint8(18));
  const deg = (o: number) => signed(grid.getUint32(o), 32) / 1e6;
  const lon = (o: number) => ((deg(o) + 540) % 360) - 180;
  const [cols, rows, scan] = [grid.getUint32(30), grid.getUint32(34), grid.getUint8(59)];
  // Only west to east, row by row. 0x40 = south first, 0x10 = every other row runs backwards.
  if (scan & 0xa0) throw new Error(`GRIB scan mode ${scan} is not supported`);
  if (s[6][5] !== 255) throw new Error('GRIB bitmaps are not supported');
  const [lat1, lat2] = [deg(38), deg(51)];
  return {
    category: prod.getUint8(9),
    parameter: prod.getUint8(10),
    time: new Date(ref + prod.getUint32(18) * unitMs).toISOString(),
    cols,
    rows,
    south: Math.min(lat1, lat2),
    north: Math.max(lat1, lat2),
    west: lon(42),
    east: lon(55),
    values: () => {
      const raw = unpack(s[5], s[7]);
      if (raw.length !== cols * rows) throw new Error('GRIB grid has the wrong size');
      const v: (number | null)[] = new Array(raw.length);
      for (let r = 0; r < rows; r++) {
        const to = scan & 0x40 ? r : rows - 1 - r;
        for (let c = 0; c < cols; c++) v[to * cols + (scan & 0x10 && r % 2 ? cols - 1 - c : c)] = raw[r * cols + c];
      }
      return v;
    },
  };
}

function unpack(s5: Uint8Array, s7: Uint8Array): (number | null)[] {
  const d = be(s5);
  const n = d.getUint32(5);
  const template = d.getUint16(9);
  const R = d.getFloat32(11);
  const two = 2 ** signed(d.getUint16(15), 16);
  const ten = 10 ** -signed(d.getUint16(17), 16);
  const bits = d.getUint8(19);
  const data = new Bits(s7.subarray(5));
  const scale = (x: number | null) => (x === null ? null : (R + x * two) * ten);
  if (template === 0) return Array.from({ length: n }, () => scale(bits ? data.read(bits) : 0));
  if (template !== 2 && template !== 3) throw new Error(`GRIB packing ${template} is not supported`);

  const missing = d.getUint8(22); // 0 none, 1 primary, 2 primary and secondary
  const groups = d.getUint32(31);
  const [widthRef, widthBits] = [d.getUint8(35), d.getUint8(36)];
  const [lengthRef, lengthStep, lastLength, lengthBits] = [d.getUint32(37), d.getUint8(41), d.getUint32(42), d.getUint8(46)];
  const order = template === 3 ? d.getUint8(47) : 0;
  const first: number[] = [];
  let least = 0;
  if (order) {
    if (order > 2) throw new Error(`GRIB differencing ${order} is not supported`);
    const w = d.getUint8(48) * 8;
    for (let i = 0; i < order; i++) first.push(signed(data.read(w), w));
    least = signed(data.read(w), w);
  }
  const list = (w: number) => {
    const a = Array.from({ length: groups }, () => data.read(w));
    data.align();
    return a;
  };
  const refs = list(bits);
  const widths = list(widthBits).map((w) => w + widthRef);
  const lengths = list(lengthBits).map((l) => l * lengthStep + lengthRef);
  lengths[groups - 1] = lastLength;

  const x: (number | null)[] = [];
  for (let g = 0; g < groups; g++) {
    const w = widths[g];
    // The top values of a group are kept for "missing".
    const top = 2 ** (w || bits) - 1;
    for (let i = 0; i < lengths[g]; i++) {
      const v = w ? data.read(w) : refs[g];
      x.push(missing && v > top - missing ? null : w ? v + refs[g] : v);
    }
  }
  if (x.length !== n) throw new Error('GRIB groups do not add up');
  if (order) {
    let [a, b] = [0, 0]; // the last two values
    let seen = 0;
    for (let i = 0; i < n; i++) {
      const v = x[i];
      if (v === null) continue;
      const now: number = seen < order ? first[seen] : v + least + (order === 2 ? 2 * b - a : b);
      seen++;
      [a, b] = [b, now];
      x[i] = now;
    }
  }
  return x.map(scale);
}
