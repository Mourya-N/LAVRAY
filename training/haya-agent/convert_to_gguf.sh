#!/usr/bin/env bash
# Converts the fused MLX HAYA model to GGUF for Ollama packaging.
# Requires llama.cpp to be installed: brew install llama.cpp
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
FUSED_DIR="$SCRIPT_DIR/fused-haya-agent"
GGUF_OUT="$SCRIPT_DIR/haya-agent-v1.Q4_K_M.gguf"
MODELFILE="$SCRIPT_DIR/Modelfile.haya-agent"
VENV_PYTHON="${VENV_PYTHON:-$SCRIPT_DIR/venv/bin/python3.12}"

# ── 1. Safety checks ───────────────────────────────────────────────
if [ ! -d "$FUSED_DIR" ]; then
  echo "[convert] ERROR: Fused model not found at $FUSED_DIR"
  echo "  Run train_mlx.sh first."
  exit 1
fi

# ── 2. Convert fused model to FP16 GGUF ───────────────────────────
# Prefer llama.cpp installed via brew; fall back to the convert script
LLAMA_CONVERT=""
if command -v llama-gguf-split &>/dev/null; then
  # llama.cpp >= b4000 ships convert_hf_to_gguf.py via brew
  LLAMA_CONVERT="$(dirname "$(which llama-gguf-split)")/../lib/python3.12/site-packages/llama_cpp/scripts/convert_hf_to_gguf.py"
fi
# If we have transformers in the venv, use the built-in convert script
if "$VENV_PYTHON" -c "import transformers" 2>/dev/null; then
  # mlx_lm can generate safetensors; convert via HF safetensors->GGUF
  echo "[convert] Converting fused MLX safetensors → GGUF F16..."
  FP16_GGUF="$SCRIPT_DIR/haya-agent-v1.f16.gguf"
  if command -v python3 &>/dev/null && python3 -c "import gguf" 2>/dev/null; then
    python3 /opt/homebrew/lib/python3.*/site-packages/llama_cpp/convert_hf_to_gguf.py \
      "$FUSED_DIR" --outtype f16 --outfile "$FP16_GGUF"
  else
    echo "[convert] WARN: llama_cpp python package not found. Trying llama-convert..."
    if command -v llama-gguf-convert &>/dev/null; then
      llama-gguf-convert "$FUSED_DIR" "$FP16_GGUF"
    else
      echo "[convert] ERROR: No conversion tool found. Install llama.cpp: brew install llama.cpp"
      exit 1
    fi
  fi
else
  # Fallback: install conversion deps in the venv
  "$VENV_PYTHON" -m pip install transformers sentencepiece --quiet
  FP16_GGUF="$SCRIPT_DIR/haya-agent-v1.f16.gguf"
fi

# ── 3. Quantize to Q4_K_M ─────────────────────────────────────────
echo "[convert] Quantising to Q4_K_M → $GGUF_OUT"
if command -v llama-quantize &>/dev/null; then
  llama-quantize "$FP16_GGUF" "$GGUF_OUT" Q4_K_M
elif command -v llama.cpp &>/dev/null; then
  llama.cpp quantize "$FP16_GGUF" "$GGUF_OUT" Q4_K_M
else
  echo "[convert] WARNING: llama-quantize not found. Install via: brew install llama.cpp"
  echo "  Then re-run this script."
  exit 1
fi

echo "[convert] GGUF created: $GGUF_OUT"

# ── 4. Update Modelfile FROM line ─────────────────────────────────
echo "[convert] Updating $MODELFILE..."
sed -i.bak "s|^FROM .*|FROM $GGUF_OUT|" "$MODELFILE"
echo "[convert] Modelfile FROM updated to: $GGUF_OUT"

# ── 5. Register with Ollama ───────────────────────────────────────
echo "[convert] Creating haya-agent:v1 in Ollama..."
ollama create haya-agent:v1 -f "$MODELFILE"
echo "[convert] Verifying..."
ollama list | grep haya-agent

echo ""
echo "✅ haya-agent:v1 is now backed by the fine-tuned HAYA model."
echo "   Restart LAVRAY to use the updated model."
