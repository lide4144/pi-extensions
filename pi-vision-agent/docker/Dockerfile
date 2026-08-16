# =============================================================================
# Pi Vision Agent - 视觉识别服务镜像
# 基于 llama.cpp 官方 ROCm 镜像（AMD GPU 加速）
#
# 构建：
#   docker build -t pi-vision-agent .
# 或直接用官方镜像 + docker-compose（推荐，见 docker-compose.yml）
# =============================================================================

# AMD GPU (ROCm) 后端 —— 支持 Radeon RX 系列 / Strix Halo 等
FROM ghcr.io/ggml-org/llama.cpp:server-rocm

# 其他后端可选：
#   NVIDIA GPU → FROM ghcr.io/ggml-org/llama.cpp:server-cuda
#   通用 GPU   → FROM ghcr.io/ggml-org/llama.cpp:server-vulkan
#   纯 CPU     → FROM ghcr.io/ggml-org/llama.cpp:server-cpu

# 模型与视觉编码器挂载点（通过 volume 提供）
ENV LLAMA_MODEL=/models/Qwen3VL-8B-Instruct-Q4_K_M.gguf
ENV LLAMA_MMPROJ=/models/mmproj-Qwen3VL-8B-Instruct-F16.gguf
ENV LLAMA_PORT=8080
ENV LLAMA_NGL=99
ENV LLAMA_CONTEXT=8192

EXPOSE 8080

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

ENTRYPOINT ["/entrypoint.sh"]
