const MAX_LAT = 85.05112878;

/** Web Mercator tile containing a point. The vector overlay uses the same addressing. */
export function tileXY(latDeg: number, lonDeg: number, z: number): { x: number; y: number } {
  const n = 2 ** z;
  const lat = Math.min(MAX_LAT, Math.max(-MAX_LAT, latDeg));
  const latRad = lat * Math.PI / 180;
  let x = Math.floor((lonDeg + 180) / 360 * n);
  let y = Math.floor((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n);
  if (x < 0) x = 0;
  if (x >= n) x = n - 1;
  if (y < 0) y = 0;
  if (y >= n) y = n - 1;
  return { x, y };
}

export function tilePath(z: number, x: number, y: number): string {
  return `${z}/${x}/${y}.bin`;
}
