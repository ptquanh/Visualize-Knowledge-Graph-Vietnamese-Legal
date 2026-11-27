/* Pages stays independent of the PC. Set fullAppUrl only after the Docker domain exists.
 * Docker serves its own runtime configuration at this path without editing this file.
 * No credentials or API secrets belong in this browser-delivered file. */
globalThis.LEGAL_SOURCE_CONFIG = Object.freeze({
  deploymentMode: 'pages',
  apiUrl: '',
  snapshotsIndexUrl: 'source-snapshots/index.json',
  fullAppUrl: ''
});
