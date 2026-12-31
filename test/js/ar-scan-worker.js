// Runs the two networks away from the screen thread. Images never leave the phone.
import * as T from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5';

const DEPTH = 'onnx-community/depth-anything-v2-small';   // how far (Apache-2.0)
const SEG = 'Xenova/segformer-b0-finetuned-ade-512-512';  // what is floor (NVIDIA SegFormer licence: non-commercial)
let depth = null, seg = null;

const bytes = new Map();
function progress(p) {
  if (p.status !== 'progress' || !p.total) return;
  bytes.set(p.name + p.file, [p.loaded, p.total]);
  let a = 0, b = 0;
  for (const [x, y] of bytes.values()) { a += x; b += y; }
  self.postMessage({ type: 'loading', mb: Math.round(a / 1e6), total: Math.round(b / 1e6) });
}

async function load() {
  let adapter = null;
  try { adapter = self.navigator.gpu && await self.navigator.gpu.requestAdapter(); } catch (_) {}
  const tries = [];
  if (adapter) tries.push({ device: 'webgpu', dtype: adapter.features.has('shader-f16') ? 'fp16' : 'q4' });
  tries.push({ device: 'wasm', dtype: 'q8' });
  let last = null;
  for (const t of tries) {
    try { depth = await T.pipeline('depth-estimation', DEPTH, { ...t, progress_callback: progress }); last = t; break; }
    catch (e) { if (t === tries[tries.length - 1]) throw e; }
  }
  seg = await T.pipeline('image-segmentation', SEG, { device: 'wasm', dtype: 'q8', progress_callback: progress });
  return last.device;
}

async function read({ id, w, h, rgba }) {
  const image = new T.RawImage(new Uint8ClampedArray(rgba), w, h, 4).rgb();
  const out = (await depth(image)).predicted_depth;
  const [dh, dw] = out.dims.slice(-2);
  const z = new Float32Array(w * h);
  for (let v = 0; v < h; v++) {
    const sv = Math.min(dh - 1, Math.floor(v * dh / h));
    for (let u = 0; u < w; u++) z[v * w + u] = out.data[sv * dw + Math.min(dw - 1, Math.floor(u * dw / w))];
  }
  // 1 = floor, 2 = person, 3 = ceiling, 0 = anything else
  const label = new Uint8Array(w * h);
  for (const m of await seg(image)) {
    const name = m.label.split(',')[0];
    const code = name === 'floor' || name === 'rug' ? 1 : name === 'person' ? 2 : name === 'ceiling' ? 3 : 0;
    if (!code) continue;
    const mw = m.mask.width, mh = m.mask.height, data = m.mask.data;
    for (let v = 0; v < h; v++) {
      for (let u = 0; u < w; u++) if (data[Math.floor(v * mh / h) * mw + Math.floor(u * mw / w)] > 127) label[v * w + u] = code;
    }
  }
  self.postMessage({ type: 'frame', id, depth: z, label }, [z.buffer, label.buffer]);
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') self.postMessage({ type: 'ready', device: await load() });
    else if (data.type === 'frame') await read(data);
  } catch (e) {
    self.postMessage({ type: 'error', message: String(e && e.message || e).slice(0, 200), id: data.id });
  }
};
