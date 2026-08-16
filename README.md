# pi-extensions

pi Coding Agent 扩展插件集合（每个插件一个子目录）。

## 插件索引

| 插件 | 说明 | 安装 |
|------|------|------|
| [vision-tool.ts](vision-tool.ts) | 识图（`analyze_image`）+ `/vision-model`：只走 pi 已注册路由的模型（默认 mimo-v2.5），端点/key 由 pi provider 解析 | 复制到 `~/.pi/agent/extensions/` |
| [pi-auto-date](pi-auto-date) | 日期相关扩展 | 其 `extensions/` 内文件复制到 `~/.pi/agent/extensions/` |
| [pi-gemini-search](pi-gemini-search) | Gemini 搜索扩展（apikey 格式兼容处理） | 同上 |
| [pi-terminal-tmux](pi-terminal-tmux) | 通过 tmux 运行交互式 TTY 程序（spawn/按键/截图/停止） | 同上 |
| [video-tools](video-tools) | 视频分析扩展（Kimi 风格：上传 provider / ffmpeg 抽帧） | `index.ts` 复制到 `~/.pi/agent/extensions/` |
| [pi-web-access](pi-web-access) | 自定义 Gemini 网关 + 网页访问（搜索/抓取/PDF/YouTube 等） | 见其 README（较大，含多文件） |
| [pi-vision-agent](pi-vision-agent) | 本地视觉识别（Qwen3-VL Docker 部署 + analyze_image 扩展；历史方案，新版见 vision-tool.ts） | 见其 README |
| [my-llm-workflow](my-llm-workflow) | 多 Agent LLM 工作流编排器（基于 pi SDK，4 阶段开发链路） | 见其 README |

> `pi-gemini-search` 为 fork（上游 [nilskluewer/pi-gemini-search](https://github.com/nilskluewer/pi-gemini-search)），保留其 LICENSE。

## 常用操作

- 识图：让 pi 调用 `analyze_image`，或 `/vision-model` 切换/查看模型
- 各插件详细用法见对应子目录 README