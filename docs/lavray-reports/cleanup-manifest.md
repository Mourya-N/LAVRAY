# HAYA Phase 1–5 Proposed Cleanup Manifest (DRY RUN — PENDING USER APPROVAL)

> [!IMPORTANT]
> **No files have been moved, modified, or deleted yet.** Execute only after explicit user approval.

---

## 1. Files Proposed for Archival (`ARCHIVE` → `docs/engineering/archive/`)

| Source Path | Proposed Archive Path | Size (Bytes) | Reason |
|---|---|---:|---|
| `training/haya-agent/baseline-phase2.json` | `docs/engineering/archive/phase-2/baseline-phase2.json` | 10,441 | Canonical Phase 2 baseline evidence |
| `training/haya-agent/haya-1000-eval-report.json` | `docs/engineering/archive/phase-3/haya-1000-eval-report.json` | 20,980 | Canonical Phase 3 1,000-scenario eval report |
| `training/haya-agent/haya-1000-manifest.json` | `docs/engineering/archive/phase-3/haya-1000-manifest.json` | 522 | Phase 3 benchmark manifest |
| `training/haya-agent/haya-phase4-holdout-report.json` | `docs/engineering/archive/phase-4/haya-phase4-holdout-report.json` | 90,538 | Phase 4 holdout evaluation evidence |
| `training/haya-agent/haya-phase4-performance.json` | `docs/engineering/archive/phase-4/haya-phase4-performance.json` | 776 | Phase 4 latency/throughput report |
| `training/haya-agent/haya-phase4-release-report.json` | `docs/engineering/archive/phase-4/haya-phase4-release-report.json` | 1,158 | Phase 4 release readiness snapshot |
| `training/haya-agent/haya-phase4-training-report.json` | `docs/engineering/archive/phase-4/haya-phase4-training-report.json` | 514 | Phase 4 training status record |
| `training/haya-agent/haya-phase5-autonomy-report.json` | `docs/engineering/archive/phase-5/haya-phase5-autonomy-report.json` | 141,518 | Phase 5 autonomy evaluation evidence |
| `training/haya-agent/haya-phase5-holdout-report.json` | `docs/engineering/archive/phase-5/haya-phase5-holdout-report.json` | 731 | Phase 5 holdout summary |
| `training/haya-agent/haya-phase5-performance.json` | `docs/engineering/archive/phase-5/haya-phase5-performance.json` | 728 | Phase 5 latency/throughput report |
| `training/haya-agent/haya-phase5-release-report.json` | `docs/engineering/archive/phase-5/haya-phase5-release-report.json` | 908 | Phase 5 release readiness snapshot |
| `training/haya-agent/haya-phase5-training-report.json` | `docs/engineering/archive/phase-5/haya-phase5-training-report.json` | 484 | Phase 5 training status record |

**Total archived:** 12 files (`269,298` bytes / ~263 KB; preserves 100% of engineering history in Git).

---

## 2. Files Proposed for Deletion (`DELETE_CANDIDATE`)

### 2A. Tracked Byte-Identical Duplicate JSONs (0 code/test references)
| File | Size (Bytes) | Exact Duplicate Of | SHA-256 Prefix | Reason |
|---|---:|---|---|---|
| `training/haya-agent/benchmark-report.json` | 10,441 | `baseline-phase2.json` | `c46c65a097244eaa` | Byte-identical duplicate; 0 references |
| `training/haya-agent/haya-phase4-baseline.json` | 20,980 | `haya-1000-eval-report.json` | `a9fb1559b4da2f35` | Byte-identical duplicate; 0 references |
| `training/haya-agent/haya-phase5-baseline.json` | 90,538 | `haya-phase4-holdout-report.json` | `65ddc883f7dba401` | Byte-identical duplicate; 0 references |

### 2B. Untracked macOS `.DS_Store` Files
| File | Size (Bytes) | Reason |
|---|---:|---|
| `.DS_Store` | 10,244 | OS Finder metadata |
| `training/.DS_Store` | 6,148 | OS Finder metadata |
| `training/haya-agent/.DS_Store` | 6,148 | OS Finder metadata |

**Safe deletion recovery (2A + 2B):** `144,499` bytes (~141 KB).

---

## 3. Items Requiring Explicit User Review (`REVIEW_REQUIRED`)

These untracked, `.gitignore`d local artifacts are **not** proposed for automatic deletion unless you explicitly confirm:

| Path | Size | Notes |
|---|---:|---|
| `training/haya-agent/haya-agent-v1.Q4_K_M.gguf` | 1.93 GB (`1,929,902,752` B) | Quantized GGUF already imported into Ollama (`haya-agent:v1`); reproducible via `convert_to_gguf.sh` |
| `training/haya-agent/adapters/0000100_adapters.safetensors` | 26.6 MB | Intermediate Phase 1 MLX LoRA checkpoint |
| `training/haya-agent/adapters/0000200_adapters.safetensors` | 26.6 MB | Intermediate Phase 1 MLX LoRA checkpoint |
| `training/haya-agent/adapters/adapters.safetensors` | 26.6 MB | Final Phase 1 MLX LoRA adapter |
| `training/haya-agent/adapters/adapter_config.json` | 1.2 KB | Phase 1 MLX LoRA config |
| `training/haya-agent/venv/` | Local Python env | MLX / HuggingFace Python virtual environment |

**Potential additional local disk recovery if `REVIEW_REQUIRED` binaries are approved:** ~`2.01 GB` (+ `venv/`).

---

## 4. Explicitly Protected Files
See [protected-artifacts.md](file:///Users/mouuuryan/LAVRAY/protected-artifacts.md) for the complete list of protected source files, evaluation datasets, unit tests, Modelfiles, and Phase 6–17 artifacts.
