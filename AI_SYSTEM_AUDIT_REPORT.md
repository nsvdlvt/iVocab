# Vocabee AI System Audit & Performance Overhaul Report

## 1. Executive Summary
A systematic end-to-end audit was performed across Vocabee's AI infrastructure, Cloudflare Workers AI integration, live Supabase/PostgreSQL schema, Lexico-Grammar engine, Comprehensive Practice ("Tổng hợp") engine, streaming explanation pipeline, and error handling.

---

## 2. Discovered Root Causes & Supporting Evidence

| # | Root Cause | Evidence | Impact |
|---|---|---|---|
| 1 | **Wrong Model Routing for Lexico-Grammar Generation** | [provider.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/lexico/provider.ts) prepended `getCloudflareChatModel()` (`@cf/google/gemma-4-26b-a4b-it`) ahead of `grammar` models for `GENERATION`. Live benchmark measured `@cf/google/gemma-4-26b-a4b-it` at **5,862 ms** for 1 question and **>60,000 ms timeout** for 10 questions, vs `@cf/openai/gpt-oss-20b` at **1,320 ms** (1 Q) and **4,001–11,266 ms** (10 Q). | Extreme generation latency, 20s/45s request timeouts, HTTP 504s. |
| 2 | **Wrong Model for Vietnamese Mistake Analysis** | Live streaming benchmark showed `@cf/openai/gpt-oss-20b` had slower TTFT (**798–942 ms**) and hallucinated Vietnamese grammar rules (e.g. claiming *"faff không được chia thêm -ing"* for `faffing around`). `@cf/meta/llama-3.3-70b-instruct-fp8-fast` achieved **420–424 ms TTFT** and accurate Vietnamese. | Incorrect explanations and slow TTFT. |
| 3 | **Mid-Stream `TypeError: token.split is not a function` Wrapped as HTTP 503** | Live `LEXICO_BATCH_BENCH=1` run on `benchmark.test.ts` reproduced `providerError` at 1,907 ms with `kind: "TypeError"`, `detail: "token.split is not a function"`, `status: 503`, `code: "AI_PROVIDER_UNAVAILABLE"` when Cloudflare Workers AI emitted non-string `delta.content` chunks into `parseFields.push`. | Generic "Không thể kết nối dịch vụ AI" 503 errors mid-stream. |
| 4 | **Truncated `diagnostic` JSON Destroying Streamed Explanations** | Live `LEXICO_BATCH_BENCH=1` run reproduced `SyntaxError: Unterminated fractional number in JSON at position 41` in `parseFields.end()` ([analysis.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/lexico/analysis.ts)) after `mistake_analysis` and `translation` had already streamed successfully. | Failed explanation UI despite complete streamed text. |
| 5 | **Prompt Forcing Ungrammatical Base Form (`faff around` vs `faffing around`)** | `batchPrompt` in [engine.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/lexico/engine.ts) explicitly instructed `"Use the supplied word as the key, preferably unchanged."` | AI forced uninflected base verbs (e.g. `faff around` after `"Stop ___"` instead of `faffing around`). |
| 6 | **Background Prefetch Error Halting Future Lexico Batches** | In [LexicoSession.tsx](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/lexico/LexicoSession.tsx), `requestBatch` returned early whenever `generationError` was truthy, even when `ready` was true (`queue.length > 1`). | Transient prefetch errors prevented loading subsequent batches. |
| 7 | **Comprehensive Practice Swallowing Generation Errors as `204`** | [generate/route.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/app/api/comprehensive-practice/generate/route.ts) caught all errors in `catch {}` and returned `204 No Content`. | Frontend could not distinguish 401/429/502/503/504 or display actionable errors. |
| 8 | **Small Lexico Batch Size in Comprehensive Practice** | [lexico-generator.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/lib/personal-test/lexico-generator.ts) processed 4 words per batch (`queue.splice(0, 4)`), causing 8+ sequential/parallel AI calls for a 15-word set. | Unnecessary round-trips and rate-limit pressure. |
| 9 | **Missing Live Database Table `ai_action_audit_logs`** | Live PostgreSQL schema inspection confirmed `public.ai_action_audit_logs` did not exist (`20261125_create_ai_action_audit_logs.sql` was unapplied). | AI agent audit logging failures against live DB. |
| 10 | **Duplicated `pg.Pool` Instances Without Dev Singleton/SSL Config** | [storage.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/lexico/storage.ts) and [store.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/comprehensive-practice/services/store.ts) each instantiated separate `pg.Pool` objects. | Potential HMR connection pool exhaustion in dev. |

---

## 3. Live Supabase Database Audit & Applied Migrations
- **Inspected Tables**: `practice_sessions`, `learning_sessions`, `personal_tests`, `personal_test_attempts`, `vocab_sets`, `vocabularies`, `reviews`, `review_sessions`, `ai_usage_logs`, `study_sessions`, `profiles`, `lexico_private.questions`.
- **Missing Table Found**: `public.ai_action_audit_logs` (from `supabase/migrations/20261125_create_ai_action_audit_logs.sql`).
- **Applied Migration**: Executed `supabase/migrations/20261125_create_ai_action_audit_logs.sql` safely (`CREATE TABLE IF NOT EXISTS`) against the configured Supabase PostgreSQL database and verified `ai_action_audit_logs exists: true`. No existing user data was modified or deleted.

---

## 4. Cloudflare Workers AI Model Benchmarks (Measured)

### 4.1 Single Question & Streaming Comparison
| Model | 1-Q JSON Latency | Tokens | Valid JSON | Stream TTFT | Stream Total |
|---|---:|---:|---:|---:|---:|
| `@cf/openai/gpt-oss-20b` | **1,320 ms** | 116 | Yes | 798–942 ms | 1,084–1,468 ms |
| `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | **2,000 ms** | 119 | Yes | **420–424 ms** | **1,054–1,980 ms** |
| `@cf/mistralai/mistral-small-3.1-24b-instruct` | 3,819 ms | 218 | Yes | 563 ms | 1,006 ms |
| `@cf/google/gemma-4-26b-a4b-it` | 5,862 ms | 240 | Yes | 442–465 ms | 1,113–2,822 ms |
| `@cf/meta/llama-4-scout-17b-16e-instruct` | 8,093 ms | 144 | Yes | 736 ms | 2,979 ms |

### 4.2 10-Question Batch Comparison
| Model | 10-Q Batch Latency | Completion Tokens | Throughput | Valid JSON |
|---|---:|---:|---:|---:|
| `@cf/openai/gpt-oss-20b` | **11,266 ms** | 2,166 | **192.3 tok/s** | 10/10 |
| `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | **13,027 ms** | 844 | 64.8 tok/s | 10/10 |
| `@cf/google/gemma-4-26b-a4b-it` | **>60,000 ms (Timeout)** | — | — | Failed |

### 4.3 Selected Task-Specific Model Routing
- **Question Generation**: `@cf/openai/gpt-oss-20b` (primary), `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (fallback).
- **Linguistic Verification**: `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (primary), `@cf/openai/gpt-oss-20b` (fallback).
- **Translation & Mistake Analysis (Streaming)**: `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (primary), `@cf/google/gemma-4-26b-a4b-it` (fallback).

---

## 5. Before-and-After Measured Performance
- **10 Verified Lexico-Grammar Questions (`LEXICO_BATCH_BENCH=1`)**:
  - Before: >60,000 ms timeouts on `@cf/google/gemma-4-26b-a4b-it`.
  - After: **8,387 ms total** (Round 0: 4,001 ms generation + 2,975 ms verification for 9/10; Round 1: 728 ms generation + 653 ms verification for remaining 1/10).
- **Correct-Answer Translation Stream**: TTFT **816 ms**, total **1,117 ms**.
- **Incorrect-Answer Explanation Stream**: TTFT **461 ms**, total **2,212 ms** (previously crashed with `503 TypeError: token.split is not a function`).

---

## 6. Modified Files
- [src/lib/db/pool.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/lib/db/pool.ts) (new shared `pg.Pool` singleton)
- [src/features/lexico/storage.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/lexico/storage.ts)
- [src/features/comprehensive-practice/services/store.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/comprehensive-practice/services/store.ts)
- [src/lib/ai/cloudflare/provider.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/lib/ai/cloudflare/provider.ts)
- [src/features/lexico/provider.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/lexico/provider.ts)
- [src/features/lexico/engine.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/lexico/engine.ts)
- [src/features/lexico/analysis.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/lexico/analysis.ts)
- [src/features/lexico/LexicoSession.tsx](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/lexico/LexicoSession.tsx)
- [src/features/lexico/lexico.test.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/lexico/lexico.test.ts)
- [src/lib/personal-test/lexico-generator.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/lib/personal-test/lexico-generator.ts)
- [src/lib/personal-test/ai-generator.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/lib/personal-test/ai-generator.ts)
- [src/features/comprehensive-practice/services/plan.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/comprehensive-practice/services/plan.ts)
- [src/app/api/comprehensive-practice/generate/route.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/app/api/comprehensive-practice/generate/route.ts)
- [src/features/comprehensive-practice/components/Practice.tsx](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/comprehensive-practice/components/Practice.tsx)

---

## 7. Verification Results & Remaining Limitations
- **TypeScript (`npx tsc --noEmit`)**: Passed (0 errors).
- **Targeted ESLint (all modified files)**: Passed (0 errors, 0 warnings).
- **Production Build (`npm run build`)**: Passed (51/51 static pages + all dynamic/API routes built cleanly).
- **Vitest (`npm test`)**: **70/70 test files passed (566/566 tests passed, 2 opt-in benchmark tests skipped by default)**.
- **Live Lexico Batch Benchmark (`LEXICO_BATCH_BENCH=1`)**: Passed (10/10 verified questions in 8,387 ms + correct/incorrect streaming explanations).
- **Public Browser Smoke Check (`scripts/browser-check.mjs / /login /u`)**: Passed (`/`, `/login` 200; `/u` redirected to `/login?next=%2Fu`, 0 console/page errors).
- **Remaining Limitation**: Authenticated end-to-end browser tests (**Phase 13 Tests A–F**) require an authorized development account login on `http://localhost:3000/login` and have not yet been executed.
