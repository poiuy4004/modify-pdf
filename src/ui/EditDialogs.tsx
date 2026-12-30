import type { ExportJob } from "../app/app-store.ts";
import { blockedDropText } from "../app/status-text.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";

interface DiscardProps {
  /** 새로 열려는 파일 이름 */
  name: string;
  /** 질문 중에 놓은 파일을 받지 않았다 */
  dropBlocked: boolean;
  onContinue: () => void;
  onCancel: () => void;
  returnFocusId: string;
}

// 변경이 있는 문서를 두고 새 파일을 열 때(과제 14). [계속]이면 변경을 버리고 새 파일을 읽는다.
export function DiscardConfirm({ name, dropBlocked, onContinue, onCancel, returnFocusId }: DiscardProps) {
  return (
    <ConfirmDialog id="discard" title="새 파일 열기" confirmLabel="계속" onConfirm={onContinue} onCancel={onCancel} returnFocusId={returnFocusId}>
      <p className="panel__muted">{name}</p>
      <p>지금 문서의 변경 내용이 사라집니다. 계속할까요?</p>
      {dropBlocked && <p className="panel__muted">{blockedDropText("confirm-discard")}</p>}
    </ConfirmDialog>
  );
}

interface NoticesProps {
  /** 내려받기인지 추출인지(창 제목·확인 버튼 이름) */
  job: ExportJob;
  /** 안내 줄(noticeText — 엔진 결과의 수치·원본 이름이 든 문장. 만들 때 상태에 둔다) */
  lines: readonly string[];
  onDownload: () => void;
  onCancel: () => void;
  returnFocusId: string;
}

const NOTICES_DIALOG = {
  download: { id: "download-notices", title: "내려받기 전에 확인해 주세요", confirm: "내려받기" },
  extract: { id: "extract-notices", title: "추출하기 전에 확인해 주세요", confirm: "추출" },
} as const satisfies Record<ExportJob, { id: string; title: string; confirm: string }>;

// 결과 파일에 대한 안내(엔진 BuildNotice — 만든 뒤 저장 전에 확인, 스펙 5.4). 내려받기·추출이 같은 창을 쓴다. [취소]하면 결과를 버린다.
export function DownloadNoticesConfirm({ job, lines, onDownload, onCancel, returnFocusId }: NoticesProps) {
  const d = NOTICES_DIALOG[job];
  return (
    <ConfirmDialog id={d.id} title={d.title} confirmLabel={d.confirm} onConfirm={onDownload} onCancel={onCancel} returnFocusId={returnFocusId}>
      <ul className="dialog__list">
        {lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
    </ConfirmDialog>
  );
}
