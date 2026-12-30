// 화면에 보이는 파일 크기. 1MB = 1024×1024 바이트(50MB 기준과 같은 단위).
// 올림으로 보여, 기준을 넘은 파일이 "50.0MB" 처럼 기준과 같아 보이지 않게 한다.
const KB = 1024;
const MB = KB * KB;

export function formatBytes(bytes: number): string {
  if (bytes < KB) return `${bytes}바이트`;
  const kilobytes = Math.ceil(bytes / KB);
  if (kilobytes < KB) return `${kilobytes}KB`;
  return `${(Math.ceil((bytes / MB) * 10) / 10).toFixed(1)}MB`;
}
