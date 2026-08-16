/**
 * Video Tools Extension — 像 Kimi Code 一样在 pi 中处理视频
 *
 * 能力：
 *   1. 直接把视频传给原生支持 video_url 的模型（Kimi K2.7-Code、Gemini 等）
 *   2. 对不支持视频的模型自动回退到 ffmpeg 抽帧 + 图片分析
 *   3. /video 命令 + analyze_video 工具供 LLM 自主调用
 *
 * 模型要求：
 *   - 原生视频：Kimi K2.7-Code 或 Gemini 系列（moonshotai/ 或 gemini/ 协议）
 *   - 图片回退：任何支持图像输入的模型
 *
 * 依赖: ffmpeg（仅图片回退时需要）
 */

import { type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { execFile } from "node:child_process";
import { access, mkdir, readFile, stat, unlink } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { randomUUID } from "node:crypto";
import { join, extname, isAbsolute, resolve, basename } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

// ── Config ────────────────────────────────────────────────────────────

const VIDEO_EXTENSIONS = new Set([
  ".mp4", ".mov", ".avi", ".mkv", ".webm", ".wmv",
  ".flv", ".m4v", ".mpg", ".mpeg", ".ts", ".3gp",
]);

const VIDEO_MIME: Record<string, string> = {
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".avi": "video/x-msvideo",
  ".mkv": "video/x-matroska",
  ".webm": "video/webm",
  ".wmv": "video/x-ms-wmv",
  ".flv": "video/x-flv",
  ".m4v": "video/mp4",
  ".mpg": "video/mpeg",
  ".mpeg": "video/mpeg",
  ".ts": "video/mp2t",
  ".3gp": "video/3gpp",
};

const DEFAULT_NUM_FRAMES = 6;
const MAX_FRAMES = 30;
const FRAME_WIDTH = 800;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024; // 100MB limit for direct video upload

// ── Helpers ───────────────────────────────────────────────────────────

function isVideoFile(path: string): boolean {
  return VIDEO_EXTENSIONS.has(extname(path).toLowerCase());
}

function getVideoMime(path: string): string {
  return VIDEO_MIME[extname(path).toLowerCase()] ?? "video/mp4";
}

async function resolvePath(raw: string, cwd: string): Promise<string> {
  if (raw.startsWith("file://")) return new URL(raw).pathname;
  const p = isAbsolute(raw) ? raw : join(cwd, raw);
  await access(p);
  return p;
}

async function findFfmpeg(): Promise<string> {
  for (const name of ["ffmpeg", "ffmpeg.exe"]) {
    try {
      await execFileAsync(name, ["-version"], { timeout: 2000 });
      return name;
    } catch {
      // try next
    }
  }
  throw new Error("ffmpeg not found. Install: winget install ffmpeg / brew install ffmpeg / apt install ffmpeg");
}

// ── Frame extraction (fallback for models without native video) ──────

interface FrameData {
  index: number;
  timestamp: number;
  timestampStr: string;
  data: Buffer;
  mime: "image/jpeg";
}

async function extractFrames(videoPath: string, numFrames: number): Promise<{ frames: FrameData[]; duration: number }> {
  const ffmpeg = await findFfmpeg();
  const count = Math.max(1, Math.min(numFrames, MAX_FRAMES));

  // Get duration
  let duration = 0;
  try {
    const { stderr } = await execFileAsync(ffmpeg, ["-i", videoPath], { timeout: 10_000 }).catch(() => ({ stderr: "" }));
    const m = stderr.match(/Duration: (\d+):(\d+):(\d+\.\d+)/);
    if (m) duration = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  } catch { /* ignore */ }
  if (duration <= 0) duration = 10;

  const tmpDir = join(process.env["TMPDIR"] ?? process.env["TEMP"] ?? "/tmp", "pi-video-frames", randomUUID());
  await mkdir(tmpDir, { recursive: true });

  const interval = Math.max(0.1, duration / (count + 1));
  const outputPattern = join(tmpDir, "frame_%03d.jpg");

  await execFileAsync(ffmpeg, [
    "-y", "-i", videoPath,
    "-vf", `fps=1/${interval},scale=${FRAME_WIDTH}:-1`,
    "-frames:v", String(count),
    "-qscale:v", "3",
    outputPattern,
  ], { timeout: 60_000 });

  const frames: FrameData[] = [];
  for (let i = 0; i < count; i++) {
    const fp = join(tmpDir, `frame_${String(i + 1).padStart(3, "0")}.jpg`);
    try {
      const data = await readFile(fp);
      const ts = interval * (i + 1);
      frames.push({ index: i, timestamp: ts, timestampStr: fmtTime(ts), data, mime: "image/jpeg" });
      await unlink(fp).catch(() => {});
    } catch { /* skip */ }
  }
  await unlink(tmpDir).catch(() => {});

  return { frames, duration };
}

function fmtTime(s: number): string {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(sec.toFixed(1)).padStart(4, "0")}` : `${m}:${String(sec.toFixed(1)).padStart(4, "0")}`;
}

function b64(buf: Buffer): string {
  return buf.toString("base64");
}

// ── Detect if current model supports native video ────────────────────

function modelSupportsVideo(ctx: ExtensionContext): boolean {
  const model = ctx.model;
  if (!model) return false;

  const provider = (model.provider ?? "").toLowerCase();
  const modelId = model.id.toLowerCase();

  // 1) Provider name: 用户配置的 provider key 含 moonshot/kimi
  if (provider.includes("moonshot") || provider.includes("kimi")) return true;

  // 2) Provider base URL: 查 provider 注册的 endpoint
  try {
    const auth = ctx.modelRegistry.getProviderAuth(provider);
    if (auth?.baseUrl) {
      const url = auth.baseUrl.toLowerCase();
      if (url.includes("moonshot") || url.includes("kimi")) return true;
    }
  } catch { /* provider not found or no auth */ }

  // 3) Model ID 含 kimi/moonshot（兜底，当 provider 名不标准时）
  if (modelId.includes("kimi") || modelId.includes("moonshot")) return true;

  // 4) Gemini 系列原生支持 video_url
  if (provider.includes("gemini") || modelId.includes("gemini")) return true;

  // 5) 模型声明的 input 能力包含 "video"
  if (model.input && Array.isArray(model.input)) {
    if (model.input.includes("video")) return true;
  }

  return false;
}

// ── File upload: 像 Kimi Code 引擎一样把视频上传到远端 ────────────────
//
// 流程: 读文件 → POST {baseUrl}/files (multipart) → 拿回远端 URL →
//       用远端 URL 替换本地文件发 `video_url` part
// 兜底: upload 失败则退回 base64 data: URL（Kimi API 官方也支持）
//
// 注: 这是 OpenAI-compatible Files API 的标准用法。
// Moonshot/Kimi 的 API 兼容这一格式。

interface UploadResult {
  /** 可以在 video_url 中引用的远端地址 */
  url: string;
  /** 文件在服务端的 ID */
  fileId: string;
}

async function uploadVideoToProvider(
  videoPath: string,
  ctx: ExtensionContext,
): Promise<UploadResult | null> {
  const model = ctx.model;
  if (!model) return null;

  let auth;
  try {
    auth = ctx.modelRegistry.getProviderAuth(model.provider);
  } catch {
    return null;
  }
  if (!auth) return null;

  const baseUrl = auth.baseUrl.replace(/\/+$/, "");
  const apiKey = auth.auth?.apiKey;
  if (!apiKey) return null;

  const fileName = basename(videoPath);
  const mime = getVideoMime(videoPath);
  const fileStat = await stat(videoPath);
  const fileStream = createReadStream(videoPath);

  // 构造 multipart/form-data 请求
  const formBoundary = `----pi-video-${randomUUID()}`;
  const encoder = new TextEncoder();

  function encodeField(name: string, value: string): Uint8Array {
    return encoder.encode(
      `--${formBoundary}\r\n` +
      `Content-Disposition: form-data; name="${name}"\r\n\r\n` +
      `${value}\r\n`,
    );
  }

  function encodeFileHeader(): Uint8Array {
    return encoder.encode(
      `--${formBoundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${fileName}"\r\n` +
      `Content-Type: ${mime}\r\n\r\n`,
    );
  }

  const footer = encoder.encode(`\r\n--${formBoundary}--\r\n`);

  // 读出文件内容拼成 body
  const fileBuffer = await readFile(videoPath);
  const head = encodeField("purpose", "file-ext");
  const fileHead = encodeFileHeader();

  const body = Buffer.concat([
    head,
    fileHead,
    fileBuffer,
    footer,
  ]);

  try {
    const res = await fetch(`${baseUrl}/files`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": `multipart/form-data; boundary=${formBoundary}`,
        "Content-Length": String(body.length),
      },
      body,
      signal: ctx.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.warn(`[video-tools] file upload failed (${res.status}): ${text.slice(0, 200)}`);
      return null;
    }

    const data = await res.json() as {
      id: string;
      url?: string;
      filename?: string;
      bytes?: number;
    };

    // 有的 provider 返回可直接引用的 url，没有的话拼一个
    const fileUrl = data.url ?? `${baseUrl}/files/${data.id}/content`;

    return { url: fileUrl, fileId: data.id };
  } catch (err) {
    console.warn(`[video-tools] upload error: ${(err as Error).message}`);
    return null;
  }
}

type VideoContent = { type: "text"; text: string } | { type: "video_url"; video_url: { url: string } } | { type: "image"; source: { type: "base64"; mediaType: string; data: string } };

// ── 发送视频到对话（统一入口：优先 upload → data: base64 兜底）────────

async function sendVideoToChat(
  absPath: string,
  fileName: string,
  mime: string,
  ctx: ExtensionContext,
  task?: string,
  extraContent?: VideoContent[],
): Promise<{ ok: boolean; mode: string; error?: string }> {
  const stat_f = await stat(absPath);
  const sizeMB = (stat_f.size / 1024 / 1024).toFixed(1);

  // Step 1: 尝试上传到 provider
  const uploaded = await uploadVideoToProvider(absPath, ctx);

  let content: VideoContent[];
  let mode: string;

  if (uploaded) {
    // 上传成功 → 用远端 URL
    mode = "uploaded_video";
    const text = `Video analysis requested: ${fileName} (${sizeMB}MB)\n` +
      `File ID: ${uploaded.fileId}\n` +
      (task ? `Task: ${task}\n\nFocus on: ${task}` : "Analyze this video in detail.");
    content = [
      { type: "text", text },
      { type: "video_url", video_url: { url: uploaded.url } },
    ];
    if (extraContent) content.push(...extraContent);
  } else {
    // 上传失败 → 退回 base64 data: URL
    mode = "base64_video";
    if (stat_f.size > MAX_VIDEO_BYTES) {
      return { ok: false, mode, error: `Video too large (${sizeMB}MB) and upload failed. Max ${MAX_VIDEO_BYTES / 1024 / 1024}MB for base64.` };
    }
    const buf = await readFile(absPath);
    const dataUrl = `data:${mime};base64,${b64(buf)}`;
    const text = `Video analysis requested: ${fileName} (${sizeMB}MB, base64 fallback)\n` +
      (task ? `Task: ${task}\n\nFocus on: ${task}` : "Analyze this video in detail.");
    content = [
      { type: "text", text },
      { type: "video_url", video_url: { url: dataUrl } },
    ];
    if (extraContent) content.push(...extraContent);
  }

  pi.sendUserMessage(content as any, { deliverAs: "nextTurn" });
  return { ok: true, mode };
}

// ── Extension ─────────────────────────────────────────────────────────

export default function videoExtension(pi: ExtensionAPI) {

  // ═══════════════════════════════════════════════════════════════════
  // Tool: analyze_video
  // ═══════════════════════════════════════════════════════════════════

  pi.registerTool({
    name: "analyze_video",
    label: "Analyze Video",
    description:
      "Analyze a video by extracting and returning its visual content so you can see it. " +
      "Use this whenever the user mentions a video file, screen recording, or demo clip. " +
      "You will receive the video content (either as native video frames or extracted images) " +
      "and should describe what you see, identify UI elements, detect errors, or generate " +
      "code that reproduces the behavior shown in the video.",

    promptSnippet:
      "Analyze a video file — you will see its visual content and can describe or code from it",
    promptGuidelines: [
      "When the user shares or asks about a video file, screen recording, or demo clip, " +
      "call analyze_video with the file path. You will receive the video content as viewable images.",
      "After receiving the video frames: describe what you see in detail. " +
      "If it's a screen recording showing UI interaction, generate the code that reproduces it.",
      "If the video shows an error or bug, identify the problem and suggest a fix.",
      "The tool accepts a 'task' parameter to focus the analysis on a specific aspect.",
    ],

    parameters: Type.Object({
      videoPath: Type.String({
        description: "Path to the video file (absolute, relative to cwd, or file:// URL). " +
          "Supported: mp4, mov, avi, mkv, webm, wmv, flv, m4v, mpg, mpeg",
      }),
      task: Type.Optional(Type.String({
        description: "What to focus on in the video. E.g., 'describe the UI layout', 'find the error message', 'reproduce this animation in code'",
      })),
      numFrames: Type.Optional(Type.Number({
        description: "Number of frames to extract (default 6, max 30). Only used when the model doesn't support native video.",
        default: DEFAULT_NUM_FRAMES,
      })),
    }),

    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const { videoPath: rawPath, task, numFrames } = params;
      const frameCount = numFrames ?? DEFAULT_NUM_FRAMES;

      // 1) Resolve path
      let absPath: string;
      try { absPath = await resolvePath(rawPath, ctx.cwd); }
      catch {
        return {
          content: [{ type: "text", text: `Error: Cannot find video file "${rawPath}". Make sure the path is correct.` }],
          details: { error: "file_not_found" },
        };
      }

      if (!isVideoFile(absPath)) {
        return {
          content: [{ type: "text", text: `Error: "${absPath}" is not a supported video format. Supported: ${Array.from(VIDEO_EXTENSIONS).join(", ")}` }],
          details: { error: "unsupported_format" },
        };
      }

      // 2) Check file size
      const stat = await import("node:fs/promises").then(m => m.stat(absPath));
      const fileName = basename(absPath);
      const mime = getVideoMime(absPath);

      // 3) Check if model supports native video
      const supportsVideo = modelSupportsVideo(ctx);

      if (supportsVideo) {
        // ── Native video path (Kimi / Gemini) ──
        // 优先 upload → 失败退回 base64
        const uploadResult = await uploadVideoToProvider(absPath, ctx);

        if (uploadResult) {
          const text = `## Video Analysis\n\n` +
            `**File:** ${fileName}\n` +
            `**Size:** ${(stat.size / 1024 / 1024).toFixed(1)} MB\n` +
            `**File ID:** ${uploadResult.fileId}\n` +
            (task ? `**Task:** ${task}\n\nFocus on: ${task}` : "Describe what the video shows in detail.");

          return {
            content: [
              { type: "text" as const, text },
              { type: "video_url" as any, video_url: { url: uploadResult.url } },
            ] as any,
            details: {
              video_file: fileName,
              video_size_bytes: stat.size,
              mode: "uploaded_video",
              file_id: uploadResult.fileId,
            },
          };
        }

        // upload 失败，base64 兜底
        if (stat.size > MAX_VIDEO_BYTES) {
          return {
            content: [{ type: "text", text: `Video file is ${(stat.size / 1024 / 1024).toFixed(1)}MB. Upload failed and base64 fallback exceeds the ${MAX_VIDEO_BYTES / 1024 / 1024}MB limit. Try a shorter clip.` }],
            details: { error: "file_too_large_upload_failed" },
          };
        }

        const videoData = await readFile(absPath);
        const dataUrl = `data:${mime};base64,${b64(videoData)}`;
        const text = `## Video Analysis (base64 fallback)\n\n` +
          `**File:** ${fileName}\n` +
          `**Size:** ${(stat.size / 1024 / 1024).toFixed(1)} MB\n` +
          (task ? `**Task:** ${task}\n\nFocus on: ${task}` : "Describe what the video shows in detail.");

        return {
          content: [
            { type: "text" as const, text },
            { type: "video_url" as any, video_url: { url: dataUrl } },
          ] as any,
          details: {
            video_file: fileName,
            video_size_bytes: stat.size,
            mode: "base64_video",
          },
        };
      } else {
        // ── Fallback: frame extraction via ffmpeg ──
        let ffmpegOk = false;
        try { await findFfmpeg(); ffmpegOk = true; } catch { /* no ffmpeg */ }

        if (!ffmpegOk) {
          return {
            content: [{ type: "text", text:
              `This model doesn't support native video, and ffmpeg is not installed for frame extraction.\n` +
              `Options:\n` +
              `  1. Switch to a Kimi model (moonshotai/kimi-k2.7-code) or Gemini model\n` +
              `  2. Install ffmpeg (winget install ffmpeg / brew install ffmpeg)\n` +
              `  3. Use a shorter/smaller clip`
            }],
            details: { error: "no_ffmpeg_no_native_video" },
          };
        }

        let result: { frames: FrameData[]; duration: number };
        try { result = await extractFrames(absPath, frameCount); }
        catch (err) {
          return {
            content: [{ type: "text", text: `Error extracting frames: ${(err as Error).message}` }],
            details: { error: "extraction_failed" },
          };
        }

        if (result.frames.length === 0) {
          return { content: [{ type: "text", text: "No frames could be extracted from the video." }], details: { error: "no_frames" } };
        }

        const summary = `## Video Analysis (Frame Extraction)\n\n` +
          `**File:** ${fileName}\n` +
          `**Duration:** ${fmtTime(result.duration)}\n` +
          `**Frames:** ${result.frames.length}\n` +
          (task ? `**Task:** ${task}\n\nFocus on: ${task}` : "Describe what the video shows.");

        const content: any[] = [{ type: "text" as const, text: summary }];
        for (const f of result.frames) {
          content.push({ type: "image" as const, source: { type: "base64" as const, mediaType: f.mime, data: b64(f.data) } });
        }

        return {
          content,
          details: { frames_extracted: result.frames.length, duration_seconds: result.duration, mode: "frame_extraction" },
        };
      }
    },
  });

  // ═══════════════════════════════════════════════════════════════════
  // Command: /video — 用户手动处理视频
  // ═══════════════════════════════════════════════════════════════════
  pi.registerCommand("video", {
    description: "Analyze a video file. Usage: /video <path> [task=...] or /video <path> frames=N for frame extraction",
    handler: async (args, ctx) => {
      const parts = args.trim().split(/\s+/);
      if (!parts[0]) {
        ctx.ui.notify(
          "Usage:\n" +
          "  /video demo.mov                        ← 自动检测模型能力\n" +
          "  /video path=demo.mov task='write code' ← 指定分析任务\n" +
          "  /video demo.mov frames=12               ← 强制抽帧模式\n" +
          "  /video demo.mov task='describe UI' frames=6",
          "info",
        );
        return;
      }

      let videoPath = "";
      let task = "";
      let frameCount = DEFAULT_NUM_FRAMES;
      let forceFrames = false;

      for (const p of parts) {
        if (p.startsWith("path=")) videoPath = p.slice(5);
        else if (p.startsWith("task=")) task = p.slice(5);
        else if (p.startsWith("frames=")) { frameCount = Math.max(1, Math.min(Number.parseInt(p.slice(7), 10) || DEFAULT_NUM_FRAMES, MAX_FRAMES)); forceFrames = true; }
        else if (!videoPath) videoPath = p;
      }

      if (!videoPath) { ctx.ui.notify("Please provide a video file path.", "error"); return; }

      let absPath: string;
      try { absPath = await resolvePath(videoPath, ctx.cwd); }
      catch { ctx.ui.notify(`Cannot find video: ${videoPath}`, "error"); return; }

      if (!isVideoFile(absPath)) {
        ctx.ui.notify(`Unsupported video format: ${absPath}`, "error");
        return;
      }

      const fileStat = await stat(absPath);
      const fileName = basename(absPath);
      const mime = getVideoMime(absPath);
      const sizeMB = (fileStat.size / 1024 / 1024).toFixed(1);

      const supportsVideo = modelSupportsVideo(ctx);

      ctx.ui.setStatus("video", `Processing ${fileName} (${sizeMB}MB)...`);

      if (supportsVideo && !forceFrames) {
        // ── Native video path: 上传到远端 → video_url / base64 兜底 ──
        const result = await sendVideoToChat(absPath, fileName, mime, ctx, task);
        if (result.ok) {
          ctx.ui.setStatus("video", `√ ${result.mode}`);
          ctx.ui.notify(`Video queued (${result.mode}). Check next turn.`, "info");
        } else {
          ctx.ui.notify(result.error ?? "Failed to send video", "error");
          ctx.ui.setStatus("video", "failed");
        }

      } else {
        // ── Frame extraction fallback ──
        let ffmpegOk = false;
        try { await findFfmpeg(); ffmpegOk = true; } catch { /* no ffmpeg */ }

        if (!ffmpegOk) {
          ctx.ui.notify(
            "This model doesn't support native video and ffmpeg is not installed.\n" +
            "Install ffmpeg or switch to a Kimi/Gemini model.",
            "error",
          );
          ctx.ui.setStatus("video", "failed");
          return;
        }

        ctx.ui.setStatus("video", `Extracting ${frameCount} frames...`);
        try {
          const { frames, duration } = await extractFrames(absPath, frameCount);
          if (frames.length === 0) {
            ctx.ui.notify("No frames extracted.", "error");
            ctx.ui.setStatus("video", "no frames");
            return;
          }

          const text = `Video analysis (frame extraction) for: ${fileName}\n` +
            `Duration: ${fmtTime(duration)}\n` +
            (task ? `Task: ${task}\n` : "") +
            `Extracted ${frames.length} frames.\n` +
            `${task ? `Focus on: ${task}` : "Describe what the video shows frame by frame."}`;

          const content: any[] = [{ type: "text" as const, text }];
          for (const f of frames) {
            content.push({ type: "image" as const, source: { type: "base64" as const, mediaType: f.mime, data: b64(f.data) } });
          }

          pi.sendUserMessage(content, { deliverAs: "nextTurn" });
          ctx.ui.setStatus("video", `√ ${frames.length} frames queued`);
          ctx.ui.notify(`Extracted ${frames.length} frames from ${fileName}. Check next turn.`, "info");
        } catch (err) {
          ctx.ui.notify(`Extraction failed: ${(err as Error).message}`, "error");
          ctx.ui.setStatus("video", "failed");
        }
      }
    },
  });

  // ═══════════════════════════════════════════════════════════════════
  // Input detection: 检测用户输入中的视频文件
  // ═══════════════════════════════════════════════════════════════════
  pi.on("input", async (event, ctx) => {
    if (event.source === "extension") return { action: "continue" };
    const trimmed = event.text.trim();
    if (!trimmed) return { action: "continue" };

    const words = trimmed.split(/\s+/);
    for (const w of words) {
      if (isVideoFile(w)) {
        try {
          await resolvePath(w, ctx.cwd);
          ctx.ui.setStatus("video", "Video file detected — use /video or ask the agent to analyze it");
        } catch { /* not a real file */ }
      }
    }

    return { action: "continue" };
  });
}
