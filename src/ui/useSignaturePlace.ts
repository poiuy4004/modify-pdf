// 서명 창의 넣기(3단계 과제 17): [넣기]·최근 서명 단추가 부른다. 넣을 쪽은 누른 때의 지금 쪽(지금 보이는 쪽).
//  - 그린 서명·그림: 곧바로 넣는다(signature-insert.ts — 쪽 가운데, 고름, 도구는 선택으로, 최근 서명 맨 앞).
//  - 글자 서명: 엔진 layoutText(text-flow measure — pen-400·대체 글꼴을 받은 뒤)로 잰 다음 넣는다. 재는 동안 busy(누른 단추 안 스피너 —
//    단추는 즉시 막힘, 스피너는 200ms 뒤·300ms 유지). 창을 닫았으면 잰 결과를 버린다.
//  - 넣었으면 창을 닫는다(onDone). 넣지 못했으면 창을 둔 채 그 까닭을 창 안에 보인다(뒤 화면의 알림은 모달에 가린다).
import { useCallback, useEffect, useRef, useState } from "react";
import type { ConvertedImage } from "../app/image-client.ts";
import type { RecentSignatures, SignatureTemplate } from "../app/recent-signatures.ts";
import { placeSignature, placeUploadedSignature, type SignatureInsertDeps } from "../app/signature-insert.ts";
import { signatureTextDraft } from "../app/signature-place.ts";
import type { TextFlow } from "../app/text-flow.ts";
import type { PageId } from "../core/doc-state.ts";
import type { ObjectId } from "../core/objects.ts";
import { docPageGeometry } from "../app/object-edit.ts";
import { insertFailedText } from "../app/object-text.ts";
import type { ObjectHost } from "./object-host.ts";
import { currentPageId } from "./object-scope.ts";

export const SIGNATURE_MEASURE_FAILED_TEXT = "서명 크기를 재지 못했습니다. 다시 시도해 주세요";
export const SIGNATURE_FONT_MISSING_TEXT = "글꼴을 받지 못해 글자 서명을 넣지 못했습니다";

/** busy: 재는 중인 단추(main = [넣기], 숫자 = 최근 서명 자리) */
export type PlaceBusy = "main" | number | null;

export interface SignaturePlace {
  readonly busy: PlaceBusy;
  readonly error: string | null;
  place(t: SignatureTemplate, from: Exclude<PlaceBusy, null>): void;
  /** 넣은 개체 번호(넣지 못하면 null — 창이 올린 그림을 되살린다) */
  placeUpload(image: ConvertedImage): ObjectId | null;
  clearError(): void;
}

type Host = Pick<ObjectHost, "store" | "objects">;

export function useSignaturePlace(host: Host, recent: RecentSignatures, flow: TextFlow | null, onDone: () => void): SignaturePlace {
  const [busy, setBusy] = useState<PlaceBusy>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  const deps = useCallback((): SignatureInsertDeps => ({
    store: host.store, objects: host.objects, recent,
    geometryOf: (page) => docPageGeometry(host.store.getState(), page),
    report: setError,
  }), [host, recent]);
  const finish = useCallback((id: ObjectId | null) => void (id !== null && onDone()), [onDone]);
  const page = useCallback((): PageId | null => currentPageId(host.store.getState()), [host]);
  const place = useCallback((t: SignatureTemplate, from: Exclude<PlaceBusy, null>) => {
    const p = page();
    if (p === null || busy !== null) return;
    setError(null);
    if (t.kind !== "text") return finish(placeSignature(deps(), p, t, null));
    void measureThenPlace({ deps, flow, page: p, t, from, alive, setBusy, setError, finish });
  }, [busy, deps, finish, flow, page]);
  const placeUpload = useCallback((image: ConvertedImage): ObjectId | null => {
    const p = page();
    setError(null);
    const id = p === null ? null : placeUploadedSignature(deps(), p, image);
    finish(id);
    return id;
  }, [deps, finish, page]);
  return { busy, error, place, placeUpload, clearError: () => setError(null) };
}

interface MeasureRun {
  readonly deps: () => SignatureInsertDeps;
  readonly flow: TextFlow | null;
  readonly page: PageId;
  readonly t: Extract<SignatureTemplate, { kind: "text" }>;
  readonly from: Exclude<PlaceBusy, null>;
  readonly alive: { readonly current: boolean };
  readonly setBusy: (b: PlaceBusy) => void;
  readonly setError: (e: string | null) => void;
  readonly finish: (id: ObjectId | null) => void;
}

/** 글자 서명: 재고 넣는다. 창이 닫혔으면 결과를 버린다 */
async function measureThenPlace(r: MeasureRun): Promise<void> {
  const g = docPageGeometry(r.deps().store.getState(), r.page);
  // 쪽이 없으면 재지 않고 까닭을 보인다. 텍스트 흐름이 없는 화면은 글꼴이 없는 것과 같다
  if (g === undefined) return r.setError(r.deps().objects.blockReason() ?? insertFailedText("글자 서명"));
  if (r.flow === null) return r.setError(SIGNATURE_FONT_MISSING_TEXT);
  r.setBusy(r.from);
  try {
    const m = await r.flow.measure(signatureTextDraft(r.page, r.t.text, g.userUnit));
    if (!r.alive.current) return;
    if (m === null) return r.setError(SIGNATURE_FONT_MISSING_TEXT);
    r.finish(placeSignature(r.deps(), r.page, r.t, m));
  } catch {
    if (r.alive.current) r.setError(SIGNATURE_MEASURE_FAILED_TEXT);
  } finally {
    if (r.alive.current) r.setBusy(null);
  }
}
