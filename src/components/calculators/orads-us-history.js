import { combinedObservationResolved, hasCombinedHistory, hasClearFluidAssessment, lesionNumber } from "./orads-simple-ovarian-cyst.js";

function resolvedObservation(vals) {
  // The combined answer belongs to the examination, even when a different target is selected.
  if (!combinedObservationResolved(vals)) return "";
  const nodules = vals.us_peritoneal_nodules;
  if (nodules === "lesion_attributed") {
    const source = lesionNumber(vals.us_nodule_target);
    return `The earlier combined entry was clarified. Peritoneal nodules are attributed to lesion #${source}. Arrange specialist clinical and imaging review of the nodules together with that lesion.`;
  }
  return hasClearFluidAssessment(vals) && nodules !== "unexplained"
    ? "The earlier combined entry was corrected after separate review. No unexplained qualifying finding from that entry remains."
    : "The earlier combined entry was clarified. Investigate other causes of the unexplained peritoneal findings and assess each lesion with the current findings.";
}

const unverified = "The earlier combined ascites or nodules entry is unverified. Clarify the fluid and nodules separately, check other causes, and establish lesion attribution before grading.";

const referralReasons = new Map([
  ["ascites", "ascites"],
  ["nodules", "peritoneal nodules"],
  ["both", "ascites and peritoneal nodules"],
]);

export const combinedHistoryFields = [
  {
    id: "us_classic_peritoneal_review",
    label: "Review the earlier combined ascites or nodules entry",
    type: "derived",
    showIf: hasCombinedHistory,
    derive: vals => resolvedObservation(vals) || unverified,
  },
  {
    id: "us_prior_referral_reason",
    label: "Does the clinical record document a prior gynecologic oncology referral for these findings?",
    subLabel: "A previous selection or calculator result alone does not document a referral.",
    type: "radio",
    showIf: hasCombinedHistory,
    opts: [
      { value: "none", label: "No documented referral or unknown" },
      ...Array.from(referralReasons, ([value, reason]) => ({ value, label: "Yes, for " + reason })),
    ],
    clearOnChange: (vals, next) => vals.us_prior_referral_reason === next ? [] : ["us_prior_referral_target"],
  },
  {
    id: "us_prior_referral_target",
    label: "Lesion number in the prior referral",
    type: "number", min: 1, step: 1,
    showIf: vals => hasCombinedHistory(vals) && referralReasons.has(vals.us_prior_referral_reason),
  },
];

// A combined observation alone never establishes a referral. History does not
// change the current category, severity, or management for any lesion.
export function withCombinedHistory(vals, report) {
  if (!hasCombinedHistory(vals)) return report;
  const result = { ...report, "Earlier combined finding review": resolvedObservation(vals) || unverified };
  const reason = referralReasons.get(vals.us_prior_referral_reason);
  if (reason) {
    const target = lesionNumber(vals.us_prior_referral_target);
    const attribution = target ? `lesion #${target}. Reconcile with the original referral`
      : "verify the lesion number in the original referral before attributing it";
    result["Documented prior referral"] = `Gynecologic oncology for ${reason}, ${attribution}.`;
  }
  return result;
}
