#!/bin/sh
# Pi Vision Agent 启动入口
# 展开环境变量并启动 llama-server（OpenAI 兼容）

set -e

# 校验模型文件存在
if [ ! -f "$LLAMA_MODEL" ]; then
  echo "ERROR: 模型文件不存在: $LLAMA_MODEL"
  echo "请将 GGUF 模型放入 ./models/ 并确认 .env 中的 LLAMA_MODEL 路径"
  exit 1
fi
if [ ! -f "$LLAMA_MMPROJ" ]; then
  echo "ERROR: 视觉编码器不存在: $LLAMA_MMPROJ"
  echo "Qwen3-VL 需要 mmproj 文件（视觉组件）"
  exit 1
fi

echo "============================================"
echo "  Pi Vision Agent - llama-server 启动"
echo "  模型:   $LLAMA_MODEL"
echo "  mmproj: $LLAMA_MMPROJ"
echo "  端口:   $LLAMA_PORT  (OpenAI 兼容 /v1)"
echo "  GPU层:  $LLAMA_NGL"
echo "============================================"

exec llama-server \
  -m "$LLAMA_MODEL" \
  --mmproj "$LLAMA_MMPROJ" \
  --port "$LLAMA_PORT" \
  --host 0.0.0.0 \
  -ngl "$LLAMA_NGL" \
  -c "$LLAMA_CONTEXT"
