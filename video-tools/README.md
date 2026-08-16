# Video Tools — pi 扩展

让 pi 能"看懂"视频。Kimi Code 风格的视频处理能力。

## 能力

- **原生视频支持** — 调用 Kimi K2.7-Code、Gemini 等原生支持 `video_url` 的模型时，将视频上传到远端直接传入
- **图片回退** — 模型不支持视频时，自动用 ffmpeg 抽帧转为图片序列分析
- **自动检测** — 根据当前模型的 provider 和 input 能力，自动选择最优路径

## 使用方式

### LLM 自主调用

在对话中提及视频文件路径，LLM 会自动调用 `analyze_video` 工具分析。

### 手动命令

```
/video demo.mov                          ← 自动检测模型能力
/video path=demo.mov task='describe UI'  ← 指定分析任务
/video demo.mov frames=12                ← 强制抽帧模式
```

## 安装

```bash
# 把整个 video-tools 目录放到 pi 的扩展目录
cp -r video-tools ~/.pi/agent/extensions/
```

**依赖：** ffmpeg（仅图片回退时需要）

```
# Windows
winget install ffmpeg

# macOS
brew install ffmpeg

# Linux
apt install ffmpeg
```

## 处理流程

```
用户输入视频路径
    │
    ├─ Kimi/Gemini 模型 ────────────────────────────┐
    │  上传到 provider (POST /files) → 远端 URL      │
    │  → video_url content part → 模型原生理解视频     │
    │                                                │
    └─ 其他模型 ────────────────────────────────────┐
        ffmpeg 抽帧 → image parts → 模型看图分析      │
```

## 技术细节

- 上传使用 OpenAI-compatible Files API（`POST {baseUrl}/files`）
- 上传失败自动退回 base64 data: URL 兜底
- 单文件限制 100MB（base64 回退时）

## License

MIT
