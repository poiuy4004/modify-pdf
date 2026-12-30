// 검증에 쓸 Chrome(또는 Chromium) 실행 파일 찾기. CHROME_BIN 이 있으면 그것만 쓰고, 없으면 운영체제마다 흔한 경로를
// 차례로 본다. 못 찾으면 { error } — verify-roundtrip.mjs 가 종료 코드 2 로 끝낸다.

function candidates(platform, env) {
  if (platform === "darwin") {
    return ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"];
  }
  if (platform === "win32") {
    const roots = [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter(Boolean);
    return roots.map((r) => `${r}\\Google\\Chrome\\Application\\chrome.exe`);
  }
  return ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium"];
}

/** 결과: { path } 또는 { error } */
export function findChrome({ env, platform, exists }) {
  if (env.CHROME_BIN) {
    return exists(env.CHROME_BIN) ? { path: env.CHROME_BIN } : { error: `CHROME_BIN 이 가리키는 파일이 없습니다: ${env.CHROME_BIN}` };
  }
  const list = candidates(platform, env);
  const found = list.find((p) => exists(p));
  return found ? { path: found } : { error: `Chrome 을 찾지 못했습니다(찾아본 곳: ${list.join(", ")}). 실행 파일 경로를 CHROME_BIN 으로 지정하세요.` };
}
