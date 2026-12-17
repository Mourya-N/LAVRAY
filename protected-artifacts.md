# Protected Artifacts (`KEEP`)

These files **must not** be moved, modified, or deleted during Phase 1–5 cleanup.

---

## 1. Active Evaluation Datasets & Training Source Modules
- `src/main/agent/evaluation/haya-phase4-holdout.ts` — imported by Phase 4–10 evaluation scripts
- `src/main/agent/evaluation/haya-phase5-autonomy.ts` — imported by Phase 5–10 evaluation scripts
- `src/main/agent/training/agentic-dataset-generator.ts` — imported by `scripts/generate-haya-dataset.mjs`
- `src/main/agent/training/haya-v3-dataset.ts` — imported by `scripts/generate-haya-dataset.mjs`
- `src/main/agent/training/dataset-exporter.ts` — training export module
- `src/backend/eval/research-benchmark-dataset.ts` — backend search eval dataset

## 2. Golden Dataset Splits (`training/haya-agent/data/`)
- `training/haya-agent/data/train.jsonl`
- `training/haya-agent/data/valid.jsonl`
- `training/haya-agent/data/eval.jsonl`
- `training/haya-agent/data/manifest.json`

## 3. Active Unit Tests (`tests/unit/`)
- `tests/unit/developer-platform-phase2.test.ts`
- `tests/unit/developer-platform-phase3.test.ts`
- `tests/unit/haya-agent-dataset.test.ts`
- `tests/unit/haya-phase3-eval.test.ts`
- `tests/unit/haya-phase4-reliability.test.ts`
- `tests/unit/haya-phase5-autonomy.test.ts`
- `tests/unit/haya-v3-upgrades.test.ts`

## 4. Active Scripts, Modelfiles & Training Configs
- `scripts/generate-haya-dataset.mjs` (referenced by `package.json` `haya:dataset`)
- `scripts/run-haya-phase4-eval.mjs`
- `scripts/run-haya-phase5-eval.mjs`
- `training/haya-agent/Modelfile.haya-agent`
- `training/haya-agent/Modelfile.haya-v2` (referenced by `README.md`)
- `training/haya-agent/lora_config.yaml`
- `training/haya-agent/convert_to_gguf.sh`
- `training/haya-agent/train_mlx.sh`
- `training/haya-agent/train_qlora.py`
- `training/haya-agent/eval_agentic.mjs`
- `training/haya-agent/README.md`

## 5. Out-of-Scope Phases (Phases 6–17)
All reports, JSON artifacts, evaluation modules, scripts, and tests from Phases 6 through 17 are strictly untouched.
