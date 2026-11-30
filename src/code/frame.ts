/** A pixel buffer pair: the colour plane and an additive light plane. Packed ImageData order. */
export interface CodeFrame {
  w: number;
  h: number;
  color: Uint32Array;
  light: Uint32Array;
}

export function createFrame(w: number, h: number): CodeFrame {
  const fw = Math.max(1, Math.floor(w) || 1);
  const fh = Math.max(1, Math.floor(h) || 1);
  return { w: fw, h: fh, color: new Uint32Array(fw * fh), light: new Uint32Array(fw * fh) };
}

export function clearFrame(f: CodeFrame): void {
  f.color.fill(0);
  f.light.fill(0);
}
