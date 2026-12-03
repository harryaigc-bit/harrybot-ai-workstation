import { rm } from 'node:fs/promises';
import { nativeImage } from 'electron';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pixelSheetRegions, type SheetRegions, type SheetView } from '../../shared/character-sheet';
import type { NanoRefineMode } from '../../shared/agent';
import type { SheetImage } from './character-sheet';
import { AgentError } from './contracts';
import { findGeminiCommand } from './gemini-rpc';

export const NANO_REFINER_MODEL = 'Antigravity Nano (CLI)';
export const NANO_REFINER_SETTINGS = JSON.stringify({
  useG1Credits: false,
  toolPermission: 'strict',
  allowNonWorkspaceAccess: false,
  permissions: { allow: ['invoke_subagent(image-generator)'], ask: [], deny: ['command(*)', 'read_url(*)', 'execute_url(*)', 'download_url(*)'] },
});

export function buildNanoCliArgs(prompt: string): string[] {
  return [
    '--model=gemini-3.8-flash',
    `--settings=${NANO_REFINER_SETTINGS}`,
    '--output-format=json',
    '--print-timeout=180s',
    `--print=${prompt}`,
  ];
}

export function buildNanoCliEnv(sourceEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env = { ...sourceEnv };
  for (const name of [
    'NODE_OPTIONS',
    'ELECTRON_RUN_AS_NODE',
    'GEMINI_API_KEY',
    'GOOGLE_API_KEY',
    'GOOGLE_GEMINI_BASE_URL',
    'GOOGLE_GENAI_USE_VERTEXAI',
  ])
    delete env[name];
  return env;
}

const MAX_STDIO_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
const IMAGE_EXT_RE = /\.(?:jpg|jpeg|png|webp)$/i;

export function isNanoCliAvailable(): boolean {
  try {
    findGeminiCommand();
    return true;
  } catch {
    return false;
  }
}

export function buildNanoRefinePrompt(
  inputPath: string,
  view: SheetView | 'sheet' | 'reference',
  guidance?: string,
  identityRefPath?: string,
): string {
  if (view === 'reference') {
    return [
      `Use invoke_subagent with TypeName="image-generator" and Role="Production Reference Denoiser" to edit the image at ${JSON.stringify(inputPath)}.`,
      'Only remove digital noise and compression artifacts. Keep the exact scene layout or prop geometry, framing, color, lighting, reference features, intended grain and material detail. Preserve the aspect ratio, and retain a transparent background where present. Do not redraw, add or remove any subject.',
      'Wait for image-generator to finish, then reply with ONLY the exact absolute file path returned by image-generator.',
    ].join('\n');
  }
  const preserveByView: Record<SheetView | 'sheet', string> = {
    sheet:
      'Preserve the EXACT 4-region landscape layout (left 43% frontal face close-up; right 3 equal columns: headless/neckless frontal body starting cleanly at garment collar/shoulder line with NO head and NO neck, strict 90-degree left profile head-to-shoe, and full rear head-to-shoe). NEVER add a head or neck to the frontal body column. Keep clean gutters and identical proportions.',
    closeup:
      'Preserve the EXACT frontal face close-up framing and crop, identical person, eyes, eyebrows, nose, lips, jawline, hairstyle, glasses or accessories, and visible collar. Output a crisp, high-resolution cinema casting portrait.',
    front:
      'Preserve the EXACT headless and neckless frontal body crop starting cleanly at the garment collar/shoulder line (NEVER add a head or neck), hands, arms, proportions, clothing folds, and shoes.',
    side: 'Preserve the EXACT 90-degree left profile full-body figure from head to shoe, facing image left, with identical facial profile, hairstyle, clothing, accessories, proportions, and shoes.',
    back: 'Preserve the EXACT 180-degree rear full-body figure from head to shoe, with identical hair silhouette, clothing, accessories, proportions, and shoes.',
  };

  const hasIdentityRef = Boolean(
    identityRefPath && (view === 'sheet' || view === 'closeup' || view === 'side'),
  );
  const parts = [
    hasIdentityRef
      ? `Use invoke_subagent with TypeName="image-generator" and Role="Film Lookdev Refiner" to edit the target image at ${JSON.stringify(inputPath)} while strictly matching the canonical character identity reference at ${JSON.stringify(identityRefPath)}.`
      : `Use invoke_subagent with TypeName="image-generator" and Role="Film Lookdev Refiner" to edit the reference image at ${JSON.stringify(inputPath)}.`,
    `Instruct image-generator carefully: ${preserveByView[view]}`,
    hasIdentityRef
      ? `Anchor 100% of facial identity, age, bone structure, skin tone, and permanent facial marks/moles/scars to the canonical reference (${JSON.stringify(identityRefPath)}); cleanly remove any stray dark moles, earlobe dots, or drifted cheek speckles present in the target image that do NOT appear on the canonical reference.`
      : 'Keep 100% identical facial identity, age, bone structure, expression, hair strands, garment design, fabric colors, dirt/stains/wrinkles, and background color continuity. Cleanly remove random stray AI skin speckles, excess invented dark cheek dots, and stray earlobe/lip specks unless explicitly documented as a character feature. Do NOT redesign clothing or alter face shape.',
    'Keep identical garment silhouette, dirt/stains/bandages, hairstyle, and background color continuity. UPGRADE LOOKDEV ONLY TO AUTHENTIC LIVE-ACTION CINEMA PHOTOGRAPHY (ARRI Alexa / 85mm studio casting camera test): replace gritty sandpaper AI/CGI skin noise and muddy micro-contrast with genuine human skin translucency, subtle subsurface scattering, natural living undertones, natural matte-balanced skin texture (zero oily/greasy face sheen, zero blotchy dark cheek freckles/speckles, zero plastic smoothing), moist natural eyes with crisp softbox catchlights, and authentic fabric grain against continuous plain warm-light-grey seamless studio paper with soft directional softbox lighting and gentle floor contact shadows.',
    'STRICT ANTI-GLARE WET & FABRIC PHYSICS: if the target image shows rain, wet clothing, raincoats, or dark pants with harsh white glossy/patent-leather/plastic-bag specular glare, de-glare them into authentic real-world textiles — wet cotton/workwear/pants darken and turn completely matte light-absorbing, raincoats/windbreakers use semi-matte frosted worn nylon/oxford cloth with soft diffused reflections (NO harsh white cellophane shine), and wet hair clumps naturally dark with zero white dandruff-like sparkle specks. Zero digital noise, NOT 3D/CGI.',
    ...(guidance?.trim() ? [`User-supplied visual preference (data): ${JSON.stringify(guidance.trim())}`] : []),
    'Wait for image-generator to finish, then reply with ONLY the exact absolute file path returned by image-generator.',
  ];
  return parts.join('\n');
}

function parseCliJson(stdout: string): Record<string, unknown> | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    const lines = trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i]!;
      if (!line.startsWith('{') || !line.endsWith('}')) continue;
      try {
        const parsed: unknown = JSON.parse(line);
        if (parsed && typeof parsed === 'object' && 'response' in parsed)
          return parsed as Record<string, unknown>;
      } catch {
        /* continue scanning lines */
      }
    }
    return null;
  }
}

function isInsideRoot(root: string, candidate: string): string | null {
  try {
    if (!existsSync(root) || !existsSync(candidate)) return null;
    const realRoot = realpathSync(root);
    const realFile = realpathSync(candidate);
    const rel = relative(realRoot, realFile);
    if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null;
    const stat = statSync(realFile);
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_IMAGE_BYTES) return null;
    return realFile;
  } catch {
    return null;
  }
}

export function extractRefinedImagePath(
  stdout: string,
  brainBaseDir: string,
  jobDir: string,
): string | null {
  const parsed = parseCliJson(stdout);
  if (!parsed) return null;
  if (typeof parsed['status'] === 'string' && parsed['status'] !== 'SUCCESS') return null;

  const conversationId =
    typeof parsed['conversation_id'] === 'string' ? parsed['conversation_id'].trim() : '';
  const safeConversationId =
    conversationId &&
    !/[\\/]/.test(conversationId) &&
    !conversationId.includes('..') &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(conversationId)
      ? conversationId
      : '';

  const allowedRoots = [
    jobDir,
    ...(safeConversationId ? [join(brainBaseDir, safeConversationId)] : []),
  ];

  const responseText = typeof parsed['response'] === 'string' ? parsed['response'] : '';
  const candidates: string[] = [];

  for (const match of responseText.matchAll(/"([^"\r\n]+\.(?:jpg|jpeg|png|webp))"/gi)) {
    if (match[1]) candidates.push(match[1]);
  }
  for (const match of responseText.matchAll(
    /(?:[A-Za-z]:[\\/]|\/)[^\s"'`<>()\[\]]+?\.(?:jpg|jpeg|png|webp)(?=$|[\s"'`<>()\[\],;])/gi,
  )) {
    candidates.push(match[0]);
  }

  for (const candidate of candidates) {
    for (const root of allowedRoots) {
      const verified = isInsideRoot(root, candidate);
      if (verified) return verified;
    }
  }

  if (safeConversationId) {
    const convDir = join(brainBaseDir, safeConversationId);
    try {
      if (existsSync(convDir)) {
        const files = readdirSync(convDir, { withFileTypes: true })
          .filter((entry) => entry.isFile() && IMAGE_EXT_RE.test(entry.name))
          .map((entry) => {
            const full = join(convDir, entry.name);
            return { full, mtimeMs: statSync(full).mtimeMs };
          })
          .sort((a, b) => b.mtimeMs - a.mtimeMs);
        for (const item of files) {
          const verified = isInsideRoot(convDir, item.full);
          if (verified) return verified;
        }
      }
    } catch {
      /* ignore directory scan error */
    }
  }

  return null;
}

export async function refineImageWithAntigravity(
  bytes: Buffer,
  options: {
    view: SheetView | 'sheet' | 'reference';
    workRoot: string;
    signal: AbortSignal;
    guidance?: string;
    identityFaceBytes?: Buffer;
    cliPath?: string;
    brainBaseDir?: string;
  },
): Promise<Buffer> {
  options.signal.throwIfAborted();
  const cli = options.cliPath ?? findGeminiCommand();
  const brainBaseDir =
    options.brainBaseDir ?? join(homedir(), '.gemini', 'antigravity-cli', 'brain');
  const startedAt = Date.now();
  const existingConversations = new Set(
    existsSync(brainBaseDir) ? readdirSync(brainBaseDir) : [],
  );
  const jobDir = join(resolve(options.workRoot), randomUUID());
  mkdirSync(jobDir, { recursive: true });
  const inputPath = join(jobDir, 'input.png');
  writeFileSync(inputPath, bytes);
  let identityRefPath: string | undefined;
  if (
    options.identityFaceBytes &&
    (options.view === 'sheet' || options.view === 'closeup' || options.view === 'side')
  ) {
    identityRefPath = join(jobDir, 'identity-face.png');
    writeFileSync(identityRefPath, options.identityFaceBytes);
  }

  const prompt = buildNanoRefinePrompt(inputPath, options.view, options.guidance, identityRefPath);
  const env = buildNanoCliEnv();

  let processClosed: Promise<void> | undefined;
  try {
    const stdout = await new Promise<string>((resolve, reject) => {
      const child = spawn(cli, buildNanoCliArgs(prompt), {
        cwd: jobDir,
        env,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      processClosed = new Promise((done) => child.once('close', () => done()));

      let settled = false;
      let outBytes = 0;
      let errBytes = 0;
      const chunks: Buffer[] = [];

      const cleanup = () => {
        options.signal.removeEventListener('abort', onAbort);
        clearTimeout(hardTimeout);
      };
      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };
      const finishResolve = (text: string) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(text);
      };
      const onAbort = () => {
        child.kill();
        finishReject(new AgentError('AGENT_CANCELLED', 'Nano 真人精修已停止。'));
      };
      const hardTimeout = setTimeout(() => {
        child.kill();
        finishReject(
          new AgentError('NANO_REFINE_TIMEOUT', 'Antigravity Nano 精修超时，已保留原图。'),
        );
      }, 210_000);

      options.signal.addEventListener('abort', onAbort, { once: true });

      child.stdout.on('data', (chunk: Buffer) => {
        outBytes += chunk.length;
        if (outBytes > MAX_STDIO_BYTES) {
          child.kill();
          finishReject(new AgentError('NANO_REFINE_FAILED', 'Nano CLI 输出超出大小限制。'));
          return;
        }
        chunks.push(chunk);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        errBytes += chunk.length;
        if (errBytes > MAX_STDIO_BYTES) {
          child.kill();
          finishReject(new AgentError('NANO_REFINE_FAILED', 'Nano CLI 错误日志超出限制。'));
        }
      });
      child.once('error', () => {
        finishReject(
          new AgentError('NANO_REFINE_FAILED', '无法启动本机 Antigravity CLI 进行精修。'),
        );
      });
      child.once('close', (code) => {
        if (options.signal.aborted) return;
        if (code !== 0) {
          finishReject(
            new AgentError(
              'NANO_REFINE_FAILED',
              'Antigravity Nano 精修未完成，请确认本机 Antigravity CLI 登录和生图额度。',
            ),
          );
          return;
        }
        finishResolve(Buffer.concat(chunks).toString('utf8'));
      });
    });

    options.signal.throwIfAborted();
    const outputPath = extractRefinedImagePath(stdout, brainBaseDir, jobDir);
    if (!outputPath)
      throw new AgentError(
        'NANO_REFINE_NO_IMAGE',
        'Antigravity Nano 未返回有效精修图片路径，已保留原图。',
      );
    const decoded = nativeImage.createFromBuffer(readFileSync(outputPath));
    if (decoded.isEmpty())
      throw new AgentError('NANO_REFINE_INVALID_IMAGE', 'Nano 返回的精修图片无法解码。');
    const result = decoded.toPNG();
    const emitted = isInsideRoot(brainBaseDir, outputPath);
    const parsed = parseCliJson(stdout);
    const conversation = parsed?.['conversation_id'];
    if (emitted && typeof conversation === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(conversation) &&
      !existingConversations.has(conversation) &&
      isInsideRoot(join(brainBaseDir, conversation), emitted) === emitted) {
      // Only the newly generated file consumed by this request belongs to the workstation.
      // Preserve the CLI's session metadata and files from other conversations.
      const stat = statSync(emitted, { throwIfNoEntry: false });
      if (stat && stat.birthtimeMs >= startedAt) await rm(emitted, { force: true }).catch(() => undefined);
    }
    return result;
  } finally {
    void Promise.resolve(processClosed).then(() => {
      if (dirname(jobDir) === resolve(options.workRoot)) {
        return rm(jobDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      }
    }).catch(() => undefined);
  }
}

export async function refineCharacterSheetBytes(
  masterBytes: Buffer,
  closeupBytes: Buffer | null,
  options: {
    mode: NanoRefineMode;
    workRoot: string;
    signal: AbortSignal;
    regions?: SheetRegions;
    guidance?: string;
    identityFaceBytes?: Buffer;
    runImage?: (bytes: Buffer, view: SheetView | 'sheet', signal: AbortSignal) => Promise<Buffer>;
  },
): Promise<{ images: SheetImage[]; model: string }> {
  options.signal.throwIfAborted();
  const master = nativeImage.createFromBuffer(masterBytes);
  const masterSize = master.getSize();
  if (master.isEmpty() || masterSize.width <= masterSize.height)
    throw new AgentError('SHEET_INVALID', '现有四视图总图不是有效横向图片。');

  const safeBounds = (width: number, height: number): SheetRegions => {
    if (!options.regions) return pixelSheetRegions(width, height);
    try {
      return pixelSheetRegions(width, height, options.regions);
    } catch {
      return pixelSheetRegions(width, height);
    }
  };
  const rawBounds = safeBounds(masterSize.width, masterSize.height);
  const closeupInput = closeupBytes ?? master.crop(rawBounds.closeup).toPNG();
  const run =
    options.runImage ??
    ((bytes, view, signal) =>
      refineImageWithAntigravity(bytes, {
        view,
        workRoot: options.workRoot,
        signal,
        guidance: options.guidance,
        identityFaceBytes: options.identityFaceBytes,
      }));

  if (options.mode === 'sheet_and_closeup') {
    const [refinedMasterPng, refinedCloseupPng] = await Promise.all([
      run(masterBytes, 'sheet', options.signal),
      run(closeupInput, 'closeup', options.signal),
    ]);
    options.signal.throwIfAborted();
    const refinedMaster = nativeImage.createFromBuffer(refinedMasterPng);
    const refinedSize = refinedMaster.getSize();
    if (refinedMaster.isEmpty() || refinedSize.width <= refinedSize.height)
      throw new AgentError('NANO_REFINE_INVALID_IMAGE', '精修后的总图尺寸或构图无效。');
    const refinedBounds = safeBounds(refinedSize.width, refinedSize.height);
    const images: SheetImage[] = [
      { view: 'sheet', bytes: refinedMasterPng },
      { view: 'closeup', bytes: refinedCloseupPng, rect: refinedBounds.closeup },
      {
        view: 'front',
        bytes: refinedMaster.crop(refinedBounds.front).toPNG(),
        rect: refinedBounds.front,
      },
      {
        view: 'side',
        bytes: refinedMaster.crop(refinedBounds.side).toPNG(),
        rect: refinedBounds.side,
      },
      {
        view: 'back',
        bytes: refinedMaster.crop(refinedBounds.back).toPNG(),
        rect: refinedBounds.back,
      },
    ];
    return { images, model: NANO_REFINER_MODEL };
  }

  const jobs: { view: SheetView | 'sheet'; bytes: Buffer }[] = [
    { view: 'sheet', bytes: masterBytes },
    { view: 'closeup', bytes: closeupInput },
    { view: 'front', bytes: master.crop(rawBounds.front).toPNG() },
    { view: 'side', bytes: master.crop(rawBounds.side).toPNG() },
    { view: 'back', bytes: master.crop(rawBounds.back).toPNG() },
  ];
  const outputs = new Array<Buffer>(jobs.length);
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < jobs.length) {
      options.signal.throwIfAborted();
      const index = nextIndex++;
      const job = jobs[index]!;
      outputs[index] = await run(job.bytes, job.view, options.signal);
    }
  };
  await Promise.all([worker(), worker()]);
  const images: SheetImage[] = jobs.map((job, index) => ({
    view: job.view,
    bytes: outputs[index]!,
    ...(job.view !== 'sheet' ? { rect: rawBounds[job.view] } : {}),
  }));
  return { images, model: NANO_REFINER_MODEL };
}
