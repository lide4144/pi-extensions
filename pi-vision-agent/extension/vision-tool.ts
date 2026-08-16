import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

interface VisionConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

/**
 * 可选：从 pi 的 auth.json 读取 provider key。
 * 仅当配置文件里指定了 `provider`（且 apiKey 为空）时才启用。
 * 不硬编码任何 provider 名，key 始终不落盘到项目配置。
 */
function readPiAuthKey(provider: string): string | null {
  try {
    const authPath = join(homedir(), ".pi", "agent", "auth.json");
    if (!existsSync(authPath)) return null;
    const auth = JSON.parse(readFileSync(authPath, "utf-8"));
    const entry = auth[provider];
    if (!entry) return null;
    return entry.key || entry.apiKey || null;
  } catch {
    return null;
  }
}

function loadConfig(): VisionConfig {
  const configPath = process.env.PI_VISION_CONFIG || join(homedir(), ".pi", "vision-config.json");
  let fileCfg: Partial<VisionConfig & { provider?: string }> = {};
  try {
    if (existsSync(configPath)) {
      fileCfg = JSON.parse(readFileSync(configPath, "utf-8"));
    }
  } catch {
    /* ignore malformed config */
  }

  // 优先级：环境变量 → 配置文件 apiKey → pi auth.json（仅当配置了 provider）
  const apiKey =
    process.env.PI_VISION_API_KEY ||
    fileCfg.apiKey ||
    (fileCfg.provider ? readPiAuthKey(fileCfg.provider) : null) ||
    "";

  return {
    baseUrl: process.env.PI_VISION_BASE_URL || fileCfg.baseUrl || "http://127.0.0.1:8080/v1",
    apiKey,
    model: process.env.PI_VISION_MODEL || fileCfg.model || "Qwen3VL-8B-Instruct-Q4_K_M.gguf",
  };
}

function mimeFor(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() || "png";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  if (ext === "bmp") return "image/bmp";
  return "image/png";
}

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "analyze_image",
    label: "识图",
    description:
      "用视觉语言模型识别/描述一张本地图片的内容（默认走本地 Docker 部署的 Qwen3-VL，OpenAI 兼容端点）。适合：查看截图/UI布局/报错信息/生成结果图。传入图片路径和可选问题。端点/模型可用环境变量 PI_VISION_BASE_URL / PI_VISION_MODEL / PI_VISION_API_KEY 或 ~/.pi/vision-config.json 覆盖。",
    parameters: Type.Object({
      path: Type.String({ description: "图片文件绝对路径，如 C:/Users/xxx/Desktop/1.png" }),
      question: Type.Optional(Type.String({ description: "对图片的具体问题，如：描述 UI 布局 / 找出报错信息 / 这张图画的什么" })),
    }),
    async execute(_toolCallId, params: { path: string; question?: string }, signal) {
      const { path, question } = params;
      if (!existsSync(path)) {
        return { content: [{ type: "text", text: `图片不存在: ${path}` }], details: {} };
      }
      const cfg = loadConfig();
      const b64 = readFileSync(path).toString("base64");
      const prompt = question || "请详细描述这张图片的内容，包括主体、布局、文字和风格。";
      const body = {
        model: cfg.model,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: `data:${mimeFor(path)};base64,${b64}` } },
            ],
          },
        ],
        max_tokens: 1024,
      };

      let resp: Response;
      try {
        resp = await fetch(`${cfg.baseUrl.replace(/\/$/, "")}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
          },
          body: JSON.stringify(body),
          signal,
        });
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        return {
          content: [{ type: "text", text: `无法连接视觉模型 (${cfg.baseUrl}): ${msg}\n\n请确认 Docker 服务已启动，或修改 ~/.pi/vision-config.json 指向正确的端点。` }],
          details: {},
        };
      }

      if (!resp.ok) {
        const errText = await resp.text().catch(() => "");
        return {
          content: [{ type: "text", text: `视觉模型调用失败 (HTTP ${resp.status}): ${errText.slice(0, 400)}` }],
          details: {},
        };
      }

      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content?.trim() || "(模型返回空内容)";
      return { content: [{ type: "text", text }], details: {} };
    },
  });
}
