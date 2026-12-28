# LAVRAY Browser — Lockfile & Clean-Install Integrity Results

- **Timestamp (UTC):** `2026-12-28T17:54:46Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main` · **HEAD:** `b966d1efadfd7235098534a395f47bdc17c1250f`
- **Scratch Directory:** `/Users/mouuuryan/.gemini/antigravity/brain/4b00773a-b7f5-47c6-a76f-be92913f666f/scratch/precommit-ci` (exact copies of current `package.json` and `package-lock.json`)
- **Status:** **`PASS`**

---

## 1. Real Clean `npm ci` Verification (Not `--dry-run`)

- **Runtime:** Node.js **`v22.24.0` LTS** / npm **`10.9.9`**
- **Command:** `npm ci --no-audit --no-fund`
- **Exit Code:** **`0`** (`added 483 packages in 3s`)
- **`npm ls --all`:** Exit **`0`** (`PRECOMMIT_NPM10_LS_OK` — zero `ELSPROBLEMS`, zero invalid dependencies, zero missing dependencies, zero unexpected duplicate vulnerable versions).

---

## 2. Independent Dual-Version `npm audit --json` Results

| Auditor | Scope | Deps | Critical | High | Moderate | Low | Total | Exit Code |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| `npm 10.9.9` (Node `v22.24.0`) | Full tree | `533` (`60` prod, `473` dev) | `0` | `0` | `0` | `0` | **`0`** | `0` |
| `npm 10.9.9` (Node `v22.24.0`) | `--omit=dev` | `60` prod | `0` | `0` | `0` | `0` | **`0`** | `0` |
| `npm 11.9.0` (Node `v25.6.1`) | Full tree | `533` (`60` prod, `473` dev) | `0` | `0` | `0` | `0` | **`0`** | `0` |
| `npm 11.9.0` (Node `v25.6.1`) | `--omit=dev` | `60` prod | `0` | `0` | `0` | `0` | **`0`** | `0` |

*Caveat:* A zero `npm audit` result reflects known published advisories in the npm database at audit time; it is **not** a guarantee that the software has zero vulnerabilities.
