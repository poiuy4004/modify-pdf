// 첫 화면 번들과 늦게 불러오는 가리기 화면 덩어리 사이의 작은 기억(5단계 B1 과제 11b — 계획 D17·D20, 개정 1 M18). 덩어리 밖(쪽의 미리보기 안내)이
// 알게 된 것을 덩어리 안(영역 층·「이 쪽의 가리기」 목록)이 읽는다. 둘 다 화면 쪽 기억이라 이력·앱 상태에 넣지 않는다.
//  - redactFaults: 쪽마다 가린 쪽 미리보기의 redact-blocked 오류가 알려 준 막힌 **적용된** 영역과 까닭(D17). 미리보기 안내(PreviewWaitNote)가 넣고 빼며,
//    영역 층의 막힘 표시와 목록의 "막힘 — 까닭"이 읽는다(적용 전 영역의 막힘은 앱 기억 redactUi.blocked — D20).
//  - redactFocus: [까닭 보기](M18)가 맡긴 "이 쪽의 이 영역 줄로 포커스" 부탁. 목록이 그 쪽을 그리면 한 번 받아 처리한다.
//  - showRedactReasons: [까닭 보기] — 가리기 도구를 켜서(덩어리를 받은 뒤) 속성 패널의 목록을 보이고, 막힌 영역의 줄로 포커스를 부탁한다.
import { REDACT_TOOL_TEXT } from "../app/redact-text.ts";
import type { PageId } from "../core/doc-state.ts";
import type { RedactBlockReason } from "../core/redact-report.ts";
import type { RedactFault } from "../engine/errors.ts";
import type { ObjectHost } from "./object-host.ts";
import { loadRedactUi } from "./redact-chunk.ts";

type Listener = () => void;

function hub() {
  const subs = new Set<Listener>();
  return {
    notify: () => subs.forEach((f) => f()),
    subscribe(f: Listener): () => void {
      subs.add(f);
      return () => void subs.delete(f);
    },
  };
}

const NO_REASONS: ReadonlyMap<number, RedactBlockReason> = new Map();
const faults = new Map<PageId, ReadonlyMap<number, RedactBlockReason>>();
const faultHub = hub();

/** 쪽별 미리보기 막힘(적용된 영역 id → 까닭) */
export const redactFaults = {
  /** 그 쪽의 막힌 적용 영역(없으면 빈 지도 — 같은 객체) */
  get: (page: PageId): ReadonlyMap<number, RedactBlockReason> => faults.get(page) ?? NO_REASONS,
  /** 그 쪽의 막힘을 둔다(null 이면 뺀다). 오류의 그 쪽 영역만 담는다 */
  set(page: PageId, fault: RedactFault | null): void {
    const areas = fault?.pages.filter((p) => p.page === page).flatMap((p) => p.areas) ?? [];
    if (areas.length === 0) {
      if (faults.delete(page)) faultHub.notify();
      return;
    }
    const old = faults.get(page);
    if (old !== undefined && old.size === areas.length && areas.every((a) => old.get(a.id) === a.reason)) return;
    faults.set(page, new Map(areas.map((a) => [a.id, a.reason])));
    faultHub.notify();
  },
  subscribe: faultHub.subscribe,
};

/** 목록 줄로 포커스 부탁(id null 이면 목록 제목으로). seq 는 같은 부탁을 다시 해도 새 부탁으로 보게 */
export interface RedactFocusRequest {
  readonly page: PageId;
  readonly id: number | null;
  readonly seq: number;
}

let request: RedactFocusRequest | null = null;
const focusHub = hub();

export const redactFocus = {
  get: (): RedactFocusRequest | null => request,
  ask(page: PageId, id: number | null): void {
    request = { page, id, seq: (request?.seq ?? 0) + 1 };
    focusHub.notify();
  },
  /** 그 부탁을 받았다(같은 부탁일 때만 비운다) */
  done(r: RedactFocusRequest): void {
    if (request !== r) return;
    request = null;
    focusHub.notify();
  },
  subscribe: focusHub.subscribe,
};

/**
 * [까닭 보기](M18): 가리기 도구를 켜고 「이 쪽의 가리기」의 막힌 영역 줄로 포커스를 부탁한다. 편집이 막혔으면(도구를 켤 수 없다) false — 부르는 쪽이
 * 그 자리에 까닭을 펼친다. 덩어리를 아직 받지 않았으면 받은 뒤에.
 * 수정 1차(검토 Minor 2): 고른 개체가 있으면 패널이 개체 속성을 그려 목록이 없으므로 고름을 먼저 푼다(부탁이 남아 나중에 포커스를 빼앗지 않게).
 * 덩어리를 받지 못하면 그렇다고 알리고(report) fallback(그 자리에 까닭 펼치기)을 부른다. 받는 사이 편집이 막혔으면 부탁하지 않고 fallback.
 * load 는 시험이 바꿔 끼운다
 */
export function showRedactReasons(host: Pick<ObjectHost, "objects" | "report">, page: PageId, fault: RedactFault, fallback: () => void,
  load: () => Promise<unknown> = loadRedactUi): boolean {
  if (host.objects.blockReason() !== null) return false;
  const id = fault.pages.find((p) => p.page === page)?.areas[0]?.id ?? null;
  load().then(
    () => {
      if (host.objects.blockReason() !== null) return fallback();
      host.objects.select(null, []);
      host.objects.setTool("redact");
      redactFocus.ask(page, id);
    },
    () => {
      host.report(REDACT_TOOL_TEXT.loadFailed);
      fallback();
    },
  );
  return true;
}
