// 고지 문서의 「글꼴」 절(3단계 과제 18). 글꼴 파일의 name 표(fontkit 으로 읽음 — 파싱만 한다)와
// public/fonts/OFL-*.txt 원문에서 옮겨 적는다. 손으로 적지 않는다. 글꼴 목록은 docs/fonts.md 의 「목록」 표와 같다.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { create } from "@cantoo/fontkit";

const FONT_DIR = join(import.meta.dirname, "..", "public", "fonts");

/** 보유 글꼴 다섯 개와 그 집안의 OFL 원문 파일 */
export const FONT_NOTICE_FILES = [
  { file: "noto-sans-kr-400.69975a0a.otf", ofl: "OFL-noto-sans-kr.txt" },
  { file: "noto-sans-kr-700.5a6ceb28.otf", ofl: "OFL-noto-sans-kr.txt" },
  { file: "noto-serif-kr-400.5ea012e1.otf", ofl: "OFL-noto-serif-kr.txt" },
  { file: "noto-serif-kr-700.26340860.otf", ofl: "OFL-noto-serif-kr.txt" },
  { file: "nanum-pen-script-400.6f0d1ab2.ttf", ofl: "OFL-nanum-pen-script.txt" },
];

const fence = (text) => ["````text", text, "````"].join("\n");
const record = (font, id) => {
  const r = font.name?.records?.[id];
  return r?.en ?? (r ? Object.values(r)[0] : undefined);
};

/** 글꼴 하나의 name 표 값 */
export function fontInfo(file) {
  const font = create(readFileSync(join(FONT_DIR, file)));
  return {
    file,
    name: `${record(font, "fontFamily")} ${record(font, "fontSubfamily")}`,
    version: record(font, "version"),
    postscriptName: record(font, "postscriptName"),
    copyright: record(font, "copyright"),
    trademark: record(font, "trademark"),
    licenseURL: record(font, "licenseURL"),
  };
}

/** 「## 글꼴」 절의 줄들 */
export function fontNoticeLines() {
  const infos = FONT_NOTICE_FILES.map((f) => ({ ...fontInfo(f.file), ofl: f.ofl }));
  const oflFiles = [...new Set(infos.map((i) => i.ofl))];
  return [
    "## 글꼴",
    "",
    "텍스트 상자·글자 서명에 쓰는 글꼴 다섯 개를 `/fonts/` 에서 같은 출처로 배포하고, 사용자가 고른 글자는 부분 글꼴로 PDF 에 넣습니다. 모두 SIL Open Font License 1.1 입니다.",
    "이름·판·저작권 줄은 글꼴 파일의 `name` 표에서, 라이선스 원문은 배포하는 `OFL-*.txt` 에서 그대로 옮겼습니다.",
    "",
    ...infos.flatMap((i) => [
      `### ${i.name}`,
      "",
      `- 파일: \`${i.file}\``,
      `- 판: ${i.version}`,
      `- PostScript 이름: ${i.postscriptName}`,
      `- 저작권(name 표): ${i.copyright}`,
      ...(i.trademark ? [`- 상표(name 표): ${i.trademark}`] : []),
      `- 라이선스: SIL Open Font License 1.1 (${i.licenseURL}) — 원문 \`${i.ofl}\``,
      "",
    ]),
    "### SIL Open Font License 1.1 원문",
    "",
    ...oflFiles.flatMap((f) => [`\`${f}\``, "", fence(readFileSync(join(FONT_DIR, f), "utf8").trim()), ""]),
  ];
}
