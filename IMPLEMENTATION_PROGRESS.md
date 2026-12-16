# Implementation Progress — Vocabee

## Complete Rebuild: Vocabee Personal Test (Database-Based Vocabulary Selection & AI Exercise Generation Engine)

### Summary of Completed Work
1. **Removed Legacy JSON-Upload Workflow**
   - Deleted `TestImportDialog.tsx`, `JsonEditor.tsx`, `JsonFileUploader.tsx`, `ValidationResultView.tsx`, and `TestPreview.tsx`.
   - Removed `savePersonalTestAction` from `src/actions/personal-test/index.ts`.
   - Removed all user-facing JSON paste/upload/validation UI from `/u/personal-test`.

2. **Database-Driven 3-Step Personal Test Creation Flow**
   - Added `PersonalTestRepository` methods in `src/repositories/personal-test.repository.ts`:
     - `getUserSelectableVocabSets(userId)` — loads user-owned active `vocab_sets` with paginated word counts and stored difficulty/CEFR distribution.
     - `getUserSelectableWordsBySetIds(userId, setIds)` — verifies set ownership and loads active `vocabularies` for selected sets.
     - `getVerifiedSelectedWordsForUser(userId, vocabularyIds)` — strictly verifies ownership of every selected vocabulary record and parent set.
   - Added `GET /api/personal-test/vocabulary` and `POST /api/personal-test/generate` (`src/app/api/personal-test/`) with server-side Supabase session auth, ownership checks, request size bounds (2–45 unique words), and per-user sliding-window + concurrency rate limiting (`src/lib/personal-test/rate-limit.ts`).
   - Built the 3-step creation components in `src/components/features/personal-test/`:
     - `PersonalTestBuilder.tsx` & `PersonalTestDashboard.tsx` (Create New Test builder + My Tests & Recent Activity tabs).
     - `SetSelectionStep.tsx` (Step 1: search sets, multi-select, select visible, deselect all, word count & level badges).
     - `WordSelectionStep.tsx` (Step 2: individual & bulk per-set/filtered word selection, search by word/meaning/IPA, filter by set/level/POS, sort alphabetically/recently added, dedicated Selected Vocabulary Panel with search & deduplication notice).
     - `TestConfigStep.tsx` (Step 3: auto-suggested editable title, selected summary, planned set distribution, fixed 4-exercise overview, AI generation progress & error states).

3. **AI Exercise Generation Engine & Strict `vocabee-test-v1` Validation/Repair**
   - Implemented `src/lib/personal-test/vocabulary-selection.ts` (record/word deduplication preserving source IDs/sets, balanced set distribution: 1–15 → 1 Set, 16–30 → 2 Sets, 31+ → balanced ~12–15 words/Set).
   - Tightened `src/lib/personal-test/vocabee-test-schema.ts` with `.strict()` to reject unsupported fields.
   - Enhanced `src/lib/personal-test/vocabee-test-validator.ts` (`validateGeneratedSetSemantics`, `resolveAnswerToTargetWord`, `definitionContainsTargetWord`) to enforce exercise order (`matching`, `sentence_completion`, `synonyms_matching`, `cloze_test`), no fabricated target vocabulary, >= 2 exercises coverage per target word, no target-word leaks in matching definitions, single `___` blanks, and sequential `___(1)___`..`___(N)___` cloze placeholders matching `answers` & `word_bank`.
   - Built `src/lib/personal-test/ai-generator.ts` using the project's Cloudflare Workers AI integration (`executeChatCompletionWithFallback`), deterministic normalization, and controlled AI repair loop (up to 2 repair retries per Set).

4. **Test Session, Rendering & Results Refinements**
   - Updated `PersonalTestCard.tsx`, `TestProgress.tsx`, `TestSessionView.tsx`, `TestResult.tsx`, `MatchingExercise.tsx`, `SynonymsMatchingExercise.tsx`, and `ClozeTestExercise.tsx`:
     - Clickable exercise & set navigation in `TestProgress` with immediate progress flushing so answers are preserved during navigation.
     - Deterministic seeded shuffling in `MatchingExercise` and `SynonymsMatchingExercise` to avoid SSR hydration mismatches.
     - Added an inline "Incorrect Answers Review Summary" on `TestResult` showing missed items, user/correct answers, and Vietnamese explanations.

5. **Interactive Exercise UI/UX Upgrade (Matching, Sentence Completion & Cloze Test)**
   - Redesigned [MatchingBoard.tsx](file:///d:/1NSVD-ProjectWeb/iVocab/src/components/features/personal-test/exercises/MatchingBoard.tsx) and extracted state helpers in [matching-state.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/lib/personal-test/matching-state.ts):
     - Stationary vocabulary word parent cards on the left (`md:grid-cols-2`), draggable definition/synonym cards on the right.
     - Matched definitions are removed from the available definitions list and rendered as nested child cards inside their matched parent vocabulary card (with smooth `framer-motion` transitions, undo/replace support, duplicate prevention, and floating drag preview).
     - Mobile-first vertical stack (`< md`) prioritizing tap-definition-then-tap-word with a sticky active selection banner and zero horizontal scrolling.
   - Refactored [MatchingExercise.tsx](file:///d:/1NSVD-ProjectWeb/iVocab/src/components/features/personal-test/exercises/MatchingExercise.tsx) and [SynonymsMatchingExercise.tsx](file:///d:/1NSVD-ProjectWeb/iVocab/src/components/features/personal-test/exercises/SynonymsMatchingExercise.tsx) onto `MatchingBoard`.
   - Built [WordBankBar.tsx](file:///d:/1NSVD-ProjectWeb/iVocab/src/components/features/personal-test/exercises/WordBankBar.tsx) with sticky positioning dynamically offset below `TestProgress` (`--test-progress-offset` via `ResizeObserver` in `TestProgress.tsx` & `TestSessionView.tsx`), drag-to-blank, tap-word-then-tap-blank, focus-blank-then-tap-word, and clear visual distinction for available, selected, and already-used words (including inflected answers).
   - Upgraded [SentenceCompletionExercise.tsx](file:///d:/1NSVD-ProjectWeb/iVocab/src/components/features/personal-test/exercises/SentenceCompletionExercise.tsx), [ClozeTestExercise.tsx](file:///d:/1NSVD-ProjectWeb/iVocab/src/components/features/personal-test/exercises/ClozeTestExercise.tsx), [vocabee-test-validator.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/lib/personal-test/vocabee-test-validator.ts), [vocabee-test-grader.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/lib/personal-test/vocabee-test-grader.ts), and [ai-generator.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/lib/personal-test/ai-generator.ts) to support contextual grammatical transformations (tense/conjugation, agreement, pluralization, and valid noun/adjective/adverb derivations) while keeping `word_bank` in base form and preserving strict `vocabee-test-v1` schema compatibility.
   - Updated [PersonalTestDashboard.tsx](file:///d:/1NSVD-ProjectWeb/iVocab/src/components/features/personal-test/PersonalTestDashboard.tsx) to land directly on "Bài kiểm tra của tôi" and launch the 3-step builder inside a pop-up modal, with priority 45-word low-level auto-selection.

6. **Verification & Tests**
   - Added unit tests in `src/lib/personal-test/__tests__/vocabulary-selection.test.ts`, `src/lib/personal-test/__tests__/ai-generator.test.ts`, `src/lib/personal-test/__tests__/matching-state.test.ts`, `src/lib/personal-test/__tests__/personal-test-flow.test.ts`, and `src/lib/personal-test/__tests__/vocabee-test-validator.test.ts`.
   - `npm test -- src/lib/personal-test/`: **5/5 test files passed (36/36 tests passed)**.
   - `npx tsc --noEmit`: **0 errors**.
   - `npx eslint` on all Personal Test files: **0 errors**.
   - `npm run build`: **Succeeded**.

---

# Implementation Progress — Simplify Vocabee Workspace & Routing Architecture

## Overview
Consolidated Vocabee's multi-workspace routing (`Choose Workspace`, `Vocabeer`, and `E-Team`) into a single unified Member experience under `/u/...` while keeping the Admin portal (`/admin/...`) independent and protected by server-side authorization and database RLS.

## Completed Changes

### 1. Removed Choose Workspace & E-Team Modules
- Deleted `src/app/select-workspace/page.tsx` and `src/components/workspace/` (`WorkspaceSelector.tsx`, `WorkspaceSelector.test.tsx`).
- Deleted all `src/app/e-team/**` routes (`page.tsx`, `layout.tsx`, `dashboard/`, `vocabs/`, `vocabs/[setId]/`, `learn/`, `flashcard/`).
- Deleted all `src/components/e-team/**` components and tests (`ETeamDashboardContent`, `ETeamNavbar`, `ETeamSidebar`, `ETeamBottomNav`, `ETeamVocabsClient`, `ETeamVocabCard`, `ETeamVocabFilterBar`).
- Retained shared learning features (`AdaptiveLearningFlow`, `/api/learning/adaptive/*`, `/api/srs/*`, `/api/ai/*`, `/u/...`) without breaking existing `/u/...` functionality.

### 2. Unified Member Routing & Auth Redirects (`/u/...`)
- Updated `src/constants/routes.ts` to remove `SELECT_WORKSPACE`, `VOCABEER_DASHBOARD`, and all `ETEAM*` route constants.
- Updated `src/app/page.tsx` so authenticated visitors redirect directly to `/u` (`ROUTES.DASHBOARD`).
- Updated `src/actions/auth/login.ts`, `src/actions/auth/register.ts`, `src/actions/auth/verify-otp.ts`, `src/app/auth/callback/route.ts`, `src/lib/auth/oauth.ts`, `src/components/features/auth/OtpVerificationForm.tsx`, and `src/components/features/auth/SocialAuthSection.tsx` to redirect authenticated users directly to `/u` (or an authorized `next` destination) without passing through workspace selection.
- Updated `src/app/403/page.tsx` CTA to link back to `/u` (`ROUTES.DASHBOARD`).

### 3. Role Simplification, Guards & Middleware
- Simplified `src/lib/auth/roles.ts` to `AppRole = "member" | "admin"`. Legacy `"user"` and `"e_team"` values safely normalize to `"member"`, never `"admin"`. Removed `canAccessETeam` and `canSwitchWorkspace`.
- Simplified `src/lib/auth/require-user.ts` (`requireMemberUser` / `requireVocabeerUser`) and `src/app/u/layout.tsx` to remove E-Team branches.
- Updated `src/lib/auth/redirect-utils.ts` with `resolveLegacyRedirectPath()` and updated `getSafeRedirectUrl` / `getAuthorizedRedirectUrl` to default to `/u` and remap legacy URLs (`/select-workspace`, `/choose-workspace`, `/e-team/*`) to `/u/...`.
- Updated `src/lib/supabase/middleware.ts` (`updateSession`) to redirect legacy workspace/E-Team URLs, remove E-Team guards, redirect authenticated users from guest-only pages directly to `/u` (or authorized `next`), and continue enforcing `/admin` access strictly for `admin` users and `/u` access for `member` + `admin`.
- Added compatibility redirects in `next.config.ts` for `/select-workspace`, `/choose-workspace`, `/e-team`, `/e-team/dashboard`, `/e-team/vocabs`, and `/e-team/vocabs/:setId/*` to `/u` and `/u/vocabulary/*`.

### 4. Navigation & Admin Console Updates
- Removed the workspace switcher ("Chuyển đổi không gian") from `src/components/layout/UserMenu.tsx`.
- Updated `src/components/admin/layout/sidebar.tsx` and `src/components/admin/layout/topbar.tsx` to remove Choose Workspace and E-Team links while preserving direct navigation between `/admin` and `/u`.
- Updated `src/lib/auth/admin.ts`, `src/actions/admin/users.ts`, `src/repositories/admin/user.repository.ts`, `src/app/(admin)/admin/users/page.tsx`, `src/app/(admin)/admin/users/columns.tsx`, `src/app/(admin)/admin/users/[id]/page.tsx`, and `src/components/admin/users/users-table-client.tsx` to manage only `Member` (covering both legacy `user` and `member` rows) and `Admin` roles.

### 5. Database Migration (Role Consolidation)
- Created and executed `supabase/migrations/20261125_migrate_e_team_to_member.sql`:
  - Audited `profiles` roles prior to migration: `user` (5), `admin` (1), `e_team` (1); verified zero RLS policies depended on `e_team`.
  - Migrated `role = 'e_team'` rows to `'member'` inside a transaction without deleting accounts, dropping the `role` column, or elevating any user to `admin`.
  - Verified post-migration counts: `user` (5), `member` (1), `admin` (1).

### 6. Verification & Tests
- Updated test suites: `src/lib/auth/roles.test.ts`, `src/lib/auth/redirect-utils.test.ts`, `src/lib/supabase/middleware.test.ts`, `src/actions/auth/auth-actions.test.ts`, `src/app/auth/callback/route.test.ts`, `src/components/layout/UserMenu.test.tsx`.
- `npm test` (Vitest): **60/60 test files passed (477/477 tests passed)**.
- `npx eslint` on all modified files: **0 errors** (4 pre-existing unused-var warnings).
- `npm run build` (`next build`): **Succeeded** (49 static pages + dynamic/proxy routes built cleanly; zero `/select-workspace` or `/e-team` routes remain).
- Live `next start` route & redirect check verified:
  - `/select-workspace` → `307 /u`
  - `/choose-workspace` → `307 /u`
  - `/e-team`, `/e-team/dashboard` → `307 /u`
  - `/e-team/vocabs` → `307 /u/vocabulary`
  - `/e-team/vocabs/test-id/learn` → `307 /u/vocabulary/test-id/learn`
  - `/e-team/vocabs/test-id/flashcard` → `307 /u/vocabulary/test-id/flashcard`
  - `/u`, `/u/vocabulary` (unauthenticated) → `307 /login?next=...`
  - `/admin` (unauthenticated) → `307 /login?next=%2Fadmin`
  - `/`, `/login`, `/u/dictionary` → `200`

---

## Refactor Personal Test into Independent "Tổng hợp" (Comprehensive Practice) Learning Mode

### Completed Phases
1. **Phase 1 — Architecture Audit**: Audited `src/app/u/personal-test/*`, `src/components/features/personal-test/*`, `src/lib/personal-test/*`, and `src/app/u/vocabulary/[setId]/page.tsx` (`StudyModes`).
2. **Phase 2 — Decoupled Feature Modules (`src/features/comprehensive-practice/`)**:
   - Created `types/index.ts`, `schemas/index.ts`, `services/exercise-engine.ts`, `services/session-storage.ts`, `hooks/useComprehensivePracticeSession.ts`, and `components/shared.ts`.
   - Made `TestProgress.tsx`, `TestResult.tsx`, and `PersonalTestFlashcards.tsx` configurable for both Personal Test and Comprehensive Practice without duplicating any exercise or grading code.
3. **Phase 3 & 4 — "Tổng hợp" Entry Point & Vocabulary Selection Popup**:
   - Added **"Tổng hợp"** learning mode to `StudyModes` (`src/components/features/vocabulary/StudyModes.tsx`) on `/u/vocabulary/[setId]`.
   - Built `VocabularySelectionDialog` (`src/features/comprehensive-practice/components/VocabularySelectionDialog.tsx`) with automatic current-set loading, all-words default selection (respecting 45-word unique cap), search, select/deselect all, optional **"Thêm bộ từ khác"** multi-set picker, responsive desktop modal & mobile full-screen sheet with safe areas and background scroll lock.
4. **Phase 5 & 6 — Independent Learning Session & Async AI Generation**:
   - Added `/u/vocabulary/[setId]/comprehensive` route (`src/app/u/vocabulary/[setId]/comprehensive/page.tsx`) and `ROUTES.VOCABULARY_COMPREHENSIVE`.
   - Added independent API routes: `GET /api/comprehensive-practice/vocabulary`, `POST /api/comprehensive-practice/sessions`, `POST /api/comprehensive-practice/generate` with Supabase auth, ownership verification, and rate limiting.
   - Built `ComprehensivePracticeSession` & `useComprehensivePracticeSession`: opens Stage 1 (Flashcards) immediately from DB snapshots, generates the 4 AI exercise types asynchronously in the background with `AbortController`, duplicate-request prevention, honest status indicator, error retry preserving flashcard progress, and full 6-stage flow (Flashcards → Matching → Sentence Completion → Synonyms Matching → Cloze Test → Results).
5. **Phase 7 & 8 — Independence & Testing**:
   - Verified zero imports from standalone `/personal-test` page components.
   - Added unit tests in `src/features/comprehensive-practice/__tests__/session-storage.test.ts` (51/51 tests passing across `src/lib/personal-test/__tests__` and `src/features/comprehensive-practice/__tests__`).

- Lexico-Grammar 1/10 — Đã rà soát hai luồng dùng chung bộ sinh đề, trình hiển thị và chấm điểm. Phát hiện giới hạn 45 từ và phiên bản v1.

- Lexico-Grammar 2/10 — Thêm kiểu và schema v2, ID nguồn, kiểm tra dạng từ, đáp án và độ phủ. Giữ schema v1 cho đề cũ.

- Lexico-Grammar 3/10 — Tách prompt HSG khỏi Matching, dùng chung cấu hình AI và thay cả luồng tạo đề từ trợ lý.

- Lexico-Grammar 4/10 — Kiểm tra độc lập các phương án, tối đa ba vòng cho câu lỗi, giữ câu đạt và giới hạn hai nhóm Lexico chạy song song.

- Lexico-Grammar 5/10 — Hiển thị từng câu, khóa đáp án theo ID và hỗ trợ quay lại. Trên điện thoại các lựa chọn xếp dọc.

- Lexico-Grammar 6/10 — Hiện nghĩa từng phương án và phần giải thích, bản dịch, ngữ pháp, cách dùng sau khi chọn.

- Lexico-Grammar 7/10 — Chấm bằng ID, giữ trọng số một điểm mỗi câu cho toàn đề, hiển thị từ và chủ điểm cần ôn.

- Lexico-Grammar 8/10 — Đề v1 dùng lại giao diện, tên dạng bài và cách chấm đồng nghĩa. Không thay đổi dữ liệu cũ hoặc SRS.

- Lexico-Grammar 9/10 — 57 kiểm thử đạt. Chrome 375 và 1280 px đã kiểm tra component với dữ liệu thử, khóa đáp án, điều hướng và hiển thị lời giải. Cloudflare thật lỗi kết nối.

- Lexico-Grammar 10/10 — 60/60 kiểm thử đạt, tsc --noEmit đạt, Next.js production build --webpack thành công (48/48 trang tĩnh) với Be Vietnam Pro và Fredoka từ cache. Chưa xác minh chất lượng AI trực tuyến do lỗi kết nối máy chủ.

### Lexico-Grammar — kiểm tra bổ sung ngày 15/12/2026

- Lưu tạm phần đạt tối đa 10 phút trong tiến trình máy chủ cho từng tài khoản. Khi dữ liệu thay đổi hoặc đã tạo đề thành công, không dùng lại bản nháp cũ.
- Tách nhỏ nhóm có JSON bị cắt và chỉ tạo lại câu có kết quả kiểm tra lỗi. Kiểm tra cả luồng xác nhận từ trợ lý với phản hồi AI giả lập trong bộ kiểm thử.
- 85/85 kiểm thử thuộc 12 tệp đạt. TypeScript và ESLint cho phần kiểm tra bổ sung đạt. Next.js production build bằng Webpack thành công, 48/48 trang tĩnh, dùng phông chữ gốc từ bộ nhớ đệm.
- Chưa kiểm chứng nội dung sinh trực tuyến vì môi trường không phân giải được api.cloudflare.com (ENOTFOUND).

### Adaptive Lexico-Grammar · 15/12/2026
- 01 Audit: Next 16 Route Handlers, Supabase owner filters, review status, StudyModes, VocabularySelectionDialog, Personal Test validator and Cloudflare OpenAI-compatible endpoint. No OpenRouter key. DNS unavailable for DB and both providers.
- 02 Shared gap, option ID and lexical key checks in vocabee-test-schema.ts, shuffle in lexico-generator.ts.
- 03 StudyModes + VocabularySelectionDialog: independent route, one to 100 unique entries, existing cross-set filters, IDs and SRS levels in tab storage.
- 04–05 engine.ts + provider.ts: compact generation, shared structural checks, blind independent review and bounded regeneration. No answer metadata in visible DTO.
- 06 storage.ts + 20261215223000_lexico.sql: user-scoped PostgreSQL reservation, conditional first selection, idempotent retry, six-hour validity. Migration pending, connected Supabase project differs from .env.local.
- 07–08 api/lexico/route.ts, analysis.ts, protocol.ts: separate grade and explanation, SDK SSE to NDJSON, partial UTF-8 handling, structured evidence, abort and retry.
- 09 .env.example + benchmark.test.ts. OpenRouter free router is a budget default, not a speed winner. Cloudflare uses configured grammar model and existing fallback. Measure cold/warm samples via LEXICO_BENCH=1.
- 10–11 adaptive.ts derives streaks and coverage from attempts. Alternate new words and spaced review, repeated grammar evidence, no permanent SRS writes. Benchmark 0/6 samples, 12 transport errors incl. fallback, no latency or quality data.
- 12–13 LexicoSession.tsx and member page: responsive question, single progressive explanation, one validated slot, session-only summary and targeted practice. Changing question cancels unfinished explanations.
- 14–15 Security: authenticated handler, verified source IDs, owner-filtered private DB, advisory locks, 30 reservations per five minutes, four explanation attempts, plain text. Timings via [lexico] metrics; no prompts or account identifiers logged.
- 16 Verification: 76/76 focused tests (Lexico + Personal Test). Mocked OpenRouter SSE passed through OpenAI SDK, route and browser decoder before stream completion. Chrome 375/1280 isolated component check with synthetic fetch: partial feedback, retry (one grade, two explanations), next and summary, single-word start enabled. Direct localhost connection timed out. Full test run before adding route cases: 521 passed, 10 failed in Cloudflare, learning and translation suites, one opt-in benchmark skipped.
- 17 Production build (webpack, locally cached original fonts) compiled, generated 51/51 pages including dynamic lexico routes. Rechecked the later buffer signature and validation metric changes with targeted tests. No hosted deployment.
- Deployment: apply supabase/migrations/20261215223000_lexico.sql on iVocab with DATABASE_URL owner access. Do not use the separate connected project. For OpenRouter set OPENROUTER_API_KEY and optionally OPENROUTER_LEXICO_GENERATION_MODEL, OPENROUTER_LEXICO_VERIFICATION_MODEL, OPENROUTER_LEXICO_EXPLANATION_MODEL and OPENROUTER_LEXICO_FALLBACK_MODEL. Run LEXICO_BENCH=1 with Vitest on src/features/lexico/benchmark.test.ts per candidate and review synthetic samples before selecting a provider. No real AI, database round-trip or authenticated live browser verification in this environment.

## 2026-12-15 — Sequential comprehensive practice

1. Audit — browser-only sessionStorage, two eager API routes and legacy personal_tests requiring complete test JSON. Keep historical attempts unchanged.

2. Storage — additive practice_sessions migration, private server access, owner filter and RLS. Remote connector points to a different project, migration pending.

3. Generation — expose single-set generator, checkpoint verified Lexico batches, Matching, Sentence and Cloze independently.

4. State — owner-scoped row locks, idempotent creation and versioned saves, guarded activation and redacted reads.

5. Autosave — serial revision queue, local unsent drafts, immediate action writes and explicit conflicts.

6. Resume — list multiple sessions per source and on Personal Test dashboard. Both builders create persistent plans.

7. Navigation — locked future sets, explicit next-set transition, active flashcards and read-only past exercises.

8. Recovery — lease heartbeat, expiry and fencing, partial retries, network outbox and sync feedback.

9. Results — server-side grading from saved answers, weighted overall totals, grammar topics and review.

10. Tests — 74 passed, 1 skipped in focused suites including 45-word progression, checkpoint retry, answer locks and review. Remote database and authenticated device tests unavailable.

11. Production — npm run build -- --webpack passed (51 pages). Default Turbopack failed on a Windows pg junction. Focused suites now 75 passed, 1 skipped including unauthenticated route guards. Playwright HTTP timed out on localhost and 127.0.0.1. Apply supabase/migrations/20261215235000_practice_sessions.sql to iVocab before enabling this flow. The direct PostgreSQL connection returned ENOTFOUND twice. Live AI, refresh/login and cross-device persistence remain unverified.

---

# Bug Fix — Independent Lexico-Grammar HTTP 503

### Root Cause
1. When `OPENROUTER_API_KEY` is unset (the local `.env.local` configuration), `src/features/lexico/provider.ts` fell back to `getCloudflareModelsForFeature("grammar").slice(0, 2)`, which resolved exclusively to `@cf/openai/gpt-oss-20b` (since both `CLOUDFLARE_VOCAB_MODEL` and `CLOUDFLARE_FALLBACK_MODEL` were `@cf/openai/gpt-oss-20b`).
2. `@cf/openai/gpt-oss-20b` repeatedly failed `candidate.parse` / `validLexicoKey` across all 3 generation attempts (placing the target word in the sentence instead of the `___` blank, emitting non-3-underscore blanks, duplicate options, or unmapped `error` tags), causing `generate()` in `src/features/lexico/engine.ts` to throw `Error("Unverified question")`.
3. `src/app/api/lexico/route.ts` converted every non-`Problem` exception into HTTP `503` with `"Không thể kết nối dịch vụ luyện tập. Hãy thử lại."` without server-side error logging.

### Implemented Fixes
- [provider.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/lexico/provider.ts): Prioritized `getCloudflareChatModel()` (`@cf/google/gemma-4-26b-a4b-it`, which passed 3/3 generation checks in 3.5–4.5s) ahead of `getCloudflareModelsForFeature("grammar")` when OpenRouter is not configured, reduced per-model stream timeout from 40s to 20s, and added typed `ProviderError` classification (`AI_AUTH_FAILED`, `AI_MODEL_UNAVAILABLE`, `AI_RATE_LIMIT`, `AI_PROVIDER_UNAVAILABLE`, `AI_TIMEOUT`, `AI_INVALID_RESPONSE`).
- [engine.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/lexico/engine.ts): Normalized `_{3,}` blanks to `___`, case-normalized `topic`, mapped distractor `error` aliases, improved JSON extraction, added rejected-distractor feedback in `repair`, increased verification attempts to 4, and threw `ProviderError("AI_INVALID_RESPONSE", ..., 502, true)` instead of generic `Error`.
- [analysis.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/lexico/analysis.ts): Allowed single-line `A: ... B: ... C: ... D: ...` option explanations in `parseFields.end()` and stripped optional JSON code fences.
- [storage.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/lexico/storage.ts) & [route.ts](file:///d:/1NSVD-ProjectWeb/iVocab/src/app/api/lexico/route.ts): Added `code`, `retryable`, and `requestId` to structured error responses, classified PostgreSQL/auth/provider errors with accurate HTTP status codes, handled aborted client requests (`499`), and added structured server-side `console.error` diagnostics.
- [LexicoSession.tsx](file:///d:/1NSVD-ProjectWeb/iVocab/src/features/lexico/LexicoSession.tsx): Safely handled non-JSON error responses in `post()`.

### Verification
- `npx tsc --noEmit`: **0 errors**.
- `npx eslint` on all modified Lexico files: **0 errors**.
- `npx vitest run src/features/lexico src/app/api/lexico`: **2 test files passed (18/18 tests passed, 1 benchmark skipped)**.
- `npm run build`: **Succeeded** (51/51 static pages + dynamic/proxy routes).
- Live Playwright E2E session (10 questions on `http://localhost:3000/u/vocabulary/vs_W4353RXA/lexico`): **30/30 `/api/lexico` requests returned HTTP 200**, real-time AI streaming explanations, deterministic grading, adaptive topic progression, mobile responsiveness (`375px`, zero horizontal overflow), and session summary all verified.
