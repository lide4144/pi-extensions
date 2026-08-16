# pi-extensions

pi Coding Agent 扩展插件集合。

## vision-tool — 识图（analyze_image）+ /vision-model

用**pi 已注册路由的模型**（默认 mimo-v2.5）识别/描述本地图片。端点与 API Key 全部由 pi 的 provider 路由解析，不在配置里存任何凭据。

### 功能

- `analyze_image` 工具：识图（截图 / UI 布局 / 报错信息 / 生成结果等），OpenAI 兼容 `chat/completions`
- `/vision-model` 命令：
  - 无参数：交互式从 pi 已注册且带视觉能力的模型中选一个
  - `show`：查看当前模型 / 端点 / 打码 key / 认证来源
  - `/vision-model <完整模型id>`：快捷设置（校验必须存在于注册表）

### 安装

把 `vision-tool.ts` 放到自动发现目录后 `/reload` 即可：

```
~/.pi/agent/extensions/vision-tool.ts
```

或在本仓库根目录跑 `pi install .`（需 package.json 时另行补充）。

### 配置

- 配置文件：`~/.pi/vision-config.json`，仅存 `{"model": "<provider>/<model-id>"}`，如 `opencode-go/xiaomi/mimo-v2.5-pro`
- 环境变量 `PI_VISION_MODEL` 可覆盖模型（须命中 pi 注册表）；`PI_VISION_CONFIG` 可改配置文件路径
- 未做任何配置时默认取注册表中名字含 `mimo-v2.5` 的模型