// Smoke's offline clinical evidence step exercises the same bindings as the
// live audit. It must never interpret an offline check as a fresh download.
import assert from "node:assert/strict";
import "../register-jsx-loader.mjs";

const { checkBindings, verifySharma } = await import("../audit-ipss-source.mjs");
const changed = `10.1210/jc.2011-2149<section id="sec11"><h3>Study analysis</h3>
<p>Baseline prolactin IPS/P ratio was calculated using the opposite side.</p></section>`;
assert.throws(() => verifySharma(changed), /Sharma study analysis changed/);
checkBindings();
console.log("IPSS offline source bindings passed (timing, ACTH and PRL cutoffs, both normalization methods)");
