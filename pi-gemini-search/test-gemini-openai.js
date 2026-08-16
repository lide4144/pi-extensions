/**
 * Gemini OpenAI 兼容接口 — 连通性测试工具
 * ==========================================
 *
 * 功能：
 *   1. 自动拉取站点的可用模型列表（/v1/models）
 *   2. 自动识别 Gemini 模型并选一个测试
 *   3. 测试基础对话 + 流式输出
 *
 * 用法：
 *   方式一：编辑下面 CONFIG 直接填
 *   方式二：设置环境变量（更安全，不写死在代码里）
 *
 *   node test-gemini-openai.js
 */

// =============================================
// 🔧 配置区 — 填写你的 API Key 和 Base URL
// =============================================

const CONFIG = {
  // 🔑 你的 API Key（从站点后台获取）
  apiKey: "sk-your-api-key-here",

  // 🌐 你的 API Base URL（不要加 /v1 后缀）
  // 例如: "https://api.xxx.com"
  baseUrl: "https://your-api-endpoint.com",

  // 🤖 模型名称（留空则由脚本自动从站点获取可用模型列表并选择）
  // 如果留空，脚本会自动选一个 Gemini 模型来测试
  model: "",
};

// =============================================
// 环境变量覆盖（优先级高于 CONFIG）
// =============================================
const API_KEY = process.env.GEMINI_OPENAI_KEY || CONFIG.apiKey;
const BASE_URL = process.env.GEMINI_OPENAI_BASE_URL || CONFIG.baseUrl;
const MODEL_OVERRIDE = process.env.GEMINI_OPENAI_MODEL || CONFIG.model;

// =============================================
//  以下代码无需修改
// =============================================

const color = {
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  red: (s) => `\x1b[31m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
  cyan: (s) => `\x1b[36m${s}\x1b[0m`,
  bold: (s) => `\x1b[1m${s}\x1b[0m`,
  gray: (s) => `\x1b[90m${s}\x1b[0m`,
};

/** 检查配置是否填写 */
function checkConfig() {
  let ok = true;
  if (!API_KEY || API_KEY.includes("sk-xxxx")) {
    console.error(color.red("✗ 请先填写 apiKey！"));
    ok = false;
  }
  if (!BASE_URL || BASE_URL.includes("api.example.com")) {
    console.error(color.red("✗ 请先填写 baseUrl！"));
    ok = false;
  }
  return ok;
}

/** 友好地打印响应体片段（控制台不刷屏） */
function safePreview(text, maxLen = 300) {
  if (!text) return "(空)";
  return text.length > maxLen ? text.slice(0, maxLen) + "..." : text;
}

// ─────────────────────────────────────────────
// 第一步：拉取可用模型列表
// ─────────────────────────────────────────────

async function fetchModels() {
  console.log(
    color.bold(color.cyan("═══════════════════════════════════════════")),
  );
  console.log(color.bold(color.cyan("  📡 第一步：获取可用模型列表")));
  console.log(
    color.bold(color.cyan("═══════════════════════════════════════════")),
  );

  const url = `${BASE_URL.replace(/\/+$/, "")}/v1/models`;

  console.log(`  端点: ${color.yellow(url)}`);
  console.log("");

  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${API_KEY}` },
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.log(color.yellow(`  ⚠  /v1/models 返回 HTTP ${res.status}`));
      if (errText) console.log(color.gray(`    响应: ${safePreview(errText)}`));
      console.log(
        color.yellow("  无法拉取模型列表，将使用默认模型 gemini-2.0-flash"),
      );
      console.log("");
      return null;
    }

    const data = await res.json();
    const allModels = data.data || [];

    if (allModels.length === 0) {
      console.log(color.yellow("  ⚠  模型列表为空"));
      return null;
    }

    // 分离 Gemini 模型和其他模型
    const geminiModels = allModels.filter((m) =>
      m.id.toLowerCase().includes("gemini"),
    );
    const otherModels = allModels.filter(
      (m) => !m.id.toLowerCase().includes("gemini"),
    );

    // 打印 Gemini 模型
    console.log(color.green(`  ✓ 站点返回 ${allModels.length} 个模型`));
    console.log("");

    if (geminiModels.length > 0) {
      console.log(`  🤖 Gemini 模型 (${geminiModels.length} 个):`);
      geminiModels.forEach((m, i) => {
        const tags = [];
        if (m.id.includes("flash")) tags.push("⚡快");
        if (m.id.includes("pro")) tags.push("🔷强");
        if (m.id.includes("think") || m.id.includes("thinking"))
          tags.push("🧠思考");
        console.log(
          `    ${i + 1}. ${color.yellow(m.id)} ${tags.length ? color.gray(tags.join(" ")) : ""}`,
        );
      });
    }

    if (otherModels.length > 0) {
      console.log(`\n  📦 其他模型 (${otherModels.length} 个，仅展示前 5 个):`);
      otherModels.slice(0, 5).forEach((m, i) => {
        console.log(`    ${i + 1}. ${color.gray(m.id)}`);
      });
      if (otherModels.length > 5) {
        console.log(`    ... 还有 ${otherModels.length - 5} 个`);
      }
    }

    console.log("");
    return { all: allModels, gemini: geminiModels };
  } catch (err) {
    console.log(color.yellow(`  ⚠  获取模型列表失败: ${err.message}`));
    console.log(color.yellow("  将使用默认模型 gemini-2.0-flash"));
    console.log("");
    return null;
  }
}

// ─────────────────────────────────────────────
// 第二步：选择一个模型
// ─────────────────────────────────────────────

function selectModel(modelsResult) {
  // 如果用户通过环境变量或 CONFIG 指定了模型，优先使用
  if (MODEL_OVERRIDE) {
    console.log(
      color.cyan(`  📌 使用指定模型: ${color.yellow(MODEL_OVERRIDE)}`),
    );
    console.log("");
    return MODEL_OVERRIDE;
  }

  // 否则从模型列表中自动选一个
  if (modelsResult && modelsResult.gemini.length > 0) {
    // 优先选最新的 Gemini 模型
    const preferred = [
      "gemini-2.5-pro",
      "gemini-2.5-flash",
      "gemini-2.0-flash",
      "gemini-2.0-flash-exp",
      "gemini-1.5-flash",
      "gemini-1.5-pro",
    ];
    for (const name of preferred) {
      const found = modelsResult.gemini.find((m) => m.id.includes(name));
      if (found) {
        console.log(color.cyan(`  📌 自动选择: ${color.yellow(found.id)}`));
        console.log("");
        return found.id;
      }
    }
    // 都没有匹配的就选第一个 Gemini 模型
    const first = modelsResult.gemini[0].id;
    console.log(color.cyan(`  📌 自动选择: ${color.yellow(first)}`));
    console.log("");
    return first;
  }

  // 没有 Gemini 模型但有其他模型，选第一个
  if (modelsResult && modelsResult.all.length > 0) {
    const first = modelsResult.all[0].id;
    console.log(color.yellow(`  ⚠  未找到 Gemini 模型，使用 ${first} 测试`));
    console.log("");
    return first;
  }

  // 兜底
  const fallback = "gemini-2.0-flash";
  console.log(color.yellow(`  ⚠  使用默认模型 ${fallback}`));
  console.log("");
  return fallback;
}

// ─────────────────────────────────────────────
// 第三步：基础对话测试
// ─────────────────────────────────────────────

async function testChatCompletion(model) {
  console.log(
    color.bold(color.cyan("──────────────────────────────────────────")),
  );
  console.log(color.bold(color.cyan("  测试①  基础对话 (非流式)")));
  console.log(
    color.bold(color.cyan("──────────────────────────────────────────")),
  );

  const url = `${BASE_URL.replace(/\/+$/, "")}/v1/chat/completions`;
  console.log(color.gray(`  模型: ${model}`));
  console.log("");

  const body = {
    model,
    messages: [
      {
        role: "system",
        content: "你是一个助手。请用中文简洁回答，不要超过50字。",
      },
      { role: "user", content: "你好！用一句话介绍你自己。" },
    ],
    temperature: 0.7,
    max_tokens: 300,
  };

  const start = Date.now();

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });

    const elapsed = ((Date.now() - start) / 1000).toFixed(1);

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error(color.red(`  ✗ HTTP ${res.status} (${elapsed}s)`));
      console.error(color.gray(`    响应: ${safePreview(errText, 500)}`));
      console.log("");
      return false;
    }

    const data = await res.json();
    const reply = data.choices?.[0]?.message?.content || "(无回复)";
    const usage = data.usage || {};
    const finishReason = data.choices?.[0]?.finish_reason || "unknown";

    console.log(color.green(`  ✓ 成功！耗时 ${elapsed}s`));
    console.log(`  回复: ${reply}`);
    console.log(`  状态: ${color.gray(finishReason)}`);
    if (usage.prompt_tokens || usage.completion_tokens) {
      console.log(
        `  Token: ${color.gray(`${usage.prompt_tokens} → ${usage.completion_tokens} (共 ${usage.total_tokens})`)}`,
      );
    }
    console.log("");
    return true;
  } catch (err) {
    console.error(color.red(`  ✗ 请求失败: ${err.message}`));
    console.log("");
    return false;
  }
}

// ─────────────────────────────────────────────
// 第四步：流式输出测试
// ─────────────────────────────────────────────

async function testStreaming(model) {
  console.log(
    color.bold(color.cyan("──────────────────────────────────────────")),
  );
  console.log(color.bold(color.cyan("  测试②  流式输出 (streaming)")));
  console.log(
    color.bold(color.cyan("──────────────────────────────────────────")),
  );

  const url = `${BASE_URL.replace(/\/+$/, "")}/v1/chat/completions`;
  console.log(color.gray(`  模型: ${model}`));
  console.log("");

  const body = {
    model,
    messages: [
      {
        role: "user",
        content: "用中文写一句关于人工智能的短诗，不超过20个字。",
      },
    ],
    stream: true,
    temperature: 0.5,
    max_tokens: 200,
  };

  const start = Date.now();

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error(color.red(`  ✗ HTTP ${res.status}`));
      console.error(color.gray(`    响应: ${safePreview(errText, 500)}`));
      console.log("");
      return false;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let fullContent = "";
    let chunkCount = 0;
    let usageFromStream = null;

    process.stdout.write("  流式输出: ");

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      const text = decoder.decode(value, { stream: true });
      const lines = text.split("\n").filter((l) => l.startsWith("data: "));

      for (const line of lines) {
        const payload = line.slice(6).trim();
        if (payload === "[DONE]") continue;

        try {
          const parsed = JSON.parse(payload);
          const delta = parsed.choices?.[0]?.delta?.content || "";
          if (delta) {
            fullContent += delta;
            process.stdout.write(delta);
            chunkCount++;
          }
          // 部分实现会在最后一个 chunk 带 usage
          if (parsed.usage) {
            usageFromStream = parsed.usage;
          }
        } catch {
          // 跳过无法解析的行
        }
      }
    }

    const elapsed = ((Date.now() - start) / 1000).toFixed(1);
    console.log("");
    console.log(
      color.green(`\n  ✓ 流式完成！${chunkCount} 个数据块，耗时 ${elapsed}s`),
    );
    if (usageFromStream) {
      console.log(
        `  Token: ${color.gray(`${usageFromStream.prompt_tokens} → ${usageFromStream.completion_tokens}`)}`,
      );
    }
    console.log("");
    return true;
  } catch (err) {
    console.error(color.red(`\n  ✗ 流式失败: ${err.message}`));
    console.log("");
    return false;
  }
}

// ─────────────────────────────────────────────
// 主流程
// ─────────────────────────────────────────────

async function main() {
  console.log("");
  console.log(
    color.bold(color.cyan("╔══════════════════════════════════════════╗")),
  );
  console.log(
    color.bold(color.cyan("║    🧪 Gemini OpenAI 兼容接口测试工具     ║")),
  );
  console.log(
    color.bold(color.cyan("╚══════════════════════════════════════════╝")),
  );
  console.log("");

  // 检查配置
  if (!checkConfig()) {
    console.log(color.yellow("\n💡 设置环境变量可避免修改代码:"));
    console.log(color.gray("   set GEMINI_OPENAI_KEY=sk-你的key"));
    console.log(
      color.gray("   set GEMINI_OPENAI_BASE_URL=https://你的站点.com"),
    );
    console.log(
      color.gray("   set GEMINI_OPENAI_MODEL=gemini-2.0-flash  (可选)"),
    );
    console.log("");
    process.exit(1);
  }

  // 清理 Base URL（去掉末尾的 /v1 等）
  const cleanBase = BASE_URL.replace(/\/+$/, "").replace(/\/v1$/, "");
  process.env.GEMINI_OPENAI_BASE_URL = cleanBase; // 给后续使用

  console.log(
    `  🔑 API Key:   ${color.gray(API_KEY.slice(0, 8) + "..." + API_KEY.slice(-4))}`,
  );
  console.log(`  🌐 Base URL:  ${color.yellow(cleanBase)}`);
  console.log("");

  // 第一步：拉取模型列表
  const modelsResult = await fetchModels();

  // 第二步：选择模型
  const model = selectModel(modelsResult);

  // 第三步：基础对话
  const r1 = await testChatCompletion(model);

  // 第四步：流式输出（如果基础对话通了再测）
  let r2 = false;
  if (r1) {
    r2 = await testStreaming(model);
  } else {
    console.log(color.yellow("  ⚠  基础对话未通过，跳过流式测试"));
    console.log("");
  }

  // ── 汇总 ──
  console.log(
    color.bold(color.cyan("╔══════════════════════════════════════════╗")),
  );
  console.log(
    color.bold(color.cyan("║   📊 测试结果汇总                        ║")),
  );
  console.log(
    color.bold(color.cyan("╚══════════════════════════════════════════╝")),
  );
  console.log(`  🌐 站点: ${color.yellow(cleanBase)}`);
  console.log(`  🤖 模型: ${color.yellow(model)}`);
  console.log("");

  const tests = [
    { name: "① 获取模型列表", ok: modelsResult !== null },
    { name: "② 基础对话", ok: r1 },
    { name: "③ 流式输出", ok: r2 },
  ];

  let pass = 0;
  for (const t of tests) {
    const icon = t.ok ? color.green("✓") : color.red("✗");
    console.log(`  ${icon} ${t.name}`);
    if (t.ok) pass++;
  }

  console.log("");
  if (pass === tests.length) {
    console.log(color.green(color.bold("  🎉 全部通过！站点可用！")));
    console.log("");
    console.log(color.gray("  下一步: 如果要将此站点集成到 Pi agent 扩展中，"));
    console.log(color.gray("  请告诉我，我来帮你修改 gemini-search.ts"));
  } else if (pass >= 2) {
    console.log(color.yellow(color.bold("  ⚠ 基本功能可用，部分测试未通过")));
  } else {
    console.log(
      color.red(color.bold("  ❌ 请检查 API Key 和 Base URL 是否正确")),
    );
  }
  console.log("");

  process.exit(pass >= 2 ? 0 : 1);
}

main().catch((err) => {
  console.error(color.red(`\n运行时错误: ${err.message}`));
  process.exit(1);
});
