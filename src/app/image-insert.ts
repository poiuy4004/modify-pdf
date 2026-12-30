// 그림 넣기 한 묶음(과제 14): 화면의 세 길(이미지 도구의 파일 창·문서 영역에 끌어 놓기·붙여넣기)이 부르는 곳. 한 번에 한 번만 넣는다 —
// 넣는 중에 또 넣으려 하면 까닭을 알린다(넣기 단추는 즉시 aria-disabled). 취소(Esc·[취소])는 워커의 풀기를 멈추고 "취소했습니다"를 읽는다.
// 문서가 바뀌면(닫힘·다른 문서 — wire-app 의 onDocumentChange) 조용히 멈춘다. 변환기(워커)는 처음 넣을 때 뜬다.
import type { AppStore } from "./app-store.ts";
import { createImageConverter, type ImageConverter } from "./image-client.ts";
import { IMAGE_HEAD_BYTES, intakeImages, type IntakeTarget } from "./image-intake.ts";
import { createImageProgress, type ImageProgress } from "./image-progress.ts";
import { IMAGE_BUSY_TEXT, IMAGE_CANCELLED_TEXT } from "./image-text.ts";
import type { ObjectEdit } from "./object-edit.ts";
import { docPageGeometry } from "./object-edit.ts";

export interface ImageInsert {
  readonly progress: ImageProgress;
  /** 그림 파일들을 넣는다(끝나면 풀리는 약속). 넣는 중이면 까닭만 알린다 */
  run(files: readonly File[], target: IntakeTarget): Promise<void>;
  /** 넣는 중이면 멈춘다. quiet 가 아니면 "취소했습니다"를 읽는다. 멈췄으면 참 */
  cancel(quiet?: boolean): boolean;
}

export interface ImageInsertDeps {
  readonly store: AppStore;
  readonly objects: Pick<ObjectEdit, "blockReason" | "addImages">;
  readonly converter?: () => ImageConverter;
  readonly readHead?: (file: File) => Promise<Uint8Array>;
}

const browserReadHead = async (file: File): Promise<Uint8Array> => new Uint8Array(await file.slice(0, IMAGE_HEAD_BYTES).arrayBuffer());

export function createImageInsert(deps: ImageInsertDeps): ImageInsert {
  const { store, objects } = deps;
  const progress = createImageProgress();
  let converter: ImageConverter | null = null;
  let running: AbortController | null = null;
  const report = (text: string) => store.dispatch({ type: "object-error", text });
  const status = (text: string) => store.dispatch({ type: "object-status", text });
  return {
    progress,
    async run(files, target) {
      if (running !== null) return report(IMAGE_BUSY_TEXT);
      const ac = new AbortController();
      running = ac;
      const sourceId = store.getState().doc?.sourceId ?? null;
      converter ??= (deps.converter ?? createImageConverter)();
      try {
        await intakeImages(files, target, {
          converter, objects, report, status, progress, signal: ac.signal,
          geometryOf: (page) => docPageGeometry(store.getState(), page),
          readHead: deps.readHead ?? browserReadHead,
          isCurrent: () => (store.getState().doc?.sourceId ?? null) === sourceId,
        });
      } finally {
        if (running === ac) running = null;
      }
    },
    cancel(quiet = false) {
      // 멈춘 넣기가 정리를 마칠 때까지(진행 상태 걷기) running 을 둔다 — 그 사이 새 넣기가 진행 상태를 덮지 않게
      if (running === null || running.signal.aborted) return false;
      running.abort();
      if (!quiet) status(IMAGE_CANCELLED_TEXT);
      return true;
    },
  };
}
