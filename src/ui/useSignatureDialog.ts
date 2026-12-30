// 서명 창(3단계 과제 17)의 상태 한 묶음: 고른 탭, 그린 획(칸 좌표), 쓴 이름, 올린 그림, 글꼴, 넣기와 그 막힌 까닭.
// 그리고 창이 열린 동안 뒤 화면으로 새지 않게 막는 것(useSignatureGuards):
//  - 붙여넣기: 파일을 붙여넣으면 뒤 문서에 그림을 넣지 않고(usePasteFiles 가 창을 보지 않는다), 「그림 올리기」 탭이면 그 그림을 고른 것으로 한다.
//    창 밖(덮개·body)에서의 붙여넣기는 앱 개체 붙여넣기로도 가지 않는다. 창 안 입력 칸의 글 붙여넣기는 그대로.
//  - 그림을 바꾸는 동안 ⌘/Ctrl+Z·⇧Z·Y 는 바꾸기 취소(덧붙임 A13 — 그림 넣기와 같은 규칙. 이름 칸의 글 되돌리기는 그대로).
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FontStore } from "../app/font-store.ts";
import type { ImageConverter } from "../app/image-client.ts";
import type { RecentSignatures } from "../app/recent-signatures.ts";
import type { TextFlow } from "../app/text-flow.ts";
import { allImageFiles } from "../app/drop-files.ts";
import { inkSignature, strokePointCount } from "../core/signature-ink.ts";
import type { ObjectHost } from "./object-host.ts";
import { currentPageId } from "./object-scope.ts";
import { SIGNATURE_NO_PAGE_TEXT, insertBlockReason, type SignatureTab } from "./signature-logic.ts";
import { SIGNATURE_PAD } from "./SignaturePad.tsx";
import { useSignatureFonts } from "./useSignatureFonts.ts";
import { useSignatureNotes } from "./useSignatureNotes.ts";
import { useSignaturePlace } from "./useSignaturePlace.ts";
import { useSignatureUpload, type SignatureUpload } from "./useSignatureUpload.ts";

/** 서명 창이 앱에서 받는 것 */
export interface SignatureKit {
  readonly recent: RecentSignatures;
  readonly converter: () => ImageConverter;
  readonly fonts: FontStore;
  readonly flow: TextFlow;
}

export type DialogHost = Pick<ObjectHost, "store" | "objects" | "assets">;

export function useSignatureDialog(host: DialogHost, kit: SignatureKit, onClose: () => void) {
  const [tab, setTab] = useState<SignatureTab>("draw");
  const [strokes, setStrokes] = useState<readonly number[][]>([]);
  const [name, setName] = useState("");
  const upload = useSignatureUpload(kit.converter);
  const fonts = useSignatureFonts(kit.fonts);
  const notes = useSignatureNotes(host.store, kit.flow, name, fonts.pen === "ready" && fonts.fallback === "ready");
  const place = useSignaturePlace(host, kit.recent, kit.flow, onClose);
  const blocked = useSyncExternalStore(host.store.subscribe, () => host.objects.blockReason());
  const hasPage = useSyncExternalStore(host.store.subscribe, () => currentPageId(host.store.getState()) !== null);
  const reason = place.busy !== null ? null : insertBlockReason({
    tab, blocked, hasPage, inkPoints: strokePointCount(strokes), text: name, fonts, upload: upload.view.kind,
  });
  const insert = () => {
    if (reason !== null || place.busy !== null) return;
    if (tab === "text") return place.place({ kind: "text", text: name.trim() }, "main");
    if (tab === "image") {
      const image = upload.take();
      // 넣기가 거절되면 넘긴 bitmap 은 닫혔다 — 같은 파일을 다시 바꿔 창에 그림을 되살린다(까닭은 창 알림이 보인다)
      if (image !== null && place.placeUpload(image) === null) upload.retry();
      return;
    }
    const ink = inkSignature(strokes, SIGNATURE_PAD);
    if (ink !== null) place.place({ kind: "ink", ...ink }, "main");
  };
  useSignatureGuards(tab, upload);
  return { tab, setTab, strokes, setStrokes, name, setName, upload, fonts, notes, place, blocked: blocked ?? (hasPage ? null : SIGNATURE_NO_PAGE_TEXT), reason, insert };
}

const isHistoryKey = (e: KeyboardEvent): boolean => (e.metaKey || e.ctrlKey) && !e.altKey && (e.key.toLowerCase() === "z" || e.key.toLowerCase() === "y");
const isTextField = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.isContentEditable || t.matches("input[type=text], textarea"));

function useSignatureGuards(tab: SignatureTab, upload: SignatureUpload): void {
  const latest = useRef({ tab, upload });
  useEffect(() => {
    latest.current = { tab, upload };
  });
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length === 0 && isTextField(e.target)) return;
      e.stopPropagation();
      if (files.length === 0) return;
      e.preventDefault();
      if (latest.current.tab === "image" && allImageFiles(files.slice(0, 1))) latest.current.upload.choose(files[0]!);
    };
    const onKey = (e: KeyboardEvent) => {
      if (latest.current.upload.view.kind !== "converting" || e.isComposing || !isHistoryKey(e) || isTextField(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      latest.current.upload.cancel();
    };
    document.addEventListener("paste", onPaste, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("paste", onPaste, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, []);
}
