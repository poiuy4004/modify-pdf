import "./screen.css";

export function MobileNotice() {
  return (
    <main className="screen">
      <section className="panel">
        <h1 className="panel__title">PDF 편집기</h1>
        <p>이 편집기는 PC에서 사용할 수 있습니다.</p>
        <p className="panel__muted">컴퓨터의 웹 브라우저에서 이 주소를 다시 열어 주세요.</p>
      </section>
    </main>
  );
}
