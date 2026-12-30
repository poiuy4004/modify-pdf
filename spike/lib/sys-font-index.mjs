// 이 PC 의 글꼴 얼굴 목록(fc-list)과 PDF 글꼴 이름 맞추기(4단계 선행 측정 M3). 시스템 글꼴 파일은 읽기만 한다.
// fc-list 출력 형식(-f 의 %{file} %{index} %{postscriptname} %{family} %{style} %{fontversion})은 설치본 fontconfig 의 fc-list(1)로 확인.
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';

// 기록에 계정명이 남지 않게 홈 아래 경로를 ~ 로.
// Windows 의 역슬래시 경로(C:\Users\<계정>\…)도 같은 규칙으로 바꾼다.
export const tildePath = (p) => (typeof p === 'string' && p.startsWith(homedir()) && ['/', '\\'].includes(p[homedir().length]) ? `~${p.slice(homedir().length)}` : p);

// 이름 견주기용 정규화: 부분집합 접두(ABCDEF+), 세로쓰기 @, 인코딩 꼬리(-Identity-H 등), 쉼표 뒤 굵기(Arial,Bold → arialbold),
// 공백·하이픈·밑줄을 떼고 소문자.
export function normFontName(name) {
  return String(name ?? '')
    .replace(/^[A-Z]{6}\+/, '').replace(/^[@*]/, '')
    .replace(/-(Identity-[HV]|WinCharSetFFFF-H2|KSCpc-EUC-H|UniKS-UCS2-H)$/, '')
    .replace(/,/g, '')
    .replace(/[\s\-_]+/g, '').toLowerCase();
}
// PS 이름에서 굵기 꼬리를 뗀 집안 부분('AppleSDGothicNeo-Regular' → 'applesdgothicneo', 'Arial,Bold' → 'arial').
const familyPart = (name) => normFontName(String(name ?? '').replace(/^[A-Z]{6}\+/, '').replace(/-(Identity-[HV]|WinCharSetFFFF-H2|KSCpc-EUC-H|UniKS-UCS2-H)$/, '').replace(/[-,].*$/, ''));

export const FC_FORMAT = '%{file}\t%{index}\t%{postscriptname}\t%{family}\t%{style}\t%{fontversion}\n';
export function parseFcList(text) {
  return text.split('\n').filter((l) => l.trim()).map((l) => {
    const [file, index, ps, family, style, fv] = l.split('\t');
    return { file, index: Number(index), ps, families: (family ?? '').split(',').filter(Boolean), styles: (style ?? '').split(',').filter(Boolean), fontversion: Number(fv) };
  });
}
export function listSystemFaces() {
  return parseFcList(execFileSync('fc-list', ['-f', FC_FORMAT], { encoding: 'utf8', maxBuffer: 1 << 26 }));
}

// PDF 글꼴 이름 → { ps: PS 이름이 같은 얼굴, family: 집안 이름이 같은 얼굴 }.
export function matchFontName(pdfName, faces) {
  const n = normFontName(pdfName), fp = familyPart(pdfName);
  if (!n) return { ps: [], family: [] };
  return {
    ps: faces.filter((f) => normFontName(f.ps) === n),
    family: faces.filter((f) => f.families.some((fam) => normFontName(fam) === fp)),
  };
}
