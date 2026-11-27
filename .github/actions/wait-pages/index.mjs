import {appendFileSync,writeSync} from 'node:fs';
import {DefaultArtifactClient} from '@actions/artifact';
import {waitForArtifact} from './wait.mjs';

try {
  const name=(process.env.INPUT_NAME||'').trim();
  const id=(process.env['INPUT_ARTIFACT-ID']||'').trim();
  const seconds=Number(process.env['INPUT_TIMEOUT-SECONDS']||'120');
  if(!process.env.ACTIONS_RUNTIME_TOKEN||!process.env.ACTIONS_RESULTS_URL) throw new Error('Run this helper as a JavaScript action so the runner supplies its artifact service credentials.');
  const artifact=await waitForArtifact({client:new DefaultArtifactClient(),name,id,timeoutMs:seconds*1000});
  if(process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT,`artifact-id=${artifact.id}\n`);
  // End the action even if the SDK keeps an HTTP connection alive.
  process.exit(0);
} catch(error) {
  // Log only our bounded diagnostics, never runtime tokens or raw SDK response bodies.
  writeSync(2,`::error::${String(error.message||'Artifact readiness failed.').replace(/[\r\n]/g,' ')}\n`);
  process.exit(1);
}
