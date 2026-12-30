// 그림을 넣는 데 10초가 넘을 때(과제 14 — 전역 로딩 규칙: 오래 걸리면 진행 문구와 취소 수단) 문서 위 안내 줄에 보이는 안내와 [취소].
// 그 전에는 자리 표시(스켈레톤)·단추 스피너만 보이고 이 안내는 없다. 진행은 "n/N 번째"로 알린다(진행률 바는 쓰지 않는다 — 풀기·인코딩의
// 진행량을 실제 수치로 받을 수 없다). [취소]를 누르면 넣기를 멈추고 포커스를 편집기 제목으로 옮긴다(버튼이 사라진다).
import { IMAGE_LONG_WAIT_TEXT } from "../app/image-text.ts";
import type { ImageProgressState } from "../app/image-progress.ts";
import { useLongWait } from "./useLongWait.ts";
import "./DiagnosisBanner.css";

/** 오래 걸린다고 보는 때(ms) */
export const IMAGE_LONG_WAIT_MS = 10_000;

interface Props {
  readonly progress: ImageProgressState;
  readonly onCancel: () => void;
  readonly focusAfter: () => HTMLElement | null;
}

export function ImageWaitNote({ progress, onCancel, focusAfter }: Props) {
  const long = useLongWait(progress.busy, IMAGE_LONG_WAIT_MS);
  if (!long) return null;
  const step = progress.total > 1 ? ` (${progress.index + 1}/${progress.total})` : "";
  return (
    <div className="notices">
      <div className="notice notice--info" role="status">
        <p className="notice__text">{`${IMAGE_LONG_WAIT_TEXT}${step}`}</p>
        <button type="button" className="btn" onClick={() => {
          onCancel();
          requestAnimationFrame(() => focusAfter()?.focus());
        }}>
          취소
        </button>
      </div>
    </div>
  );
}
