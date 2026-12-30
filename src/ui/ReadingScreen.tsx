import { formatBytes } from "../core/format-bytes.ts";
import { blockedDropText } from "../app/status-text.ts";
import { ProgressBar } from "./ProgressBar.tsx";
import { useFocusOnMount } from "./useFocusOnMount.ts";
import "./button.css";
import "./screen.css";

interface Props {
  name: string;
  loaded: number;
  total: number;
  notice: string | null;
  dropBlocked: boolean;
  onCancel: () => void;
}

// 사용자가 시작한 읽기 작업이고 총 바이트를 알므로 진행률 바(스펙 4.4).
export function ReadingScreen({ name, loaded, total, notice, dropBlocked, onCancel }: Props) {
  const headingRef = useFocusOnMount<HTMLHeadingElement>();
  return (
    <main className="screen" aria-busy="true">
      <section className="panel" aria-labelledby="reading-title">
        <h1 id="reading-title" className="panel__title" ref={headingRef} tabIndex={-1}>
          파일을 읽는 중
        </h1>
        <p className="panel__muted">{name}</p>
        <ProgressBar label="파일 읽기" value={loaded} max={total} detail={`${formatBytes(loaded)} / ${formatBytes(total)}`} />
        {/* 보조기기에는 App 의 상태 알림 영역이 같은 뜻을 전한다 */}
        <p className="panel__muted">
          불러오는 중입니다.{notice ? ` ${notice}.` : ""}{dropBlocked ? ` ${blockedDropText("reading")}` : ""}
        </p>
        <div className="panel__actions">
          <button type="button" className="btn" onClick={onCancel}>
            취소
          </button>
        </div>
      </section>
    </main>
  );
}
