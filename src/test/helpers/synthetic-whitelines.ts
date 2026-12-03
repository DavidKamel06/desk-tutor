/**
 * Synthetic camera frames of a Whitelines page on a desk, for detection tests.
 * The page is drawn in millimetres, then projected into the frame through a
 * homography (perspective), with camera blur, uneven light and noise on top.
 * Returns the true pixel position of each corner code's outer corner.
 */
import type { Corners, Point } from "@/lib/desk-settings";
import { applyHomography, computeHomography } from "@/lib/homography";
import type { ImageLike } from "@/lib/page-detect";

type RGB = [number, number, number];

const PAGE_W = 210; // A4, mm
const PAGE_H = 297;
const PX_PER_MM = 5; // page texture resolution
const INSET = 6; // code distance from the page edge, mm

const PAPER: RGB = [204, 204, 201];
const LINE: RGB = [243, 243, 241];
/** Corner code: a rounded light outline, ~12 mm (measured: ~24 px on a ~400 px wide page). */
const LIGHT_CODE = 12;
const LIGHT_RING = 1.8; // measured: ~3.5 px stroke on a ~24 px code

/** Outer corners of the 4 corner codes on the page, mm, TL TR BR BL. */
export const CODE_OUTER_MM: Corners = [
  { x: INSET, y: INSET },
  { x: PAGE_W - INSET, y: INSET },
  { x: PAGE_W - INSET, y: PAGE_H - INSET },
  { x: INSET, y: PAGE_H - INSET },
];

export type SceneOptions = {
  width?: number;
  height?: number;
  /** Where the page's 4 corners land in the frame, pixels, TL TR BR BL. */
  page: Corners;
  /** Gaussian camera blur, sigma in pixels. */
  blur?: number;
  /** Light falloff: brightness goes from `light[0]` (left/top) to `light[1]` (right/bottom). */
  light?: [number, number];
  /** Gaussian sensor noise, sigma in 0–255 units. */
  noise?: number;
  /** Draw the 4 corner codes (off: plain lined paper). */
  codes?: boolean;
  /** How much lighter than the paper the light codes are, 0–255 (real: ~8, faint ones ~4). */
  codeContrast?: number;
  /** A laptop keyboard (grid of dark keys) along the bottom of the frame. */
  keyboard?: boolean;
  /** Dark square-ish spots of random size around the page (eyes, hair, shadows, clutter); anywhere when codes is false. */
  distractors?: number;
  seed?: number;
};

/** Small deterministic PRNG (mulberry32) so tests are reproducible. */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = () => {
    const u = Math.max(1e-9, next());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
  };
  return { next, gauss };
}

/** The page as an RGB texture at PX_PER_MM. */
function drawPage(codes: boolean, rand: ReturnType<typeof rng>, contrast = 8) {
  const w = PAGE_W * PX_PER_MM;
  const h = PAGE_H * PX_PER_MM;
  const tex = new Uint8ClampedArray(w * h * 3);
  const fill = (x0: number, y0: number, x1: number, y1: number, c: RGB) => {
    const ax = Math.max(0, Math.round(x0 * PX_PER_MM));
    const ay = Math.max(0, Math.round(y0 * PX_PER_MM));
    const bx = Math.min(w, Math.round(x1 * PX_PER_MM));
    const by = Math.min(h, Math.round(y1 * PX_PER_MM));
    for (let y = ay; y < by; y++)
      for (let x = ax; x < bx; x++) {
        const i = (y * w + x) * 3;
        tex[i] = c[0];
        tex[i + 1] = c[1];
        tex[i + 2] = c[2];
      }
  };
  const dot = (cx: number, cy: number, r: number, c: RGB) =>
    fill(cx - r, cy - r, cx + r, cy + r, c);
  const stroke = (pts: Point[], c: RGB, r = 0.3) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.15));
      for (let s = 0; s <= steps; s++)
        dot(a.x + ((b.x - a.x) * s) / steps, a.y + ((b.y - a.y) * s) / steps, r, c);
    }
  };

  fill(0, 0, PAGE_W, PAGE_H, PAPER);
  // Whitelines: white rules every 7 mm.
  // (they stop well clear of the corner codes, as on the real paper)
  for (let y = 24; y < PAGE_H - 24; y += 7) fill(0, y, PAGE_W, y + 0.6, LINE);
  // Logo at the bottom: light bars.
  for (let k = 0; k < 9; k++) fill(84 + k * 4.6, PAGE_H - 11, 87 + k * 4.6, PAGE_H - 8, LINE);
  // The codes, as on real Whitelines paper (measured on a MacBook camera frame):
  // a rounded outline a few grey levels LIGHTER than the paper, a light symbol inside.
  if (codes) {
    const c: RGB = [PAPER[0] + contrast, PAPER[1] + contrast, PAPER[2] + contrast];
    const inRounded = (x: number, y: number, cx: number, cy: number, half: number, r: number) => {
      const dx = Math.max(Math.abs(x - cx) - (half - r), 0);
      const dy = Math.max(Math.abs(y - cy) - (half - r), 0);
      return Math.hypot(dx, dy) <= r;
    };
    for (const o of CODE_OUTER_MM) {
      const x0 = o.x < PAGE_W / 2 ? o.x : o.x - LIGHT_CODE;
      const y0 = o.y < PAGE_H / 2 ? o.y : o.y - LIGHT_CODE;
      const cx = x0 + LIGHT_CODE / 2;
      const cy = y0 + LIGHT_CODE / 2;
      const half = LIGHT_CODE / 2;
      for (let ty = Math.floor(y0 * PX_PER_MM); ty < Math.ceil((y0 + LIGHT_CODE) * PX_PER_MM); ty++)
        for (
          let tx = Math.floor(x0 * PX_PER_MM);
          tx < Math.ceil((x0 + LIGHT_CODE) * PX_PER_MM);
          tx++
        ) {
          const x = (tx + 0.5) / PX_PER_MM;
          const y = (ty + 0.5) / PX_PER_MM;
          const ring =
            inRounded(x, y, cx, cy, half, 1.2) && !inRounded(x, y, cx, cy, half - LIGHT_RING, 0.6);
          // The symbol inside: a short diagonal bar.
          const u = (x - cx + (y - cy)) / Math.SQRT2;
          const v = (x - cx - (y - cy)) / Math.SQRT2;
          const symbol = Math.abs(u) < 2.2 && Math.abs(v) < 0.5;
          if (ring || symbol) fill(x - 0.1, y - 0.1, x + 0.1, y + 0.1, c);
        }
    }
  }
  // Handwriting: wavy words in three pen colours, round loops, a drawn box, a diagram.
  const pens: RGB[] = [
    [28, 28, 40],
    [35, 60, 170],
    [175, 40, 40],
  ];
  for (let line = 0; line < 22; line++) {
    const y = 30 + line * 7 + 4;
    let x = 22 + rand.next() * 10;
    const pen = pens[line % 3]!;
    while (x < 180) {
      const len = 8 + rand.next() * 22;
      const pts: Point[] = [];
      for (let t = 0; t <= len; t += 0.4)
        pts.push({ x: x + t, y: y - 1.6 * Math.abs(Math.sin(t * 1.7 + line)) });
      stroke(pts, pen);
      x += len + 4;
    }
  }
  for (let k = 0; k < 12; k++) {
    const cx = 30 + rand.next() * 150;
    const cy = 200 + rand.next() * 60;
    const pts: Point[] = [];
    for (let a = 0; a <= Math.PI * 2 + 0.1; a += 0.2)
      pts.push({ x: cx + 2.2 * Math.cos(a), y: cy + 2.2 * Math.sin(a) });
    stroke(pts, pens[k % 3]!);
  }
  stroke(
    [
      { x: 140, y: 230 },
      { x: 150, y: 230 },
      { x: 150, y: 240 },
      { x: 140, y: 240 },
      { x: 140, y: 230 },
    ],
    pens[0]!,
  );
  // Light pens: yellow and orange (must survive background removal).
  stroke(
    [
      { x: 30, y: 285 - 100 },
      { x: 90, y: 280 - 100 },
    ],
    [225, 195, 40],
    0.5,
  );
  stroke(
    [
      { x: 110, y: 185 },
      { x: 175, y: 180 },
    ],
    [235, 140, 50],
    0.5,
  );
  stroke(
    [
      { x: 40, y: 250 },
      { x: 70, y: 270 },
      { x: 100, y: 245 },
      { x: 130, y: 268 },
    ],
    pens[1]!,
    0.4,
  );
  return { tex, w, h };
}

function gaussianBlur(buf: Float32Array, w: number, h: number, sigma: number) {
  if (sigma <= 0) return;
  const r = Math.ceil(sigma * 3);
  const k = Array.from({ length: 2 * r + 1 }, (_, i) =>
    Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)),
  );
  const sum = k.reduce((a, b) => a + b, 0);
  const kern = k.map((v) => v / sum);
  const tmp = new Float32Array(buf.length);
  for (let pass = 0; pass < 2; pass++) {
    const [from, to] = pass === 0 ? [buf, tmp] : [tmp, buf];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        for (let c = 0; c < 3; c++) {
          let s = 0;
          for (let t = -r; t <= r; t++) {
            const xx = pass === 0 ? Math.min(w - 1, Math.max(0, x + t)) : x;
            const yy = pass === 1 ? Math.min(h - 1, Math.max(0, y + t)) : y;
            s += from[(yy * w + xx) * 3 + c]! * kern[t + r]!;
          }
          to[(y * w + x) * 3 + c] = s;
        }
  }
}

/** Render a camera frame. `truth` = outer corners of the 4 codes in frame pixels, TL TR BR BL. */
export function renderScene(o: SceneOptions): { image: ImageLike; truth: Corners } {
  const W = o.width ?? 1280;
  const H = o.height ?? 720;
  const rand = rng(o.seed ?? 1);
  const page = drawPage(o.codes ?? true, rand, o.codeContrast);
  const mm: Corners = [
    { x: 0, y: 0 },
    { x: PAGE_W, y: 0 },
    { x: PAGE_W, y: PAGE_H },
    { x: 0, y: PAGE_H },
  ];
  const frameToPage = computeHomography(o.page, mm);
  const pageToFrame = computeHomography(mm, o.page);

  const keyAt = (x: number, y: number): RGB | null => {
    if (!o.keyboard || y < H * 0.86) return null;
    // Silver body with a grid of black keys (wide, as seen at a slant).
    const kx = (x - 20) % 58;
    const ky = (y - H * 0.86 - 6) % 34;
    return x > 20 && kx < 48 && ky >= 0 && ky < 26 ? [26, 26, 30] : [176, 176, 182];
  };
  // Distractors: dark, slightly rounded squares of random size, drawn over everything.
  // They stay off the page (a face, hair, clutter around it, not on top of the codes).
  const xs = o.page.map((p) => p.x);
  const ys = o.page.map((p) => p.y);
  const offPage = (x: number, y: number) =>
    x < Math.min(...xs) - 30 ||
    x > Math.max(...xs) + 30 ||
    y < Math.min(...ys) - 30 ||
    y > Math.max(...ys) + 30;
  const spots: { x: number; y: number; s: number; a: number; v: number }[] = [];
  for (let tries = 0; spots.length < (o.distractors ?? 0) && tries < 10_000; tries++) {
    const x = rand.next() * W;
    const y = rand.next() * H;
    const spot = {
      x,
      y,
      s: 6 + rand.next() * 34,
      a: rand.next() * Math.PI,
      v: 20 + rand.next() * 40,
    };
    if (o.codes === false || offPage(x, y)) spots.push(spot);
  }
  const spotAt = (x: number, y: number): RGB | null => {
    for (const p of spots) {
      const dx = x - p.x;
      const dy = y - p.y;
      const u = Math.abs(dx * Math.cos(p.a) + dy * Math.sin(p.a));
      const v = Math.abs(-dx * Math.sin(p.a) + dy * Math.cos(p.a));
      if (u < p.s / 2 && v < p.s / 2.6) return [p.v, p.v * 0.9, p.v * 0.85];
    }
    return null;
  };
  const sample = (fx: number, fy: number): RGB => {
    const spot = spotAt(fx, fy);
    if (spot) return spot;
    const key = keyAt(fx, fy);
    if (key) return key;
    const p = applyHomography(frameToPage, { x: fx, y: fy });
    if (p.x < 0 || p.y < 0 || p.x >= PAGE_W || p.y >= PAGE_H) {
      const v = 50 + 8 * Math.sin(fx * 0.013) * Math.cos(fy * 0.021);
      return [v + 6, v, v - 6]; // dark wooden desk
    }
    // Bilinear sample of the page texture.
    const tx = Math.min(page.w - 1.001, p.x * PX_PER_MM);
    const ty = Math.min(page.h - 1.001, p.y * PX_PER_MM);
    const x0 = Math.floor(tx);
    const y0 = Math.floor(ty);
    const ax = tx - x0;
    const ay = ty - y0;
    const at = (x: number, y: number, c: number) => page.tex[(y * page.w + x) * 3 + c]!;
    return [0, 1, 2].map(
      (c) =>
        at(x0, y0, c) * (1 - ax) * (1 - ay) +
        at(x0 + 1, y0, c) * ax * (1 - ay) +
        at(x0, y0 + 1, c) * (1 - ax) * ay +
        at(x0 + 1, y0 + 1, c) * ax * ay,
    ) as RGB;
  };

  // 2x2 supersampling, like a real sensor integrating over a pixel.
  const buf = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (const [dx, dy] of [
        [0.25, 0.25],
        [0.75, 0.25],
        [0.25, 0.75],
        [0.75, 0.75],
      ] as const) {
        const c = sample(x + dx, y + dy);
        r += c[0];
        g += c[1];
        b += c[2];
      }
      const i = (y * W + x) * 3;
      buf[i] = r / 4;
      buf[i + 1] = g / 4;
      buf[i + 2] = b / 4;
    }
  gaussianBlur(buf, W, H, o.blur ?? 0);

  const [l0, l1] = o.light ?? [1, 1];
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const t = (x / W + y / H) / 2;
      const r2 = ((x - W / 2) / W) ** 2 + ((y - H / 2) / H) ** 2;
      const light = (l0 + (l1 - l0) * t) * (1 - 0.5 * r2); // gradient + vignette
      const i = (y * W + x) * 3;
      const j = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) data[j + c] = buf[i + c]! * light + (o.noise ?? 0) * rand.gauss();
      data[j + 3] = 255;
    }
  const truth = CODE_OUTER_MM.map((p) => applyHomography(pageToFrame, p)) as Corners;
  return { image: { data, width: W, height: H }, truth };
}
