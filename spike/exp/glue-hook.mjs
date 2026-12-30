// Task 6 수정 1차 F: 실험을 `node --import ./spike/exp/glue-hook.mjs spike/exp/<실험>.mjs` 로 돌리면, 수정 전 직렬화기가
// 토큰을 붙여 썼을 자리(content-stream.mjs 의 __serializeGlueLog)를 GLUE_LOG 파일(JSON 배열)에 남긴다.
import { writeFileSync } from 'node:fs';

globalThis.__serializeGlueLog = [];
process.on('exit', () => {
  if (process.env.GLUE_LOG) writeFileSync(process.env.GLUE_LOG, JSON.stringify(globalThis.__serializeGlueLog, null, 1));
});
