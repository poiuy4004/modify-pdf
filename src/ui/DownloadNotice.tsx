import { useEffect } from "react";
import type { DownloadState, ExportJob } from "../app/app-store.ts";
import { DOWNLOAD_PROGRESS_TEXT, EXTRACT_PROGRESS_TEXT } from "../app/download-text.ts";
import { engineWorking } from "../app/export-busy.ts";
import { DOWNLOAD_BUTTON_ID, EXTRACT_BUTTON_ID } from "./edit-actions.ts";
import { useLongWait } from "./useLongWait.ts";
import "./button.css";
import "./DiagnosisBanner.css";
import "./DownloadNotice.css";

/** 이만큼 넘게 걸리면 진행 문구와 [취소]를 보인다(스피너만으로는 멈춘 것과 구별되지 않는다) */
export const DOWNLOAD_SLOW_MS = 2000;

/** 일마다 진행 문구와 안내 뒤 포커스를 돌려받을 버튼 */
const JOB_UI = {
  download: { progress: DOWNLOAD_PROGRESS_TEXT, buttonId: DOWNLOAD_BUTTON_ID },
  extract: { progress: EXTRACT_PROGRESS_TEXT, buttonId: EXTRACT_BUTTON_ID },
} as const satisfies Record<ExportJob, { progress: string; buttonId: string }>;

interface Props {
  /** 내려받기 또는 추출(과제 13 — 같은 표시를 쓴다) */
  job: ExportJob;
  download: DownloadState;
  onRetry: () => void;
  onCancel: () => void;
  onDismiss: () => void;
  /** 앱 수준 상태 알림(진행 문구는 여기로 읽힌다) */
  onAnnounce: (text: string) => void;
}

// 도구 모음 아래의 결과 파일 안내(내려받기·추출): 실패하면 "내려받기에 실패했습니다. (이유)" + [다시 시도]·닫기,
// 오래 걸리면 진행 문구 + [취소](엔진 일을 멈추고 결과를 버린다). 결과 안내 확인 창이 떠 있는 동안에는 진행 문구를 숨긴다.
export function DownloadNotice({ job, download, onRetry, onCancel, onDismiss, onAnnounce }: Props) {
  const { progress, buttonId } = JOB_UI[job];
  const backToButton = () => requestAnimationFrame(() => document.getElementById(buttonId)?.focus());
  const slow = useLongWait(engineWorking(download), DOWNLOAD_SLOW_MS);
  useEffect(() => {
    if (slow) onAnnounce(progress);
  }, [slow, onAnnounce, progress]);
  if (download.error !== null) {
    return (
      <div className="notices">
        <div className="notice notice--warn download-notice" role="alert">
          <p className="notice__text">{download.error}</p>
          <button type="button" className="btn" onClick={() => (onRetry(), backToButton())}>
            다시 시도
          </button>
          <button type="button" className="notice__close" aria-label="이 안내 닫기" onClick={() => (onDismiss(), backToButton())}>
            <svg viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>
    );
  }
  if (!slow) return null;
  return (
    <div className="notices">
      <div className="notice notice--info download-notice">
        <p className="notice__text">{progress}</p>
        <button type="button" className="btn" onClick={() => (onCancel(), backToButton())}>
          취소
        </button>
      </div>
    </div>
  );
}
