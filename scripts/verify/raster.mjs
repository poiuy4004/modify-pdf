// 쪽 그림을 읽고 화소 단위로 비교한다. Node 와 브라우저(검증 페이지가 그대로 import) 양쪽에서 돈다 —
// 그래서 Node 전용 API(Buffer 등)를 쓰지 않는다.
// 그림 꼴: { width, height, channels(3=RGB, 4=RGBA), data: Uint8Array }

/** poppler pdftoppm 이 내는 P6(PPM, 최댓값 255) 바이트를 읽는다. PNG 디코더를 들이지 않으려고 PPM 을 쓴다. */
export function readPpm(bytes) {
  let pos = 0;
  const token = () => {
    for (;;) {
      if (bytes[pos] === 0x23) while (pos < bytes.length && bytes[pos] !== 0x0a) pos++; // # 주석
      else if (pos < bytes.length && bytes[pos] <= 0x20) pos++;
      else break;
    }
    const start = pos;
    while (pos < bytes.length && bytes[pos] > 0x20) pos++;
    return String.fromCharCode(...bytes.subarray(start, pos));
  };
  const magic = token();
  if (magic !== "P6") throw new Error(`P6 형식이 아님: ${magic}`);
  const width = Number(token());
  const height = Number(token());
  const max = Number(token());
  if (max !== 255) throw new Error(`최댓값이 255 가 아님: ${max}`);
  pos++; // 머리말 뒤 공백 한 글자
  const size = width * height * 3;
  if (bytes.length - pos < size) throw new Error(`화소 자료가 모자람: ${bytes.length - pos} < ${size}`);
  return { width, height, channels: 3, data: bytes.subarray(pos, pos + size) };
}

/**
 * 두 그림의 다른 화소 수와 그 바깥 상자([x0,y0,x1,y1], 화소). 채널 하나라도 1 이상 다르면 다른 화소다(문턱 없음).
 * 크기나 채널 수가 다르면 sizeMismatch.
 */
export function diffPixels(a, b) {
  if (a.width !== b.width || a.height !== b.height || a.channels !== b.channels) {
    return { same: false, sizeMismatch: true, count: -1, bbox: null };
  }
  const { width, channels } = a;
  let count = 0;
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let i = 0, px = 0; i < a.data.length; i += channels, px++) {
    let differs = false;
    for (let k = 0; k < channels; k++) if (a.data[i + k] !== b.data[i + k]) differs = true;
    if (!differs) continue;
    count++;
    const x = px % width;
    const y = (px - x) / width;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { same: count === 0, sizeMismatch: false, count, bbox: count ? [x0, y0, x1, y1] : null };
}

/** 흰색이 아닌 화소 수(색 채널만 본다). 두 그림이 모두 비어 있으면 "같다" 가 아무 뜻이 없으므로 보고에 적으려고 센다. */
export function inkPixels(img) {
  const { channels, data } = img;
  let n = 0;
  for (let i = 0; i < data.length; i += channels) if (data[i] !== 255 || data[i + 1] !== 255 || data[i + 2] !== 255) n++;
  return n;
}
