export default function ViewCounters() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <h1 className="qt-title">Imibare yo kurebwa</h1>
    <table className="qt-table mt-[7vh]">
      <thead><tr><th>Umubare</th><th>Ubarwa?</th><th>Ibisobanuro</th></tr></thead>
      <tbody>
        <tr><td>Gusura umwirondoro</td><td>Oya</td><td>Rimwe ku munyamuryango no ku muhanzi mu minsi 30.</td></tr>
        <tr><td>Gukina kwemewe</td><td>Yego</td><td>Gukina kuri QTONE kwemewe kandi kwapimwe na seriveri.</td></tr>
        <tr><td>Kureba ku zindi mbuga</td><td>Ntibihagije</td><td>Kureba, gukanda, gukunda no gukurikira ahandi biguma ukwabyo.</td></tr>
      </tbody>
    </table>
    <p className="qt-caption mt-[4vh]">Amafoto n’ibyo ku zindi mbuga byerekanwa muri QTONE ntibihita bibarwa mu buryo buriho bwo guhemba ibihangano.</p>
    <footer className="qt-footer"><span>QTONE</span><span>Raporo isobanutse; nta gukabya imibare</span></footer>
  </div>;
}
