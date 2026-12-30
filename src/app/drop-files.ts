// 놓은 항목에서 파일과 폴더를 가른다. drop 이벤트 안에서 동기로 불러야 한다(이벤트가 끝나면 항목을 읽을 수 없다).

export function filesFromTransfer(transfer: DataTransfer): { files: File[]; folders: number } {
  const files: File[] = [];
  let folders = 0;
  const items = [...transfer.items];
  if (items.length === 0) return { files: [...transfer.files], folders };
  for (const item of items) {
    if (item.kind !== "file") continue;
    // webkitGetAsEntry 는 표준 밖 API 라 없을 수 있다. 없으면 파일로 본다.
    if (item.webkitGetAsEntry?.()?.isDirectory) {
      folders++;
      continue;
    }
    const file = item.getAsFile();
    if (file) files.push(file);
  }
  return { files, folders };
}

// ── 그림 파일 가려내기(3단계 과제 14) ──
// 놓거나 붙여넣은 파일이 모두 그림이면 그림 넣기 길, 아니면(PDF 가 섞이면) 2단계 길(열기·끼워 넣기)이다. 여기서는 MIME·확장자로 길만
// 가른다 — 실제 형식은 그림 워커가 매직 바이트로 다시 보고 받지 않는 형식(이름만 .png 인 글 파일·SVG 등)은 까닭을 알린다.

/** 그림 길로 보낼 확장자(브라우저가 풀 수 있을지 모르는 HEIC·TIFF 등도 넣어, 받지 않으면 받는 형식을 알린다) */
const IMAGE_EXTENSIONS = new Set(["png", "apng", "jpg", "jpeg", "jpe", "jfif", "pjpeg", "pjp", "webp", "gif", "bmp", "dib", "avif", "heic", "heif", "tif", "tiff", "svg", "ico"]);

export function isImageFile(file: Pick<File, "name" | "type">): boolean {
  if (file.type.startsWith("image/")) return true;
  const dot = file.name.lastIndexOf(".");
  return dot > 0 && IMAGE_EXTENSIONS.has(file.name.slice(dot + 1).toLowerCase());
}

/** 모두 그림 파일인가(빈 목록은 아니다) */
export function allImageFiles(files: readonly Pick<File, "name" | "type">[]): boolean {
  return files.length > 0 && files.every(isImageFile);
}

/**
 * 끄는 동안(dragenter·dragover — 파일 이름은 아직 읽을 수 없고 MIME 만 보인다) 항목이 모두 image/* 파일인가. 놓기 틀의 문구와 썸네일
 * 패널의 끼워 넣기 자리를 가르는 데만 쓴다(놓은 뒤의 길은 allImageFiles 가 정한다)
 */
export function draggedImagesOnly(transfer: Pick<DataTransfer, "items"> | null | undefined): boolean {
  return draggedKind(transfer) === "images";
}

/**
 * 끄는 동안 본 항목의 갈래(과제 14 판정 4 — 놓기 틀 문구): 모두 image/* 파일이면 "images", 모두 파일이고 그림 아닌 MIME 은 없지만 MIME 이
 * 빈 것(HEIC 등 — 브라우저가 형식을 모른다)이 섞이면 "unknown"(놓은 뒤 이름으로 가른다 — 중립 문구), 그 밖은 "other"
 */
export function draggedKind(transfer: Pick<DataTransfer, "items"> | null | undefined): "images" | "unknown" | "other" {
  const items = transfer === null || transfer === undefined ? [] : [...transfer.items];
  if (items.length === 0 || items.some((i) => i.kind !== "file" || (i.type !== "" && !i.type.startsWith("image/")))) return "other";
  return items.every((i) => i.type !== "") ? "images" : "unknown";
}
