// 서명 창의 「그림 올리기」 탭(3단계 과제 17): [그림 고르기](파일 창 accept="image/*") + 「흰 바탕 지우기」(기본 켬) + 480×180 미리보기 자리.
// 자리의 네 상태(로딩 규칙 8절):
//  - 고르기 전: 안내 문구.
//  - 바꾸는 중: 스켈레톤(480×180 고정, 즉시, aria-hidden) — 자리가 비어 있고 결과가 그 자리를 채우는 그림이라 스켈레톤(2절 2번).
//    자리는 aria-busy, 상태 알림 "그림을 읽는 중입니다". 총량을 받지 못해 진행률 바는 쓰지 않는다.
//  - 실패: 과제 14 의 그림 오류 문구(+ 흰 바탕만 있으면 empty 문구) + [다시 시도] — 같은 자리.
//  - 준비: 지운 결과를 체크무늬 위에 보인다(투명한 곳이 보이게).
// 바꾸는 동안 [읽기 취소]·⌘Z 로 멈춘다(덧붙임 A13). 「흰 바탕 지우기」를 바꾸면 같은 그림을 다시 바꾼다.
// 이 자리에 그림 파일을 끌어 놓아도 고른 것과 같다(창 전체 놓기 — 문서 열기 — 로 새지 않게 사건을 맡는다: file-drop-claim.ts).
import { useRef, type DragEvent } from "react";
import { filesFromTransfer } from "../app/drop-files.ts";
import { BitmapPreview } from "./BitmapPreview.tsx";
import { PageSkeleton } from "./Skeleton.tsx";
import { claimFileDrop, hasDraggedFiles } from "./file-drop-claim.ts";
import { SIGNATURE_IMAGE_WAIT_TEXT, SIGNATURE_REMOVE_WHITE_LABEL } from "./signature-logic.ts";
import { IMAGE_ACCEPT } from "./useImageTool.ts";
import type { SignatureUpload as Upload } from "./useSignatureUpload.ts";
import { SIGNATURE_PAD } from "./SignaturePad.tsx";

export const SIGNATURE_UPLOAD_HINT = "서명을 찍은 사진이나 그림 파일을 고르거나 여기에 끌어 놓으세요";
/** 바탕을 믿을 만하게 추정하지 못해 거의 흰 곳만 지웠을 때(과제 17 수정 3회차 — 재검토 Minor 3) */
export const SIGNATURE_BACKDROP_UNCERTAIN_TEXT = "바탕을 다 지우지 못했습니다 — 흰 종이에 찍은 사진을 권합니다";

export function SignatureUpload({ upload }: { upload: Upload }) {
  const input = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLButtonElement>(null);
  // [읽기 취소]는 누르면 사라지므로 포커스를 [그림 고르기]로 옮긴다(몸으로 떨어지지 않게 — 브라우저 확인)
  const cancel = () => {
    upload.cancel();
    pick.current?.focus();
  };
  const onDrop = (e: DragEvent) => {
    if (!hasDraggedFiles(e.nativeEvent)) return;
    claimFileDrop(e.nativeEvent);
    e.preventDefault();
    e.stopPropagation(); // 덮개의 「놓아도 받지 않음」으로 가지 않게
    const first = filesFromTransfer(e.dataTransfer).files[0];
    if (first !== undefined) upload.choose(first); // 그림이 아니면 변환기가 과제 14 의 형식 문구로 거절한다
  };
  const onDragOver = (e: DragEvent) => {
    if (!hasDraggedFiles(e.nativeEvent)) return;
    claimFileDrop(e.nativeEvent);
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
  };
  return (
    <div className="signature-upload">
      <div className="signature-upload__row">
        <button ref={pick} type="button" className="btn" onClick={() => input.current?.click()}>그림 고르기</button>
        <input ref={input} type="file" accept={IMAGE_ACCEPT} hidden onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (f !== undefined) upload.choose(f);
        }} />
        <label className="signature-upload__check">
          <input type="checkbox" checked={upload.removeWhite} onChange={(e) => upload.setRemoveWhite(e.currentTarget.checked)} />
          {SIGNATURE_REMOVE_WHITE_LABEL}
        </label>
        {upload.view.kind === "converting" && <button type="button" className="btn" onClick={cancel}>읽기 취소</button>}
      </div>
      <div className="signature-upload__area" aria-busy={upload.view.kind === "converting" || undefined}
        onDragOver={onDragOver} onDrop={onDrop}>
        <UploadArea upload={upload} />
      </div>
    </div>
  );
}

function UploadArea({ upload }: { upload: Upload }) {
  const v = upload.view;
  if (v.kind === "converting") {
    return (
      <>
        <PageSkeleton className="signature-upload__skeleton" />
        <p className="visually-hidden" role="status">{SIGNATURE_IMAGE_WAIT_TEXT}</p>
      </>
    );
  }
  if (v.kind === "error") {
    return (
      <div className="signature-preview signature-preview--note">
        <p role="alert">{v.name}: {v.message}</p>
        <button type="button" className="btn" onClick={upload.retry}>다시 시도</button>
      </div>
    );
  }
  if (v.kind === "ready") {
    return (
      <>
        <BitmapPreview className="signature-upload__image" bitmap={v.image.bitmap} width={SIGNATURE_PAD.width} height={SIGNATURE_PAD.height} />
        {v.image.backdropUncertain === true && upload.removeWhite && <p className="signature-dialog__hint" role="status">{SIGNATURE_BACKDROP_UNCERTAIN_TEXT}</p>}
      </>
    );
  }
  return <div className="signature-preview signature-preview--note"><p className="signature-dialog__hint">{SIGNATURE_UPLOAD_HINT}</p></div>;
}
