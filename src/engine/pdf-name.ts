// PDFName.of 의 짧은 이름(엔진의 여러 파일이 쓴다 — 두 곳 이상에서 쓰는 도우미는 따로 둔다).
import { PDFName } from "@cantoo/pdf-lib";

export const N = (s: string): PDFName => PDFName.of(s);
