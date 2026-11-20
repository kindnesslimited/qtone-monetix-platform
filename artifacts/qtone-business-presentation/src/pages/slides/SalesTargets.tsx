export default function SalesTargets() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <h1 className="qt-title compact">Monthly sales targets and reward capacity</h1>
    <table className="qt-table scenarios">
      <thead><tr><th>Eligible utility sales</th><th>Creator reward pool · 2%</th></tr></thead>
      <tbody>
        <tr><td>1,000,000,000 RWF</td><td>20,000,000 RWF</td></tr>
        <tr><td>2,000,000,000 RWF</td><td>40,000,000 RWF</td></tr>
        <tr><td>3,000,000,000 RWF</td><td>60,000,000 RWF</td></tr>
        <tr><td>4,000,000,000 RWF</td><td>80,000,000 RWF</td></tr>
        <tr><td>5,000,000,000 RWF</td><td>100,000,000 RWF</td></tr>
        <tr><td>6,000,000,000 RWF</td><td>120,000,000 RWF</td></tr>
        <tr><td>7,000,000,000 RWF</td><td>140,000,000 RWF</td></tr>
        <tr><td>8,000,000,000 RWF</td><td>160,000,000 RWF</td></tr>
        <tr><td>9,000,000,000 RWF</td><td>180,000,000 RWF</td></tr>
        <tr><td>10,000,000,000 RWF</td><td>200,000,000 RWF</td></tr>
      </tbody>
    </table>
    <p className="qt-caption">Monthly targets and arithmetic scenarios—not actual sales, net profit or guaranteed earnings.</p>
    <footer className="qt-footer"><span>QTONE</span><span>Rwanda · all values in RWF</span></footer>
  </div>;
}
