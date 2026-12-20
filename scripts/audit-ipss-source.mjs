// Recheck the three reviewed records on demand. No patient data leaves the app.
// node --import ./scripts/register-jsx-loader.mjs scripts/audit-ipss-source.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { IPSS } from "../src/components/calculators/IPSS.jsx";
import { fetchPinned, sha256 } from "./lib/ncbi-fetch.mjs";

const svin = "https://pmc-oa-opendata.s3.amazonaws.com/PMC13138407.1/";
const sharma = "https://pmc.ncbi.nlm.nih.gov/articles/PMC3232627/";
const labText = "51c3985ad818d3e87cdb041936cee08322765513767939b401bb2a7469a5f81e";
const timingTable = "400fd9cb0792697035e2f1cc2aba75e0c2bdd24631b28dd0348943edf831ba9a";
const methodText = "830198bf30451504a7c8d4482bbe0096c2ace9313ce9b1700956fa4a1d4c207a";

async function readSvin(file, digest) {
  const res = await fetch(svin + file, { redirect: "error", signal: AbortSignal.timeout(30000) });
  assert.equal(res.status, 200, file);
  const bytes = Buffer.from(await res.arrayBuffer());
  assert.equal(sha256(bytes), digest, file);
  return bytes;
}

// Only the study methods are pinned. The PMC page includes changing navigation.
export function verifySharma(html) {
  assert.match(html, /10\.1210\/jc\.2011-2149/);
  const section = html.match(/<section id="sec11">([\s\S]*?)<\/section>/)?.[1];
  assert.match(section, />Study analysis<\/h3>/);
  const paragraph = section.match(/<p>Baseline prolactin IPS\/P ratio was calculated[\s\S]*?<\/p>/g);
  assert.equal(paragraph?.length, 1, "Expected one normalization paragraph");
  const text = paragraph[0].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  assert.equal(sha256(text), methodText, "Sharma study analysis changed");
  assert.match(text, /post-CRH dominant ACTH IPS\/P ratio by the basal ipsilateral IPS\/P prolactin ratio/);
}

async function checkSources() {
  const text = (await readSvin("PMC13138407.1.txt", labText)).toString("utf8");
  assert.match(text, /DOI: 10\.1161\/SVIN\.125\.002309/);
  assert.match(text, /ACTH IPS:P ratio ≥2 prestimulation or a peak ≥3 poststimulation/);
  assert.match(text, /PRL IPS:P ratios ≥1\.8 support adequate catheterization/);
  assert.match(text, /Figure 5\..*dominant poststimulation.*ipsilateral.*same time point/);
  // The reviewed recommendation on p. 7 is an image. It includes 0 before
  // stimulation and 3, 5, 10 and 15 minutes afterward. A change needs review.
  await readSvin("svi2-6-e002309-g010.jpg", timingTable);
  await fetchPinned({
    url: sharma, redirect: "error", minBytes: 20000,
    pin: { kind: "canonical", sha256: methodText },
    verify: (bytes) => verifySharma(bytes.toString("utf8")),
  });
}

export function checkBindings() {
  const references = IPSS.refs.map((item) => item.u);
  assert.ok(references.includes("https://doi.org/10.1161/SVIN.125.002309"));
  assert.ok(references.includes("https://doi.org/10.1210/jc.2011-2149"));

  // SVIN timing and Important Lab Values. Before and after stimulation,
  // identical ACTH ratios of 2.5 must lead to different interpretations.
  const basal = { basalTime: 0, basalLeftACTH: 50, basalRightACTH: 25, basalPeriphACTH: 20 };
  assert.match(IPSS.compute(basal)["Criteria Met"], /Basal ratio ≥2/);
  assert.match(IPSS.compute({ ...basal, basalTime: 5 }).Error, /post-CRH/);
  const post = { time: 5, leftACTH: 50, rightACTH: 25, periphACTH: 20 };
  const sampled = IPSS.compute({ ...basal, basalLeftACTH: 25, ipssRows: [post] });
  assert.match(sampled["ACTH sampling summary"], /peak 2\.50.*No central gradient/);

  const measure = (b, p) => IPSS.compute({
    ...basal, basalLeftACTH: b, basalPeriphACTH: 25,
    basalLeftPRL: 44.9, basalRightPRL: 45, basalPeriphPRL: 25,
    ipssRows: [{ ...post, rightACTH: p, periphACTH: 25, leftPRL: 30, rightPRL: 40, periphPRL: 10 }],
  });
  const below = measure(49.9, 74.9);
  assert.match(below["ACTH sampling summary"], /1\.996.*2\.996.*No central gradient/);
  assert.match(below["Left IPS PRL Ratio"], /^1\.796 .*Sampling caution/);
  const equal = measure(50, 75);
  assert.match(equal["Criteria Met"], /Both basal .*stimulated peak/);
  assert.match(equal["ACTH sampling summary"], /2\.00.*3\.00.*Central gradient criterion met/);
  assert.match(equal["Right IPS PRL Ratio"], /^1\.80 .*Supports/);

  // Right-sided peak 75/25. Sharma uses basal right PRL (45/25),
  // SVIN Figure 5 uses simultaneous right PRL (40/10).
  assert.match(equal["Normalization sample"], /RIGHT IPS at \+5 minutes/);
  assert.match(equal["Basal PRL-normalized peak ACTH ratio"], /^1\.6667 .*3\.0000 divided by 1\.8000.*Sharma/);
  assert.match(equal["Concurrent PRL-normalized peak ACTH ratio"], /^0\.7500 .*3\.0000 divided by 4\.0000.*SVIN/);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const ensureClean = () => assert.ok(!git("status", "--porcelain"), "Run the source audit on a clean checkout");
  ensureClean();
  const head = git("rev-parse", "HEAD");
  await checkSources();
  checkBindings();
  assert.equal(git("rev-parse", "HEAD"), head);
  ensureClean();
  console.log("IPSS source audit PASS", head, { labText, timingTable, methodText });
}
