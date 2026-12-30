import { useEffect, useState } from "react";
import { copyGapMessage } from "../core/text-layer-plan.ts";
import { subscribeCopyGaps } from "../viewer/text-copy.ts";
import { DismissibleNotice } from "./DismissibleNotice.tsx";
import "./CopyGapNotice.css";

interface Props {
  /** 공용 상태 알림(LiveStatus)에 문구를 넣는다 — 스크린리더용. 눈으로 보는 안내는 이 부품이 띄운다 */
  onAnnounce: (text: string) => void;
}

// 복사한 선택 가운데 글자층이 없어 빠진 쪽이 있으면 알린다(viewer/text-copy). 보이는 안내는 문서 영역 아래 가운데에
// 떠서 배치를 밀지 않는다(쪽 맞춤 배율이 바뀌지 않게). 닫거나, 빠진 쪽 없이 다시 복사하면 사라진다.
export function CopyGapNotice({ onAnnounce }: Props) {
  const [text, setText] = useState<string | null>(null);
  useEffect(
    () =>
      subscribeCopyGaps((missing) => {
        const message = copyGapMessage(missing);
        setText(message);
        if (message !== null) onAnnounce(message);
      }),
    [onAnnounce],
  );
  if (text === null) return null;
  return (
    <DismissibleNotice
      text={text}
      tone="warn"
      className="copy-gap"
      onDismiss={() => setText(null)}
      focusAfter={() => document.querySelector<HTMLElement>("[data-doc-pane]")}
    />
  );
}
