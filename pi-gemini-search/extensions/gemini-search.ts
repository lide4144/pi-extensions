/**
 * Gemini Search extension
 *
 * Registers two tools the model can call autonomously for live/fresh info:
 *   - web_search   : quick verification / fact check (short answer)
 *   - web_research : complex topics (longer, more detailed answer)
 *
 * TWO MODES:
 *
 * 1) Native Google Gemini API (default)
 *    Uses the official Gemini API with Google Search grounding.
 *    API key: GEMINI_API_KEY env var or ~/.pi/agent/auth.json -> { gemini: { key } }
 *
 * 2) OpenAI-compatible mode (set GEMINI_OPENAI_BASE_URL to enable)
 *    Uses an OpenAI-compatible endpoint (e.g. one-api, new-api, aihubmix)
 *    with -search suffix models for Google Search grounding.
 *    Config env vars:
 *      GEMINI_OPENAI_KEY        — API key
 *      GEMINI_OPENAI_BASE_URL   — base URL (e.g. https://gcli.ggchan.dev)
 *      GEMINI_OPENAI_SHORT_MODEL — model for quick search
 *                                  default: gemini-2.5-flash-search
 *      GEMINI_OPENAI_LONG_MODEL  — model for in-depth research
 *                                  default: gemini-2.5-pro-search
 *    Also reads from ~/.pi/agent/auth.json -> { gemini_openai: { key, baseUrl, ... } }
 */

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

// ── 原生 Google API 配置 ──
const GEMINI_MODEL_SHORT = "gemini-3.1-flash-lite";
const GEMINI_MODEL_LONG = "gemini-3.5-flash";
const GEMINI_ENDPOINT = (model: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

// ── OpenAI 兼容模式配置（默认值） ──
const OPENAI_DEFAULT_SHORT_MODEL = "gemini-2.5-flash-search";
const OPENAI_DEFAULT_LONG_MODEL = "gemini-2.5-pro-search";

const MAX_SOURCES = 6;
const RESOLVE_TIMEOUT_MS = 4000;

// Transient statuses Google recommends retrying with exponential backoff.
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const MAX_RETRIES = 3;
const MAX_BACKOFF_MS = 16_000;
const MAX_RETRY_AFTER_MS = 60_000;

const SYSTEM_INSTRUCTION = `You are a web research assistant with live internet access via two tools: google_search (web search) and url_context (fetch & read specific URLs the user gives you).
RULES:
- ALWAYS ground your answer using these tools. Never answer from memory alone — search the web and/or read any URLs provided.
- If the input includes URLs, READ them with url_context before answering.
- Treat the input as context-rich: it may contain background, constraints, prior conclusions, or a request for a second opinion. Use all of it.
- State facts directly. Include version numbers, dates, and names when relevant.
- When asked for an opinion or analysis, reason from grounded evidence and clearly separate fact from judgment.
- Do not add filler, disclaimers, or conversational preamble.
- If results are uncertain, missing, or conflicting, say so briefly.
- Cite which sources support key claims where useful.`;

// ── OpenAI 兼容模式配置解析 ──

interface OpenAIConfig {
  key: string;
  baseUrl: string;
  shortModel: string;
  longModel: string;
}

function resolveOpenAIConfig(): OpenAIConfig | null {
  // 1) 环境变量优先
  const envBaseUrl = process.env["GEMINI_OPENAI_BASE_URL"];
  if (envBaseUrl) {
    const key =
      process.env["GEMINI_OPENAI_KEY"] ||
      process.env["GEMINI_API_KEY"] ||
      "";
    if (!key) return null;
    return {
      key,
      baseUrl: envBaseUrl.replace(/\/+$/, "").replace(/\/v1$/, ""),
      shortModel:
        process.env["GEMINI_OPENAI_SHORT_MODEL"] || OPENAI_DEFAULT_SHORT_MODEL,
      longModel:
        process.env["GEMINI_OPENAI_LONG_MODEL"] || OPENAI_DEFAULT_LONG_MODEL,
    };
  }

  // 2) 回退到 auth.json
  try {
    const authPath = join(homedir(), ".pi", "agent", "auth.json");
    const auth = JSON.parse(readFileSync(authPath, "utf-8")) as {
      gemini_openai?: {
        key?: string;
        baseUrl?: string;
        shortModel?: string;
        longModel?: string;
      };
    };
    const cfg = auth.gemini_openai;
    if (cfg?.key && cfg?.baseUrl) {
      return {
        key: cfg.key,
        baseUrl: cfg.baseUrl.replace(/\/+$/, "").replace(/\/v1$/, ""),
        shortModel: cfg.shortModel || OPENAI_DEFAULT_SHORT_MODEL,
        longModel: cfg.longModel || OPENAI_DEFAULT_LONG_MODEL,
      };
    }
  } catch {
    // not configured
  }

  return null;
}

// ── 原生 Google API Key 解析 ──

function resolveApiKey(): string {
  const fromEnv = process.env["GEMINI_API_KEY"];
  if (fromEnv) return fromEnv;

  try {
    const authPath = join(homedir(), ".pi", "agent", "auth.json");
    const auth = JSON.parse(readFileSync(authPath, "utf-8")) as {
      gemini?: { key?: string };
    };
    const key = auth.gemini?.key;
    if (key) return key;
  } catch {
    // fall through to error below
  }

  throw new Error(
    "Gemini API key not found. Set GEMINI_API_KEY or add a `gemini` entry to ~/.pi/agent/auth.json.",
  );
}

// ── 类型定义 ──

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    groundingMetadata?: {
      webSearchQueries?: string[];
      groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
    };
  }>;
  error?: { message?: string };
}

interface OpenAIChatResponse {
  choices?: Array<{
    message?: { content?: string };
    finish_reason?: string;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  error?: { message?: string };
}

interface RunOptions {
  query: string;
  detail: "short" | "long";
}

// ── 工具函数 ──

/**
 * Resolve a vertexaisearch redirect URL to its pure destination by reading the
 * 302 `location` header. Falls back to the original URL on any failure.
 */
async function resolveUrl(url: string, signal: AbortSignal): Promise<string> {
  if (!url.includes("vertexaisearch.cloud.google.com")) return url;
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal,
    });
    const loc = res.headers.get("location");
    if (loc) return loc;
  } catch {
    // ignore — return original
  }
  return url;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// ── OpenAI 兼容模式搜索 ──

async function runSearchOpenAI(
  { query, detail }: RunOptions,
  signal: AbortSignal,
  config: OpenAIConfig,
): Promise<{
  text: string;
  sourceCount: number;
  groundingQueries: string[];
}> {
  const model = detail === "long" ? config.longModel : config.shortModel;
  const timeoutMs = detail === "long" ? 120_000 : 60_000;
  const maxTokens = detail === "long" ? 8000 : 2000;

  const instruction =
    detail === "long"
      ? `You are a web research assistant with live search access. This is a COMPLEX research query. Provide a thorough, well-structured answer covering the key facets of the topic. Organize with short sections or bullet points where helpful. Aim for completeness over brevity. Include specific information, dates, and source attributions where possible.`
      : `You are a web research assistant with live search access. This is a QUICK verification query. Answer as concisely as possible — ideally one to three sentences. Only include the essential fact(s) needed to verify or check.`;

  const url = `${config.baseUrl}/v1/chat/completions`;

  const body = {
    model,
    messages: [
      { role: "system", content: instruction },
      { role: "user", content: query },
    ],
    max_tokens: maxTokens,
    temperature: 0.4,
  };

  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const combined =
    "any" in AbortSignal
      ? AbortSignal.any([signal, timeoutSignal])
      : timeoutSignal;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.key}`,
    },
    body: JSON.stringify(body),
    signal: combined,
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`OpenAI API error (${response.status}): ${errText}`);
  }

  const data = (await response.json()) as OpenAIChatResponse;

  if (data.error) {
    throw new Error(`OpenAI API error: ${data.error.message ?? "unknown"}`);
  }

  const content = data.choices?.[0]?.message?.content?.trim() ?? "(no answer returned)";

  // 在 OpenAI 兼容模式下，搜索接地信息已内嵌在回答文本中
  // （-search 后缀模型已将搜索集成到生成过程中）
  // 尝试从文本中提取来源信息作为参考
  const sourceCount = (content.match(/(?:来源|source|ref|http|https?:\/\/)/gi) || []).length;

  return {
    text: content,
    sourceCount,
    groundingQueries: [query],
  };
}

// ── 原生 Google API 搜索 ──

async function runSearchNative(
  { query, detail }: RunOptions,
  signal: AbortSignal,
): Promise<{
  text: string;
  sourceCount: number;
  groundingQueries: string[];
}> {
  const apiKey = resolveApiKey();

  const instruction =
    detail === "long"
      ? `${SYSTEM_INSTRUCTION}\nThis is a COMPLEX research query. Provide a thorough, well-structured answer covering the key facets of the topic. Organize with short sections or bullet points where helpful. Aim for completeness over brevity.`
      : `${SYSTEM_INSTRUCTION}\nThis is a QUICK verification query. Answer as concisely as possible — ideally one to three sentences. Only include the essential fact(s) needed to verify or check.`;

  const model = detail === "long" ? GEMINI_MODEL_LONG : GEMINI_MODEL_SHORT;
  const flexTimeout = detail === "long" ? 160_000 : 60_000;
  const standardTimeout = detail === "long" ? 260_000 : 60_000;

  const buildBody = (serviceTier: "flex" | "standard") => ({
    system_instruction: { parts: [{ text: instruction }] },
    contents: [{ parts: [{ text: query }] }],
    tools: [{ google_search: {} }, { url_context: {} }],
    serviceTier,
    generationConfig: {
      temperature: 0.4,
      maxOutputTokens: detail === "long" ? 12000 : 2000,
      thinkingConfig: {
        thinkingLevel: detail === "long" ? "HIGH" : "MINIMAL",
      },
    },
  });

  const doFetch = async (
    serviceTier: "flex" | "standard",
    timeoutMs: number,
  ): Promise<Response> => {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const combined =
      "any" in AbortSignal
        ? AbortSignal.any([signal, timeoutSignal])
        : timeoutSignal;
    return fetch(GEMINI_ENDPOINT(model), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-goog-api-key": apiKey,
      },
      body: JSON.stringify(buildBody(serviceTier)),
      signal: combined,
    });
  };

  const sleep = (ms: number): Promise<void> =>
    new Promise((resolve, reject) => {
      const t = setTimeout(resolve, ms);
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(t);
          reject(new Error("aborted"));
        },
        { once: true },
      );
    });

  const parseRetryAfter = (header: string | null): number | undefined => {
    if (!header) return undefined;
    const secs = Number(header);
    if (Number.isFinite(secs)) return secs * 1000;
    const date = Date.parse(header);
    if (Number.isFinite(date)) return Math.max(0, date - Date.now());
    return undefined;
  };

  const backoffDelay = (attempt: number, retryAfterMs?: number): number => {
    if (retryAfterMs !== undefined) {
      return Math.min(retryAfterMs, MAX_RETRY_AFTER_MS);
    }
    const base = Math.min(1000 * 2 ** attempt, MAX_BACKOFF_MS);
    return base + Math.random() * 500;
  };

  const fetchWithRetry = async (
    serviceTier: "flex" | "standard",
    timeoutMs: number,
  ): Promise<Response> => {
    let lastResponse: Response | undefined;
    let lastError: unknown;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      if (signal.aborted) throw new Error("aborted");
      try {
        const res = await doFetch(serviceTier, timeoutMs);
        if (res.ok || !RETRYABLE_STATUS.has(res.status)) return res;
        lastResponse = res;
        lastError = undefined;
      } catch (err) {
        if (signal.aborted) throw err;
        lastError = err;
        lastResponse = undefined;
      }
      if (attempt < MAX_RETRIES) {
        const retryAfterMs = parseRetryAfter(
          lastResponse?.headers.get("retry-after") ?? null,
        );
        await sleep(backoffDelay(attempt, retryAfterMs));
      }
    }
    if (lastResponse) return lastResponse;
    throw lastError;
  };

  let response: Response;
  try {
    response = await fetchWithRetry("flex", flexTimeout);
  } catch (err) {
    if (signal.aborted) throw err;
    response = await fetchWithRetry("standard", standardTimeout);
  }

  if (!response.ok && RETRYABLE_STATUS.has(response.status)) {
    response = await fetchWithRetry("standard", standardTimeout);
  }

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini API error (${response.status}): ${errText}`);
  }

  const data = (await response.json()) as GeminiResponse;

  if (data.error) {
    throw new Error(`Gemini API error: ${data.error.message ?? "unknown"}`);
  }

  const candidate = data.candidates?.[0];
  const answer =
    candidate?.content?.parts?.map((p) => p.text ?? "").join("\n").trim() ??
    "(no answer returned)";

  const chunks = candidate?.groundingMetadata?.groundingChunks ?? [];
  const rawUrls = chunks
    .map((c) => c.web?.uri)
    .filter((u): u is string => !!u)
    .slice(0, MAX_SOURCES);

  const resolved = await Promise.all(
    rawUrls.map((u) => resolveUrl(u, signal)),
  );

  const seen = new Set<string>();
  const sources: string[] = [];
  for (const u of resolved) {
    if (seen.has(u)) continue;
    seen.add(u);
    const host = hostOf(u);
    sources.push(`${sources.length + 1}. ${host ? host + " — " : ""}${u}`);
  }

  const text =
    sources.length > 0
      ? `${answer}\n\nSources:\n${sources.join("\n")}`
      : answer;

  return {
    text,
    sourceCount: sources.length,
    groundingQueries: candidate?.groundingMetadata?.webSearchQueries ?? [],
  };
}

// ── 统一入口，根据配置自动选择模式 ──

async function runSearch(
  options: RunOptions,
  signal: AbortSignal,
): Promise<{
  text: string;
  sourceCount: number;
  groundingQueries: string[];
  mode: "native" | "openai";
  model: string;
}> {
  const openAIConfig = resolveOpenAIConfig();

  if (openAIConfig) {
    const model =
      options.detail === "long"
        ? openAIConfig.longModel
        : openAIConfig.shortModel;
    const result = await runSearchOpenAI(options, signal, openAIConfig);
    return { ...result, mode: "openai", model };
  }

  const model =
    options.detail === "long" ? GEMINI_MODEL_LONG : GEMINI_MODEL_SHORT;
  const result = await runSearchNative(options, signal);
  return { ...result, mode: "native", model };
}

// ── 工具注册 ──

function errorResult(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    details: {},
  };
}

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "web_search",
    label: "Web Search",
    description:
      "Quick fact-check or verification via a companion model WITH live web access. " +
      "It searches the web + reads any URLs you pass, then returns ONLY a concise synthesized answer + source URLs — no raw page dumps, no irrelevant content noise, so your context stays lean. " +
      "Input is context-rich: include background, the claim to verify, URLs to cross-check; more context = better answer. " +
      "Use for version numbers, dates, single facts, or a quick second opinion. For complex topics use web_research.",
    parameters: Type.Object({
      query: Type.String({
        description: "The specific fact or question to verify on the web.",
      }),
    }),
    async execute(_toolCallId, params, signal) {
      try {
        const result = await runSearch(
          { query: params.query, detail: "short" },
          signal ?? new AbortController().signal,
        );
        return {
          content: [{ type: "text" as const, text: result.text }],
          details: {
            mode: result.mode,
            model: result.model,
            depth: "short",
            sourceCount: result.sourceCount,
            groundingQueries: result.groundingQueries,
          },
        };
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : String(err));
      }
    },
  });

  pi.registerTool({
    name: "web_research",
    label: "Web Research",
    description:
      "In-depth research, comparison, or grounded second opinion via a companion model WITH live web access. " +
      "It searches the web + reads any URLs you pass, then returns ONLY a synthesized, structured answer + source URLs — no raw page dumps, no irrelevant content noise, so your context stays lean. " +
      "Input is context-rich: include background, constraints, prior conclusions, docs URLs to read; more context = better answer. " +
      "Use for multi-faceted topics, how-tos, architecture opinions. For quick checks use web_search.",
    parameters: Type.Object({
      query: Type.String({
        description: "The complex topic or research question to investigate on the web.",
      }),
    }),
    async execute(_toolCallId, params, signal) {
      try {
        const result = await runSearch(
          { query: params.query, detail: "long" },
          signal ?? new AbortController().signal,
        );
        return {
          content: [{ type: "text" as const, text: result.text }],
          details: {
            mode: result.mode,
            model: result.model,
            depth: "long",
            sourceCount: result.sourceCount,
            groundingQueries: result.groundingQueries,
          },
        };
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : String(err));
      }
    },
  });
}
