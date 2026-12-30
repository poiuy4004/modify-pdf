// 넣기 도구 줄의 [서명] → 서명 창(3단계 과제 17). 문서가 열려 있고 개체 층에 서명 묶음·텍스트(글꼴·재기)가 있을 때만 단추가 창을 연다.
// 창이 열린 동안 Editor 는 뒤 화면을 inert 로 막는다(open). 문서가 닫히거나 바뀌면 창을 닫는다(하던 일은 창이 멈춘다).
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { ObjectHost } from "./object-host.ts";
import { SignatureDialog } from "./SignatureDialog.tsx";
import type { SignatureKit } from "./useSignatureDialog.ts";

export interface SignatureOpen {
  readonly open: boolean;
  readonly onSignature: (() => void) | undefined;
  readonly dialog: ReactNode;
}

export function useSignatureOpen(host: ObjectHost | null, sourceId: string | null): SignatureOpen {
  const [openFor, setOpenFor] = useState<string | null>(null);
  const kit = useMemo((): SignatureKit | null => {
    if (host?.signatures === undefined || host.text === undefined) return null;
    return { recent: host.signatures.recent, converter: host.signatures.converter, fonts: host.text.fonts, flow: host.text.flow };
  }, [host]);
  const close = useCallback(() => setOpenFor(null), []);
  // 문서가 닫히거나 다른 문서가 열리면 닫는다
  useEffect(() => {
    if (openFor !== null && openFor !== sourceId) setOpenFor(null);
  }, [openFor, sourceId]);
  const open = openFor !== null && openFor === sourceId && kit !== null && host !== null;
  return {
    open,
    onSignature: kit === null || sourceId === null ? undefined : () => setOpenFor(sourceId),
    dialog: open ? <SignatureDialog host={host} kit={kit} onClose={close} /> : null,
  };
}
