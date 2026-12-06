import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { getDocument, version, VerbosityLevel } from "pdfjs-dist/legacy/build/pdf.mjs";
import { assessNonSimpleUltrasound } from "../src/components/calculators/orads-nonsimple-ultrasound.js";

const url = "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/O-RADS--Ultrasound-v2022-Assessment-Categories.pdf";
const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30000) });
assert.equal(response.status, 200);
assert.equal(response.headers.get("content-type")?.split(";")[0], "application/pdf");
const bytes = new Uint8Array(await response.arrayBuffer());
assert.equal(bytes.length, 260436);
assert.equal(createHash("sha256").update(bytes).digest("hex"), "bf1bb1ef9c181db59357bd0ecb0c0f3c4d65886618ffb49755fafef613df2ddb");
assert.equal(version, "4.10.38");

const task = getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: true, verbosity: VerbosityLevel.ERRORS });
const compact = text => text.normalize("NFKC").replace(/\s+/gu, "");
try {
  const document = await task.promise;
  const { items } = await (await document.getPage(1)).getTextContent();
  const cell = (left, right, bottom, top) => compact(items.filter(({ transform: [, , , , x, y] }) =>
    left <= x && x < right && bottom <= y && y < top).map(({ str }) => str).join(" "));
  assert.equal(cell(403, 508, 675, 697).toLowerCase(), "pre-menopausal");
  assert.equal(cell(508, 588, 675, 697).toLowerCase(), "post-menopausal");

  // Same US 2 table row for a bilocular cyst and a smooth non-simple unilocular cyst.
  const assessment = inputs => assessNonSimpleUltrasound({ modality: "us", study_complete: "yes",
    us_ascites: "none", us_peritoneal_nodules: "none", ...inputs }, { applicable: true });
  const descriptions = cell(149, 295, 515, 558);
  assert.ok(descriptions.includes(compact("Unilocular, smooth, non–simple cyst")));
  assert.ok(descriptions.includes(compact("Bilocular, smooth cyst")));
  const low = cell(40, 65, 536, 546);
  assert.equal(low, "2");
  for (const finding of ["unilocular", "bilocular"]) {
    for (const [size, menopause, source, literal, action] of [
      [3, "premenopausal", cell(403, 508, 545, 560), "None", /no routine imaging/i],
      [3, "postmenopausal", cell(508, 588, 545, 560), "Follow-up US in 12 months*", /ultrasound in 12 months/i],
      [8, "premenopausal", cell(403, 588, 521, 533), "Follow-up US in 6 months*", /ultrasound in 6 months/i],
    ]) {
      assert.equal(source, compact(literal));
      const result = assessment({ us_finding: finding, us_size: size, us_menopausal: menopause, us_inner_wall: "smooth", us_solid_component: "none" });
      assert.ok(result["O-RADS Category"].startsWith("O-RADS US " + low + " -"));
      assert.match(result.Management, action);
    }
  }

  // The papillary lesion keeps its oncology pathway while the ascites cause is clarified.
  const intermediate = cell(40, 65, 328, 338);
  assert.equal(intermediate, "4");
  assert.equal(cell(403, 588, 296, 315), compact("Clinical: Gynecologist with gyn–oncologist consultation or solely by gyn–oncologist"));
  const page = compact(items.map(({ str }) => str).join(" "));
  for (const text of ["<4 pps or solid component(s) not considered a pp", "Ascites and/or peritoneal nodules",
    "Imaging: Per gyn-oncologist protocol", "Clinical: Gyn-oncologist"]) assert.ok(page.includes(compact(text)), text);
  const papillae = { us_finding: "unilocular", us_solid_component: "qualified_pp_1_3" };
  const pending = assessment({ ...papillae, us_ascites: "qualifying_cause_uncertain" });
  assert.equal(pending["O-RADS Category"], undefined);
  assert.match(pending["Morphology assessment"], new RegExp("US " + intermediate + "\\b"));
  assert.match(pending.Management, /clarify.*peritoneal/i);
  assert.match(pending["Lesion management"], /involve gynecologic oncology.*while clarifying/i);
  const explained = assessment({ ...papillae, us_ascites: "qualifying_other_cause" });
  assert.ok(explained["O-RADS Category"].startsWith("O-RADS US " + intermediate + " -"));
  assert.match(explained.Management, /gynecologist with gynecologic oncology consultation.*or referral to a gynecologic oncologist/i);
  const high = assessment({ ...papillae, us_ascites: "qualifying_unexplained" });
  assert.match(high["O-RADS Category"], /US 5\b/);
  assert.match(high.Management, /gynecologic oncologist.*imaging per gynecologic oncology protocol/i);
} finally {
  await task.destroy();
}
console.log("Non-simple ovarian ultrasound cases agree with the pinned ACR O-RADS US v2022 assessment table, page 1.");
