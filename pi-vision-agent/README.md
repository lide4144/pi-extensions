# Pi Vision Agent

给 [pi](https://github.com/earendil-works/pi) 编码代理添加**本地视觉识别能力**的完整方案：
- 🖼️ **pi 扩展**：提供 `analyze_image` 工具，让 pi 能看图（截图 / UI / 报错 / 生成结果）
- 🐳 **Docker 部署**：Qwen3-VL 视觉模型，一键启动 OpenAI 兼容服务（AMD ROCm / NVIDIA CUDA / CPU 全支持）
- 🔒 **无敏感信息**：API key 零落盘，通过环境变量或密钥引用传递

## 效果

基于 **Qwen3-VL-8B** 的识图质量，远优于通用编码模型的"看图"能力（精确读出 UI 文字、数字、场景细节，并能分析视觉问题）。

## 快速开始

### 1. Docker 启动视觉服务（推荐）

```bash
# 1. 下载模型到 ./models/（见 docs/MODEL_DOWNLOAD.md）
# 2. 进入 docker 目录
cd docker
cp .env.example .env

# 3. 启动（AMD ROCm GPU 自动直通）
docker compose up -d

# 4. 验证
curl http://127.0.0.1:8080/health
# → {"status":"ok"}
```

不同硬件只需换镜像 tag（见 `docker/docker-compose.yml` 注释）：
| 硬件 | 镜像 |
|---|---|
| AMD Radeon (ROCm) | `ghcr.io/ggml-org/llama.cpp:server-rocm` |
| NVIDIA | `ghcr.io/ggml-org/llama.cpp:server-cuda` |
| 通用 GPU (Vulkan) | `ghcr.io/ggml-org/llama.cpp:server-vulkan` |
| 纯 CPU | `ghcr.io/ggml-org/llama.cpp:server-cpu` |

### 2. 安装 pi 扩展

```bash
# 复制扩展到 pi 的扩展目录
cp extension/vision-tool.ts ~/.pi/agent/extensions/

# 复制配置（可选，不配置则用默认值）
cp config/vision-config.example.json ~/.pi/vision-config.json
```

在 pi 中执行 `/reload`，然后：

```
analyze_image 查看 C:/Users/xxx/Desktop/截图.png 的内容
```

### 3. 直接调用 API（不用 pi）

```bash
curl http://127.0.0.1:8080/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "Qwen3VL-8B-Instruct-Q4_K_M.gguf",
    "messages": [{
      "role": "user",
      "content": [
        {"type": "text", "text": "这张图里有什么？"},
        {"type": "image_url", "image_url": {"url": "data:image/png;base64,<base64图片>"}}
      ]
    }]
  }'
```

## 配置

配置优先级：**环境变量 > 配置文件 > 默认值**

| 环境变量 | 配置文件字段 | 默认值 | 说明 |
|---|---|---|---|
| `PI_VISION_BASE_URL` | `baseUrl` | `http://127.0.0.1:8080/v1` | OpenAI 兼容端点 |
| `PI_VISION_MODEL` | `model` | `Qwen3VL-8B-Instruct-Q4_K_M.gguf` | 模型名 |
| `PI_VISION_API_KEY` | `apiKey` | `""` | 云端 API 的 key（本地无鉴权留空） |
| `PI_VISION_CONFIG` | — | `~/.pi/vision-config.json` | 配置文件路径 |

### 安全：密钥不落盘

- 本地 Docker 服务**无需任何 key**（apiKey 留空即可）
- 云端 API：优先用**环境变量** `PI_VISION_API_KEY`，或配置文件指定 `provider` 字段
  自动从 pi 的 `~/.pi/agent/auth.json` 读取（复用已登录凭据，明文不写进项目）

## 项目结构

```
pi-vision-agent/
├── extension/
│   └── vision-tool.ts          # pi 扩展（analyze_image 工具）
├── config/
│   └── vision-config.example.json
├── docker/
│   ├── Dockerfile              # 自建镜像（基于官方 ROCm 镜像）
│   ├── docker-compose.yml      # 一键部署（GPU 直通 + 健康检查）
│   ├── entrypoint.sh           # 启动入口（环境变量展开）
│   └── .env.example
├── docs/
│   ├── MODEL_DOWNLOAD.md       # 模型下载指南
│   └── PI_INTEGRATION.md       # pi 扩展集成细节
└── README.md
```

## 模型

默认模型：**Qwen3-VL-8B-Instruct**（2026 年开源视觉模型，视觉推理/截图分析领先）

| 文件 | 大小 | 说明 |
|---|---|---|
| `Qwen3VL-8B-Instruct-Q4_K_M.gguf` | ~4.8GB | 主模型（4bit 量化） |
| `mmproj-Qwen3VL-8B-Instruct-F16.gguf` | ~1.1GB | 视觉编码器（必需） |

下载方式见 [docs/MODEL_DOWNLOAD.md](docs/MODEL_DOWNLOAD.md)。

## License

MIT
