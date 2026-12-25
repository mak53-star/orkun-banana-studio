// Local image generation proof: reference image + English scene text -> FLUX.2 klein 4B.
// Starts its own temporary ComfyUI from the AI Playground install (read-only use of its
// Python environment and models), generates one image, then stops it. See docs/COMIC.md.

import { spawn, spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { appendFileSync, closeSync,copyFileSync, existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: {
    ref: { type: 'string' },
    prompt: { type: 'string' },
    seed: { type: 'string' },
  },
});

if (!args.ref || !args.prompt) {
  console.error('Usage: node scripts/comic-test-generate.mjs --ref <image> --prompt "<english scene>" [--seed <n>]');
  process.exit(2);
}

const playground = process.env.AIPG_DIR
  ?? path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'AI Playground');
const comfy = path.join(playground, 'resources', 'ComfyUI');
const models = path.join(playground, 'resources', 'models', 'ComfyUI');
const python = path.join(comfy, '.venv', 'Scripts', 'python.exe');

// Model names as ComfyUI lists them (relative to the unet / clip / vae folders).
const UNET = ['unet', 'black-forest-labs---FLUX.2-klein-4b', 'flux-2-klein-4b.safetensors'];
const CLIP = ['clip', 'Comfy-Org---vae-text-encorder-for-flux-klein-4b', 'split_files', 'text_encoders', 'qwen_3_4b_fp4_flux2.safetensors'];
const VAE = ['vae', 'Comfy-Org---vae-text-encorder-for-flux-klein-4b', 'split_files', 'vae', 'flux2-vae.safetensors'];

const reference = path.resolve(args.ref);
const required = [reference, python, path.join(comfy, 'main.py'), ...[UNET, CLIP, VAE].map((m) => path.join(models, ...m))];
const missing = required.filter((file) => !existsSync(file));
if (missing.length) {
  console.error(`Missing file(s):\n  ${missing.join('\n  ')}`);
  process.exit(1);
}

const work = path.join(homedir(), 'Documents', 'BananaStudio-Comic');
const dirs = Object.fromEntries(['input', 'output', 'temp', 'user'].map((name) => [name, path.join(work, name)]));
for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true });

const runId = new Date().toISOString().replace(/[:.]/g, '-');
const inputName = `ref-${runId}${path.extname(reference).toLowerCase()}`;
copyFileSync(reference, path.join(dirs.input, inputName));
const seed = args.seed === undefined ? randomInt(0, 2 ** 31) : Number(args.seed);

// Single-reference version of AI Playground's "Edit by Prompt 2" preset.
const modelName = (parts) => path.join(...parts.slice(1));
const node = (class_type, inputs) => ({ class_type, inputs });
const workflow = {
  unet: node('UNETLoader', { unet_name: modelName(UNET), weight_dtype: 'default' }),
  clip: node('CLIPLoader', { clip_name: modelName(CLIP), type: 'flux2', device: 'default' }),
  vae: node('VAELoader', { vae_name: modelName(VAE) }),
  text: node('CLIPTextEncode', { text: args.prompt, clip: ['clip', 0] }),
  zero: node('ConditioningZeroOut', { conditioning: ['text', 0] }),
  image: node('LoadImage', { image: inputName }),
  scaled: node('ImageScaleToTotalPixels', { image: ['image', 0], upscale_method: 'nearest-exact', megapixels: 1, resolution_steps: 16 }),
  size: node('GetImageSize', { image: ['scaled', 0] }),
  encoded: node('VAEEncode', { pixels: ['scaled', 0], vae: ['vae', 0] }),
  positive: node('ReferenceLatent', { conditioning: ['text', 0], latent: ['encoded', 0] }),
  negative: node('ReferenceLatent', { conditioning: ['zero', 0], latent: ['encoded', 0] }),
  guider: node('CFGGuider', { model: ['unet', 0], positive: ['positive', 0], negative: ['negative', 0], cfg: 1 }),
  sigmas: node('Flux2Scheduler', { steps: 4, width: ['size', 0], height: ['size', 1] }),
  latent: node('EmptyFlux2LatentImage', { width: ['size', 0], height: ['size', 1], batch_size: 1 }),
  noise: node('RandomNoise', { noise_seed: seed }),
  sampler: node('KSamplerSelect', { sampler_name: 'euler' }),
  sample: node('SamplerCustomAdvanced', { noise: ['noise', 0], guider: ['guider', 0], sampler: ['sampler', 0], sigmas: ['sigmas', 0], latent_image: ['latent', 0] }),
  decoded: node('VAEDecode', { samples: ['sample', 0], vae: ['vae', 0] }),
  safe: node('SafetyChecker', { image: ['decoded', 0], threshold: 0.5 }),
  save: node('SaveImage', { images: ['safe', 0], filename_prefix: 'comic' }),
};

const port = await new Promise((resolve, reject) => {
  const probe = createServer().once('error', reject);
  probe.listen(0, '127.0.0.1', () => {
    const { port: free } = probe.address();
    probe.close(() => resolve(free));
  });
});
const base = `http://127.0.0.1:${port}`;
const logFile = path.join(work, 'comfyui-last-run.log');
const log = openSync(logFile, 'w');
const started = Date.now();
const seconds = (since) => ((Date.now() - since) / 1000).toFixed(1);

const server = spawn(python, [
  'main.py',
  '--listen', '127.0.0.1',
  '--port', String(port),
  '--disable-auto-launch',
  '--disable-all-custom-nodes', '--whitelist-custom-nodes', 'SafetyChecker',
  '--disable-api-nodes',
  '--lowvram', '--reserve-vram', '6.0',
  '--input-directory', dirs.input,
  '--output-directory', dirs.output,
  '--temp-directory', dirs.temp,
  '--user-directory', dirs.user,
  '--database-url', 'sqlite:///:memory:',
], {
  cwd: comfy,
  stdio: ['ignore', log, log],
  windowsHide: true,
  env: {
    ...process.env,
    PATH: `${path.join(comfy, '.venv', 'Library', 'bin')};${process.env.PATH}`,
    PYTHONNOUSERSITE: 'true',
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONIOENCODING: 'utf-8',
    SYCL_ENABLE_DEFAULT_CONTEXTS: '1',
    SYCL_CACHE_PERSISTENT: '1',
    ONEAPI_DEVICE_SELECTOR: 'level_zero:0',
    HF_HUB_OFFLINE: '1',
    TRANSFORMERS_OFFLINE: '1',
  },
});
let exited = false;
server.once('exit', () => { exited = true; });
server.once('error', () => { exited = true; });

// The venv launcher starts a child interpreter, so the whole tree has to be stopped.
const stop = () => {
  if (!exited) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
};
process.on('exit', stop);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(check, limitMs, label) {
  const deadline = Date.now() + limitMs;
  while (Date.now() < deadline) {
    if (exited) throw new Error(`ComfyUI stopped while ${label}`);
    const result = await check().catch(() => undefined);
    if (result) return result;
    await sleep(1000);
  }
  throw new Error(`Timed out while ${label}`);
}
const getJson = async (route) => {
  const response = await fetch(`${base}${route}`, { signal: AbortSignal.timeout(30_000) });
  return response.ok ? response.json() : undefined;
};

try {
  console.log(`Starting temporary ComfyUI on ${base} ...`);
  await waitFor(() => getJson('/system_stats'), 5 * 60_000, 'starting');
  console.log(`Server ready in ${seconds(started)} s. Generating (seed ${seed}) ...`);

  const submitted = Date.now();
  const response = await fetch(`${base}/prompt`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prompt: workflow }),
  });
  if (!response.ok) throw new Error(`Workflow rejected: ${await response.text()}`);
  const { prompt_id: id } = await response.json();

  const entry = await waitFor(async () => (await getJson(`/history/${id}`))?.[id], 20 * 60_000, 'generating');
  const image = entry.outputs?.save?.images?.[0];
  if (!image) throw new Error(`Generation failed: ${JSON.stringify(entry.status?.messages?.at(-1))}`);

  const file = path.join(dirs.output, image.subfolder, image.filename);
  const header = readFileSync(file).subarray(16, 24);
  console.log(`Image: ${file} (${header.readUInt32BE(0)}x${header.readUInt32BE(4)})`);
  console.log(`Generation time: ${seconds(submitted)} s (includes model loading)`);
  console.log(`Total time: ${seconds(started)} s`);
  // Every AI call is logged; a local model has no token count and no cost.
  appendFileSync(path.join(work, 'runs.jsonl'), `${JSON.stringify({
    at: new Date().toISOString(), model: 'flux-2-klein-4b', tokens: null, costUsd: 0,
    seed, generationSeconds: Number(seconds(submitted)), totalSeconds: Number(seconds(started)), file,
  })}\n`);
} catch (error) {
  console.error(`${error.message}\nComfyUI log: ${logFile}`);
  process.exitCode = 1;
} finally {
  stop();
  closeSync(log);
}
