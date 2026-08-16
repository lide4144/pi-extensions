# 模型下载指南

Pi Vision Agent 需要两个 GGUF 文件，放在 `docker/models/` 目录下。

## 文件清单

| 文件 | 大小 | 作用 |
|---|---|---|
| `Qwen3VL-8B-Instruct-Q4_K_M.gguf` | ~4.8GB | 主模型（Qwen3-VL-8B，4bit 量化） |
| `mmproj-Qwen3VL-8B-Instruct-F16.gguf` | ~1.1GB | 视觉编码器（mmproj，**必需**） |

## 下载方式

### 方式一：HuggingFace 官方

仓库：`Qwen/Qwen3-VL-8B-Instruct-GGUF`

```
https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-GGUF/resolve/main/Qwen3VL-8B-Instruct-Q4_K_M.gguf
https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-GGUF/resolve/main/mmproj-Qwen3VL-8B-Instruct-F16.gguf
```

### 方式二：国内镜像 hf-mirror.com（推荐）

把上面的域名 `huggingface.co` 换成 `hf-mirror.com`：

```
https://hf-mirror.com/Qwen/Qwen3-VL-8B-Instruct-GGUF/resolve/main/Qwen3VL-8B-Instruct-Q4_K_M.gguf
https://hf-mirror.com/Qwen/Qwen3-VL-8B-Instruct-GGUF/resolve/main/mmproj-Qwen3VL-8B-Instruct-F16.gguf
```

### 方式三：命令行下载

```bash
cd docker/models
curl -L -O "https://hf-mirror.com/Qwen/Qwen3-VL-8B-Instruct-GGUF/resolve/main/Qwen3VL-8B-Instruct-Q4_K_M.gguf"
curl -L -O "https://hf-mirror.com/Qwen/Qwen3-VL-8B-Instruct-GGUF/resolve/main/mmproj-Qwen3VL-8B-Instruct-F16.gguf"
```

## 换用其他模型

只要换成任意支持 `--mmproj` 的 VLM GGUF 即可，改 `.env` 中的 `LLAMA_MODEL` / `LLAMA_MMPROJ`。

可选模型（更大的更强，也更吃显存）：
- Qwen3-VL-32B（需 20GB+ 显存或量化）
- Qwen2.5-VL-7B（更轻量）
- MiniCPM-V（边缘设备友好）

## 验证完整性

下载后检查文件大小是否匹配（`ls -l` 对比上表），不完整会导致 llama-server 启动失败。
