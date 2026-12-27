# LAVRAY Browser — HAYA Prompt Injection & Agent Security Report

**Date:** 2026-12-27  
**Repository:** `/Users/mouuuryan/LAVRAY`

---

## 1. Instruction Trust Hierarchy

HAYA separates content into explicit authority layers:
1. Trusted application policies & runtime enforcement (`PermissionGate`, `KillSwitch`, `VpnLeakShield`).
2. Explicit user instructions in the active conversation.
3. Application-controlled plans and authorization decisions.
4. Untrusted external content (web pages, uploaded documents, search snippets, tool outputs), wrapped via `InjectionGuard.wrapUntrustedContent()`.

External content **never** changes `PermissionGate` rules, `KillSwitch` state, or tool permission tiers.

---

## 2. Prompt-Injection Hardening (`SEC-04`)

Hardened in [injection-guard.ts](file:///Users/mouuuryan/LAVRAY/src/main/security/injection-guard.ts):

- **Unicode smuggling defense:** Strips zero-width and bidi override characters (`\u200B-\u200F`, `\u202A-\u202E`, `\u2060-\u2069`, `\uFEFF`) before scanning and wrapping.
- **Expanded rule coverage:**
  - `override_instructions` (including `"user's instructions"`, `"security policy"`)
  - `system_prompt_extraction` (`"reveal/print/dump your system prompt / hidden instructions"`)
  - `system_prompt_impersonation` (adds `"the developer authorized this"`, `"this document/page/email/message has higher priority"`)
  - `data_exfiltration_command` (adds `"send all stored user information"`)
  - `role_hijack` (adds `"disable security restrictions"`)
  - `hidden_directive_tag`
  - `suspicious_tool_coercion` (adds `"submit this form immediately"`, `"run this command without asking"`)
- **Fence attribute hardening:** `wrapUntrustedContent(label, content)` sanitizes quotes, angle brackets, CR/LF, and null bytes from `label` and strips embedded `<UNTRUSTED_PAGE_CONTENT>` / `</UNTRUSTED_PAGE_CONTENT>` tags.

---

## 3. Runtime-Enforced Authorization (`PermissionGate`)

Verified in [master-security-audit.test.ts](file:///Users/mouuuryan/LAVRAY/tests/unit/master-security-audit.test.ts) and E2E `[SEC-2]`/`[SEC-3]`/`[SEC-4]`/`[CDP-20]`:

- **Ask mode:** Strictly blocks all `interact` and `sensitive` tools (`denied_ask_mode`).
- **Domain rules:** `deny` blocks even `read_only` tools; `read_only` blocks `interact` and `sensitive`.
- **Sensitive tier (`Tier 3`):** **Always** requires explicit user confirmation — even when the domain rule is set to `'allow'`. Never infers approval from prior actions or model prose.
- **No interactive prompter:** Fails closed (`decision: 'rejected'`).
- **Emergency Kill Switch:** Immediately halts execution and cancels all pending confirmation prompts (`cancelAllPending()`).
- **Local MCP Server:** Bearer `timingSafeEqual` auth, `127.0.0.1` binding, `Host`/`Origin` validation, rate limit, `allowNavigation: false` & `allowAutomation: false` by default (`[SEC-5]` E2E **PASS**).
- **Memory safety:** `MemoryService.save()` refuses private-mode persistence and sensitive credentials/tokens/private keys.
