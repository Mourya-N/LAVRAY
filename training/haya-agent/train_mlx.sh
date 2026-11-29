#!/usr/bin/env bash
set -euo pipefail

# Apple Silicon (MLX) LoRA fine-tuning pipeline for LAVRAY HAYA Agent (Qwen2.5-3B-Instruct)
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
VENV_PYTHON="${VENV_PYTHON:-$SCRIPT_DIR/venv/bin/python3.12}"
# Use local MLX weights if already downloaded, otherwise fall back to HF hub
LOCAL_BASE="$SCRIPT_DIR/mlx-base"
if [ -d "$LOCAL_BASE" ]; then
  MODEL="$LOCAL_BASE"
else
  MODEL="${HAYA_BASE_MODEL:-Qwen/Qwen2.5-3B-Instruct}"
fi
DATA_DIR="$SCRIPT_DIR/data"
ADAPTER_DIR="$SCRIPT_DIR/adapters"
FUSED_DIR="$SCRIPT_DIR/fused-haya-agent"

if [ ! -f "$DATA_DIR/train.jsonl" ]; then
  echo "[haya-mlx] Generating dataset first..."
  npm run haya:dataset
fi

mkdir -p "$ADAPTER_DIR"

echo "[haya-mlx] Fine-tuning $MODEL with LoRA..."
"$VENV_PYTHON" -m mlx_lm.lora \
  --model "$MODEL" \
  --train \
  --data "$DATA_DIR" \
  --iters "${HAYA_ITERS:-600}" \
  --batch-size "${HAYA_BATCH_SIZE:-2}" \
  --lora-layers 16 \
  --learning-rate 1e-4 \
  --warmup 50 \
  --val-batches 4 \
  --save-every 100 \
  --adapter-path "$ADAPTER_DIR"

echo "[haya-mlx] Fusing LoRA adapters into $FUSED_DIR..."
"$VENV_PYTHON" -m mlx_lm.fuse \
  --model "$MODEL" \
  --adapter-path "$ADAPTER_DIR" \
  --save-path "$FUSED_DIR" \
  --de-quantize

echo "[haya-mlx] Done! Convert $FUSED_DIR to GGUF, then:"
echo "  ollama create haya-agent:v1 -f training/haya-agent/Modelfile.haya-agent"
