// 사전 검증(과제 1)의 pdf-lib 입구. 본 코드(src/engine)를 함께 쓰는 실험이 있으므로, src 가 쓰는 저장소 루트의
// node_modules/@cantoo/pdf-lib(ESM 입구 es/index.js)를 그대로 가리켜 모듈 인스턴스를 하나로 맞춘다
// (spike/node_modules 의 사본과 버전 2.11.1·파일 내용이 같음을 diff -rq 로 확인했다. 두 사본을 섞으면 instanceof·PDFName.of 가 어긋난다).
export * from "../../../node_modules/@cantoo/pdf-lib/es/index.js";
