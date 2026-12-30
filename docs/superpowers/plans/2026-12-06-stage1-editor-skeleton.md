# 1단계 편집기 뼈대 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 브라우저에서 PDF 를 열어 보고(확대·축소, 썸네일, 찾기, 글자 선택·복사) 내려받는 편집기 뼈대를 만든다. 편집 기록(실행 취소 구조), Web Worker 엔진, 좌표 변환, 문서 진단, 암호 입력을 갖춰 2단계부터 실제 편집을 올릴 수 있게 한다.

**Architecture:** 스펙 3.3 의 네 부분 가운데 ① 화면(React), ② 편집 기록(변하지 않는 상태 + 이력), ③ PDF 엔진(Web Worker 안의 `@cantoo/pdf-lib`)을 만든다. ④ 폰트 창고는 4단계다. 화면 표시는 `pdfjs-dist` 의 핵심 API(`getDocument`, `page.render`, `TextLayer`)만 쓰고 뷰어 부품(`web/pdf_viewer`)은 쓰지 않는다. DOM 이 필요 없는 로직은 `src/core`·`src/engine` 에 순수 TypeScript 로 두고 `node:test` 로 시험한다.

**Tech Stack:** Vite, React, TypeScript, `pdfjs-dist` 6.5.438, `@cantoo/pdf-lib` 2.11.1, Node 26 내장 테스트 러너(타입 지우기 실행), poppler(`pdftoppm`, 검증 스크립트 전용).

**Spec:** `docs/superpowers/specs/2026-12-03-pdf-editor-design.md` (2026-12-06 개정판). 사전 검증 결과: `docs/superpowers/spike/2026-12-03-stage1a-results.md`, `docs/superpowers/spike/2026-12-03-stage1a2-results.md`.

## Global Constraints

- **언어**: 응답·코드 주석·문서·커밋 메시지는 한국어. 식별자·파일명·브랜치명은 영어. 화면 문구는 한국어이고 코드에 직접 쓴다(스펙 2.1).
- **라이브러리**: 허용된 것은 `react`, `react-dom`, `vite`, `@vitejs/plugin-react`, `typescript`, `@types/react`, `@types/react-dom`, `@types/node`, `pdfjs-dist@6.5.438`, `@cantoo/pdf-lib@2.11.1` 뿐이다. 그 밖의 패키지(테스트·상태 관리·UI·아이콘·CSS 도구 포함)는 추가하지 않는다. 필요하다고 판단되면 멈추고 보고한다.
- **버전 고정**: `package.json` 에 정확한 버전(`^`·`~` 없이)을 적는다. `pdfjs-dist`·`@cantoo/pdf-lib` 는 사전 검증에 쓴 위 버전 그대로다.
- **문서 선확인**: 라이브러리 API·설정 키·CLI 플래그를 쓰는 코드는 쓰기 전에 context7 로 확인하고, 설치된 버전의 소스·타입 정의(`node_modules/.../*.d.ts`)가 기준이다. 확인한 것을 보고서에 한 줄로 적는다. 기억으로 API 이름을 쓰지 않는다.
- **기억 의존 금지**: 파일 내용·명령 결과·버전은 읽거나 실행해 확인한 뒤 쓴다. 실행하지 않은 결과를 서술하지 않는다. 확인한 것과 가정한 것을 구분해 보고한다.
- **파일 분리**: 함수·컴포넌트·데이터 상수가 50줄을 넘거나 서로 다른 파일 2곳 이상에서 쓰이면 별도 파일로 나눈다.
- **TypeScript**: `strict`. Node 가 타입을 지워 바로 실행하므로 지울 수 있는 문법만 쓴다(`enum`, `namespace`, 생성자 매개변수 속성 금지 — `erasableSyntaxOnly`). 상대 경로 import 에는 `.ts`/`.tsx` 확장자를 적는다. 타입만 가져올 때는 `import type`.
- **테스트**: `src/core`·`src/engine` 의 모든 공개 함수는 `*.test.ts` 로 시험한다. 실패하는 테스트를 먼저 쓰고(RED 를 실행해 확인) 구현한다. 실행: `npm test`.
- **외부로 보내지 않는다**(스펙 3.5): 앱 코드는 같은 출처 밖으로 요청하지 않는다. PDF.js 의 워커·CMap·표준 폰트·wasm 은 같은 출처에서 제공한다. CDN·외부 글꼴·통계 스크립트 금지.
- **로딩 상태**(스펙 4.4, 전역 규칙): 기다리는 모든 지점에 스켈레톤·스피너·진행률 바 중 하나. 스피너는 200ms 뒤 등장·최소 300ms 유지, 컨트롤 비활성화는 즉시. 로딩·오류·빈 결과·정상 네 상태. `prefers-reduced-motion` 에서 움직임 끔. 접근성 속성(`aria-busy`, `role="status"`, `role="progressbar"`).
- **건드리지 않는 것**: `spike/`(읽기·참고만. fixture PDF 는 테스트 입력으로 읽어도 된다), `docs/superpowers/spike/`, `samples/`(내려받은 PDF 는 신뢰하지 않는 데이터 — 파싱만, 실행 금지), 다른 프로젝트 프로세스(포트 8081·8082 의 node, `server.cjs --brainstorm-server-id`).
- **실행 환경**: 개발 서버 포트는 5183(`strictPort`). Chrome 은 임시 프로필·헤드리스로만 띄운다. 띄운 프로세스는 끝낼 때 정리한다. 메모리를 많이 쓰는 실험(`spike/exp/exp12*`, `exp28*`)은 돌리지 않는다.
- **git**: 브랜치 `feat/stage1-skeleton` 에 커밋한다. push 하지 않는다. `samples/`, `node_modules/`, `dist/`, `public/pdfjs/` 는 커밋하지 않는다. 커밋 메시지 끝에 `Co-Authored-By` 줄(자기 모델 이름).
- **데이터베이스 없음**: 저장하는 서버 데이터가 없으므로 마이그레이션은 없다(스펙 3.5).

## 설계 결정 (이 계획에서 정한 것)

1. **배율의 기준**: 배율 1.0(100%)은 사용자 단위 1 = 96/72 CSS px 다. `scale = zoom × 96/72`. 쪽의 `/UserUnit` 은 PDF.js 의 `getViewport` 가 스스로 곱하므로(설치본 `PageViewport` 생성자) `scale` 에는 넣지 않는다. `coords.ts` 의 `pageViewMatrix`·`pageScreenSize` 가 안에서 `scale × userUnit` 을 쓴다. 그래서 같은 `scale` 을 `getViewport({ scale })` 와 `coords` 함수에 그대로 넘기면 서로 맞는다.
2. **원본 바이트의 주인은 엔진**: 파일을 읽은 `ArrayBuffer` 는 엔진 워커로 넘기고(transfer), PDF.js 에는 복사본을 넘긴다. 화면 스레드는 `ArrayBuffer` 를 들고 있지 않고, 엔진 복구와 보기 전용 내려받기를 위해 사용자가 준 `File`(Blob) 만 들고 있는다.
3. **열기 순서**: PDF.js 가 먼저 연다(암호가 필요하면 암호 창). 성공하면 같은 암호로 엔진이 연다. PDF.js 가 못 열면 오류 화면, 엔진만 못 열면 "보기만 가능".
4. **변경 없는 내려받기는 원본 그대로**(스펙 2.2·4.3). 엔진의 다시 쓰기 경로는 `forceRewrite` 로 검증 스크립트가 직접 돌린다.
5. **찾기 강조는 CSS Custom Highlight API**(`CSS.highlights`)로 글자층 위에 그린다. 지원하지 않는 브라우저에서는 강조 없이 이동만 되고 그 사실을 찾기 막대에 알린다.
6. **스캔 판정은 엔진이 내용 명령을 세어서** 한다(글자 그리기 명령 수, 보이지 않는 렌더 모드, 그림). PDF.js 의 연산자 목록은 그림을 디코딩하므로 쓰지 않는다.
7. **상태 관리 라이브러리 없음**: React 내장(`useSyncExternalStore`, `useReducer`, context)만 쓴다.

## 파일 구조

```
package.json  index.html  vite.config.ts  tsconfig.json  vercel.json  README.md
scripts/copy-pdfjs-assets.mjs      PDF.js 자원을 public/pdfjs/ 로 복사
scripts/verify-roundtrip.mjs       스펙 4.6 화소 기준 검증
src/main.tsx  src/App.tsx
src/core/        DOM 없는 순수 로직 (+ *.test.ts)
  coords.ts  doc-state.ts  history.ts  zoom.ts  page-layout.ts  find.ts  file-check.ts  delay-gate.ts  limits.ts
src/engine/      pdf-lib 를 쓰는 엔진. Node 와 Worker 양쪽에서 돈다 (+ *.test.ts)
  protocol.ts  errors.ts  encryption.ts  content-tokens.ts  scan-detect.ts  diagnose.ts  open.ts  build.ts  session.ts  worker.ts  client.ts
src/viewer/      pdfjs-dist 를 쓰는 화면 표시
  pdfjs-setup.ts  load-document.ts  render-page.ts  text-layer.ts  find-highlights.ts  page-text-cache.ts
src/app/         앱 상태와 흐름
  app-store.ts  open-flow.ts  download.ts  shortcuts.ts
src/ui/          React 컴포넌트와 훅
  StartScreen.tsx  MobileNotice.tsx  Editor.tsx  Toolbar.tsx  ThumbnailPanel.tsx  DocumentPane.tsx  PageView.tsx
  PasswordDialog.tsx  DiagnosisBanner.tsx  FindBar.tsx  ErrorScreen.tsx  PropertiesPanel.tsx
  Spinner.tsx  ProgressBar.tsx  Skeleton.tsx  useDelayGate.ts  useStore.ts
src/styles/      tokens.css  base.css  (컴포넌트 CSS 는 컴포넌트 옆 *.css)
```

파일이 50줄 규칙으로 더 나뉘는 것은 구현자가 정한다. 위 이름과 책임은 지킨다.

---

### Task 1: 프로젝트 뼈대

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/styles/tokens.css`, `src/styles/base.css`, `scripts/copy-pdfjs-assets.mjs`, `src/core/limits.ts`, `src/core/limits.test.ts`, `README.md`
- Modify: `.gitignore` (`public/pdfjs/` 추가)

**Interfaces:**
- Produces: `npm run dev`(포트 5183), `npm run build`, `npm run preview`, `npm test`(= `node --test "src/**/*.test.ts"`), `npm run typecheck`(= `tsc --noEmit`). `src/core/limits.ts`:
  ```ts
  export const MAX_COMFORT_PAGES = 100;
  export const MAX_COMFORT_BYTES = 50 * 1024 * 1024;
  export function exceedsComfort(input: { pages?: number; bytes?: number }): { pages: boolean; bytes: boolean };
  ```

- [ ] **Step 1**: `npm view react version`, `npm view vite version`, `npm view typescript version`, `npm view @vitejs/plugin-react version` 으로 현재 안정판을 확인하고, context7 로 Vite 의 설정(`server.port`, `strictPort`, `worker.format`, `build.target`, `transformIndexHtml`)과 React 의 `createRoot` 를 확인한다. `node -v` 가 타입 지우기 실행을 지원하는지 `.ts` 한 줄 파일로 확인한다.
- [ ] **Step 2**: `package.json`(`"type": "module"`, `"private": true`, 정확한 버전 고정)과 `tsconfig.json`(`strict`, `noEmit`, `erasableSyntaxOnly`, `allowImportingTsExtensions`, `verbatimModuleSyntax`, `jsx: react-jsx`, `lib: ES2023, DOM, DOM.Iterable, WebWorker` 는 엔진 워커 파일에 필요한 만큼)을 만든다. `npm install`.
- [ ] **Step 3**: `src/core/limits.test.ts` 를 먼저 쓴다 — `exceedsComfort({pages:100, bytes:50*1024*1024})` 는 둘 다 `false`, `{pages:101}` 은 `pages:true`, `{bytes:50*1024*1024+1}` 은 `bytes:true`, 빈 입력은 둘 다 `false`. `npm test` 로 실패를 확인한 뒤 구현하고 통과를 확인한다.
- [ ] **Step 4**: `scripts/copy-pdfjs-assets.mjs` — `node_modules/pdfjs-dist` 의 `cmaps/`, `standard_fonts/`, `wasm/`, `iccs/` 를 `public/pdfjs/` 아래로 복사한다(있으면 건너뜀·크기가 다르면 덮어씀). `predev`·`prebuild` 스크립트에 건다. 워커 파일(`build/pdf.worker.min.mjs`)은 Vite 의 `?url` 또는 `new URL(..., import.meta.url)` 로 번들에 넣는다(방법은 context7·설치본으로 확인해 고른다).
- [ ] **Step 5**: `index.html`(lang="ko", 제목 "PDF 편집기"), `src/main.tsx`, 빈 `src/App.tsx`("PDF 편집기" 제목만), `tokens.css`(아래 디자인 토큰), `base.css`(리셋, `prefers-reduced-motion`).
- [ ] **Step 6**: **보안 정책(CSP)**. 빌드 결과의 `index.html` 에 `<meta http-equiv="Content-Security-Policy">` 를 넣는다(개발 서버에는 넣지 않는다 — HMR 과 충돌). 정책의 뜻: 기본은 같은 출처만, `connect-src 'self'`, 스크립트는 같은 출처와 wasm 실행만, 워커는 같은 출처와 `blob:`, 그림·글꼴은 같은 출처와 `blob:`·`data:`, 인라인 스타일 허용(PDF.js 글자층이 인라인 스타일을 쓴다), `object-src 'none'`, `base-uri 'self'`, `form-action 'none'`. 정확한 지시어는 `npm run build && npm run preview` 로 띄워 콘솔에 위반이 없는지 보며 정한다(Task 8 이후 PDF 표시가 생기면 다시 확인한다 — Task 15 에서 최종 확인).
- [ ] **Step 7**: `README.md` — 실행·테스트·빌드 명령, 폴더 구조 한 단락, "파일은 서버로 전송되지 않습니다"의 근거(CSP).
- [ ] **Step 8**: `npm run typecheck`, `npm test`, `npm run build` 가 모두 통과하는지 확인하고 커밋한다.

**디자인 토큰**(스펙 4.2 "밝은 바탕의 차분한 업무 도구". 값은 `tokens.css` 의 CSS 변수로 둔다):
- 바탕 `--bg: #f4f5f7`, 면 `--surface: #ffffff`, 테두리 `--border: #d9dce1`, 글자 `--text: #1c1f24`, 흐린 글자 `--text-muted: #5b626d`, 강조 `--accent: #1f5fd1`, 강조 위 글자 `--on-accent: #ffffff`, 위험 `--danger: #b3261e`, 경고 바탕 `--warn-bg: #fff4d6`, 경고 글자 `--warn-text: #6b4a00`, 스켈레톤 `--skeleton: #e6e8ec`, 찾기 강조 `--find: #ffe066`, 현재 찾기 `--find-current: #ff9f1a`.
- 글꼴 `system-ui, -apple-system, "Segoe UI", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif`(기기 글꼴만, 내려받지 않음). 크기 13/14/16px. 모서리 6px. 간격 4·8·12·16·24px. 포커스 테두리 2px `--accent`.
- 글자와 바탕의 명암비 4.5:1 이상(위 값으로 직접 계산해 보고에 적는다).

---

### Task 2: 좌표 변환 (`src/core/coords.ts`)

**Files:** Create `src/core/coords.ts`, `src/core/coords.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Rotation = 0 | 90 | 180 | 270;
  export type Matrix = readonly [number, number, number, number, number, number]; // [a b c d e f], x' = a·x + c·y + e, y' = b·x + d·y + f
  export interface Point { x: number; y: number }
  export interface PageGeometry {
    box: readonly [number, number, number, number]; // 보이는 영역(CropBox, 없으면 MediaBox) [x0 y0 x1 y1], PDF 사용자 공간
    rotation: Rotation;                              // 쪽의 /Rotate (시계 방향)
    userUnit: number;                                // /UserUnit, 기본 1
  }
  export const CSS_PX_PER_PT = 96 / 72;
  export function normalizeRotation(deg: number): Rotation;            // 360 의 배수·음수 정리, 90 의 배수가 아니면 예외
  export function scaleForZoom(zoom: number): number;                 // zoom × 96/72 (userUnit 은 넣지 않는다 — 설계 결정 1)
  export function pageViewMatrix(g: PageGeometry, scale: number): Matrix; // PDF 좌표 → 화면 좌표(CSS px, 원점 왼쪽 위, y 아래로)
  export function invertMatrix(m: Matrix): Matrix;                     // 행렬식 0 이면 예외
  export function applyMatrix(m: Matrix, p: Point): Point;
  export function pdfToScreen(g: PageGeometry, scale: number, p: Point): Point;
  export function screenToPdf(g: PageGeometry, scale: number, p: Point): Point;
  export function pageScreenSize(g: PageGeometry, scale: number): { width: number; height: number }; // 회전 반영
  export function rectPdfToScreen(g: PageGeometry, scale: number, r: readonly [number, number, number, number]): { left: number; top: number; width: number; height: number }; // 회전해도 정규화된 사각형
  ```

- [ ] **Step 1: 실패하는 테스트**. 다음을 모두 넣는다.
  - 회전 0, 상자 `[0,0,595,842]`, scale 1: `(0,842)→(0,0)`, `(595,0)→(595,842)`, 크기 `595×842`.
  - 원점이 0 이 아닌 상자 `[50,100,350,500]`, scale 2: `(50,500)→(0,0)`, `(350,100)→(600,800)`.
  - 회전 90·180·270 각각: 상자 네 꼭짓점이 화면 사각형 `[0,0]~[w,h]` 의 꼭짓점으로 가고, 90·270 에서 폭과 높이가 바뀐다. 회전 90 에서 PDF 의 왼쪽 아래 `(x0,y0)` 가 화면 왼쪽 위 `(0,0)` 으로 간다.
  - 왕복: 임의의 점 20개 × 회전 4종 × 상자 2종에서 `screenToPdf(pdfToScreen(p))` 가 `p` 와 1e-9 안.
  - `rectPdfToScreen` 은 회전 180 에서도 `width`·`height` 가 양수.
  - `normalizeRotation(-90) === 270`, `(450) === 90`, `(45)` 는 예외.
  - **PDF.js 와 대조**: `@cantoo/pdf-lib` 로 테스트 안에서 쪽 4개짜리 PDF 를 만든다(회전 0/90/180/270, 한 쪽은 CropBox `[50,100,350,500]`). `pdfjs-dist/legacy/build/pdf.mjs` 로 열어 각 쪽의 `page.getViewport({ scale: 1.5 }).transform` 과 `pageViewMatrix(g, 1.5)` 의 여섯 값이 1e-9 안에서 같다. `g` 는 `page.view`, `page.rotate`, `page.userUnit` 에서 만든다. (pdf-lib 의 쪽 만들기·회전·CropBox API 와 pdfjs 의 Node 사용법은 설치본·context7 로 확인한다.)
- [ ] **Step 2**: `npm test` 로 실패 확인.
- [ ] **Step 3**: 구현. 한 함수가 50줄을 넘지 않게 한다.
- [ ] **Step 4**: `npm test`, `npm run typecheck` 통과 확인 후 커밋.

---

### Task 3: 편집 기록 (`src/core/doc-state.ts`, `src/core/history.ts`)

**Files:** Create `src/core/doc-state.ts`, `src/core/doc-state.test.ts`, `src/core/history.ts`, `src/core/history.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // doc-state.ts — 스펙 3.3 ② 의 "현재 상태". 값은 바꾸지 않고 새로 만든다.
  export type SourceId = string;
  export type PageId = string;
  export interface SourceInfo { id: SourceId; name: string; byteLength: number; pageCount: number }
  export interface PageState { id: PageId; source: SourceId; sourceIndex: number } // 2단계에서 회전·변경 목록이 붙는다
  export interface DocState {
    readonly sources: Readonly<Record<SourceId, SourceInfo>>;
    readonly pages: Readonly<Record<PageId, PageState>>;
    readonly order: readonly PageId[];
  }
  export function createDocState(source: SourceInfo): DocState;           // 쪽 id 는 `${source.id}:${index}`
  export function isPristine(state: DocState): boolean;                   // 원본이 하나이고, 순서가 원본 순서 그대로이며, 쪽별 변경이 없음(참조가 아니라 구조로 판정)

  // history.ts — 실행 취소 구조. S 는 변하지 않는 값.
  export interface History<S> { readonly past: readonly S[]; readonly present: S; readonly future: readonly S[]; readonly base: S }
  export const HISTORY_LIMIT = 200;
  export function createHistory<S>(initial: S): History<S>;
  export function commit<S>(h: History<S>, next: S): History<S>;  // next === present 면 h 를 그대로 돌려준다. future 를 비운다. past 는 HISTORY_LIMIT 까지만
  export function undo<S>(h: History<S>): History<S>;             // 할 수 없으면 h 그대로
  export function redo<S>(h: History<S>): History<S>;
  export function canUndo<S>(h: History<S>): boolean;
  export function canRedo<S>(h: History<S>): boolean;
  export function isDirty<S>(h: History<S>): boolean;             // present !== base
  ```

- [ ] **Step 1: 실패하는 테스트**.
  - `createDocState` 3쪽: `order` 길이 3, id `src:0..2`, `isPristine` 참.
  - 순서를 바꾼 상태·쪽을 뺀 상태는 `isPristine` 거짓. 같은 내용을 새 객체로 만든 상태는 참(구조 판정).
  - `commit` 뒤 `canUndo` 참·`isDirty` 참, `undo` 하면 `present === base`·`isDirty` 거짓·`canRedo` 참, `redo` 로 돌아온다.
  - `undo` 뒤 `commit` 하면 `future` 가 비워진다.
  - `commit(h, h.present)` 는 같은 `h` 를 돌려준다(참조 동일).
  - 201번 `commit` 하면 `past.length === 200`. 이때 맨 앞 상태가 밀려나 `base` 로 되돌아갈 수 없더라도 `isDirty` 는 참이다.
  - 이력 조작이 입력 객체를 바꾸지 않는다(`Object.freeze` 한 입력으로 확인).
- [ ] **Step 2**: 실패 확인 → **Step 3**: 구현 → **Step 4**: 통과·타입 검사 확인 후 커밋.

---

### Task 4: 엔진 — 암호 정보, 열기, 결과 만들기

**Files:**
- Create: `src/engine/errors.ts`, `src/engine/protocol.ts`, `src/engine/encryption.ts`, `src/engine/open.ts`, `src/engine/build.ts`, 각 `*.test.ts`
- Read for reference: `spike/lib/encryption-info.mjs`(+test), `spike/lib/stream-length.mjs`, `spike/exp/exp27-encryption-variants.mjs`, 1A-2 보고서 §1.6·§5.1

**Interfaces:**
- Consumes: `DocState`, `isPristine`(Task 3), `PageGeometry`, `normalizeRotation`(Task 2), `exceedsComfort`(Task 1)
- Produces:
  ```ts
  // errors.ts
  export type EngineErrorCode = 'not-pdf' | 'damaged' | 'password-required' | 'password-incorrect' | 'undecryptable' | 'internal';
  export class EngineError extends Error { readonly code: EngineErrorCode; constructor(code: EngineErrorCode, message: string) }

  // encryption.ts
  export type EncryptionMethod = 'rc4-40' | 'rc4-128' | 'aes-128' | 'aes-256' | 'rc4-other' | 'unknown';
  export interface EncryptionInfo {
    method: EncryptionMethod; keyBits: number; v: number; r: number;
    permissionBits: number;              // /P (부호 있는 32비트)
    canModify: boolean;                  // 내용 수정 권한 비트(3번 비트)
    hasOpenPassword: boolean;            // 빈 암호로 열리지 않음
  }
  export function readEncryptionInfo(bytes: Uint8Array): Promise<EncryptionInfo | null>; // 암호 없으면 null. 문서 내용을 풀지 않는다. 빈 암호 검사(hasOpenPassword)를 pdf-lib 에 맡기므로 비동기다(2026-12-06 고침)
  export interface ReencryptPlan { method: 'rc4-128' | 'aes-128' | 'aes-256'; upgraded: boolean; options: unknown /* pdf-lib encrypt() 에 그대로 넘길 값 */ }
  export function planReencryption(info: EncryptionInfo, openPassword: string): ReencryptPlan; // 스펙 2.2: 같은 방식이 있으면 그 방식, 없으면 AES-256(upgraded:true). 권한은 전부 허용(제한은 다시 걸지 않는다)

  // open.ts
  export interface PageInfo extends PageGeometry {}
  export interface OpenedDocument {
    readonly original: Uint8Array;       // 원본 바이트(바꾸지 않는다)
    readonly pdf: unknown;               // pdf-lib PDFDocument (엔진 밖에서는 쓰지 않는다)
    readonly pages: readonly PageInfo[];
    readonly encryption: EncryptionInfo | null;
    readonly openPassword: string | null; // 사용자가 넣은 열기 암호(빈 암호로 열렸으면 null)
  }
  export async function openDocument(bytes: Uint8Array, password?: string): Promise<OpenedDocument>;

  // build.ts
  export type BuildNotice = 'restrictions-removed' | 'encryption-upgraded';
  export interface BuildResult { bytes: Uint8Array; identity: boolean; notices: BuildNotice[] }
  export async function buildDocument(doc: OpenedDocument, state: DocState, opts?: { forceRewrite?: boolean }): Promise<BuildResult>;
  ```

**동작 규칙:**
- `openDocument`: 첫 5바이트 안팎에서 `%PDF-` 를 찾지 못하면(앞 1024바이트 안) `not-pdf`. 암호 문서에 암호가 없으면 빈 암호로 한 번 시도하고, 그래도 안 되면 `password-required`. 암호가 틀리면 `password-incorrect`. 파싱 실패는 `damaged`. **`ignoreEncryption` 은 쓰지 않는다**(내용이 깨진다 — 1A 요구 11). pdf-lib 의 일 나누기는 끈다(`parseSpeed`·`objectsPerTick` — 1A-2 요구 10, 정확한 옵션 값은 설치본 타입으로 확인). 암호를 받아들였는데 첫 쪽의 내용 스트림이 풀리지 않으면 `undecryptable`.
- `buildDocument`: `isPristine(state)` 이고 `forceRewrite` 가 아니면 `{ bytes: 원본의 복사본, identity: true, notices: [] }`. 그 밖에는 전체 다시 쓰기로 저장한다(증분 저장 금지 — 스펙 3.5. pdf-lib 의 해당 옵션은 설치본으로 확인). 원본이 암호 문서였다면: 열기 암호가 있었으면 `planReencryption` 대로 `encrypt()` 를 **반드시** 다시 부르고, 방식이 바뀌면 `encryption-upgraded`, 원본에 제한이 있었으면(`canModify === false` 등 권한 비트가 전부 허용이 아니면) `restrictions-removed` 를 알린다. 열기 암호가 없던 제한 문서는 암호 없이 저장하고 `restrictions-removed`. 1단계의 `state` 는 쪽 순서만 가지므로, 다시 쓰기는 원본 문서를 그대로 저장하는 것이다(쪽 순서 반영은 2단계).
- 저장할 때 문서의 메타데이터(만든 프로그램·수정 시각)를 pdf-lib 가 바꾸지 않게 한다(`updateMetadata` 류 옵션 — 설치본 확인).

- [ ] **Step 1: 실패하는 테스트**. fixture 는 `spike/fixtures/pdf/` 를 읽는다(경로는 `import.meta.dirname` 기준 상대 경로. 절대 경로를 코드에 쓰지 않는다).
  - `readEncryptionInfo`: `ko-nanumgothic.pdf` → `null`. `ko-nanumgothic-open.pdf` → `hasOpenPassword: true`. `ko-nanumgothic-restricted.pdf` → `hasOpenPassword: false`, `canModify: false`. 방식·키 길이는 `pdfinfo` 출력과 맞는지 테스트 안에서 대조하지 말고, 구현자가 `pdfinfo` 로 한 번 확인해 기대값을 테스트에 적는다.
  - `openDocument`: 일반 문서는 쪽 수·`pages[0].box`·`rotation`·`userUnit` 이 맞다(기대값은 `pdfinfo -box` 로 확인해 적는다). 열기 암호 문서: 암호 없이 `password-required`, 틀린 암호 `password-incorrect`, `test1234` 로 열림(`openPassword === 'test1234'`). 제한 문서: 암호 없이 열림(`openPassword === null`, `encryption.canModify === false`). 텍스트 파일 바이트 → `not-pdf`. 뒤 절반을 잘라 낸 PDF → `damaged` 또는 열림(열리면 그 사실을 테스트 주석에 적고, 완전히 깨진 입력 `%PDF-1.7\n garbage` 는 `damaged`).
  - `buildDocument` 원본 그대로: `identity: true`, 바이트가 원본과 같다(길이·내용), 돌려준 배열을 바꿔도 `doc.original` 이 바뀌지 않는다.
  - `buildDocument` `forceRewrite`: 일반 문서 6종(`en-times`, `ko-nanumgothic`, `ko-nanummyeongjo`, `ko-pretendard`, `ko-chrome-nanumgothic`, `ko-chrome-pretendard`)이 다시 열리고 쪽 수가 같으며 `pdftotext` 결과가 원본과 같다. `identity: false`.
  - **암호가 조용히 사라지지 않는다**: 열기 암호 문서를 `forceRewrite` 로 만든 결과는 `readEncryptionInfo` 가 `null` 이 아니고, 암호 없이 `openDocument` 하면 `password-required`, `test1234` 로 열린다. `pdftotext -upw test1234` 결과가 원본과 같다.
  - 제한 문서를 `forceRewrite` 로 만든 결과는 암호가 없고 `notices` 에 `restrictions-removed` 가 있다.
  - `planReencryption`: `aes-256`→`aes-256`·`upgraded:false`, `rc4-128`→`rc4-128`(약한 방식 허용 옵션 포함), `rc4-40`·`rc4-other`·`unknown`→`aes-256`·`upgraded:true`.
- [ ] **Step 2**: 실패 확인 → **Step 3**: context7 와 설치본 타입(`PDFDocumentOptions.d.ts`, `PDFDocument.d.ts` 의 `encrypt`, `SecurityOptions`)을 확인하고 구현 → **Step 4**: `npm test`·`npm run typecheck` 통과 확인 후 커밋.

---

### Task 5: 엔진 — 내용 명령 세기와 문서 진단

**Files:**
- Create: `src/engine/content-tokens.ts`, `src/engine/scan-detect.ts`, `src/engine/diagnose.ts`, 각 `*.test.ts`
- Read for reference: `spike/lib/content-stream.mjs`(+test) — 토큰 나누기 규칙과 1A 요구 19(잘못된 입력)

**Interfaces:**
- Consumes: `OpenedDocument`(Task 4), `exceedsComfort`(Task 1)
- Produces:
  ```ts
  // content-tokens.ts — 내용 스트림 바이트를 연산자 단위로 훑는다. 피연산자를 해석하지 않고 필요한 것만 센다.
  export interface ContentOp { op: string; operands: readonly ContentOperand[] }
  export type ContentOperand = { kind: 'number'; value: number } | { kind: 'name'; value: string } | { kind: 'other' };
  export function* iterateContentOps(bytes: Uint8Array): Generator<ContentOp>; // 문자열·16진 문자열·배열·사전·인라인 그림(BI…ID…EI)을 올바르게 건너뛴다

  // scan-detect.ts
  export interface PageTextStats { visibleTextOps: number; invisibleTextOps: number; imageOps: number; unknown: boolean }
  export function countPageText(doc: OpenedDocument, pageIndex: number): PageTextStats; // 폼 XObject 는 깊이 3 까지 따라간다(방문한 것은 다시 세지 않음)
  export interface ScanSummary { sampled: number; noText: number; invisibleOnly: number; unknown: number; total: number }
  export const SCAN_SAMPLE_LIMIT = 100;       // 앞에서부터 이만큼만 센다
  export const SCAN_STREAM_BYTE_LIMIT = 4 * 1024 * 1024; // 풀어낸 내용 스트림이 이보다 크면 그 쪽은 unknown
  export function summarizeScan(doc: OpenedDocument): ScanSummary;

  // diagnose.ts
  export interface Diagnosis {
    scan: ScanSummary | null;     // null = 읽지 못함(2026-12-06 고침: 0 과 "모름"을 타입으로 가른다)
    signatureCount: number | null; // 서명 값이 있는 서명 필드 수(/FT /Sig 이고 /V 있음). null = 읽지 못함(구조가 어긋남·한도 초과)
    restricted: boolean;          // 암호 문서이고 인쇄·수정·복사·주석 가운데 막힌 것이 있음. 읽지 못하면 true(안전한 쪽)
    encryptedWithOpenPassword: boolean;
    oversize: { pages: boolean; bytes: boolean };
  }
  export function diagnose(doc: OpenedDocument): Diagnosis;
  ```

**동작 규칙:**
- 글자 그리기 연산자는 `Tj`, `TJ`, `'`, `"`. 렌더 모드는 `Tr` 로 바뀌고 `q`/`Q` 로 저장·복원되며 `BT` 에서 초기화되지 않는다(그래픽 상태다). 모드 3(보이지 않음)과 7(잘라내기만)에서 그린 것은 `invisibleTextOps`. 그림은 `Do`(대상이 Image XObject)와 인라인 그림.
- 쪽 판정: `visibleTextOps === 0 && invisibleTextOps === 0` → 글자 없음(noText). `visibleTextOps === 0 && invisibleTextOps > 0` → 보이지 않는 글자층만(invisibleOnly).
- 토큰 나누기가 실패하면(괄호 안 닫힘 등) 예외를 던지지 말고 그 쪽을 `unknown: true` 로 한다(조용히 0 으로 세지 않는다 — 1A 요구 19).

- [ ] **Step 1: 실패하는 테스트**.
  - `iterateContentOps`: `BT /F1 12 Tf (a\\)b) Tj [(x) -20 <0041>] TJ ET` → 연산자 순서 `BT, Tf, Tj, TJ, ET`. 문자열 안의 `Tj`·`)` 에 속지 않는다. 16진 문자열 `<…>` 과 사전 `<< … >>` 를 구분한다. `BI /W 1 /H 1 ID …EI…데이터… EI Q` 에서 그림 데이터 안의 " EI" 비슷한 바이트 뒤에도 `Q` 를 찾는다(공백+EI+공백 규칙). 주석 `% … \n` 건너뜀. 지수 표기 없는 실수·음수.
  - `countPageText`: `spike/fixtures/pdf/ko-nanumgothic.pdf` 는 `visibleTextOps > 0`·`invisibleTextOps === 0`. 테스트 안에서 pdf-lib 로 만든 PDF 3종 — (가) 그림만 있는 쪽 → 글자 없음, (나) `3 Tr` 뒤에만 글자를 그리는 쪽 → invisibleOnly, (다) `q 3 Tr (a) Tj Q (b) Tj` → visible 1·invisible 1(복원 확인), (라) 폼 XObject 안에만 글자가 있는 쪽 → visible > 0.
  - `summarizeScan`: 쪽 3개(일반·그림만·보이지 않는 글자) 문서 → `{sampled:3, noText:1, invisibleOnly:1, unknown:0, total:3}`.
  - `diagnose`: 서명 필드가 없는 문서 `signatureCount: 0`. 테스트 안에서 pdf-lib 저수준 API 로 `/FT /Sig` + `/V` 사전을 가진 필드를 AcroForm 에 넣은 문서 → 1. 제한 fixture → `restricted: true`. 열기 암호 fixture(권한 전부 허용이면) → `restricted: false`·`encryptedWithOpenPassword: true`.
- [ ] **Step 2**: 실패 확인 → **Step 3**: 구현(pdf-lib 의 스트림 풀기·사전 조회 API 는 설치본으로 확인. `spike/lib` 에서 쓰던 방법을 참고) → **Step 4**: 통과 확인 후 커밋.

---

### Task 6: 엔진 워커와 화면 쪽 창구

**Files:**
- Create: `src/engine/session.ts`, `src/engine/session.test.ts`, `src/engine/worker.ts`, `src/engine/client.ts`, `src/engine/client.test.ts`
- Modify: `src/engine/protocol.ts`

**Interfaces:**
- Consumes: `openDocument`, `buildDocument`, `diagnose`, `EngineError`
- Produces:
  ```ts
  // protocol.ts
  export interface OpenResult { sourceId: string; pages: PageInfo[]; encryption: EncryptionInfo | null; diagnosis: Diagnosis; byteLength: number }
  export type EngineRequest =
    | { id: number; type: 'open'; sourceId: string; bytes: ArrayBuffer; password?: string }
    | { id: number; type: 'build'; state: DocState; forceRewrite?: boolean }
    | { id: number; type: 'close' };
  export type EngineResponse =
    | { id: number; ok: true; type: 'open'; result: OpenResult }
    | { id: number; ok: true; type: 'build'; result: { bytes: ArrayBuffer; identity: boolean; notices: BuildNotice[] } }
    | { id: number; ok: true; type: 'close' }
    | { id: number; ok: false; error: { code: EngineErrorCode; message: string } };

  // session.ts — 워커 안에서 문서를 들고 있는 순수 로직(Worker API 를 모른다)
  export function createSession(): { handle(req: EngineRequest): Promise<{ response: EngineResponse; transfer: ArrayBuffer[] }> };

  // client.ts — 화면 쪽
  export interface EngineTransport { post(req: EngineRequest, transfer: ArrayBuffer[]): void; onMessage(cb: (res: EngineResponse) => void): void; onCrash(cb: (reason: string) => void): void; terminate(): void }
  export interface EngineClient {
    open(sourceId: string, bytes: ArrayBuffer, password?: string): Promise<OpenResult>;
    build(state: DocState, opts?: { forceRewrite?: boolean }): Promise<{ bytes: ArrayBuffer; identity: boolean; notices: BuildNotice[] }>;
    close(): Promise<void>;       // 문서를 닫고 기억해 둔 암호를 지운다(2026-12-06 추가)
    dispose(): void;
  }
  export function createEngineClient(makeTransport: () => EngineTransport, reload: (sourceId: string) => Promise<ArrayBuffer>): EngineClient;
  export function createWorkerTransport(): EngineTransport; // new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  ```

**동작 규칙:**
- `session.handle` 은 예외를 던지지 않는다. `EngineError` 는 그 코드로, 그 밖의 예외는 `internal` 로 바꿔 응답한다. `open` 은 받은 바이트를 세션이 들고 있고, `build` 결과는 transfer 목록에 넣는다.
- `client`: 요청마다 id 를 붙여 응답과 짝짓는다. **워커가 죽으면**(error·messageerror) 대기 중인 요청을 `internal` 로 거절하고, 다음 요청 때 워커를 새로 띄운다. 새 워커에는 문서가 없으므로 클라이언트가 마지막으로 성공한 `open` 을 **다시 보낸다**. 이때 바이트는 `createEngineClient` 가 받은 `reload: (sourceId: string) => Promise<ArrayBuffer>`(화면이 들고 있는 `File` 을 다시 읽는 함수, 설계 결정 2. 그 sourceId 의 문서를 더는 들고 있지 않으면 거절한다)로 얻는다. 문서 단위 요청(open·close·재열기)은 한 줄로 차례대로 처리해 재열기가 뒤에 온 open·close 를 추월하지 못하게 한다. `createEngineClient(makeTransport, reload)` 로 시그니처에 넣는다. 같은 요청이 연속 2번 워커를 죽이면 다시 시도하지 않고 오류를 돌려준다(스펙 4.5).

- [ ] **Step 1: 실패하는 테스트**(Node 에서, 실제 Worker 없이).
  - `session`: open → build 원본 그대로(`identity: true`, transfer 길이 1). 열기 전 build → `internal`. 틀린 암호 → `password-incorrect`. close 뒤 build → `internal`.
  - `client` 를 가짜 transport 로: 응답 순서가 뒤바뀌어도 id 로 짝지어진다. transport 가 crash 를 알리면 대기 중인 요청이 거절되고, 다음 `build` 때 transport 가 새로 만들어지며 `open` 이 먼저 다시 보내진다. 같은 요청에서 두 번 연속 죽으면 세 번째 transport 를 만들지 않고 거절한다. `dispose` 뒤 요청은 거절.
- [ ] **Step 2**: 실패 확인 → **Step 3**: 구현. `worker.ts` 는 `self.onmessage` 에서 `session.handle` 을 부르고 `postMessage(response, transfer)` 하는 얇은 파일이다. Vite 의 워커 번들 방식은 context7 로 확인한다. → **Step 4**: `npm test`, `npm run typecheck`, `npm run build`(워커가 번들되는지) 확인 후 커밋.

---

### Task 7: 첫 화면, 파일 읽기, 휴대폰 안내

**Files:**
- Create: `src/core/file-check.ts`(+test), `src/core/delay-gate.ts`(+test), `src/app/app-store.ts`, `src/ui/useStore.ts`, `src/ui/useDelayGate.ts`, `src/ui/StartScreen.tsx`, `src/ui/MobileNotice.tsx`, `src/ui/ProgressBar.tsx`, `src/ui/Spinner.tsx`, `src/ui/ErrorScreen.tsx`, 각 CSS
- Modify: `src/App.tsx`

**Interfaces:**
- Produces:
  ```ts
  // file-check.ts
  export type FileRejection = 'empty' | 'not-pdf';
  export function looksLikePdf(head: Uint8Array): boolean;          // 앞 1024바이트 안에 "%PDF-"
  export function checkFile(input: { size: number; head: Uint8Array }): { ok: true } | { ok: false; reason: FileRejection };

  // delay-gate.ts — 스피너 표시 시점을 정하는 순수 상태 기계(스펙 4.4)
  export const SPINNER_DELAY_MS = 200; export const SPINNER_MIN_MS = 300;
  export interface GateState { busy: boolean; visible: boolean; busySince: number | null; shownAt: number | null }
  export const initialGate: GateState;
  export function gateStep(s: GateState, event: { type: 'start' | 'stop' | 'tick'; now: number }): GateState; // visible 은 busy 가 200ms 지속되면 참, 한 번 참이면 300ms 는 유지
  export function nextWake(s: GateState, now: number): number | null; // 다음 tick 이 필요한 시각

  // app-store.ts
  export type AppPhase =
    | { kind: 'empty' }
    | { kind: 'reading'; name: string; loaded: number; total: number }
    | { kind: 'opening'; name: string }
    | { kind: 'password'; name: string; wrong: boolean }
    | { kind: 'ready' }
    | { kind: 'error'; reason: OpenFailure; name: string };
  export type OpenFailure = 'empty' | 'not-pdf' | 'damaged' | 'undecryptable' | 'read-failed';
  export interface AppStore { getState(): AppState; subscribe(cb: () => void): () => void; dispatch(action: AppAction): void }
  ```
  (`AppState`·`AppAction` 의 나머지 필드는 Task 8·9·13 이 덧붙인다. 이 과제에서는 `phase` 까지만.)

**화면 규칙(스펙 4.2·4.3·4.4):**
- 첫 화면: 넓은 끌어다 놓기 영역, "파일 선택" 버튼, 문구 **"파일은 서버로 전송되지 않습니다. 모든 처리는 이 브라우저 안에서 이루어집니다."** 끌어 올린 동안 영역 강조. 붙여넣기(Ctrl/⌘+V 로 파일)도 받는다. 여러 파일이 오면 첫 PDF 만 열고 "한 번에 한 파일만 열 수 있습니다"를 알린다.
- 파일 읽는 중: **진행률 바**(총 바이트를 안다). `role="progressbar"`, `aria-valuenow/min/max`, 값은 줄어들지 않는다, 100% 가 되면 바로 다음 단계로. 읽기는 `Blob.stream()` 의 reader 로 조각마다 진행량을 갱신한다(총량 = `file.size`).
- 50MB 초과: 읽기 전에 "파일이 50MB 를 넘습니다(○○MB). 느려지거나 메모리가 부족할 수 있습니다." 와 [계속] [취소].
- 거절: `empty` "빈 파일입니다.", `not-pdf` "PDF 파일이 아닙니다.", `read-failed` "파일을 읽지 못했습니다." — 이유와 함께 [다른 파일 선택].
- 휴대폰·태블릿: `(pointer: coarse)` 이고 화면 폭이 1024px 미만이면 `MobileNotice`("이 편집기는 PC 에서 사용할 수 있습니다…")만 보인다. 판정 함수는 `core` 에 두고 시험한다(`isMobileLike({ coarsePointer, width })`).

- [ ] **Step 1**: `file-check`·`delay-gate`·`isMobileLike` 의 실패하는 테스트. `delay-gate`: start(0) → tick(199) 은 `visible:false`, tick(200) 은 참; start(0)·stop(100) 은 끝까지 거짓; start(0)·tick(200)·stop(250) → tick(499) 참, tick(500) 거짓; `nextWake` 값.
- [ ] **Step 2**: 실패 확인 → 구현 → 통과.
- [ ] **Step 3**: `app-store`(reducer + `subscribe`), `useStore`(`useSyncExternalStore`), `useDelayGate`(`gateStep` 을 타이머로 구동), 컴포넌트 구현. React API 는 context7 로 확인.
- [ ] **Step 4**: `npm run dev` 로 띄워 실제 브라우저(Playwright MCP 가 있으면 그것, 없으면 임시 프로필 헤드리스 Chrome)에서 확인: 끌어다 놓기·파일 선택·텍스트 파일 거절·진행률 바·좁은 터치 화면 안내. 스크린샷을 보고서에 경로로 남긴다. 이 과제에서는 PDF 를 읽은 뒤 `opening` 에서 멈춘다(Task 8 이 잇는다).
- [ ] **Step 5**: `npm test`·`typecheck`·`build` 확인 후 커밋.

---

### Task 8: 문서 열기 — PDF.js, 엔진, 암호 창, 진단 안내

**Files:**
- Create: `src/viewer/pdfjs-setup.ts`, `src/viewer/load-document.ts`, `src/app/open-flow.ts`, `src/ui/PasswordDialog.tsx`, `src/ui/DiagnosisBanner.tsx`, `src/ui/Editor.tsx`(틀만), `src/core/diagnosis-messages.ts`(+test)
- Modify: `src/app/app-store.ts`, `src/App.tsx`, `src/ui/ErrorScreen.tsx`

**Interfaces:**
- Consumes: `EngineClient`(Task 6), `Diagnosis`(Task 5), `createDocState`·`createHistory`(Task 3)
- Produces:
  ```ts
  // pdfjs-setup.ts
  export function configurePdfjs(): void; // workerSrc 를 같은 출처 번들로, 한 번만
  export const PDFJS_ASSET_URLS: { cMapUrl: string; standardFontDataUrl: string; wasmUrl: string; iccUrl: string }; // 모두 `${import.meta.env.BASE_URL}pdfjs/…/`
  // load-document.ts
  export type LoadOutcome = { ok: true; pdf: PDFDocumentProxy; password: string | null } | { ok: false; reason: 'damaged' | 'cancelled' };
  export function loadForDisplay(bytes: ArrayBuffer, askPassword: (wrong: boolean) => Promise<string | null>): Promise<LoadOutcome>; // PDF.js 워커는 세션 동안 하나를 재사용
  // open-flow.ts
  export function openFile(file: File, deps: { store: AppStore; engine: EngineClient }): Promise<void>;
  // diagnosis-messages.ts
  export interface Notice { id: string; level: 'info' | 'warn'; text: string }
  export function noticesFor(d: Diagnosis | null, viewOnlyReason: EngineErrorCode | null): Notice[];
  ```
  `AppState` 에 추가: `doc: { name: string; pdf: PDFDocumentProxy; pages: PageInfo[]; history: History<DocState>; diagnosis: Diagnosis | null; viewOnly: EngineErrorCode | null; original: Blob } | null`.

**동작 규칙:**
- 순서(설계 결정 3): 파일 읽기 → `loadForDisplay`(암호가 필요하면 `PasswordDialog`, 틀리면 "암호가 맞지 않습니다" 와 함께 다시, 취소하면 첫 화면으로) → 엔진 `open`(PDF.js 가 받은 암호를 넘김) → `ready`. 엔진이 실패하면 `viewOnly` 에 코드를 넣고 `ready` 로 간다(보기만 가능). PDF.js 가 실패하면 `error`(`damaged`).
- PDF.js 에 주는 바이트는 복사본, 엔진에 주는 바이트는 원본(transfer). 복구용 원본은 `file`(Blob) 그대로 들고 있는다.
- 쪽 크기는 엔진의 `pages` 를 쓰고, 엔진이 실패한 보기 전용 문서는 PDF.js 의 `page.view`·`rotate`·`userUnit` 으로 만든다(첫 쪽만 먼저 읽고 나머지는 필요할 때).
- 안내 문구(`noticesFor`, 스펙 2.2·4.3):
  - 스캔 전체(`noText + invisibleOnly === sampled`, `sampled > 0`): "스캔한 문서로 보입니다. 글자 정보가 없어 기존 글자는 고칠 수 없습니다. 새로 넣기와 쪽 편집은 할 수 있습니다."
  - 스캔 일부: "○쪽 중 △쪽은 스캔한 그림이라 그 쪽의 기존 글자는 고칠 수 없습니다." (`sampled < total` 이면 "앞 100쪽 기준")
  - 스캔 판정을 못 한 쪽이 많을 때(`scan === null`, 또는 `unknown > 0` 이고 `noText + invisibleOnly + unknown === sampled`): "일부 쪽은 내용이 복잡해 스캔 여부를 확인하지 못했습니다. 스캔한 쪽의 기존 글자는 고칠 수 없습니다." 글자가 확인된 쪽이 하나라도 있고 `unknown` 만 조금 있으면 안내하지 않는다.
  - 서명: "전자서명이 들어 있는 문서입니다. 수정하면 서명이 무효가 됩니다."
  - 서명 확인 실패(`signatureCount === null`): "전자서명이 있는지 확인하지 못했습니다. 서명이 있는 문서라면 수정할 때 서명이 무효가 됩니다."
  - 제한: "작성자가 편집을 제한한 문서입니다."
  - 크기: "100쪽을 넘는 문서입니다(○쪽). 느려질 수 있습니다." / 50MB 는 Task 7 에서 이미 물었으므로 다시 묻지 않는다.
  - 보기만 가능: "이 문서는 보기만 할 수 있습니다. (이유)" — `damaged` "편집 엔진이 문서 구조를 읽지 못했습니다", `undecryptable` "암호는 맞지만 내용을 풀 수 없는 파일입니다", `internal` "편집 엔진에 문제가 생겼습니다".
- 암호 창: 모달(`role="dialog"`, `aria-modal`, 포커스 가둠, Esc = 취소, Enter = 확인), 입력란 `type="password"` + 보기 전환, 확인 중에는 버튼 즉시 비활성화 + 버튼 안 스피너(지연 규칙).
- `opening` 동안: 문서 영역 자리에 A4 비율 스켈레톤 한 장.

- [ ] **Step 1**: `noticesFor` 의 실패하는 테스트(위 문구 각각, 겹칠 때의 순서: 보기만 가능 → 스캔 → 서명 → 제한 → 크기, 아무것도 없으면 빈 배열).
- [ ] **Step 2**: context7·설치본(`types/src/display/api.d.ts`)으로 `getDocument` 인자(`data`, `password`, `cMapUrl`, `cMapPacked`, `standardFontDataUrl`, `wasmUrl`, `iccUrl`, `worker`), `loadingTask.onPassword`, `PasswordResponses`, `PDFWorker` 재사용, `destroy()` 를 확인한다.
- [ ] **Step 3**: 구현. `Editor.tsx` 는 도구 모음 자리·왼쪽 썸네일 자리·가운데 문서 자리·오른쪽 속성 패널 자리(빈 틀, "속성" 제목만)의 격자와 `DiagnosisBanner` 만 둔다.
- [ ] **Step 4**: 브라우저 확인(스크린샷): 일반 문서, 열기 암호 fixture(틀린 암호 → 다시 → `test1234`), 제한 fixture(안내 문구), 깨진 파일(오류 화면과 [다른 파일 선택]). 콘솔 오류 없음. 한글 문서가 `public/pdfjs/cmaps` 를 같은 출처에서 읽는지 네트워크 요청 목록으로 확인(외부 요청 0).
- [ ] **Step 5**: `npm test`·`typecheck`·`build` 확인 후 커밋.

---

### Task 9: 문서 영역 — 보이는 쪽만 그리기

**Files:**
- Create: `src/core/page-layout.ts`(+test), `src/viewer/render-page.ts`, `src/ui/DocumentPane.tsx`, `src/ui/PageView.tsx`, `src/ui/Skeleton.tsx`, 각 CSS
- Modify: `src/ui/Editor.tsx`, `src/app/app-store.ts`

**Interfaces:**
- Consumes: `pageScreenSize`, `scaleForZoom`(Task 2)
- Produces:
  ```ts
  // page-layout.ts
  export const PAGE_GAP_PX = 16; export const PANE_PADDING_PX = 24;
  export interface PageBox { top: number; left: number; width: number; height: number }
  export interface Layout { boxes: PageBox[]; totalHeight: number; maxWidth: number }
  export function layoutPages(pages: readonly PageGeometry[], zoom: number, paneWidth: number): Layout; // 세로로 쌓고 가운데 정렬
  export function visibleRange(layout: Layout, scrollTop: number, viewportHeight: number): { first: number; last: number } | null; // 이분 탐색
  export function renderRange(visible: { first: number; last: number } | null, pageCount: number): number[]; // 보이는 쪽과 앞뒤 1쪽(스펙 4.3)
  export function pageAtOffset(layout: Layout, scrollTop: number, viewportHeight: number): number; // 화면 가운데에 걸친 쪽(현재 쪽)
  // render-page.ts
  export const MAX_CANVAS_PIXELS = 16_000_000;
  export function canvasSizeFor(cssWidth: number, cssHeight: number, dpr: number): { width: number; height: number; outputScale: number }; // 한도를 넘으면 outputScale 을 낮춘다
  export function renderPage(pdf: PDFDocumentProxy, pageIndex: number, canvas: HTMLCanvasElement, scale: number, dpr: number): { promise: Promise<void>; cancel(): void };
  ```
  `AppState` 에 추가: `view: { zoom: number; currentPage: number }`.

**동작 규칙:**
- 모든 쪽의 자리는 처음부터 실제 크기로 잡는다(레이아웃이 밀리지 않는다). 그려지지 않은 쪽은 같은 크기의 **스켈레톤**(`aria-hidden`), 문서 영역은 그리는 동안 `aria-busy`.
- 그릴 대상이 바뀌면 범위 밖 쪽의 캔버스는 버리고(메모리), 진행 중인 그리기는 취소한다(`RenderingCancelledException` 은 오류가 아니다). 같은 쪽·같은 배율을 두 번 그리지 않는다.
- 스크롤 처리는 `requestAnimationFrame` 으로 묶는다. 창 크기 변화는 `ResizeObserver`.
- 그리기 실패한 쪽: 그 자리에 "이 쪽을 표시하지 못했습니다" 와 [다시 시도].
- `canvasSizeFor` 는 순수 함수이므로 `core` 로 옮겨도 된다(테스트 대상).

- [ ] **Step 1**: 실패하는 테스트 — `layoutPages`: A4 3쪽·zoom 1·paneWidth 1000 → 첫 쪽 `top === 24`, 폭 `595×96/72`, 다음 쪽 top 은 앞 쪽 bottom + 16, 가운데 정렬(left), 가로로 넘치면 `left === 24`. 회전 90 쪽은 폭·높이가 바뀜. `visibleRange`: 맨 위·중간(두 쪽에 걸침)·맨 아래·빈 문서(null). `renderRange`: `{1,2}`·5쪽 → `[0,1,2,3]`, 경계에서 잘림. `pageAtOffset`. `canvasSizeFor`: 800×1000·dpr 2 → 1600×2000·`outputScale 2`; 4000×5000·dpr 2 → 화소 수 ≤ 16,000,000 이고 종횡비 유지.
- [ ] **Step 2**: context7·설치본으로 `page.render` 인자(`canvas`/`canvasContext`, `viewport`, `transform`), `RenderTask.cancel`, `page.cleanup` 을 확인.
- [ ] **Step 3**: 구현 → **Step 4**: 브라우저 확인: `samples/public/` 의 여러 쪽 문서 하나(있을 때)와 fixture 로 스크롤하며 DOM 의 캔버스 수가 보이는 쪽 ±1 을 넘지 않는지(`document.querySelectorAll('canvas').length` 로 확인), 스켈레톤→쪽 교체 때 스크롤 위치가 튀지 않는지, 회전된 쪽이 바로 서는지(Task 2 테스트가 만든 방식으로 회전 문서를 하나 만들어 연다).
- [ ] **Step 5**: 테스트·타입·빌드 확인 후 커밋.

---

### Task 10: 확대·축소

**Files:**
- Create: `src/core/zoom.ts`(+test), `src/ui/Toolbar.tsx`, `src/app/shortcuts.ts`, CSS
- Modify: `src/ui/DocumentPane.tsx`, `src/ui/Editor.tsx`, `src/app/app-store.ts`

**Interfaces:**
- Produces:
  ```ts
  export const ZOOM_MIN = 0.25; export const ZOOM_MAX = 4;
  export const ZOOM_STEPS: readonly number[]; // 0.25 0.33 0.5 0.67 0.75 0.8 0.9 1 1.1 1.25 1.5 1.75 2 2.5 3 4
  export function clampZoom(z: number): number;
  export function zoomIn(z: number): number;   // z 보다 큰 첫 단계
  export function zoomOut(z: number): number;
  export function zoomByWheel(z: number, deltaY: number): number; // z × exp(−deltaY × 0.0015), 범위 제한
  export function fitWidthZoom(paneWidth: number, page: PageGeometry): number; // 좌우 여백 PANE_PADDING_PX 제외
  export function fitPageZoom(paneWidth: number, paneHeight: number, page: PageGeometry): number;
  export function scrollAfterZoom(input: { scrollTop: number; scrollLeft: number; anchorX: number; anchorY: number; oldLayout: Layout; newLayout: Layout }): { scrollTop: number; scrollLeft: number }; // anchor 아래의 문서 지점이 제자리에 남는다
  export function formatZoom(z: number): string; // "125%"
  ```

**동작 규칙(스펙 4.3):** 도구 모음에 [−] [배율 표시] [+] [폭 맞춤] [쪽 맞춤]. Ctrl/⌘ + 휠은 포인터 위치를 기준점으로 확대(브라우저 자체 확대를 막기 위해 `wheel` 을 `passive: false` 로 듣고 `preventDefault`). 단축키 Ctrl/⌘ + `+`/`=`, `-`, `0`(100%). 버튼·단축키 확대의 기준점은 문서 영역 가운데. 배율이 바뀌는 동안 이미 그린 캔버스는 CSS 로 늘려 보여 주다가(자리 유지) 새 배율로 다시 그리면 바꾼다. 처음 열 때는 폭 맞춤(단 100% 를 넘지 않는다).

- [ ] **Step 1**: 실패하는 테스트 — `zoomIn(1) === 1.1`, `zoomIn(1.05) === 1.1`, `zoomIn(4) === 4`, `zoomOut(0.25) === 0.25`, `zoomOut(1.05) === 1`; `zoomByWheel` 단조·범위; `fitWidthZoom(843.33+48, A4)` 가 1 에 1e-3 안; `fitPageZoom` 은 폭·높이 중 작은 쪽; 회전 90 쪽은 바뀐 폭 기준; `scrollAfterZoom` 은 기준점 아래 문서 비율이 유지됨(2배 확대 예시로 수치 확인); `formatZoom(1.25) === '125%'`, `(0.333) === '33%'`.
- [ ] **Step 2**: 구현 → **Step 3**: 브라우저 확인(버튼, Ctrl+휠, 단축키, 맞춤 두 가지, 확대 중 기준점 유지) → **Step 4**: 커밋.

---

### Task 11: 썸네일과 쪽 이동

**Files:**
- Create: `src/ui/ThumbnailPanel.tsx`, `src/ui/PageIndicator.tsx`, CSS
- Modify: `src/ui/Editor.tsx`, `src/ui/Toolbar.tsx`, `src/app/app-store.ts`, `src/core/page-layout.ts`(+test)

**Interfaces:**
- Produces: `page-layout.ts` 에 `scrollTopForPage(layout: Layout, pageIndex: number): number`(쪽 위쪽이 여백만큼 아래에 오게), `THUMB_WIDTH_PX = 132`. 스토어 액션 `goToPage(index)`.

**동작 규칙(스펙 4.2·4.3):** 왼쪽 패널에 쪽마다 실제 종횡비의 자리(스켈레톤)와 쪽 번호. `IntersectionObserver` 로 보이는 것만 그리고(여유 200px), 그린 썸네일은 유지하되 300개를 넘으면 화면에서 먼 것부터 버린다. 현재 쪽은 테두리로 표시하고 패널이 따라 스크롤한다. 누르면 그 쪽으로 이동. 키보드: 썸네일은 버튼(`aria-label="3쪽"`, `aria-current`), 위·아래 화살표로 이동. 도구 모음에 "○ / 총 △쪽" 입력란(숫자 입력 후 Enter 로 이동, 범위 밖은 가까운 값으로). 문서 영역에서 PageUp/PageDown/Home/End.

- [ ] **Step 1**: `scrollTopForPage` 실패 테스트 → 구현.
- [ ] **Step 2**: 컴포넌트 구현. 썸네일 그리기는 `renderPage` 를 낮은 배율로 재사용한다(문서 영역 그리기보다 우선순위가 낮다 — 보이는 쪽 그리기가 대기 중이면 썸네일은 뒤로).
- [ ] **Step 3**: 브라우저 확인(긴 문서에서 그려진 썸네일 수, 현재 쪽 따라가기, 쪽 번호 입력, 키보드) → **Step 4**: 커밋.

---

### Task 12: 글자 선택·복사

**Files:**
- Create: `src/viewer/text-layer.ts`, CSS
- Modify: `src/ui/PageView.tsx`

**Interfaces:**
- Produces:
  ```ts
  export interface TextLayerHandle { textDivs: HTMLElement[]; itemStrings: string[]; cancel(): void }
  export function renderTextLayer(pdf: PDFDocumentProxy, pageIndex: number, container: HTMLElement, viewport: PageViewport): Promise<TextLayerHandle>;
  ```

**동작 규칙:** 그려진 쪽 위에 PDF.js `TextLayer` 를 올린다. 글자층의 필수 CSS(절대 위치, 투명 글자, `::selection` 색, `--scale-factor` 등 PDF.js 가 기대하는 변수)는 설치본 `web/pdf_viewer.css` 의 `.textLayer` 규칙을 읽고 필요한 것만 우리 CSS 로 옮긴다(파일을 통째로 가져오지 않는다. 옮긴 규칙의 출처를 주석에 적는다). 끌어서 선택하고 Ctrl/⌘+C 로 복사된다. 여러 쪽에 걸친 선택이 된다. 배율이 바뀌면 글자층을 다시 만든다(또는 `update`). 쪽이 범위 밖으로 나가면 글자층도 버린다.

- [ ] **Step 1**: context7·설치본(`types/src/display/text_layer.d.ts`)으로 `TextLayer` 생성자 인자(`textContentSource`, `container`, `viewport`), `render()`, `update()`, `cancel()`, `textDivs`, `textContentItemsStr` 을 확인.
- [ ] **Step 2**: 구현 → **Step 3**: 브라우저 확인: 한글 fixture 에서 한 줄을 끌어 선택해 `document.getSelection().toString()` 이 `pdftotext` 의 그 줄과 같은지(공백 차이는 기록), 선택 강조가 글자 위에 맞게 놓이는지(스크린샷, 배율 100%·200%), 회전 쪽. → **Step 4**: 커밋.

---

### Task 13: 찾기

**Files:**
- Create: `src/core/find.ts`(+test), `src/viewer/page-text-cache.ts`, `src/viewer/find-highlights.ts`, `src/ui/FindBar.tsx`, CSS
- Modify: `src/ui/Toolbar.tsx`, `src/ui/PageView.tsx`, `src/app/shortcuts.ts`, `src/app/app-store.ts`

**Interfaces:**
- Consumes: `TextLayerHandle`(Task 12), `scrollTopForPage`(Task 11)
- Produces:
  ```ts
  // find.ts
  export interface TextItem { str: string; hasEOL: boolean }
  export interface ItemPos { item: number; offset: number }
  export interface Match { page: number; start: ItemPos; end: ItemPos } // end 는 마지막 글자 다음 위치
  export function prepareQuery(raw: string): string;                     // 앞뒤 공백 제거, NFC, 소문자, 공백 묶음을 한 칸으로. 빈 문자열이면 ''
  export function findInPage(items: readonly TextItem[], query: string, page: number): Match[]; // query 는 prepareQuery 결과
  export function nextMatchIndex(matches: readonly Match[], current: number | null, from: { page: number }, dir: 1 | -1): number | null; // 끝에서 처음으로 돈다
  // page-text-cache.ts
  export function createPageTextCache(pdf: PDFDocumentProxy): { get(page: number): Promise<TextItem[]>; clear(): void };
  // find-highlights.ts
  export function highlightsSupported(): boolean;                        // 'highlights' in CSS
  export function applyHighlights(input: { page: number; handle: TextLayerHandle; matches: readonly Match[]; currentIndex: number | null; allMatches: readonly Match[] }): void;
  export function clearHighlights(): void;
  ```
  `AppState` 에 추가: `find: { open: boolean; query: string; status: 'idle' | 'searching' | 'done'; matches: Match[]; current: number | null; searchedPages: number }`.

**동작 규칙(스펙 4.3·4.4):**
- 맞추기: 대소문자 무시. 쪽의 글자는 항목을 이어 붙이되 `hasEOL` 뒤에는 공백 한 칸을 넣는다. 본문·검색어 모두 공백 묶음(공백·탭·줄바꿈·NBSP)을 한 칸으로 보고 맞춘다. 일치 위치는 **원래 항목의 (항목 번호, 글자 위치)** 로 돌려준다(강조에 필요). 항목 문자열의 NFC 가 길이를 바꾸면 그 항목은 정규화하지 않고 그대로 맞춘다(한계로 주석에 적는다). 겹치는 일치는 건너뛴다(`aa` 를 `aaa` 에서 1번).
- 진행: Ctrl/⌘+F 로 찾기 막대(도구 모음 아래, 문서를 가리지 않게 오른쪽 위)를 열고 입력란에 포커스. 입력 후 250ms 멈추면 검색. 쪽 글자는 `getTextContent` 로 한 쪽씩 읽어 캐시하고, 현재 쪽부터 뒤로 돌며 찾는다. 찾는 동안 입력란 옆 **스피너**(지연 규칙)와 "○ / △" 개수가 늘어난다. 검색어가 바뀌면 진행 중인 검색을 버린다.
- 이동: Enter = 다음, Shift+Enter = 이전, 버튼 두 개, Esc = 닫기(강조 지움, 포커스를 문서로). 이동하면 그 쪽으로 스크롤하고 일치가 화면 가운데쯤 오게 한다(그 쪽 글자층이 그려진 뒤 강조의 사각형으로 맞춘다).
- 강조: 모든 일치는 `--find`, 현재 일치는 `--find-current`. CSS Custom Highlight API 로 글자층 글자 노드에 `Range` 를 만든다. 쪽이 그려질 때마다 그 쪽의 일치를 다시 건다. `highlightsSupported()` 가 거짓이면 막대에 "이 브라우저에서는 찾은 곳이 강조되지 않습니다" 를 보이고 이동만 한다.
- 상태: 결과 없음 "찾는 내용이 없습니다", 글자 정보가 전혀 없는 문서 "글자 정보가 없는 문서입니다", 쪽 글자를 읽다 실패하면 "일부 쪽을 읽지 못했습니다" + [다시 시도]. 결과 수는 `role="status"` `aria-live="polite"`.

- [ ] **Step 1: 실패하는 테스트**(`find.ts`).
  - `prepareQuery('  Hello   World ') === 'hello world'`, 빈 입력 `''`.
  - 한 항목 안: `[{str:'Hello World'}]` 에서 `world` → `start {0,6}`, `end {0,11}`.
  - 항목에 걸침: `['계약', '서']` 에서 `계약서` → `start {0,0}`, `end {1,1}`.
  - 줄 넘김: `[{str:'갑은',hasEOL:true},{str:'을에게'}]` 에서 `갑은 을에게` → 1건(start `{0,0}`, end `{1,3}`), `갑은을에게` → 0건.
  - 공백 묶음: `['a', ' ', ' ', 'b']` 에서 `a b` → 1건, end 가 `b` 다음.
  - 대소문자: `PDF` 를 `pdf` 로 1건. 겹침: `aaa` 에서 `aa` 1건. 여러 건의 순서.
  - 빈 query → `[]`. 빈 items → `[]`.
  - `nextMatchIndex`: current null 이고 `from.page = 2` 면 2쪽 이후 첫 일치, 없으면 처음으로 돈다. dir −1 도.
- [ ] **Step 2**: 실패 확인 → 구현 → 통과.
- [ ] **Step 3**: context7·MDN 수준의 사실은 설치된 타입(`lib.dom.d.ts` 의 `Highlight`, `CSS.highlights`)으로 확인하고 `find-highlights`·`page-text-cache`·`FindBar` 구현.
- [ ] **Step 4**: 브라우저 확인: 한글 fixture 에서 낱말 찾기(개수가 `pdftotext | grep -o` 수와 같은지), 여러 쪽 문서에서 다음·이전·처음으로 돌기, 강조 위치 스크린샷(100%·200%), 검색 중 스피너, 없는 낱말, Esc.
- [ ] **Step 5**: 테스트·타입·빌드 확인 후 커밋.

---

### Task 14: 실행 취소 구조 연결, 내려받기, 닫기 경고

**Files:**
- Create: `src/app/download.ts`, `src/core/download-name.ts`(+test)
- Modify: `src/ui/Toolbar.tsx`, `src/app/shortcuts.ts`, `src/app/app-store.ts`, `src/App.tsx`

**Interfaces:**
- Consumes: `History`, `undo`, `redo`, `canUndo`, `canRedo`, `isDirty`(Task 3), `EngineClient.build`(Task 6)
- Produces:
  ```ts
  // download-name.ts
  export function downloadName(originalName: string, changed: boolean): string; // 변경 없음: 원래 이름. 변경 있음: "이름-편집.pdf". 확장자가 없거나 .pdf 가 아니면 .pdf 를 붙인다. 파일 이름에 못 쓰는 글자(/ \ : * ? " < > |)와 제어 문자는 _ 로
  // download.ts
  export function downloadDocument(deps: { store: AppStore; engine: EngineClient }): Promise<void>;
  ```
  스토어 액션 `undo`, `redo`, `commit(next: DocState)`. `AppState` 에 `download: { busy: boolean; error: string | null; notices: BuildNotice[] }`.

**동작 규칙(스펙 4.3·4.4·4.5):**
- 도구 모음에 [실행 취소] [다시 실행](할 수 없으면 비활성), 단축키 Ctrl/⌘+Z, Ctrl/⌘+Shift+Z(및 Ctrl+Y). 입력란에 포커스가 있을 때는 브라우저 기본 동작에 맡긴다. 1단계에는 이력을 만드는 편집이 없으므로 버튼은 늘 비활성으로 보인다 — 구조는 스토어 테스트로 확인한다(`commit` → `undo` → `redo` 가 `history` 를 바꾸고 `isDirty` 가 따라 바뀐다).
- [내려받기]: 누르는 즉시 비활성화, 버튼 안 스피너(지연 규칙, 버튼 폭 유지). 엔진 `build(state)` → `Blob`(`application/pdf`) → 임시 링크의 `download` 로 저장 → `URL.revokeObjectURL`. 보기 전용 문서(`viewOnly`)는 엔진을 부르지 않고 들고 있는 원본 `Blob` 을 그대로 준다. 실패하면 도구 모음 아래에 "내려받기에 실패했습니다. (이유)" 와 [다시 시도]. 결과의 `notices` 가 있으면(2단계부터 생긴다) 내려받기 전에 확인 창을 띄우는 자리를 만들어 둔다 — `restrictions-removed` "결과 파일에는 편집 제한이 없습니다.", `encryption-upgraded` "암호 방식이 AES-256 으로 바뀝니다. 암호는 같습니다." 1단계에서는 이 경로를 스토어 테스트와 가짜 엔진으로만 확인한다.
- 닫기 경고: `isDirty` 일 때만 `beforeunload` 를 건다(1단계에서는 걸리지 않는다. 테스트는 스토어에 직접 `commit` 해서 확인).
- 새 파일을 다시 열 때(끌어다 놓기): 변경이 있으면 "지금 문서의 변경 내용이 사라집니다. 계속할까요?" 를 묻는다. 없으면 바로 연다. 이전 문서의 PDF.js 문서는 `destroy()`, 엔진은 `close`.

- [ ] **Step 1**: `downloadName` 실패 테스트 — `('계약서.pdf', false) → '계약서.pdf'`, `('계약서.pdf', true) → '계약서-편집.pdf'`, `('a.PDF', true) → 'a-편집.pdf'`, `('보고서', false) → '보고서.pdf'`, `('a/b:c.pdf', false) → 'a_b_c.pdf'`, 빈 이름 → `'문서.pdf'`.
- [ ] **Step 2**: 스토어 테스트(Node): `commit`·`undo`·`redo`·`isDirty`, 가짜 엔진으로 `downloadDocument` 의 성공·실패·보기 전용 경로(파일 저장 부분은 주입한 함수로 대체).
- [ ] **Step 3**: 구현 → **Step 4**: 브라우저 확인: fixture 를 열어 내려받은 파일의 sha256 이 원본과 같다(변경 없음 = 원본 그대로). 열기 암호 fixture 도 같다. 스피너·비활성화. → **Step 5**: 커밋.

---

### Task 15: 검증 스크립트, 보안 정책 확인, 마무리

**Files:**
- Create: `scripts/verify-roundtrip.mjs`, `vercel.json`, `docs/verification/stage1.md`
- Modify: `README.md`, `package.json`(`verify` 스크립트), 필요하면 `index.html`·`vite.config.ts`(CSP)
- Read for reference: `spike/exp/exp2-roundtrip.mjs`, `spike/exp/exp28-browser-cost.mjs`(헤드리스 Chrome 을 임시 프로필로 띄우는 방법), `spike/lib` 의 화소 비교 도구

**동작 규칙:**
- `scripts/verify-roundtrip.mjs`(스펙 4.6 첫 기준): 대상은 `spike/fixtures/pdf/` 의 일반 문서 6종 + 암호 2종 + `samples/public/*.pdf`(있으면, 문서당 앞 5쪽까지). 문서마다 엔진의 `openDocument` → `buildDocument(…, { forceRewrite: true })` 로 만든 결과와 원본을 **쪽별 그림**으로 바꿔 화소를 비교한다. (가) poppler: `pdftoppm -r 100 -png`. (나) PDF.js: 헤드리스 Chrome(임시 프로필)에서 이 앱의 빌드가 쓰는 것과 같은 `pdfjs-dist` 로 캔버스에 그려 비교한다. 화소가 하나라도 다르면 그 쪽을 FAIL 로 적고 종료 코드 1. 암호 문서는 암호를 넘겨 그린다. 열리지 않는 표본은 SKIP 으로 세고 이유를 적는다(조용히 빼지 않는다). **양성 대조**: 한 쪽에 사각형 하나를 더 그린 PDF 는 FAIL 이 나와야 한다(나오지 않으면 스크립트가 종료 코드 2).
  - `samples/public` 전체가 메모리·시간으로 부담되면 문서 수를 줄이지 말고 문서를 하나씩 차례로 처리한다. 큰 문서(50MB 초과)는 SKIP 사유 "크기" 로 적는다.
- **보안 정책 최종 확인**: `npm run build && npm run preview` 로 띄운 앱에서 fixture·암호 문서·한글 문서를 열고 찾기·선택·내려받기를 한 뒤 (가) 콘솔에 CSP 위반이 없고, (나) 네트워크 요청이 모두 같은 출처이며, (다) 콘솔에서 `fetch('https://example.com')` 을 실행하면 CSP 로 막힌다. `vercel.json` 에 같은 정책을 응답 헤더로도 넣는다(`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` 포함). Vercel 설정 형식은 context7 로 확인한다. 배포는 하지 않는다.
- **접근성·키보드 점검**: 탭 순서(도구 모음 → 썸네일 → 문서 → 속성), 모든 버튼의 이름(`aria-label` 또는 글자), 포커스 테두리, `prefers-reduced-motion` 에서 스피너·스켈레톤 움직임이 멈추는지.
- `docs/verification/stage1.md`: 실행한 명령과 결과(통과·실패·SKIP 수, 종료 코드), 브라우저 확인 목록과 스크린샷 경로(스크린샷은 깃에 넣지 않는 폴더 `verification-out/` — `.gitignore` 에 추가), **사람이 해야 하는 확인**(Chrome 내장 뷰어·macOS 미리보기·Acrobat Reader 로 다시 쓴 결과 열어 보기 — 파일을 `verification-out/manual/` 에 만들어 둔다; Safari·Firefox·Edge·Windows 에서 열어 보기), 확인하지 못한 것.

- [ ] **Step 1**: `verify-roundtrip.mjs` 를 만들고 fixture 만으로 먼저 돌린다(양성 대조가 FAIL 을 내는지 확인).
- [ ] **Step 2**: `samples/public` 까지 돌리고 결과를 기록한다. FAIL 이 있으면 원인을 조사해(pdf-lib 저장 옵션, 메타데이터, 객체 스트림 등) 엔진을 고치거나, 고칠 수 없으면 사실대로 적는다.
- [ ] **Step 3**: 보안 정책·접근성 점검과 수정.
- [ ] **Step 4**: `README.md`·`docs/verification/stage1.md` 작성. `npm test`·`typecheck`·`build`·`npm run verify` 결과를 문서에 적는다.
- [ ] **Step 5**: 커밋.
