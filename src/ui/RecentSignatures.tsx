// 서명 창 맨 위 「최근 서명」 묶음(3단계 과제 17): 이 세션에서 넣은 서명 셋까지, 단추마다 작은 미리보기.
// 누르면 곧바로 지금 쪽 가운데에 넣고 창을 닫는다(글자 서명은 엔진으로 재는 동안 그 단추 안에 스피너 — 200ms 뒤·300ms 유지,
// 단추 크기는 그대로, 모든 넣기 단추는 즉시 막힘). 단추 이름은 "최근 서명 {n}: 그린 서명 / {글} / 그림".
// 그림 서명의 그림은 자산 창고에 있다(세션 동안 놓지 않는다 — wire-app.ts). 혹시 없으면 미리보기 자리는 빈 칸이다.
import { useSyncExternalStore } from "react";
import type { AssetStore } from "../app/asset-store.ts";
import type { RecentSignatures as Recent, SignatureTemplate } from "../app/recent-signatures.ts";
import { BitmapPreview } from "./BitmapPreview.tsx";
import { Spinner } from "./Spinner.tsx";
import { SIGNATURE_RECENT_TITLE, recentLabel } from "./signature-logic.ts";
import { fontStack } from "./text-css.ts";
import { useDelayGate } from "./useDelayGate.ts";

/** 미리보기 칸(CSS px) */
const THUMB = { width: 120, height: 40 } as const;

interface Props {
  readonly recent: Recent;
  readonly assets: Pick<AssetStore, "get" | "subscribe">;
  /** 막힌 까닭(넣을 수 없으면 모든 단추가 aria-disabled + 이름표에 까닭) */
  readonly blocked: string | null;
  /** 재는 중인 자리(0부터). 재는 동안 모든 단추가 막힌다 */
  readonly busyAt: number | null;
  readonly onPlace: (t: SignatureTemplate, index: number) => void;
}

export function RecentSignatureList({ recent, assets, blocked, busyAt, onPlace }: Props) {
  const list = useSyncExternalStore(recent.subscribe, recent.list);
  const spin = useDelayGate(busyAt !== null);
  if (list.length === 0) return null;
  const off = blocked !== null || busyAt !== null;
  return (
    <div className="signature-recent" role="group" aria-label={SIGNATURE_RECENT_TITLE}>
      <p className="signature-recent__title" aria-hidden="true">{SIGNATURE_RECENT_TITLE}</p>
      <div className="signature-recent__list">
        {list.map((t, i) => {
          const name = recentLabel(t, i + 1);
          return (
            <button key={i} type="button" className="btn signature-recent__btn" aria-label={blocked === null ? name : `${name} — ${blocked}`}
              aria-disabled={off || undefined} aria-busy={busyAt === i || undefined} onClick={() => !off && onPlace(t, i)}>
              {spin && busyAt === i ? <span className="signature-recent__spin"><Spinner /></span> : <RecentThumb t={t} assets={assets} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function RecentThumb({ t, assets }: { t: SignatureTemplate; assets: Props["assets"] }) {
  const bitmap = useSyncExternalStore(assets.subscribe, () => (t.kind === "image" ? (assets.get(t.asset)?.bitmap ?? null) : null));
  if (t.kind === "image") return <BitmapPreview bitmap={bitmap} width={THUMB.width} height={THUMB.height} />;
  if (t.kind === "text") return <span className="signature-recent__text" style={{ fontFamily: fontStack("pen-400") }} aria-hidden="true">{t.text}</span>;
  return <InkThumb strokes={t.strokes} aspect={t.aspect} />;
}

/** 비율 좌표((0,0) = 왼쪽 아래)의 획을 칸에 맞춰 그린다 */
function InkThumb({ strokes, aspect }: { strokes: readonly (readonly number[])[]; aspect: number }) {
  const k = Math.min(THUMB.width / aspect, THUMB.height);
  const w = k * aspect, h = k;
  const ox = (THUMB.width - w) / 2, oy = (THUMB.height - h) / 2;
  const pts = (s: readonly number[]) => s.map((v, i) => (i % 2 === 0 ? ox + v * w : oy + (1 - v) * h).toFixed(1)).join(" ");
  return (
    <svg width={THUMB.width} height={THUMB.height} viewBox={`0 0 ${THUMB.width} ${THUMB.height}`} aria-hidden="true">
      {strokes.map((s, i) => (s.length === 2
        ? <circle key={i} cx={ox + s[0]! * w} cy={oy + (1 - s[1]!) * h} r={1} fill="currentColor" />
        : <polyline key={i} points={pts(s)} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />))}
    </svg>
  );
}
