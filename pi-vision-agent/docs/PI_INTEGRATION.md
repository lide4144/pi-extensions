# pi 扩展集成说明

## 工作原理

```
pi 对话
  │  "analyze_image 看下 xxx.png"
  ▼
extension/vision-tool.ts (analyze_image 工具)
  │  读配置（环境变量 > ~/.pi/vision-config.json > 默认）
  ▼
POST {baseUrl}/chat/completions   ← OpenAI 兼容
  │  image_url = data:image/png;base64,...
  ▼
Docker 中的 llama-server (Qwen3-VL, ROCm GPU)
```

## 安装

```bash
# 1. 扩展文件
cp extension/vision-tool.ts ~/.pi/agent/extensions/

# 2. 配置（可选）
cp config/vision-config.example.json ~/.pi/vision-config.json

# 3. 在 pi 中执行 /reload
```

## 配置详解

`~/.pi/vision-config.json`：

```json
{
  "baseUrl": "http://127.0.0.1:8080/v1",
  "apiKey": "",
  "model": "Qwen3VL-8B-Instruct-Q4_K_M.gguf"
}
```

| 场景 | baseUrl | apiKey |
|---|---|---|
| 本地 Docker | `http://127.0.0.1:8080/v1` | 留空 |
| OpenAI 兼容云端 | `https://api.example.com/v1` | 填 key 或环境变量 |
| 复用 pi 已登录凭据 | 任意 | 设 `provider` 字段（自动读 auth.json） |

### 复用 pi 凭据（key 不落盘）

```json
{
  "baseUrl": "https://api.example.com/v1",
  "provider": "my-provider-name",
  "model": "vision-model"
}
```

扩展会从 `~/.pi/agent/auth.json` 读取 `my-provider-name` 的 key，
**明文 key 不写入任何项目配置文件**。

## 常见问题

- **连接失败**：确认 Docker 服务在运行（`curl http://127.0.0.1:8080/health`）
- **模型名错误**：`model` 需与 llama-server 加载的 GGUF 文件名一致（可在 `/v1/models` 查询）
- **图片不支持**：支持 png/jpg/webp/gif/bmp，其他格式会按 png 处理
- **大图处理慢**：本地 CPU 推理慢是正常的，GPU 版几十秒内完成
