// 그림 받기 흐름(3단계 스펙 4.3·4.5·5.3, 과제 14): 고른·놓은·붙여넣은 그림 파일들을 차례로 변환(image-client.ts — 한 번에 하나)하고,
// 다 끝나면 한 번에 넣는다(objects.addImages — 이력 한 칸, put 과 add 를 한 동기 차례에: 덧붙임 A9).
//  - 놓는 크기: placeSize(72dpi, 보이는 쪽의 60% 이하, 4pt 이상). 돌린 쪽에서는 화면에서 똑바로(uprightAngle(R)) — 너비·높이는 보이는 방향(A10).
//  - 자리: 끌어 놓았으면 놓은 점이 가운데, 그 밖은 쪽 가운데. 여럿이면 두 번째부터 화면 방향으로 (+10pt 오른쪽, 10pt 아래)씩.
//  - 로딩 표시: 머리에서 크기를 알면 놓일 자리 그대로의 스켈레톤(progress.items — 넣은 그림과 같은 상자), 모르면 넣기 단추 안 스피너.
//    읽는 그림마다 상태 알림 "그림을 읽는 중 (n/N)". 실패한 그림의 자리 표시는 걷고 오류를 알린다(여럿이면 파일 이름과 함께).
//  - 취소(signal)·문서 바뀜(isCurrent 거짓): 아무것도 넣지 않고 이미 받은 bitmap 을 닫는다.
//  - 넣기가 거절되면(그 사이 막힘 등) addImages 가 창고에 둔 그림을 놓으며 bitmap 도 닫힌다 — 까닭을 알린다.
import type { PageGeometry, Point } from "../core/coords.ts";
import { pageSpaceSize } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { placeSize, shownSize, type PixelSize } from "../core/image-check.ts";
import { MAX_IMAGE_FILE_BYTES } from "../core/limits.ts";
import { clampCenter } from "../core/object-geometry.ts";
import { uprightAngle } from "../core/object-keys.ts";
import { pageToVisible, visiblePageSize, visibleToPage } from "../core/object-panel.ts";
import type { Frame, ImageObject } from "../core/objects.ts";
import { isAbort, messageOf } from "./error-kinds.ts";
import type { ConvertedImage, ImageConverter } from "./image-client.ts";
import { IDLE_PROGRESS, type ImageProgress, type PendingImage } from "./image-progress.ts";
import { IMAGE_PAGE_GONE_TEXT, IMAGE_TOO_LARGE_TEXT, downscaledText, fileErrorText, imageReadingText } from "./image-text.ts";
import type { ImageItem, ObjectEdit } from "./object-edit.ts";
import { insertFailedText } from "./object-text.ts";

/** 여럿을 넣을 때 하나씩 비켜 놓는 거리(pt, 화면 방향) — 붙여넣기(PASTE_OFFSET_PT)와 같다 */
const STAGGER_PT = 10;
/** 머리로 읽는 바이트(JPEG 은 EXIF 가 SOF 앞에 64KiB 까지 올 수 있다) */
export const IMAGE_HEAD_BYTES = 128 * 1024;

export interface IntakeTarget {
  readonly page: PageId;
  /** 끌어 놓은 점(쪽 공간). null 이면 쪽 가운데 */
  readonly at: Point | null;
}

export interface IntakeDeps {
  readonly converter: Pick<ImageConverter, "convert">;
  readonly objects: Pick<ObjectEdit, "blockReason" | "addImages">;
  readonly geometryOf: (page: PageId) => PageGeometry | undefined;
  /** 파일 머리(IMAGE_HEAD_BYTES 까지) */
  readonly readHead: (file: File) => Promise<Uint8Array>;
  /** 오류 알림(보이는 알림 — object-error) */
  readonly report: (text: string) => void;
  /** 상태 알림(낭독 — object-status) */
  readonly status: (text: string) => void;
  readonly progress?: ImageProgress;
  readonly signal?: AbortSignal;
  /** 처음 문서 그대로인가(넣기 직전에 본다). 없으면 늘 참 */
  readonly isCurrent?: () => boolean;
}

/** 한 쪽에 놓는 셈: 크기·각·가운데 */
interface Placement {
  readonly page: PageId;
  readonly g: PageGeometry;
  readonly center: Point;
}

/** i 번째 그림의 상자(쪽 공간). 가운데는 쪽 안으로 가둔다 — 넣기(addImages)도 같은 죔을 하므로 자리 표시와 같다 */
export function imageFrame(px: PixelSize, p: Placement, i: number): Frame {
  const size = pageSpaceSize(p.g);
  const r = p.g.rotation;
  const { w, h } = placeSize(px.width, px.height, visiblePageSize(size, r), p.g.userUnit);
  const v = pageToVisible(p.center, size, r);
  const d = (STAGGER_PT * i) / p.g.userUnit;
  const c = visibleToPage({ x: v.x + d, y: v.y + d }, size, r);
  const o: ImageObject = { kind: "image", frame: { cx: c.x, cy: c.y, w, h, angle: uprightAngle(r) }, opacity: 1, asset: "-" };
  return (clampCenter(o, size) as ImageObject).frame;
}


/** 진행 상태 한 칸을 고친다 */
function track(deps: IntakeDeps, patch: { index?: number; total?: number; items?: readonly PendingImage[]; spinner?: boolean }): void {
  const p = deps.progress;
  if (p === undefined) return;
  p.set({ ...p.get(), busy: true, ...patch });
}

interface Collected {
  readonly done: { item: ImageItem; converted: ConvertedImage }[];
  readonly errors: string[];
  aborted: boolean;
}

/** 그림 하나: 머리를 읽어 자리 표시를 두고 변환한다 */
async function intakeOne(file: File, i: number, total: number, place: Placement, deps: IntakeDeps, out: Collected, items: PendingImage[]): Promise<void> {
  const many = total > 1;
  if (file.size > MAX_IMAGE_FILE_BYTES) return void out.errors.push(fileErrorText(file.name, IMAGE_TOO_LARGE_TEXT, many));
  deps.status(imageReadingText(i, total));
  const head = await deps.readHead(file).catch(() => new Uint8Array(0));
  const known = shownSize(head);
  const mine: PendingImage | null = known === null ? null : { page: place.page, frame: imageFrame(known, place, i), ready: false };
  if (mine !== null) items.push(mine);
  track(deps, { index: i, items: [...items], spinner: known === null });
  try {
    const converted = await deps.converter.convert(file, { removeWhite: false }, deps.signal);
    const frame = imageFrame({ width: converted.payload.width, height: converted.payload.height }, place, i);
    out.done.push({ item: { obj: { kind: "image", frame, opacity: 1 }, image: converted }, converted });
    if (mine !== null) items.splice(items.indexOf(mine), 1, { ...mine, frame, ready: true });
  } catch (e) {
    if (mine !== null) items.splice(items.indexOf(mine), 1);
    if (isAbort(e) || deps.signal?.aborted) out.aborted = true;
    else out.errors.push(fileErrorText(file.name, messageOf(e), many));
  }
  track(deps, { items: [...items], spinner: false });
}

/** 받은 그림을 한 번에 넣고 줄임 알림 */
function insertAll(target: IntakeTarget, deps: IntakeDeps, done: Collected["done"]): void {
  // 넣는 사이 그 쪽이 지워졌으면 까닭을 바로 말한다("넣을 수 없는 값"이 아니라 — 검토 Minor 2). 창고에 넣지 않았으니 bitmap 은 여기서 닫는다
  if (deps.geometryOf(target.page) === undefined) {
    for (const { converted } of done) converted.bitmap.close();
    return deps.report(IMAGE_PAGE_GONE_TEXT);
  }
  const ids = deps.objects.addImages(target.page, done.map((d) => d.item));
  if (ids.length === 0) return deps.report(deps.objects.blockReason() ?? insertFailedText("이미지"));
  for (const { converted, item } of done) {
    if (converted.downscaledFrom !== null) deps.status(downscaledText(item.image.payload.width, item.image.payload.height));
  }
}

export async function intakeImages(files: readonly File[], target: IntakeTarget, deps: IntakeDeps): Promise<void> {
  const why = deps.objects.blockReason();
  const g = deps.geometryOf(target.page);
  if (why !== null || g === undefined) return deps.report(why ?? insertFailedText("이미지"));
  const size = pageSpaceSize(g);
  const place: Placement = { page: target.page, g, center: target.at ?? { x: size.width / 2, y: size.height / 2 } };
  const out: Collected = { done: [], errors: [], aborted: false };
  const items: PendingImage[] = [];
  track(deps, { index: 0, total: files.length, items: [], spinner: false });
  try {
    for (let i = 0; i < files.length && !out.aborted; i++) await intakeOne(files[i]!, i, files.length, place, deps, out, items);
    if (out.aborted || deps.signal?.aborted || deps.isCurrent?.() === false) {
      for (const { converted } of out.done) converted.bitmap.close();
      return;
    }
    if (out.done.length > 0) insertAll(target, deps, out.done);
    if (out.errors.length > 0) deps.report(out.errors.join(" / "));
  } finally {
    deps.progress?.set(IDLE_PROGRESS);
  }
}
