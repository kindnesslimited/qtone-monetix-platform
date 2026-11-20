const base = import.meta.env.BASE_URL;
export default function RevenueExamples() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title compact">YOUR AUDIENCE IS YOUR BIGGEST ASSET. START MONETIZING IT!</h1>
      <table className="deck-table">
        <thead><tr><th>Paying members</th><th>$1 / month</th><th>$2 / month</th><th>$3 / month</th></tr></thead>
        <tbody>
          <tr><td>2,000</td><td>$2,000</td><td>$4,000</td><td>$6,000</td></tr>
          <tr><td>5,000</td><td>$5,000</td><td>$10,000</td><td>$15,000</td></tr>
          <tr><td>10,000</td><td>$10,000</td><td>$20,000</td><td>$30,000</td></tr>
          <tr><td>20,000</td><td>$20,000</td><td>$40,000</td><td>$60,000</td></tr>
          <tr><td>30,000</td><td>$30,000</td><td>$60,000</td><td>$90,000</td></tr>
          <tr><td>40,000</td><td>$40,000</td><td>$80,000</td><td>$120,000</td></tr>
          <tr><td>50,000</td><td>$50,000</td><td>$100,000</td><td>$150,000</td></tr>
        </tbody>
      </table>
      <p className="deck-label mt-[3vh]">Illustrative gross monthly USD revenue: members × assumed payment. Not actual pricing, a forecast or guaranteed earnings; costs and revenue sharing are not deducted.</p>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>02 · ILLUSTRATIVE SCENARIOS</span></div>
    </div>
  );
}
