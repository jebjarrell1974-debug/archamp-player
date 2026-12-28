// Where music comes from. Each streaming service plugs in here later
// (Spotify via a Premium login, YouTube via yt-dlp + mpv, Pandora unofficially).
export interface SourceInfo {
  id: string;
  name: string;
  ready: boolean;
  note: string;
}

export const SOURCES: SourceInfo[] = [
  { id: "library", name: "Local library", ready: true, note: "Music and video from your folders" },
  { id: "radio", name: "Internet radio", ready: true, note: "Thousands of stations via radio-browser.info" },
  { id: "friends", name: "Friends' stations", ready: true, note: "Icecast / Shoutcast / any HTTP stream your friends host" },
  { id: "spotify", name: "Spotify", ready: false, note: "Coming next. Needs Spotify Premium." },
  { id: "youtube", name: "YouTube", ready: false, note: "Coming next. Plays through mpv + yt-dlp." },
  { id: "pandora", name: "Pandora", ready: false, note: "Planned. No official API, so it may break." },
];
