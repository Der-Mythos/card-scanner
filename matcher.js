// Visual card recognition. The feature layout mirrors tools/build_index.py.
const W = 24, H = 32, SS = 4, MARGIN = 0.03, N = W * H * 3;

export async function loadIndex(dir) {
  const get = async (f) => {
    const r = await fetch(dir + f);
    if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
    return r;
  };
  const meta = await (await get('cards.json')).json();
  const vecs = new Int8Array(await (await get('index.bin')).arrayBuffer());
  const pca = new Float32Array(await (await get('pca.bin')).arrayBuffer());
  return { ...meta, vecs, mean: pca.subarray(0, N), basis: pca.subarray(N) };
}

// img: ImageData. box: {cx, cy, w, h, a} = the card's centre, size and rotation in it.
function features(img, box) {
  const { data, width, height } = img;
  const out = new Float32Array(N);
  const cos = Math.cos(box.a), sin = Math.sin(box.a);
  const gw = W * SS, gh = H * SS;
  for (let j = 0; j < gh; j++) {
    const v = ((MARGIN + (1 - 2 * MARGIN) * (j + 0.5) / gh) - 0.5) * box.h;
    for (let i = 0; i < gw; i++) {
      const u = ((MARGIN + (1 - 2 * MARGIN) * (i + 0.5) / gw) - 0.5) * box.w;
      const x = Math.min(width - 1.001, Math.max(0, box.cx + u * cos - v * sin - 0.5));
      const y = Math.min(height - 1.001, Math.max(0, box.cy + u * sin + v * cos - 0.5));
      const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
      const p = (y0 * width + x0) * 4, q = p + width * 4;
      const o = (((j / SS) | 0) * W + ((i / SS) | 0)) * 3;
      for (let c = 0; c < 3; c++) {
        out[o + c] += (data[p + c] * (1 - fx) + data[p + 4 + c] * fx) * (1 - fy)
          + (data[q + c] * (1 - fx) + data[q + 4 + c] * fx) * fy;
      }
    }
  }
  const mean = [0, 0, 0];
  for (let k = 0; k < N; k++) mean[k % 3] += out[k] / (W * H);
  let norm = 0;
  for (let k = 0; k < N; k++) { out[k] -= mean[k % 3]; norm += out[k] * out[k]; }
  norm = Math.sqrt(norm) + 1e-6;
  for (let k = 0; k < N; k++) out[k] /= norm;
  return out;
}

function project(index, f) {
  const d = index.dim, q = new Float32Array(d);
  let norm = 0;
  for (let r = 0; r < d; r++) {
    let s = 0;
    const off = r * N;
    for (let k = 0; k < N; k++) s += (f[k] - index.mean[k]) * index.basis[off + k];
    q[r] = s; norm += s * s;
  }
  norm = Math.sqrt(norm) + 1e-9;
  for (let r = 0; r < d; r++) q[r] /= norm * 127;
  return q;
}

function score(index, q, best, only) {
  const { vecs, dim } = index;
  const n = only ? only.length : best.length;
  for (let t = 0; t < n; t++) {
    const c = only ? only[t] : t;
    let s = 0;
    for (let k = 0, o = c * dim; k < dim; k++) s += q[k] * vecs[o + k];
    if (s > best[c]) best[c] = s;
  }
}

const top = (best, n) => {
  const ids = [];
  let floor = -Infinity;
  for (let c = 0; c < best.length; c++) {
    if (best[c] <= floor) continue;
    let i = ids.length;
    while (i > 0 && best[ids[i - 1]] < best[c]) i--;
    ids.splice(i, 0, c);
    if (ids.length > n) ids.pop();
    if (ids.length === n) floor = best[ids[n - 1]];
  }
  return ids;
};

// Coarse pass over all cards, then a fine alignment search on the best 150.
export function match(index, img, guide, count = 8) {
  const best = new Float32Array(index.cards.length).fill(-2);
  const variant = (s, dx, dy, a) => ({
    cx: guide.cx + dx * guide.w, cy: guide.cy + dy * guide.h,
    w: guide.w * s, h: guide.h * s, a,
  });
  for (const s of [0.88, 0.95, 1.02, 1.09])
    for (const dx of [-0.04, 0, 0.04])
      for (const dy of [-0.04, 0, 0.04])
        score(index, project(index, features(img, variant(s, dx, dy, 0))), best);
  const short = top(best, 150);
  for (const s of [0.85, 0.915, 0.985, 1.055, 1.12])
    for (const dx of [-0.06, -0.02, 0.02, 0.06])
      for (const dy of [-0.06, -0.02, 0.02, 0.06])
        for (const a of [-0.05, 0, 0.05])
          score(index, project(index, features(img, variant(s, dx, dy, a))), best, short);
  return top(best, count).map((c) => ({ card: c, score: best[c] }));
}
