/* Public configuration only. Deploy server/ then set its HTTPS /api/source URL.
 * An empty apiUrl keeps the GitHub Pages build usable with exact captured sources.
 * No credentials or API secrets belong in this browser-delivered file. */
globalThis.LEGAL_SOURCE_CONFIG = Object.freeze({
  apiUrl: '',
  snapshotsIndexUrl: 'source-snapshots/index.json'
});
