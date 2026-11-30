/** A number is a palette index; a string is `#rrggbb` or `#rrggbbaa`. */
export type Ink = number | string;

/** Pack to ImageData byte order (r | g<<8 | b<<16 | a<<24), unsigned. */
export function packRgba(r: number, g: number, b: number, a: number): number {
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

const HEX = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/;

/** Parse a hex colour to a packed value, or null when invalid. */
export function parseHex(s: string): number | null {
  const m = HEX.exec(s);
  if (!m) return null;
  const rgb = parseInt(m[1]!, 16);
  const a = m[2] === undefined ? 255 : parseInt(m[2], 16);
  return packRgba((rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255, a);
}

/** Resolve an Ink against a pre-parsed palette. Null means draw nothing. */
export function resolveInk(c: Ink | null | undefined, palette: readonly (number | null)[]): number | null {
  if (typeof c === "string") return parseHex(c);
  if (typeof c !== "number" || !Number.isFinite(c) || palette.length === 0) return null;
  const i = Math.min(palette.length - 1, Math.max(0, Math.floor(c)));
  return palette[i] ?? null;
}
