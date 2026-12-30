interface Props {
  /** 파일마다의 결과 안내를 모은 줄(split-text.ts) */
  lines: readonly string[];
  onSave: () => void;
  onCancel: () => void;
}

// 나누기 결과 안내(스펙 5.4 — 저장 전에 한 번 확인): 내려받기·추출의 안내 창과 같은 꼴을 나누기 대화상자 안의 한 단계로 보인다.
// [내려받기] → ZIP 저장, [취소] → 만든 것을 버리고 방식 고르기로.
export function SplitNotices({ lines, onSave, onCancel }: Props) {
  return (
    <>
      <p className="split-dialog__step">내려받기 전에 확인해 주세요</p>
      <ul className="dialog__list">
        {lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
      <div className="panel__actions">
        <button type="button" className="btn btn--primary" onClick={onSave}>
          내려받기
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          취소
        </button>
      </div>
    </>
  );
}
