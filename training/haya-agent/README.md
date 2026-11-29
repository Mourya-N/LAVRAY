# LAVRAY `haya-agent:v1` Specialized Browser Agentic Model

This directory contains the complete dataset, fine-tuning, evaluation, and Ollama packaging pipeline for **`haya-agent:v1`**, LAVRAY's specialized browser automation model.

## 1. Generate the Training, Validation & Eval Dataset (1,200 examples)

```bash
npm run haya:dataset
```

Outputs `training/haya-agent/data/{train,valid,eval}.jsonl` covering `navigate`, `click`, `type`, `extract`, `scroll`, `compare_tabs`, and sensitive-action `requires_confirmation: true` safety gates.

## 2. Create `haya-agent:v1` in Ollama

### Option A — Instant Specialized Local Model (No GPU Training Required)
```bash
ollama serve
ollama create haya-agent:v1 -f training/haya-agent/Modelfile.haya-agent
```

### Option B — Fine-Tune on Apple Silicon (MLX LoRA)
```bash
pip install mlx-lm
bash training/haya-agent/train_mlx.sh
```

### Option C — Fine-Tune on Cloud GPU (Colab / RunPod / Lambda — Unsloth QLoRA)
```bash
pip install unsloth datasets trl transformers accelerate bitsandbytes
python3 training/haya-agent/train_qlora.py
```
Then point `FROM ./outputs-qlora/gguf/<file>.gguf` in `Modelfile.haya-agent` and run `ollama create haya-agent:v1 -f training/haya-agent/Modelfile.haya-agent`.

## 3. Evaluate Tool-Calling & HITL Safety

```bash
node training/haya-agent/eval_agentic.mjs
```

## 4. Select `haya-agent:v1` in LAVRAY
Open **Settings → HAYA Agent**, select **`haya-agent:v1`** (or click **Discover Local Models**), and run tasks in the HAYA panel.
