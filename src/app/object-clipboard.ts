// 개체 클립보드(3단계 계획 설계 결정 25): 앱 메모리에만 둔다 — 사용자 문서의 내용을 시스템 클립보드에 쓰지 않는다. 화면(과제 12)은
// copy·cut 이벤트에서 clipboardData 에 형식 application/x-modifypdf-objects 로 token(세션 토큰)만 적고, paste 이벤트에서 그 토큰이
// 맞을 때만 개체 붙여넣기로 받는다. userUnit: 복사한 쪽의 사용자 단위(다른 크기 쪽에 붙일 때 pt 크기를 지킨다 — rescaleForPage).
// 담은 그림 자산은 이력에서 사라져도 놓지 않는다(asset-release.ts 의 extraKeep). 문서를 바꿔 열면 비운다(wire-app).
import type { AssetId, PageObject } from "../core/objects.ts";

export interface ClipboardItem {
  readonly obj: PageObject;
  readonly userUnit: number;
}

export interface ObjectClipboard {
  /** 담는다(앞 것을 버리고, 붙여넣기 횟수는 0) */
  set(items: readonly ClipboardItem[]): void;
  items(): readonly ClipboardItem[];
  /** 세션 토큰(crypto.randomUUID) */
  readonly token: string;
  /** 지금 담은 것을 붙여넣은 횟수 — n 번째 붙여넣기는 (+10pt, −10pt) × n 비켜난다(offsetForPaste) */
  pasteCount: number;
  /** 담은 이미지 개체의 자산 */
  assets(): ReadonlySet<AssetId>;
}

export function createObjectClipboard(): ObjectClipboard {
  let items: readonly ClipboardItem[] = [];
  let assets: ReadonlySet<AssetId> = new Set();
  const clipboard: ObjectClipboard = {
    token: crypto.randomUUID(),
    pasteCount: 0,
    set(next) {
      items = Object.freeze([...next]);
      assets = new Set(next.flatMap(({ obj }) => (obj.kind === "image" ? [obj.asset] : [])));
      clipboard.pasteCount = 0;
    },
    items: () => items,
    assets: () => assets,
  };
  return clipboard;
}
