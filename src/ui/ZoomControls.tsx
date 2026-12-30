import type { FitMode } from "../app/app-store.ts";
import { shortcutHint, type Platform } from "../app/shortcuts.ts";
import { ZOOM_MAX, ZOOM_MIN, formatZoom, zoomIn, zoomOut } from "../core/zoom.ts";
import { toolbarButtonProps } from "./toolbar-button.ts";
import { FitPageIcon, FitWidthIcon } from "./zoom-icons.tsx";
import type { ZoomActions } from "./zoom-actions.ts";

interface Props {
  zoom: number;
  fit: FitMode;
  /** 문서가 없으면(여는 중) null: 버튼을 비활성으로 보인다 */
  actions: ZoomActions | null;
  platform: Platform;
}

// 도구 모음의 확대·축소 묶음: [−] [125%] [+] [폭 맞춤] [쪽 맞춤].
// 배율 표시는 누르면 100% 로 돌아가는 버튼이다. 최소·최대에서 [−]·[+] 는 aria-disabled(toolbar-button.ts) — 포커스가
// 그 자리에 남고 눌러도 아무 일도 없다.
export function ZoomControls({ zoom, fit, actions, platform }: Props) {
  const off = actions === null;
  const btn = (disabled: boolean, onPress: () => void) => toolbarButtonProps({ disabled: off || disabled, onPress });
  const pct = formatZoom(zoom);
  return (
    <div className="toolbar__group" role="group" aria-label="확대·축소">
      <button type="button" className="toolbar__btn" aria-label="축소" title={`축소 (${shortcutHint("zoom-out", platform)})`} {...btn(zoom <= ZOOM_MIN, () => actions?.change(zoomOut(zoom)))}>
        <span aria-hidden="true">−</span>
      </button>
      <button type="button" className="toolbar__btn toolbar__zoom" aria-label={`배율 ${pct}, 100%로 되돌리기`} title={`100%로 되돌리기 (${shortcutHint("zoom-reset", platform)})`} {...btn(false, () => actions?.change(1))}>
        {pct}
      </button>
      <button type="button" className="toolbar__btn" aria-label="확대" title={`확대 (${shortcutHint("zoom-in", platform)})`} {...btn(zoom >= ZOOM_MAX, () => actions?.change(zoomIn(zoom)))}>
        <span aria-hidden="true">+</span>
      </button>
      <button type="button" className="toolbar__btn" aria-label="폭 맞춤" title="폭 맞춤" aria-pressed={fit === "width"} {...btn(false, () => actions?.chooseFit("width"))}>
        <FitWidthIcon />
      </button>
      <button type="button" className="toolbar__btn" aria-label="쪽 맞춤" title="쪽 맞춤" aria-pressed={fit === "page"} {...btn(false, () => actions?.chooseFit("page"))}>
        <FitPageIcon />
      </button>
    </div>
  );
}
