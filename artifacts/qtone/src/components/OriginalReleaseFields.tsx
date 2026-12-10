import type { QtoneOriginalRelease } from "@workspace/api-client-react";

export function emptyOriginalRelease(artist: string, title: string): QtoneOriginalRelease {
  return {
    kind: "music", artist, releaseTitle: title, explicit: false, rightsBasis: "owner",
    rightsDeclaration: "I own or hold the necessary rights to publish this recording and artwork.",
    ownershipConfirmed: false,
  };
}

export function OriginalReleaseFields({ value, onChange }: {
  value: QtoneOriginalRelease; onChange: (value: QtoneOriginalRelease) => void;
}) {
  const field = (key: "artist" | "releaseTitle" | "albumTitle" | "genre" | "language" | "isrc" | "credits", label: string, limit: number) =>
    <label className="field"><span>{label}</span><input value={value[key] ?? ""} maxLength={limit}
      onChange={e => onChange({ ...value, [key]: key === "isrc" ? e.target.value.toUpperCase() : e.target.value })}/></label>;
  return <fieldset className="form-grid" aria-label="Original audio release">
    <legend>Music / podcast</legend>
    <label className="field"><span>Type</span><select value={value.kind} onChange={e => onChange({ ...value, kind: e.target.value as "music" | "podcast" })}><option value="music">Music</option><option value="podcast">Podcast</option></select></label>
    {field("artist", value.kind === "music" ? "Artist" : "Host", 180)}
    {field("releaseTitle", "Release / episode title", 180)}
    {field("albumTitle", "Album / series", 180)}
    <label className="field"><span>Release date</span><input type="date" value={value.releaseDate ?? ""} onChange={e => onChange({ ...value, releaseDate: e.target.value || undefined })}/></label>
    <label className="field"><span>Track / episode number</span><input type="number" min={1} max={999} value={value.trackNumber ?? ""} onChange={e => onChange({ ...value, trackNumber: e.target.value ? Number(e.target.value) : undefined })}/></label>
    {field("genre", "Genre", 80)}{field("language", "Language", 80)}{field("isrc", "ISRC (optional)", 12)}{field("credits", "Credits", 2000)}
    <label className="field"><span>Recording rights</span><select value={value.rightsBasis} onChange={e => onChange({ ...value, rightsBasis: e.target.value as "owner" | "licensed" })}><option value="owner">I own this recording</option><option value="licensed">I have a licence</option></select></label>
    <label className="field"><span><input type="checkbox" checked={value.explicit} onChange={e => onChange({ ...value, explicit: e.target.checked })}/> Explicit content</span></label>
    <label className="field full-field"><span>Rights declaration</span><textarea rows={2} value={value.rightsDeclaration} minLength={5} maxLength={2000} onChange={e => onChange({ ...value, rightsDeclaration: e.target.value })}/></label>
    <label className="field full-field"><span><input type="checkbox" checked={value.ownershipConfirmed} onChange={e => onChange({ ...value, ownershipConfirmed: e.target.checked })}/> I confirm permission to publish the recording and artwork.</span></label>
    <small className="full-field">Publishing here does not distribute the release to Spotify or other stores.</small>
  </fieldset>;
}
