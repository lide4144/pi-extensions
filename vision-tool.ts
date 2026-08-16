import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

/**
 * 识图模型只从 pi 已注册的模型里选（如 mimo-v2.5），
 * Base URL / API Key 全部由 pi 的 provider 路由解析，不手填。
 */
interface VisionConfig {
  /** pi 注册模型的完整 id，如 "opencode-go/xiaomi/mimo-v2.5-pro" */
  model: string;
}

const DEFAULT_MODEL_FRAGMENT = "mimo-v2.5";
const CONFIG_PATH = process.env.PI_VISION_CONFIG || join(homedir(), ".pi", "vision-config.json");

interface RegistryModel {
  id: string;
  provider: string;
  input?: string[];
  baseUrl: string;
  name?: string;
}

function fullId(m: RegistryModel): string {
  return `${m.provider}/${m.id}`;
}

function loadConfig(): Partial<VisionConfig> {
  try {
    if (existsSync(CONFIG_PATH)) {
      return JSON.parse(readFileSync(CONFIG_PATH, "utf-8"));
    }
  } catch {
    /* ignore malformed config */
  }
  return {};
}

/** 从 pi 注册表找默认识图模型（mimo-v2.5）；找不到返回 undefined */
function defaultModel(models: RegistryModel[]): RegistryModel | undefined {
  return (
    models.find((m) => fullId(m).toLowerCase().includes(DEFAULT_MODEL_FRAGMENT)) ||
    models.find((m) => (m.input || []).includes("image"))
  );
}

/** 解析配置的模型；env PI_VISION_MODEL 可覆盖（仍须是注册表中的 id） */
function resolveModel(models: RegistryModel[], cfg: Partial<VisionConfig>, envModel?: string): RegistryModel | undefined {
  const want = envModel || cfg.model;
  if (!want) return defaultModel(models);
  const low = want.toLowerCase();
  return models.find((m) => fullId(m).toLowerCase() === low || m.id.toLowerCase() === low);
}

interface ResolvedAuth {
  apiKey?: string;
  headers?: Record<string, string>;
  baseUrl?: string;
}

function mimeFor(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() || "png";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  if (ext === "bmp") return "image/bmp";
  return "image/png";
}

function maskKey(key: string): string {
  if (!key) return "(未设置)";
  if (key.length <= 8) return "****";
  return `${key.slice(0, 4)}...${key.slice(-4)}`;
}

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "analyze_image",
    label: "识图",
    description:
      "用 pi 已注册路由的视觉模型（默认 mimo-v2.5，可用 /vision-model 切换）识别/描述一张本地图片的内容。适合：查看截图/UI布局/报错信息/生成结果图。传入图片路径和可选问题。",
    parameters: Type.Object({
      path: Type.String({ description: "图片文件绝对路径，如 C:/Users/xxx/Desktop/1.png" }),
      question: Type.Optional(Type.String({ description: "对图片的具体问题，如：描述 UI 布局 / 找出报错信息 / 这张图画的什么" })),
    }),
    async execute(_toolCallId, params: { path: string; question?: string }, signal, _onUpdate, ctx) {
      const { path, question } = params;
      if (!existsSync(path)) {
        return { content: [{ type: "text", text: `图片不存在: ${path}` }], details: {} };
      }

      const registry = ctx.modelRegistry;
      const models = (registry.getAvailable() || []) as RegistryModel[];
      const model = resolveModel(models, loadConfig(), process.env.PI_VISION_MODEL);
      if (!model) {
        return {
          content: [{ type: "text", text: `识图模型未配置，请先运行 /vision-model 从已注册模型中选择（可选带视觉的 mimo-v2.5）` }],
          details: {},
        };
      }

      // 端点与 key 全部从 pi 的 provider 路由解析
      let auth: ResolvedAuth = {};
      const resolved = await registry.getApiKeyAndHeaders(model as never);
      if (resolved && (resolved as { ok?: boolean }).ok !== false) {
        auth = {
          apiKey: (resolved as { apiKey?: string }).apiKey,
          headers: (resolved as { headers?: Record<string, string> }).headers,
          baseUrl: (resolved as { baseUrl?: string }).baseUrl,
        };
      }
      const baseUrl = (auth.baseUrl || (model as { baseUrl?: string }).baseUrl || "").replace(/\/$/, "");
      if (!baseUrl) {
        return { content: [{ type: "text", text: `模型 ${fullId(model)} 的 provider 未配置 baseUrl，无法调用` }], details: {} };
      }

      const b64 = readFileSync(path).toString("base64");
      const prompt = question || "请详细描述这张图片的内容，包括主体、布局、文字和风格。";
      const body = {
        model: model.id,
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
        resp = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(auth.headers || {}),
            ...(auth.apiKey ? { Authorization: `Bearer ${auth.apiKey}` } : {}),
          },
          body: JSON.stringify(body),
          signal,
        });
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        return { content: [{ type: "text", text: `无法连接视觉模型 (${fullId(model)} @ ${baseUrl}): ${msg}` }], details: {} };
      }

      if (!resp.ok) {
        const errText = await resp.text().catch(() => "");
        return {
          content: [{ type: "text", text: `视觉模型调用失败 (HTTP ${resp.status}): ${errText.slice(0, 400)}` }],
          details: {},
        };
      }

      const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const text = data.choices?.[0]?.message?.content?.trim() || "(模型返回空内容)";
      return { content: [{ type: "text", text }], details: {} };
    },
  });

  // /vision-model：从 pi 已注册模型里交互式选择识图模型。子命令：show 查看当前
  pi.registerCommand("vision-model", {
    description: "从 pi 已注册的模型中选择识图模型（默认 mimo-v2.5）；show 查看当前；也可直接 /vision-model <完整模型id>",
    handler: async (args, ctx) => {
      const registry = ctx.modelRegistry;
      const models = (registry.getAvailable() || []) as RegistryModel[];
      const cfg = loadConfig();
      const arg = (args || "").trim();

      if (arg === "show") {
        const current = resolveModel(models, cfg, process.env.PI_VISION_MODEL);
        if (!current) {
          ctx.ui.notify("识图模型未配置（注册表中也找不到默认 mimo-v2.5），请运行 /vision-model 选择", "warning");
          return;
        }
        const auth = await registry.getProviderAuth(current.provider as never).catch(() => undefined) as
          | { auth?: { apiKey?: string; source?: string }; env?: Record<string, string> }
          | undefined;
        const key = auth?.auth?.apiKey;
        const baseUrl = current.baseUrl || "";
        ctx.ui.notify(
          `识图模型 → ${fullId(current)}\nendpoint: ${baseUrl}\napi key: ${maskKey(key || "")}\n来源: ${auth?.auth?.source || "pi provider 路由"}`,
          "info"
        );
        return;
      }

      if (arg) {
        // 快速设置：直接给完整模型 id
        const found = models.find((m) => fullId(m).toLowerCase() === arg.toLowerCase());
        if (!found) {
          ctx.ui.notify(`注册表中没有 ${arg}。可用模型较多，建议交互式选择；已注册 id 示例: ${models.slice(0, 5).map(fullId).join(", ")}`, "warning");
          return;
        }
        saveModel(fullId(found), ctx);
        return;
      }

      // 交互式：优先列带视觉输入的模型
      const vision = models.filter((m) => (m.input || []).includes("image"));
      const candidates = vision.length > 0 ? vision : models;
      if (candidates.length === 0) {
        ctx.ui.notify("pi 注册表里没有可用模型，请先在 pi 中配置 provider/模型", "error");
        return;
      }
      const labels = candidates.map((m) => (m.name && m.name !== m.id ? `${fullId(m)}  (${m.name})` : fullId(m)));
      const choice = await ctx.ui.select("选择识图模型（已注册路由，端点/key 由 pi 提供）:", labels);
      if (!choice) return; // 取消
      const idx = labels.indexOf(choice);
      saveModel(fullId(candidates[idx]), ctx);
    },
  });

  function saveModel(full: string, ctx: ExtensionContext) {
    try {
      writeFileSync(CONFIG_PATH, JSON.stringify({ model: full }, null, 2), "utf-8");
      ctx.ui.notify(`识图模型已设为 ${full}（端点/key 走 pi 路由）`, "info");
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      ctx.ui.notify(`保存失败: ${msg}`, "error");
    }
  }
}