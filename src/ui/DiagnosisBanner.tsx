import { useState } from "react";
import type { Notice } from "../app/diagnosis-messages.ts";
import "./DiagnosisBanner.css";

function neighbourClose(button: HTMLElement): HTMLElement | null {
  const item = button.closest("li");
  const sibling = item?.nextElementSibling ?? item?.previousElementSibling;
  return sibling?.querySelector<HTMLElement>(".notice__close") ?? null;
}

interface Props {
  notices: readonly Notice[];
  /** 마지막 닫기 버튼이 사라졌을 때 포커스를 받을 요소의 id */
  fallbackFocusId: string;
}

// 여는 즉시 띄우는 문서 안내(스펙 4.3). 여러 개면 정해진 순서대로 한 줄씩 쌓는다.
// 하나씩 닫을 수 있다. 단 "보기 전용"은 편집 도구가 왜 꺼졌는지 알려 주므로 닫지 않는다.
// 새 문서가 열리면 부모가 key 를 바꿔 닫은 목록을 비운다.
export function DiagnosisBanner({ notices, fallbackFocusId }: Props) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const visible = notices.filter((n) => !closed.has(n.id));
  if (visible.length === 0) return null;
  return (
    <section className="notices" aria-label="문서 안내">
      <ul className="notices__list">
        {visible.map((n) => (
          <li key={n.id} className={`notice notice--${n.level}`}>
            <svg className="notice__icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <circle cx="10" cy="10" r="7.5" />
              <path d="M10 9v5M10 6.2v.1" strokeLinecap="round" />
            </svg>
            <p className="notice__text">{n.text}</p>
            {n.id !== "view-only" && (
              <button
                type="button"
                className="notice__close"
                aria-label="이 안내 닫기"
                onClick={(event) => {
                  const next = neighbourClose(event.currentTarget);
                  setClosed((prev) => new Set(prev).add(n.id));
                  // 누른 버튼이 사라지므로 이웃 안내의 닫기 버튼(없으면 대체 대상)으로 포커스를 옮긴다
                  requestAnimationFrame(() => (next ?? document.getElementById(fallbackFocusId))?.focus());
                }}
              >
                <svg viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
                </svg>
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
