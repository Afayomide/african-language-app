/**
 * Make a denoised copy of voice artist recordings, for reviewers to compare against the original.
 *
 * Runs on a local machine (the denoiser is Python + DeepFilterNet, see tools/denoise/README.md).
 * For each pending or accepted submission without `cleaned_audio`:
 *   download original -> decode to 48 kHz mono WAV -> DeepFilterNet -> MP3
 *   -> pitch/waveform analysis of the cleaned file -> upload under a new key -> set cleaned_audio.
 *
 * The original file and `audio` are never touched, and nothing goes into a lesson here:
 * the reviewer chooses original or cleaned on the review page.
 *
 *   npm run audio:clean -- [--dry-run] [--limit N] [--ids a,b,c] [--batch N]
 */
import "dotenv/config";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { spawn } from "child_process";
import { fileURLToPath } from "url";
import ffmpegStatic from "ffmpeg-static";
import { pool } from "../infrastructure/db/drizzle/client.js";
import { DrizzleVoiceAudioSubmissionRepository } from "../infrastructure/db/drizzle/repositories/DrizzleVoiceAudioSubmissionRepository.js";
import type { VoiceAudioSubmissionEntity } from "../domain/entities/VoiceAudioSubmission.js";
import type { ContentAudio } from "../domain/entities/Content.js";
import { AudioAnalysisService } from "../application/services/AudioAnalysisService.js";
import { uploadAudio } from "../services/storage/s3.js";

const FFMPEG = process.env.FFMPEG_PATH || ffmpegStatic || "ffmpeg";
const BE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DENOISE_SCRIPT = path.join(BE_ROOT, "tools", "denoise", "denoise.py");
const DEFAULT_PYTHON = path.join(
  BE_ROOT,
  "tools",
  "denoise",
  ".venv",
  process.platform === "win32" ? "Scripts/python.exe" : "bin/python"
);
const PYTHON = process.env.DENOISE_PYTHON || DEFAULT_PYTHON;
const LISTEN_DIR = path.join(BE_ROOT, "scratch", "cleaned-audio");
const CLEANED_MODEL = "deepfilternet3";

type Args = { dryRun: boolean; limit?: number; ids?: string[]; batch: number };

function parseArgs(argv: string[]): Args {
  const args: Args = { dryRun: false, batch: 25 };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === "--dry-run") args.dryRun = true;
    else if (flag === "--limit") args.limit = Number(argv[++index]);
    else if (flag === "--batch") args.batch = Number(argv[++index]);
    else if (flag === "--ids") args.ids = String(argv[++index] || "").split(",").map((id) => id.trim()).filter(Boolean);
    else throw new Error(`Unknown argument: ${flag}`);
  }
  if (args.limit !== undefined && !(args.limit > 0)) throw new Error("--limit must be a positive number");
  if (!(args.batch > 0)) throw new Error("--batch must be a positive number");
  return args;
}

function run(command: string, commandArgs: string[], onStdoutLine?: (line: string) => void) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, commandArgs, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    let pending = "";
    child.stdout.on("data", (chunk: Buffer) => {
      pending += chunk.toString("utf8");
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() || "";
      for (const line of lines) if (line.trim()) onStdoutLine?.(line);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (pending.trim()) onStdoutLine?.(pending);
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(command)} exited with ${code}: ${stderr.slice(-800)}`));
    });
  });
}

/** The real container, from the file's first bytes: browser recordings are WebM even when stored as ".mp3". */
function sniffExtension(buffer: Buffer) {
  if (buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return "webm";
  if (buffer.subarray(4, 8).toString("latin1") === "ftyp") return "m4a";
  if (buffer.subarray(0, 4).toString("latin1") === "OggS") return "ogg";
  if (buffer.subarray(0, 4).toString("latin1") === "RIFF") return "wav";
  if (buffer.subarray(0, 3).toString("latin1") === "ID3" || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)) return "mp3";
  return "audio";
}

async function download(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`download failed (${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}

/** Pending and accepted submissions with audio that have no cleaned copy yet, oldest first. */
async function selectTargets(repo: DrizzleVoiceAudioSubmissionRepository, args: Args) {
  if (args.ids) {
    const found = await Promise.all(args.ids.map((id) => repo.findById(id)));
    const missing = args.ids.filter((_, index) => !found[index]);
    if (missing.length) throw new Error(`Submissions not found: ${missing.join(", ")}`);
    return found.filter((item): item is VoiceAudioSubmissionEntity => Boolean(item?.audio?.url));
  }
  const [pending, accepted] = await Promise.all([repo.list({ status: "pending" }), repo.list({ status: "accepted" })]);
  const targets = [...pending, ...accepted]
    .filter((item) => item.audio?.url && !item.cleanedAudio?.url)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  return args.limit ? targets.slice(0, args.limit) : targets;
}

async function processBatch(
  batch: VoiceAudioSubmissionEntity[],
  repo: DrizzleVoiceAudioSubmissionRepository,
  analysis: AudioAnalysisService
) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "clean-audio-"));
  const inDir = path.join(work, "in");
  const outDir = path.join(work, "out");
  fs.mkdirSync(inDir);
  const failures: string[] = [];

  try {
    // 1. Download and decode each original to the 48 kHz mono WAV the model expects.
    const ready: VoiceAudioSubmissionEntity[] = [];
    await Promise.all(
      batch.map(async (submission) => {
        try {
          const original = await download(submission.audio.url);
          const originalPath = path.join(work, `${submission.id}.src`);
          fs.writeFileSync(originalPath, original);
          fs.copyFileSync(originalPath, path.join(LISTEN_DIR, `${submission.id}_original.${sniffExtension(original)}`));
          await run(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", originalPath, "-ac", "1", "-ar", "48000", path.join(inDir, `${submission.id}.wav`)]);
          ready.push(submission);
        } catch (error) {
          failures.push(`${submission.id}: ${(error as Error).message}`);
        }
      })
    );
    if (ready.length === 0) return { cleaned: 0, failures };

    // 2. Denoise the whole batch in one Python run, so the model loads once.
    const denoised = new Set<string>();
    await run(PYTHON, ["-I", DENOISE_SCRIPT, inDir, outDir], (line) => {
      try {
        const result = JSON.parse(line) as { file: string; ok: boolean; error?: string };
        const id = result.file.replace(/\.wav$/i, "");
        if (result.ok) denoised.add(id);
        else failures.push(`${id}: denoise failed: ${result.error}`);
      } catch {
        // log lines from the model are not JSON; ignore them
      }
    });

    // 3. Encode, analyse, upload and record each cleaned clip.
    let cleaned = 0;
    for (const submission of ready) {
      if (!denoised.has(submission.id)) continue;
      try {
        const mp3Path = path.join(work, `${submission.id}.mp3`);
        await run(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", path.join(outDir, `${submission.id}.wav`), "-ac", "1", "-ar", "48000", "-c:a", "libmp3lame", "-b:a", "128k", mp3Path]);
        const buffer = fs.readFileSync(mp3Path);
        fs.copyFileSync(mp3Path, path.join(LISTEN_DIR, `${submission.id}_cleaned.mp3`));

        const key = `content/${submission.contentType}/${submission.contentId}/submissions/${crypto.randomUUID()}.cleaned.mp3`;
        const url = await uploadAudio(buffer, key, "audio/mpeg");
        let cleanedAnalysis: ContentAudio["analysis"];
        try {
          cleanedAnalysis = await analysis.analyzeBuffer(buffer);
        } catch (error) {
          console.warn(`  ${submission.id}: analysis failed, stored without it (${(error as Error).message})`);
        }

        await repo.setCleanedAudio(submission.id, {
          ...submission.audio,
          model: CLEANED_MODEL,
          format: "mp3",
          url,
          s3Key: key,
          analysis: cleanedAnalysis
        });
        cleaned += 1;
      } catch (error) {
        failures.push(`${submission.id}: ${(error as Error).message}`);
      }
    }
    return { cleaned, failures };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const repo = new DrizzleVoiceAudioSubmissionRepository();
  const targets = await selectTargets(repo, args);
  console.log(`${targets.length} submission(s) to clean`);

  if (args.dryRun) {
    for (const item of targets) console.log(`  ${item.id}  ${item.status.padEnd(8)}  ${item.contentType}  ${item.audio.url}`);
    return;
  }
  if (targets.length === 0) return;
  if (!fs.existsSync(PYTHON)) {
    throw new Error(`Denoiser Python not found at ${PYTHON}. See tools/denoise/README.md for setup.`);
  }
  fs.mkdirSync(LISTEN_DIR, { recursive: true });

  const analysis = new AudioAnalysisService();
  let cleaned = 0;
  const failures: string[] = [];
  for (let start = 0; start < targets.length; start += args.batch) {
    const batch = targets.slice(start, start + args.batch);
    const result = await processBatch(batch, repo, analysis);
    cleaned += result.cleaned;
    failures.push(...result.failures);
    console.log(`  ${Math.min(start + batch.length, targets.length)}/${targets.length} processed, ${cleaned} cleaned`);
  }

  console.log(`Done: ${cleaned} cleaned, ${failures.length} failed. Local copies in ${LISTEN_DIR}`);
  // Database errors embed the whole row (pitch data included); the first line says enough.
  for (const failure of failures) console.log(`  FAILED ${failure.split(/\r?\n/)[0].slice(0, 300)}`);
  if (failures.length) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
