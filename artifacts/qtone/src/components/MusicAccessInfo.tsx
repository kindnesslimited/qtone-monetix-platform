const services = [
  ["Spotify", "https://artists.spotify.com/en/providers"],
  ["Apple Music", "https://artists.apple.com/"],
  ["YouTube Music", "https://artists.youtube/"],
  ["Amazon Music", "https://artists.amazonmusic.com/"],
  ["Deezer", "https://creators.deezer.com/"],
  ["SoundCloud", "https://artists.soundcloud.com/"],
  ["TIDAL", "https://artists.tidal.com/"],
  ["Pandora", "https://amp.pandora.com/"],
  ["Audiomack", "https://audiomack.com/"],
] as const;
export function MusicAccessInfo() {
  return <details className="creator-directory">
    <summary>Music services</summary>
    <p>Upload your original recording here. Add your store links to your profile for approval. Your recording remains in this feed when members return.</p>
    <p>Store links open the provider’s website or app. Their sign-in, subscription and regional rules apply. We do not copy their catalogue or count clicks as streams.</p>
    <details><summary>Publish to other stores</summary>
      <p>Use an approved distributor for Spotify, Apple Music and other stores. No automatic delivery or paid distributor is activated here.</p>
      <p>{services.map(([name, url]) => <a key={name} href={url} target="_blank" rel="noreferrer" style={{ display: "inline-block", margin: "4px 12px 4px 0" }}>{name}</a>)}</p>
      <p><a href="https://distrokid.com/" target="_blank" rel="noreferrer">DistroKid</a> · <a href="https://www.tunecore.com/" target="_blank" rel="noreferrer">TuneCore</a> · <a href="https://cdbaby.com/" target="_blank" rel="noreferrer">CD Baby</a> · <a href="https://dittomusic.com/" target="_blank" rel="noreferrer">Ditto</a></p>
      <small>Prepare the master recording, artwork, artist/track credits, release date, ownership or licence, and any existing ISRC/UPC. Distributor fees and acceptance are separate.</small>
    </details>
  </details>;
}
