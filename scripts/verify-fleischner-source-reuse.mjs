// The source audit supplies the independently validated receipt and requests a live guideline check.
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { verifyFleischnerReuseInputs } from "./lib/fleischner-reuse-contract.mjs";
import { verifyFleischnerHistoricalEvidence } from "./lib/fleischner-signed-evidence.mjs";

const liveAudit = "scripts/fleischner-live-refresh.mjs";

export async function verifyOrRefresh({ root, head, historical = verifyFleischnerHistoricalEvidence,
  checkInputs = verifyFleischnerReuseInputs, corroborate, log = console.log, fresh = () => {
    const result = spawnSync(process.execPath, [liveAudit], { cwd: root, stdio: "inherit" });
    if (result.error) throw result.error;
    return result.status ?? 1;
  } }) {
  let evidence;
  try {
    evidence = historical();
  } catch (error) {
    log("Fleischner historical evidence could not be authenticated. Running the full source audit. " + error.message);
    return fresh();
  }
  // A failed candidate assertion propagates to CI. Only eligibility failures route to source refresh.
  const current = await checkInputs({ root, head });
  if (!current.eligible || current.historicalHead !== evidence.historicalHead || current.head !== head) {
    log("Fleischner needs fresh source verification. " + (current.reason ?? "Source and candidate binding mismatch."));
    return fresh();
  }
  if (corroborate) await corroborate();
  log(JSON.stringify({ source_acquisition: "historical-signed", historical_head: evidence.historicalHead,
    run_id: evidence.runId, job_id: evidence.sourceJobId, artifact_digest: evidence.artifactDigest,
    current_head: head, current_vector_digest: current.reviewedVectorDigest, current_vectors: current.executedVectors }));
  log(`Fleischner verified ${current.executedVectors} current calculator cases on ${head}. Source evidence from signed release #351, job ${evidence.sourceJobId}.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await verifyOrRefresh({ root: process.cwd(), head: process.env.HEAD_SHA });
}
