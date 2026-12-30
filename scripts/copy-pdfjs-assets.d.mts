// vite.config.ts 가 타입 검사 아래에서 불러 쓰기 위한 선언(구현은 copy-pdfjs-assets.mjs).
export function copyPdfjsAssets(sourceRoot?: string, targetRoot?: string): { copied: number; skipped: number };
