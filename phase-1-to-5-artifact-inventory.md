# HAYA Phase 1–5 Engineering Artifact Inventory

**Audit Mode:** Read-only inspection (no files modified, moved, or deleted)  
**Scope:** HAYA Phases 1–5 (`Phases 6–17` excluded per policy)

---

## 1. Tracked Phase 1–5 Reports, Datasets & Evaluation Artifacts

| Relative Path | Size (Bytes) | Git Tracked | Last Modified (UTC) | References (Code/Tests/Scripts/CI/Docs) | Reproducible? | Classification |
|---|---:|---|---|---|---|---|
| `training/haya-agent/baseline-phase2.json` | 10,441 | Yes | `2026-12-14T18:20:21Z` | None | Yes (Phase 2 baseline eval) | `ARCHIVE` |
| `training/haya-agent/benchmark-report.json` | 10,441 | Yes | `2026-12-14T18:09:09Z` | None (SHA-256 identical to `baseline-phase2.json`) | Yes | `DELETE_CANDIDATE` |
| `training/haya-agent/haya-1000-eval-report.json` | 20,980 | Yes | `2026-12-14T18:23:32Z` | None | Yes (Phase 3 1,000-scenario eval) | `ARCHIVE` |
| `training/haya-agent/haya-1000-manifest.json` | 522 | Yes | `2026-12-14T18:21:53Z` | None | Yes | `ARCHIVE` |
| `training/haya-agent/haya-phase4-baseline.json` | 20,980 | Yes | `2026-12-14T18:29:55Z` | None (SHA-256 identical to `haya-1000-eval-report.json`) | Yes | `DELETE_CANDIDATE` |
| `training/haya-agent/haya-phase4-holdout-report.json` | 90,538 | Yes | `2026-12-14T18:36:40Z` | Output target in `scripts/run-haya-phase4-eval.mjs` | Yes | `ARCHIVE` |
| `training/haya-agent/haya-phase4-performance.json` | 776 | Yes | `2026-12-14T18:36:40Z` | Output target in `scripts/run-haya-phase4-eval.mjs` | Yes | `ARCHIVE` |
| `training/haya-agent/haya-phase4-release-report.json` | 1,158 | Yes | `2026-12-14T18:39:18Z` | None | Yes | `ARCHIVE` |
| `training/haya-agent/haya-phase4-training-report.json` | 514 | Yes | `2026-12-14T18:36:40Z` | Output target in `scripts/run-haya-phase4-eval.mjs` | Yes | `ARCHIVE` |
| `training/haya-agent/haya-phase5-baseline.json` | 90,538 | Yes | `2026-12-15T15:23:05Z` | None (SHA-256 identical to `haya-phase4-holdout-report.json`) | Yes | `DELETE_CANDIDATE` |
| `training/haya-agent/haya-phase5-autonomy-report.json` | 141,518 | Yes | `2026-12-15T15:31:21Z` | Output target in `scripts/run-haya-phase5-eval.mjs` | Yes | `ARCHIVE` |
| `training/haya-agent/haya-phase5-holdout-report.json` | 731 | Yes | `2026-12-15T15:32:43Z` | None | Yes | `ARCHIVE` |
| `training/haya-agent/haya-phase5-performance.json` | 728 | Yes | `2026-12-15T15:31:21Z` | Output target in `scripts/run-haya-phase5-eval.mjs` | Yes | `ARCHIVE` |
| `training/haya-agent/haya-phase5-release-report.json` | 908 | Yes | `2026-12-15T15:32:43Z` | None | Yes | `ARCHIVE` |
| `training/haya-agent/haya-phase5-training-report.json` | 484 | Yes | `2026-12-15T15:31:21Z` | Output target in `scripts/run-haya-phase5-eval.mjs` | Yes | `ARCHIVE` |

## 2. Active Source, Scripts, Tests, Modelfiles & Datasets (`KEEP`)

| Relative Path | Size (Bytes) | Git Tracked | Last Modified (UTC) | References | Reproducible? | Classification |
|---|---:|---|---|---|---|---|
| `src/main/agent/evaluation/haya-phase4-holdout.ts` | 23,042 | Yes | `2026-12-14T18:37:29Z` | Imported by `run-haya-phase4..10-eval.mjs` (7 scripts) | Source code | `KEEP` |
| `src/main/agent/evaluation/haya-phase5-autonomy.ts` | 17,349 | Yes | `2026-12-15T15:31:47Z` | Imported by `run-haya-phase5..10-eval.mjs` (6 scripts) | Source code | `KEEP` |
| `src/main/agent/training/agentic-dataset-generator.ts` | 37,770 | Yes | `2026-11-29T15:29:31Z` | `scripts/generate-haya-dataset.mjs` | Source code | `KEEP` |
| `src/main/agent/training/haya-v3-dataset.ts` | 21,669 | Yes | `2026-12-14T17:34:02Z` | `scripts/generate-haya-dataset.mjs` | Source code | `KEEP` |
| `src/main/agent/training/dataset-exporter.ts` | 2,081 | Yes | `2026-11-28T09:06:54Z` | Source module | Source code | `KEEP` |
| `src/backend/eval/research-benchmark-dataset.ts` | 20,408 | Yes | `2026-12-03T18:16:08Z` | Backend eval module | Source code | `KEEP` |
| `scripts/generate-haya-dataset.mjs` | 2,053 | Yes | `2026-12-14T17:34:15Z` | `package.json` (`haya:dataset`), `run-haya-phase4-eval.mjs` | Script | `KEEP` |
| `scripts/run-haya-phase4-eval.mjs` | 12,814 | Yes | `2026-12-14T18:31:53Z` | Reproducibility script | Script | `KEEP` |
| `scripts/run-haya-phase5-eval.mjs` | 13,630 | Yes | `2026-12-15T15:27:00Z` | Reproducibility script | Script | `KEEP` |
| `tests/unit/developer-platform-phase2.test.ts` | 14,688 | Yes | `2026-12-04T10:50:34Z` | Vitest `test:unit` | Test suite | `KEEP` |
| `tests/unit/developer-platform-phase3.test.ts` | 6,587 | Yes | `2026-12-04T11:03:05Z` | Vitest `test:unit` | Test suite | `KEEP` |
| `tests/unit/haya-agent-dataset.test.ts` | 9,009 | Yes | `2026-11-29T15:31:18Z` | Vitest `test:unit` | Test suite | `KEEP` |
| `tests/unit/haya-phase3-eval.test.ts` | 2,869 | Yes | `2026-12-14T18:24:26Z` | Vitest `test:unit` | Test suite | `KEEP` |
| `tests/unit/haya-phase4-reliability.test.ts` | 3,833 | Yes | `2026-12-14T18:32:20Z` | Vitest `test:unit` | Test suite | `KEEP` |
| `tests/unit/haya-phase5-autonomy.test.ts` | 3,541 | Yes | `2026-12-15T15:25:03Z` | Vitest `test:unit` | Test suite | `KEEP` |
| `tests/unit/haya-v3-upgrades.test.ts` | 5,483 | Yes | `2026-12-15T15:23:47Z` | Vitest `test:unit` | Test suite | `KEEP` |
| `training/haya-agent/data/train.jsonl` | 254,617 | Yes | `2026-12-14T17:34:24Z` | Golden v3 training split | Yes (`npm run haya:dataset`) | `KEEP` |
| `training/haya-agent/data/valid.jsonl` | 52,685 | Yes | `2026-12-14T17:34:24Z` | Golden v3 validation split | Yes | `KEEP` |
| `training/haya-agent/data/eval.jsonl` | 38,061 | Yes | `2026-12-14T17:34:24Z` | Golden v3 evaluation split | Yes | `KEEP` |
| `training/haya-agent/data/manifest.json` | 1,765 | Yes | `2026-12-14T17:34:24Z` | Dataset manifest | Yes | `KEEP` |
| `training/haya-agent/Modelfile.haya-agent` | 1,632 | Yes | `2026-11-29T16:39:20Z` | Ollama `haya-agent:v1` definition | Config | `KEEP` |
| `training/haya-agent/Modelfile.haya-v2` | 1,559 | Yes | `2026-12-14T17:34:42Z` | Referenced in `README.md` | Config | `KEEP` |
| `training/haya-agent/lora_config.yaml` | 552 | Yes | `2026-11-29T16:00:16Z` | MLX LoRA config | Config | `KEEP` |
| `training/haya-agent/convert_to_gguf.sh` | 3,535 | Yes | `2026-11-29T15:45:12Z` | GGUF conversion script | Script | `KEEP` |
| `training/haya-agent/train_mlx.sh` | 1,388 | Yes | `2026-11-29T15:44:30Z` | MLX training script | Script | `KEEP` |
| `training/haya-agent/train_qlora.py` | 2,333 | Yes | `2026-11-29T10:03:35Z` | QLoRA training script | Script | `KEEP` |
| `training/haya-agent/eval_agentic.mjs` | 1,685 | Yes | `2026-11-29T10:03:38Z` | Agentic eval helper | Script | `KEEP` |
| `training/haya-agent/README.md` | 1,520 | Yes | `2026-11-29T10:03:40Z` | Training docs | Docs | `KEEP` |

## 3. Untracked / Local Ignored Artifacts (`DELETE_CANDIDATE` / `REVIEW_REQUIRED`)

| Relative Path | Size (Bytes) | Git Tracked | Last Modified (UTC) | References | Reproducible? | Classification |
|---|---:|---|---|---|---|---|
| `.DS_Store` | 10,244 | No (`.gitignore`d) | `2026-12-10T20:24:37Z` | None | OS Finder metadata | `DELETE_CANDIDATE` |
| `training/.DS_Store` | 6,148 | No (`.gitignore`d) | `2026-11-29T15:58:34Z` | None | OS Finder metadata | `DELETE_CANDIDATE` |
| `training/haya-agent/.DS_Store` | 6,148 | No (`.gitignore`d) | `2026-11-29T15:58:34Z` | None | OS Finder metadata | `DELETE_CANDIDATE` |
| `training/haya-agent/haya-agent-v1.Q4_K_M.gguf` | 1,929,902,752 | No (`.gitignore`d) | `2026-11-29T16:39:08Z` | `Modelfile.haya-agent` (source GGUF; already imported into Ollama) | Yes (via `convert_to_gguf.sh`) | `REVIEW_REQUIRED` |
| `training/haya-agent/adapters/0000100_adapters.safetensors` | 26,631,752 | No (`.gitignore`d) | `2026-11-29T16:11:02Z` | None (intermediate checkpoint) | Yes (via `train_mlx.sh`) | `REVIEW_REQUIRED` |
| `training/haya-agent/adapters/0000200_adapters.safetensors` | 26,631,752 | No (`.gitignore`d) | `2026-11-29T16:21:38Z` | None (intermediate checkpoint) | Yes (via `train_mlx.sh`) | `REVIEW_REQUIRED` |
| `training/haya-agent/adapters/adapters.safetensors` | 26,631,752 | No (`.gitignore`d) | `2026-11-29T16:24:17Z` | Final Phase 1 MLX adapter | Yes (via `train_mlx.sh`) | `REVIEW_REQUIRED` |
| `training/haya-agent/adapters/adapter_config.json` | 1,213 | No (`.gitignore`d) | `2026-11-29T16:01:04Z` | Phase 1 MLX adapter config | Yes | `REVIEW_REQUIRED` |
| `training/haya-agent/venv/` | Local Python env | No (`.gitignore`d) | `2026-11-29T15:42:37Z` | Local MLX/HF Python packages | Yes (`pip install`) | `REVIEW_REQUIRED` |
