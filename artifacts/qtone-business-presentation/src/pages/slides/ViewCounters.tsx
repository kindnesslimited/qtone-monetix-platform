export default function ViewCounters() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <h1 className="qt-title">The different view counters</h1>
    <table className="qt-table mt-[7vh]">
      <thead><tr><th>Counter</th><th>Reward-qualified?</th><th>Meaning</th></tr></thead>
      <tbody>
        <tr><td>Profile visit</td><td>No</td><td>One per member and creator in a rolling 30 days.</td></tr>
        <tr><td>Qualified playback</td><td>Yes</td><td>Eligible server-measured QTONE play.</td></tr>
        <tr><td>External social view</td><td>Not by itself</td><td>Provider views, clicks, likes and follows remain separate.</td></tr>
      </tbody>
    </table>
    <p className="qt-caption mt-[4vh]">Photos and external embeds do not automatically enter the current native-media reward measurement route.</p>
    <footer className="qt-footer"><span>QTONE</span><span>Clear reporting; no inflated totals</span></footer>
  </div>;
}
