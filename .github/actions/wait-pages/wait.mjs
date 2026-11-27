// Keep the poll independent of the Actions runtime so its failure cases can be tested offline.
export async function waitForArtifact({client,name,id,timeoutMs=120000,log=console.log,now=Date.now,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}) {
  if(!client||typeof client.listArtifacts!=='function') throw new Error('An Actions artifact client is required.');
  if(typeof name!=='string'||!name.trim()||/[\r\n]/.test(name)) throw new Error('A single artifact name is required.');
  if(!/^\d+$/.test(String(id))||!Number.isSafeInteger(Number(id))||Number(id)<1) throw new Error('The upload step must provide a valid artifact_id output.');
  if(!Number.isFinite(timeoutMs)||timeoutMs<1||timeoutMs>300000) throw new Error('Artifact readiness timeout must be between 1 ms and 300 seconds.');
  const deadline=now()+timeoutMs;
  let attempt=0,lastFailure='not yet listed';
  for(;;) {
    const remaining=deadline-now();
    if(remaining<=0) throw new Error(`Artifact ${name} (${id}) was not visible within ${timeoutMs/1000}s: ${lastFailure}.`);
    let timer,response;
    try {
      // No findBy: it would switch the SDK to REST, whose visibility can differ from deploy-pages.
      response=await Promise.race([
        client.listArtifacts(),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Artifact listing exceeded the readiness deadline.')),remaining);})
      ]);
    } catch(error) {
      lastFailure='artifact listing request failed';
      log(`Artifact listing attempt ${attempt+1} failed; waiting for the Actions service.`);
    } finally { clearTimeout(timer); }
    if(response) {
      if(!Array.isArray(response.artifacts)) throw new Error('Actions artifact service returned an invalid listing.');
      const matches=response.artifacts.filter(artifact=>artifact.name===name);
      if(matches.length>1) throw new Error(`Multiple artifacts have the exact name ${name}; refusing an ambiguous deployment.`);
      if(matches.length===1) {
        if(String(matches[0].id)!==String(id)) throw new Error(`Artifact ${name} has an ID different from this upload; refusing deployment.`);
        log(`Artifact ${name} (${id}) is visible to the Actions artifact service.`);
        return matches[0];
      }
      lastFailure='not yet listed';
      log(`Artifact ${name} is not visible yet (attempt ${attempt+1}).`);
    }
    const delay=Math.min(1000*2**Math.min(attempt,3),Math.max(0,deadline-now()));
    attempt++;
    if(delay>0) await sleep(delay);
  }
}
