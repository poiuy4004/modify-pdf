// 앱의 부품을 잇는다: 상태 → 파일 받기(file-intake) → 열기 흐름(open-flow) → PDF.js·엔진 워커, 끼워 넣기(insert-flow), 그리고 내려받기(download)·추출(extract)·나누기(split-run).
// 3단계(과제 10): 개체 편집 묶음(object-edit)·그림 자산 창고(asset-store, asset-release)·미리보기 저장소와 요청 흐름(preview-flow)·
// 중간 상태(interim-store)·앱 클립보드(object-clipboard). 문서가 바뀌면(닫힘·다른 문서) 그 넷을 비운다. 과제 15: 글꼴 창고(font-store).
// 과제 17: 최근 서명(recent-signatures — 세션 메모리, 문서를 바꿔도 남는다. 그 그림 자산은 놓지 않는다)과 그림 변환기 하나를 그림 넣기·서명 창이
// 함께 쓴다(한 번에 하나만 풀어 메모리를 몰지 않게 — image-client.ts). 4단계 A 과제 11: 글 고치기 흐름(line-flow)·줄 정보 창고(line-info-store).
// 4단계 B 과제 9: 찾아 바꾸기 흐름(replace-flow — line-parts.ts 가 줄 흐름과 함께 만든다).
// 5단계 A 과제 5: 기존 그림 목록 캐시(image-draw-store — 문서가 바뀌면 비운다)와 그림 편집 흐름(image-edit-flow — 갈기는 그림 변환기를 함께 쓴다).
// 5단계 B1 과제 9: [가리기 적용] 흐름(redact-flow — 문서가 바뀌면 계산을 끊는다).
// 브라우저에서만 부른다(엔진 워커·PDF.js 를 만든다). 워커는 실제로 쓸 때 처음 뜬다.
import { createEngineClient, createWorkerTransport, type EngineClient, type ReloadSource } from "../engine/client.ts";
import { sourceCloseHooks } from "../viewer/close-hooks.ts";
import { closeDocument, loadForDisplay, loadNormalizedForDisplay, pageGeometry } from "../viewer/load-document.ts";
import { createAppStore, type AppStore } from "./app-store.ts";
import { createDownloader, type Downloader } from "./download.ts";
import { createExtractor, type Extractor } from "./extract.ts";
import { browserCrcWorker, createCrcClient } from "./crc-client.ts";
import { createSplitter, type Splitter } from "./split-run.ts";
import { createFormStore, type FormStore } from "./form-store.ts";
import { abandonWithInsert, cancelOpenWithInsert, releaseWithInsert } from "./doc-release.ts";
import { browserIo, createFileIntake, type FileIntake } from "./file-intake.ts";
import { createInsertFlow, type InsertFlow } from "./insert-flow.ts";
import { createOpenFlow, createSourceIds, type OpenFlow } from "./open-flow.ts";
import { readBlob } from "./read-file.ts";
import { createPageEdit, type PageEdit } from "./page-edit.ts";
import { watchSourceRelease } from "./source-release.ts";
import { createPreviewStore, type PreviewStore } from "../viewer/preview-store.ts";
import { closePreviewPdf, loadPreviewPdf } from "../viewer/preview-load.ts";
import { onDocumentChange, watchAssetRelease } from "./asset-release.ts";
import { createAssetStore, type AssetStore } from "./asset-store.ts";
import { createBuildHolds, type BuildHolds } from "./build-holds.ts";
import { payloadForState } from "./engine-payload.ts";
import { fetchFont } from "./font-io.ts";
import { createFontStore, type FontStore } from "./font-store.ts";
import { createInterimStore, type InterimStore } from "./interim-store.ts";
import { interimAssets, watchInterimRelease } from "./interim-release.ts";
import { createObjectClipboard, type ObjectClipboard } from "./object-clipboard.ts";
import { createObjectEdit, docPageGeometry, type ObjectEdit } from "./object-edit.ts";
import { createObjectIds, type ObjectIds } from "./object-ids.ts";
import { createPreviewFlow, type PreviewFlow } from "./preview-flow.ts";
import { createImageInsert, type ImageInsert } from "./image-insert.ts";
import { createImageConverter, type ImageConverter } from "./image-client.ts";
import { createRecentSignatures, type RecentSignatures } from "./recent-signatures.ts";
import { createImageDrawStore, type ImageDrawStore } from "./image-draw-store.ts";
import { createImageEditFlow, type ImageEditFlow } from "./image-edit-flow.ts";
import { clearForNewDocument } from "./document-swap.ts";
import { createRedactFlow, type RedactFlow } from "./redact-flow.ts";
import { createFindMarkFlow, type FindMarkFlow } from "./redact-find-flow.ts";
import type { LineFlow } from "./line-flow.ts";
import type { LineInfoStore } from "./line-info-store.ts";
import { createLineParts } from "./line-parts.ts";
import type { ReplaceFlow } from "./replace-flow.ts";
import { PDFJS_ASSET_URLS } from "../core/asset-urls.ts";
import { createGlyphFontParts, glyphFontSource } from "./glyph-font-parts.ts";
import { withFontRetry, type FontBytesSource } from "./glyph-font-registry-client.ts";
import type { GlyphFontStore } from "./glyph-font-store.ts";
import type { LineFontFlow } from "./line-font-flow.ts";
import { findLocalFonts, localFontsAvailable, localFontsPermission } from "./local-fonts.ts";

export interface App {
  store: AppStore;
  intake: FileIntake;
  flow: OpenFlow;
  engine: EngineClient;
  downloader: Downloader;
  /** 작업 줄 [추출](과제 13). 내려받기와 한 번에 하나만 만든다 */
  extractor: Extractor;
  /** 작업 줄 [나누기](과제 15). 내려받기·추출과 한 번에 하나만 만든다 */
  splitter: Splitter;
  /** 쪽 편집 동작(작업 줄·단축키 — 과제 10) */
  pageEdit: PageEdit;
  /** 다른 PDF 끼워 넣기(과제 12) */
  insert: InsertFlow;
  /** 여는 중 취소(암호 창의 [취소]·여는 중의 [취소]): 넣기를 먼저 멈추고 열기를 취소한다 */
  cancelOpen: () => void;
  // ── 3단계(과제 10) ──
  /** 개체 편집 묶음(넣기·바꾸기·지우기·복제·순서·화살표·복사·잘라내기·붙여넣기·선택·도구 — 과제 11~17 의 화면이 부른다) */
  objects: ObjectEdit;
  /** 개체·그림 번호(그림 자산 번호는 objects.addImage 가 받는다) */
  ids: ObjectIds;
  /** 그림 자산 창고(그림 넣기는 objects.addImage 가 put 과 add 를 함께 한다) */
  assets: AssetStore;
  /** 보유 글꼴 창고(과제 15 — 같은 출처 /fonts/ 에서 처음 쓸 때 받아 Cache API·세션 메모리에 둔다. 엔진 짐의 글꼴 바이트도 여기서) */
  fonts: FontStore;
  /** 미리보기 저장소(문서가 바뀌면 비운다) */
  previews: PreviewStore;
  /** 미리보기 요청 흐름(화면의 request 는 previewFlow.request) */
  previewFlow: PreviewFlow;
  /** 조작 중의 중간 상태(과제 12 가 쓴다 — contents() 를 화면의 previewOverride 로) */
  interim: InterimStore;
  /** 앱 클립보드(시스템 클립보드에는 토큰만 — 과제 12) */
  clipboard: ObjectClipboard;
  /** 그림 넣기(과제 14 — 이미지 도구·끌어 놓기·붙여넣기가 부른다. 문서가 바뀌면 멈춘다) */
  images: ImageInsert;
  /** 최근 서명 셋(과제 17 — 세션 메모리만. 문서를 바꿔도 남고, 그 그림 자산은 자산 놓기의 extraKeep 이 붙잡는다) */
  signatures: RecentSignatures;
  /** 그림 변환기(워커는 처음 쓸 때 뜬다 — 그림 넣기와 서명 창이 함께 쓴다) */
  imageConverter: () => ImageConverter;
  // ── 4단계 A(과제 11) ──
  /** 기존 글 고치기 흐름(줄 정보 읽기·글자 집합 준비·판정 → 이력 한 칸 — 과제 12~14 의 화면이 부른다) */
  lines: LineFlow;
  /** 줄 정보 창고(쪽·판마다 — 화면이 구독한다. 문서가 바뀌면 비운다) */
  lineInfos: LineInfoStore;
  // ── 4단계 B(과제 9) ──
  /** 찾아 바꾸기 흐름([모두 바꾸기] 요약·적용, [바꾸기] 한 곳 — 과제 11 의 찾기 창이 부른다) */
  replace: ReplaceFlow;
  // ── 4단계 C(과제 10) ──
  /** 사용자 글꼴 창고(세션 메모리 — 이력이 가리키지 않게 되면 놓는다) */
  userFonts: GlyphFontStore;
  /** 글꼴 고르는 흐름(새 글자를 넣을 글꼴 — 과제 11·12 의 입력 칸, [모두 바꾸기]의 정책 replacePolicy) */
  fontFlow: LineFontFlow;
  // ── 5단계 A(과제 5) ──
  /** 쪽별 그림 그리기 목록 캐시(네 상태 — 화면이 구독한다. 선택 도구에서 지금 쪽을 prefetch) */
  imageDraws: ImageDrawStore;
  /** 기존 그림 편집 흐름(판정 → 이력 한 칸, 갈기 — 과제 6·7 의 화면이 부른다) */
  imageEdits: ImageEditFlow;
  // ── 5단계 B1(과제 9) ──
  /** [가리기 적용] 흐름(계산 → 확인 → 적용, 취소·다시 시도 — 과제 12 의 확인 창이 부른다) */
  redactApply: RedactFlow;
  // ── 5단계 B3(과제 16) ──
  /** 찾기 창 [찾은 곳 가리기 표시] 흐름(찾기 창의 FindMarkButton 이 부른다) */
  findMark: FindMarkFlow;
  // ── 5단계 C(과제 14) ──
  /** 양식 모드 창고(켬·끔·포커스·굳히기 선택·입력 중인 글 — 문서가 바뀌면 처음으로) */
  forms: FormStore;
}

export function wireApp(): App {
  const store = createAppStore();
  // 엔진이 죽었다 다시 뜨면 화면이 들고 있는 File 을 다시 읽어 연다. flow 는 바로 아래에서 만든다.
  // flow 를 만들기 전에는 쥔 원본이 없다(null)
  let reload: ReloadSource = async () => null;
  // 글꼴 열쇠를 실은 요청이 모르는 열쇠로 거절되면 한 번 등록하고 다시 보낸다(4단계 C D5 — 바이트 출처는 wireObjects 가 창고를 만든 뒤 잇는다)
  let fontSource: FontBytesSource = { bytes: () => null };
  const engine = createEngineClient(createWorkerTransport, (sourceId) => reload(sourceId), {
    wrapSend: (send, register) => withFontRetry(send, register, { bytes: (key) => fontSource.bytes(key) }),
  });
  const viewer = { load: loadForDisplay, loadNormalized: loadNormalizedForDisplay, pageGeometry, close: closeDocument };
  // 원본 번호는 바탕 문서와 끼워 넣은 원본이 한 카운터를 쓴다(세션 안에서 겹치지 않게 — 설계 결정 2)
  const nextSourceId = createSourceIds();
  const flow = createOpenFlow({ store, engine, viewer, nextSourceId });
  const insert = createInsertFlow({
    store, engine, viewer, nextSourceId,
    readHead: browserIo.readHead,
    read: (file, signal) => readBlob(file, { signal }),
    holdSource: (sourceId, file) => flow.holdSource(sourceId, file),
  });
  // 바탕·끼워 넣은 원본(sources)·넣는 중인 원본을 모두 flow.reload 가 다시 읽는다(OpenFlow.reload 참고)
  reload = flow.reload;
  // 이력이 더는 가리키지 않는 끼워 넣은 원본을 놓는다(PDF.js 문서 닫기·엔진 dropSource·sources 에서 빼기).
  // 닫기 전에 화면의 그리기 관리자·썸네일이 그 원본의 그림과 진행 중 그리기를 먼저 버린다(close-hooks — 과제 9 규칙 4)
  watchSourceRelease(store, {
    closePdf: (pdf) => void sourceCloseHooks.closeAfter(pdf, closeDocument).catch(() => {}),
    dropSource: (id) => engine.dropSource(id),
  });
  // 문서를 놓기 전에 넣기를 먼저 멈춘다(넣는 중인 원본의 정리가 엔진 close 보다 앞서게 — doc-release.ts)
  const forms = createFormStore(); // 양식 창고 — 아래 주석. 넣지 못한 칸 값도 바꿔 열기 경고에 든다(최종 고침 A2)
  const life = { abandon: () => abandonWithInsert(insert, flow), release: () => releaseWithInsert(insert, flow), pendingEdits: () => forms.getState().unsent > 0 };
  const intake = createFileIntake(store, (bytes, file) => flow.open(bytes, file), browserIo, life);
  // 진행 중인 내려받기·추출·나누기가 쓰는 상태의 그림은 끝날 때까지 놓지 않는다(build-holds.ts)
  const holds = createBuildHolds();
  // 양식 창고: 내려받기만 굳히기 선택을 읽고(D15), 내려받기·추출·나누기는 시작 때 입력 중인 글을 비운다(M14). 문서가 바뀌면 처음으로.
  // 미리보기가 채우지 못한 칸 이름을 받으므로(D30) 개체 걸이보다 먼저 만든다(위에서 만들었다)
  const parts = wireObjects(store, engine, holds, (sourceId) => flow.reload(sourceId), forms);
  fontSource = glyphFontSource(parts.fonts, parts.userFonts);
  // 내려받기: 보기 전용 문서는 열 때 받은 File(원본 Blob)을, 그 밖에는 엔진 결과를 저장한다. 원본은 File 한 벌뿐이다.
  // 개체가 있으면 그 상태가 쓰는 그림·글꼴을 싣는다(추출·나누기는 조각 상태의 것만 — payloadForState 가 받은 상태만 본다)
  const payload = (state: Parameters<typeof payloadForState>[0]) => payloadForState(state, parts.assets, parts.fonts);
  onDocumentChange(store, () => forms.reset());
  const flushDraft = () => forms.flushDraft();
  const downloader = createDownloader({ store, engine, payload, hold: holds.hold, forms: { flatten: () => forms.getState().flattenOnDownload, flushDraft } });
  const extractor = createExtractor({ store, engine, payload, hold: holds.hold, forms: { flatten: () => false, flushDraft } });
  // 나누기: 결과 PDF 의 CRC 는 워커가 센다(버퍼를 transfer — 메인 스레드가 멈추지 않게)
  const splitter = createSplitter({ store, engine, crc: createCrcClient(browserCrcWorker), payload, hold: holds.hold, forms: { flushDraft } });
  const cancelOpen = () => cancelOpenWithInsert(insert, flow);
  // [가리기 적용]의 계산도 내려받기와 같은 짐(그 상태가 쓰는 그림·글꼴)을 싣는다 — 셈이 저장 때와 같은 함수로 나오게(스펙 6.3)
  const redactApply = createRedactFlow({ store, engine, payload });
  const findMark = createFindMarkFlow({ store, engine, payload }); // 찾기 창 [찾은 곳 가리기 표시](5단계 B3 과제 16) — 같은 짐
  return { store, intake, flow, engine, downloader, extractor, splitter, pageEdit: createPageEdit(store), insert, cancelOpen, ...parts, redactApply, findMark, forms };
}

type ObjectParts = Pick<
  App,
  "objects" | "ids" | "assets" | "fonts" | "previews" | "previewFlow" | "interim" | "clipboard" | "images" | "signatures" | "imageConverter" | "lines" | "lineInfos"
  | "replace" | "userFonts" | "fontFlow" | "imageDraws" | "imageEdits"
>;

/**
 * 3단계 부품: 개체 편집·자산·미리보기·중간 상태·클립보드, 4단계 A 의 글 고치기 흐름·줄 정보 창고. 문서가 바뀌면 자산·미리보기·중간 상태·
 * 클립보드·줄 정보를 비운다
 */
function wireObjects(store: AppStore, engine: EngineClient, holds: BuildHolds, reloadSource: (sourceId: string) => Promise<ArrayBuffer | null>, forms: FormStore): ObjectParts {
  const ids = createObjectIds();
  const assets = createAssetStore();
  // 글꼴은 문서와 무관하다 — 문서가 바뀌어도 받은 글꼴은 그대로 둔다(같은 세션에서 다시 받지 않게)
  const fonts = createFontStore(fetchFont);
  const clipboard = createObjectClipboard();
  const interim = createInterimStore();
  const previews = createPreviewStore(loadPreviewPdf, closePreviewPdf);
  // 글 고치기(4단계 A): 미리보기 응답이 실어 온 줄 정보는 그 판의 줄 정보로 넣는다(편집 뒤 다시 묻지 않게)
  // 흐름·줄 정보 창고·워커 다시 뜸 잇기는 한 묶음(line-parts.ts — 4단계 B 과제 8, N1)
  // 찾아 바꾸기 흐름(4단계 B 과제 9)도 같은 묶음이 같은 엔진·줄 흐름(line-set 한 칸)으로 만든다
  const { flow: lines, infos: lineInfos, replace } = createLineParts({ store, engine });
  const previewFlow = createPreviewFlow({ store, engine, previews, assets, fonts, interim, onLines: (page, state, info) => lines.accept(page, state, info), onUnfilled: (page, names) => forms.setUnfilled(page, names) });
  const signatures = createRecentSignatures();
  const imageDraws = createImageDrawStore({ store, engine });
  // 조작이 끝나 목표 판이 준비·실패하면, 도구가 바뀌거나 문서가 닫히면 중간 상태를 걷는다(과제 12, 덧붙임 A9)
  watchInterimRelease(store, previews, interim);
  // 이력·클립보드·진행 중인 만들기·중간 상태(과제 12 — 끄는 동안 캔버스가 그 그림을 쓴다)·최근 서명(과제 17)이 더는 가리키지 않는 그림을
  // 놓는다(붙잡기·풀기·중간 상태·최근 서명 바뀜도 알린다)
  const extraChanged = (listener: () => void): (() => void) => {
    const offs = [holds.subscribe(listener), interim.subscribe(listener), signatures.subscribe(listener)];
    return () => offs.forEach((off) => off());
  };
  watchAssetRelease(store, assets, () => new Set([...clipboard.assets(), ...holds.assets(), ...interimAssets(interim), ...signatures.assets()]), extraChanged);
  // objects 는 아래에서 만든다(그림 넣기는 처음 넣을 때 objects 를 쓴다)
  let images: ImageInsert | null = null;
  // 넣는 중이던 그림 멈춤·미리보기·중간 상태·클립보드 비움, 자산은 최근 서명의 그림만 남기고 놓는다(document-swap.ts)
  onDocumentChange(store, () => clearForNewDocument({ images, previews, interim, clipboard, assets, signatures, lineInfos, lines, imageDraws }));
  const objects = createObjectEdit(store, { ids, clipboard, assets, geometryOf: (page) => docPageGeometry(store.getState(), page) });
  let converter: ImageConverter | null = null;
  const imageConverter = (): ImageConverter => (converter ??= createImageConverter());
  images = createImageInsert({ store, objects, converter: imageConverter });
  const imageEdits = createImageEditFlow({ store, engine, draws: imageDraws, assets, converter: imageConverter, assetId: () => ids.asset() });
  const { userFonts, fontFlow } = wireGlyphFonts(store, engine, fonts, reloadSource);
  return {
    objects, ids, assets, fonts, previews, previewFlow, interim, clipboard, images, signatures, imageConverter, lines, lineInfos, replace, userFonts, fontFlow,
    imageDraws, imageEdits,
  };
}

/** 4단계 C 과제 10: 글꼴 흐름 묶음. PDF.js 자원 주소는 판정 워커 안에서 풀리도록 절대 주소로(과제 2 Parked — location 기준) */
function wireGlyphFonts(store: AppStore, engine: EngineClient, fonts: FontStore, reload: (sourceId: string) => Promise<ArrayBuffer | null>) {
  const abs = (u: string): string => new URL(u, location.href).href;
  return createGlyphFontParts({
    store, engine, owned: fonts, reload,
    local: { available: () => localFontsAvailable(), find: (name) => findLocalFonts(name), permission: () => localFontsPermission() },
    assets: { cMapUrl: abs(PDFJS_ASSET_URLS.cMapUrl), standardFontDataUrl: abs(PDFJS_ASSET_URLS.standardFontDataUrl) },
  });
}
