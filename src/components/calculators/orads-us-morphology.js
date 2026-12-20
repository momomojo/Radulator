// ACR O-RADS US v2022 Assessment Categories p. 1 and Lexicon FAQs 209–216.
// Keep morphology separate from the clinical attribution of peritoneal findings.
const source =
  "ACR O-RADS US v2022, Assessment Categories, p. 1 (first reference).";
const referral =
  "Gynecologist with gynecologic oncologist consultation or care by a gynecologic oncologist alone.";
const highRisk =
  "Gynecologic oncologist referral. Imaging per gynecologic oncologist protocol.";
const earlier = " Consider earlier imaging if clinical factors warrant it.";

export const isCyst = (finding) =>
  ["unilocular", "bilocular", "multilocular"].includes(finding);
export const componentLabels = {
  solid: "nonpapillary solid tissue",
  papillary_1_3: "1–3 papillary projections",
  papillary_4_plus: "≥4 papillary projections",
};
export const hasSolid = (component) => Object.hasOwn(componentLabels, component);
export const validColor = (cs) => ["1", "2", "3", "4"].includes(cs);
export const diameter = (value) => {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const raw = String(value);
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw)) return null;
  // Avoid rounding a supplied decimal across a clinical cutoff on conversion.
  const significant = raw.replace(".", "").replace(/^0+|0+$/g, "");
  if (significant.length > 15) return null;
  const size = Number(raw);
  return Number.isFinite(size) && size > 0 ? size : null;
};

export const sizeCorrection =
  "Enter a positive diameter in cm. Use a period for decimals and at most 15 significant digits.";

export function needsColorScore(vals) {
  if (vals.us_finding === "solid") return vals.us_solid_contour === "smooth";
  if (!["bilocular", "multilocular"].includes(vals.us_finding)) return false;
  if (hasSolid(vals.us_solid_component)) return true;
  // Keep an existing score editable when tissue was corrected to absent but
  // the wall still needs assessment. It can already determine a referral.
  if (
    vals.us_finding === "multilocular" &&
    !vals.us_inner_wall &&
    validColor(vals.us_color_score)
  ) return true;
  return (
    vals.us_finding === "multilocular" &&
    vals.us_solid_component === "none" &&
    vals.us_inner_wall === "smooth" &&
    (diameter(vals.us_size) ?? 0) < 10
  );
}

function solidLesion({
  us_solid_contour: contour,
  us_color_score: cs,
  us_shadowing: shadow,
}) {
  if (contour === "irregular")
    return { grade: 5, reason: "Solid lesion with irregular outer contour" };
  if (contour !== "smooth")
    return { missing: "Select the outer contour of the solid lesion." };
  if (!validColor(cs)) return { missing: "Select the Doppler color score." };
  const reason = "Smooth solid lesion, CS " + cs;
  if (cs === "4") return { grade: 5, reason };
  if (cs === "1") return { grade: 3, reason };
  if (shadow === "yes")
    return { grade: 3, reason: reason + ", broad or diffuse shadowing" };
  if (shadow === "no")
    return { grade: 4, reason: reason + ", no qualifying shadowing" };
  return { missing: "Assess broad or diffuse acoustic shadowing." };
}

function cyst({
  us_finding: type,
  us_solid_component: component,
  us_inner_wall: wall,
  us_size,
  us_color_score: cs,
  us_menopausal: status,
}) {
  if (hasSolid(component)) {
    if (type === "unilocular") {
      const descriptor = componentLabels[component];
      return {
        grade: component === "papillary_4_plus" ? 5 : 4,
        reason: "Unilocular cyst with " + descriptor,
      };
    }
    // FAQ 209: for a septated cyst with solid tissue, color supersedes papillary count.
    const reason = type + " cyst with a solid component";
    if (!validColor(cs))
      return {
        missing:
          "Select the Doppler color score to distinguish US 4 from US 5.",
        minimum: 4,
        reason,
      };
    return {
      grade: ["1", "2"].includes(cs) ? 4 : 5,
      reason: reason + ", CS " + cs,
    };
  }
  const size = diameter(us_size);
  if (component !== "none" || !["smooth", "irregular"].includes(wall)) {
    // These are lower bounds across all compatible rows, not final scores.
    const irregular = wall === "irregular" && type !== "unilocular";
    const highFlow = type === "multilocular" && cs === "4";
    const large = size >= 10;
    const four = irregular || highFlow || (large && type === "multilocular");
    return {
      missing: component !== "none"
        ? "Assess the cyst for a qualifying solid component."
        : "Select the inner wall or septation morphology.",
      ...((four || large) && {
        minimum: four ? 4 : 3,
        reason: irregular
          ? type + " cyst with an irregular wall or septum"
          : highFlow
            ? type + " cyst with CS 4"
            : type + " cyst ≥10 cm",
      }),
    };
  }
  if (wall === "irregular")
    return {
      grade: type === "unilocular" ? 3 : 4,
      reason: type + " cyst, irregular wall or septum",
    };
  const reason = "Smooth " + type + " cyst without solid tissue";
  if (type === "multilocular" && cs === "4" && (!size || size < 10))
    return { grade: 4, reason: reason + ", CS 4" };
  if (!size)
    return { missing: us_size ? sizeCorrection : "Enter a positive largest lesion diameter in cm." };
  const measured = reason + ", " + size + " cm";
  if (size >= 10)
    return { grade: type === "multilocular" ? 4 : 3, reason: measured };
  if (type === "multilocular") {
    if (!validColor(cs)) return { missing: "Select the Doppler color score." };
    return { grade: 3, reason: measured + ", CS " + cs };
  }

  if (size > 3) return { grade: 2, reason: measured, months: 6 };
  if (!["premenopausal", "postmenopausal"].includes(status))
    return { missing: "Select menopausal status." };
  return {
    grade: 2,
    reason: measured + ", " + status,
    months: status === "premenopausal" ? 0 : 12,
  };
}

function management(grade, months, solid) {
  if (grade === 5) return highRisk;
  if (grade === 4)
    return (
      referral +
      " Imaging options include a US specialist if available, MRI with an O-RADS MRI score, or imaging per gynecologic oncologist protocol."
    );
  if (grade === 3) {
    const further = solid
      ? " Also consider a US specialist if available or MRI with an O-RADS MRI score."
      : "";
    return (
      "Gynecologist evaluation. If not surgically excised, consider follow-up US within 6 months." +
      earlier +
      further
    );
  }
  return months
    ? "Follow-up US in " + months + " months." + earlier
    : "No imaging follow-up needed.";
}

// A positive combined answer alone does not establish attribution (note ††).
// Never hide an independently indicated referral while waiting for clarification.
export function assessNonSimpleUS(vals) {
  const { us_finding: finding, peritoneal, us_attribution } = vals;
  if (vals.study_complete !== "yes")
    return { Error: "Confirm whether the study is complete." };
  const positive = peritoneal === "present";
  const attributed = positive && us_attribution === "lesion";
  const unresolved = positive
    ? !attributed && us_attribution !== "other"
    : peritoneal !== "none";
  const findings = {};
  if (positive) {
    findings["Critical Finding"] = "Ascites or peritoneal nodules reported.";
    findings.Attribution = attributed
      ? "Attributed to the adnexal lesion after excluding other causes."
      : unresolved
        ? "Uncertain. Exclude other malignant and nonmalignant causes, especially for ascites with otherwise US 1 or 2 findings."
        : "A separate cause was confirmed for every peritoneal finding. Assess those findings separately.";
  }

  const row =
    finding === "solid"
      ? solidLesion(vals)
      : isCyst(finding)
        ? cyst(vals)
        : {
            missing:
              "Assess the specific subtype in the Classic Benign Lesions table, page 2 of the first reference. If atypical, reassess using other descriptors.",
          };
  const grade = attributed ? 5 : row.grade;
  if (grade !== 5 && (row.missing || unresolved)) {
    const pending = [];
    if (row.missing) pending.push(row.missing);
    if (unresolved)
      pending.push(
        positive
          ? "Resolve attribution before final scoring."
          : "Select peritoneal/omental findings.",
      );
    const minimum = row.minimum ?? row.grade;
    if (!positive && !(minimum >= 3) && finding !== "classic_benign") {
      return { Error: pending.join(" ") };
    }
    return {
      ...findings,
      Reassessment: pending.join(" "),
      ...(minimum >= 3 && {
        Morphology:
          "At least O-RADS US " + minimum + " based on " + row.reason + ".",
        Management: minimum === 4 ? referral : "Gynecologist evaluation.",
      }),
      ...(positive &&
        unresolved && { "If attributable": "O-RADS US 5. " + highRisk }),
      Source:
        finding === "classic_benign"
          ? "ACR O-RADS US v2022, Assessment Categories, pp. 1–2."
          : source,
      _severity: positive || minimum === 4 ? "danger" : "warning",
    };
  }

  const [label, risk, severity] = {
    2: ["Almost Certainly Benign", "<1%", "success"],
    3: ["Low Risk", "1 to <10%", "warning"],
    4: ["Intermediate Risk", "10 to <50%", "danger"],
    5: ["High Risk", "≥50%", "danger"],
  }[grade];
  return {
    "O-RADS Category": "O-RADS US " + grade + " - " + label,
    "Malignancy Risk": risk,
    ...findings,
    ...(row.reason && { Morphology: row.reason }),
    Management: management(grade, row.months, finding === "solid"),
    ...(((grade === 4 &&
      isCyst(finding) &&
      hasSolid(vals.us_solid_component)) ||
      (finding === "solid" && grade < 5)) && {
      "MRI Note":
        "Contrast-enhanced MRI has greater specificity for solid lesions and cysts with solid components.",
    }),
    "Guidance Assumes":
      "Initial exam, average risk and no acute symptoms. Individualize management for clinical factors.",
    Source: source,
    _severity: severity,
  };
}
