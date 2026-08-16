# pi-gemini-search

[![npm version](https://img.shields.io/npm/v/pi-gemini-search?style=for-the-badge)](https://www.npmjs.com/package/pi-gemini-search)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](https://opensource.org/licenses/MIT)

Web search & research tools for the [Pi coding agent](https://github.com/earendil-works/pi),
backed by the Gemini API with Google Search grounding. The agent can call
them autonomously to pull fresh information from the web — without dumping raw
page contents into your conversation.

The key idea: search context stays **inside the tool result**. Gemini does the
searching and reading, then returns only a synthesized answer plus source
URLs, so your main context stays lean. No headless browser, no page-scraping
noise.

---

## ✨ 双模式支持

扩展支持 **两种运行模式**，自动检测配置切换：

### 模式一：原生 Google Gemini API（默认）

使用 Google 官方 API，具备完整的 Google Search 接地搜索 + URL 读取能力。

### 模式二：OpenAI 兼容模式

支持通过 OpenAI 兼容接口（如 one-api、new-api 等中转站）调用 Gemini 模型，
配合 `-search` 后缀模型实现搜索接地。

---

## Tools

Registers two tools the model can call:

- **`web_search`** — quick fact-check / verification. Returns a concise
  synthesized answer (a few sentences) + source URLs. Use for version numbers,
  dates, single facts, a quick second opinion. Uses `url_context` too, so you
  can hand it URLs to cross-check.
- **`web_research`** — in-depth research on a complex topic. Returns a
  thorough, structured answer + source URLs. Use for multi-faceted topics,
  how-tos, architecture opinions, grounded second opinions.

Both tools:

- Ground answers with Google Search (never answer from memory alone).
- Can read specific URLs you pass via the Gemini `url_context` tool — include
  background, constraints, prior conclusions, docs URLs in the query; more
  context = better answer.
- Resolve Gemini's `vertexaisearch.cloud.google.com` redirect links to their
  pure destination URLs (via the 302 `location` header) so only clean links
  enter your context.

---

## 🔧 配置

### 原生模式

需要 Gemini API Key。解析顺序：

1. `GEMINI_API_KEY` 环境变量
2. `~/.pi/agent/auth.json` 中的 `gemini` 条目：
   ```json
   { "gemini": { "key": "..." } }
   ```

获取 Key：[Google AI Studio](https://aistudio.google.com/apikey)

### OpenAI 兼容模式

设置 `GEMINI_OPENAI_BASE_URL` 环境变量即可启用，配置解析顺序：

| 配置项 | 环境变量 | auth.json 路径 | 默认值 |
|--------|----------|----------------|--------|
| API Key | `GEMINI_OPENAI_KEY`（回退 `GEMINI_API_KEY`） | `gemini_openai.key` | — |
| Base URL | `GEMINI_OPENAI_BASE_URL` | `gemini_openai.baseUrl` | — |
| 短查询模型 | `GEMINI_OPENAI_SHORT_MODEL` | `gemini_openai.shortModel` | `gemini-2.5-flash-search` |
| 深度查询模型 | `GEMINI_OPENAI_LONG_MODEL` | `gemini_openai.longModel` | `gemini-2.5-pro-search` |

**auth.json 配置示例：**

```json
{
  "gemini_openai": {
    "key": "your-api-key",
    "baseUrl": "https://your-openai-compatible-endpoint.com",
    "shortModel": "gemini-2.5-flash-search",
    "longModel": "gemini-2.5-pro-search"
  }
}
```

> ⚡ 建议使用带 `-search` 后缀的模型，这样才能获得 Google Search 接地搜索能力。
> 可用模型列表可通过 `GET /v1/models` 端点实时获取。

---

## 📦 安装

```bash
pi install npm:pi-gemini-search
```

从 GitHub：

```bash
pi install git:github.com/nilskluewer/pi-gemini-search
# or pin a version:
pi install git:github.com/nilskluewer/pi-gemini-search@v0.1.0
```

从本地路径：

```bash
pi install /path/to/pi-gemini-search
```

不安装直接试：

```bash
pi -e git:github.com/nilskluewer/pi-gemini-search
```

---

## 🧪 快速测试连通性

项目附带了一个测试脚本，验证你的站点和模型是否可用：

```bash
# 方法一：编辑 test-gemini-openai.js 填入配置
node test-gemini-openai.js

# 方法二：使用环境变量（推荐）
set GEMINI_OPENAI_KEY=your-key
set GEMINI_OPENAI_BASE_URL=https://your-endpoint.com
node test-gemini-openai.js
```

脚本会自动：
1. 拉取站点可用模型列表
2. 自动选择 Gemini 模型
3. 测试基础对话
4. 测试流式输出

---

## How it differs from just using `curl`

You already have `bash` + `curl`. This package is for when you don't have a
specific URL, or want a *synthesized* answer rather than a verbatim page dump:

- **Quick fact / no URL / broad research** → `web_search` / `web_research`
  (synthesized, lean, lossy).
- **Specific doc page you need verbatim** → fetch the `.md` with `curl`
  (full fidelity). Many Mintlify-hosted docs serve clean Markdown when you
  append `.md` to the URL.

---

## License

MIT
