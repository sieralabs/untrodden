export function ResultCard() {
  return (
    <section aria-labelledby="result-title">
      <h2 id="result-title">Trail result</h2>
      <p>Sample result — not scored.</p>
      <dl className="result-card">
        <div>
          <dt>Rarity score</dt>
          <dd>92</dd>
        </div>
        <div>
          <dt>Discoverer</dt>
          <dd>Trail Scout</dd>
        </div>
        <div>
          <dt>Streak</dt>
          <dd>3 days</dd>
        </div>
      </dl>
    </section>
  );
}
