// ACR Lung-RADS v2026, pp. 1–2. Use only the selected finding and
// comparison. The form validates the visible choices before scoring.
const descriptors = {
  0: "Inconclusive",
  1: "Negative",
  2: "Likely benign or indolent",
  3: "Low suspicion",
  "4A": "Moderate suspicion",
  "4B": "High suspicion",
  "4X": "Very high suspicion",
};

const routine = {
  1: "Screening CT in 12 months.",
  2: "Screening CT in 12 months.",
  3: "Low-dose CT in 6 months.",
  "4A": "Low-dose CT in 3 months and/or referral for further clinical evaluation.",
};

// Page 2 assigns airway and pure ground-glass nodules a separate 4B
// referral pathway, including escalation to 4X from a lower category.
function diagnostic(solid, type) {
  if (type === "airway" || type === "ground_glass") {
    return "Refer for further clinical evaluation.";
  }
  const pet =
    solid >= 8
      ? "PET/CT is an option given at least 8 mm of solid tissue by mean diameter. "
      : type === "atypical_cyst"
        ? "Consider PET/CT only for a solid nodule or component measuring at least 8 mm. "
        : "";
  return (
    "Move to diagnostic evaluation. " +
    pet +
    "Consider tissue sampling and/or specialist referral. Incorporate clinical assessment, comorbidities, patient preference and estimated cancer risk."
  );
}

function report(v, base, basis, options = {}) {
  const extra = v.suspicious_features && v.suspicious_features !== "none";
  if (extra && !["3", "4A", "4B"].includes(base)) {
    return {
      Error:
        "Reassess the most suspicious finding. Category 4X requires a category 3 or 4 nodule with additional suspicious features. Review unexpected findings before assigning routine screening.",
    };
  }
  const category = extra ? "4X" : base;
  const high = ["4B", "4X"].includes(category);
  const management =
    options.management ??
    routine[category] ??
    diagnostic(options.solid, v.nodule_type);
  const result = {
    "Lung-RADS Category": category,
    "ACR Lung-RADS v2026": descriptors[category],
    Basis: basis,
    Management: management,
    _severity:
      category === "0"
        ? "info"
        : high
          ? "danger"
          : category === "3" ||
              category === "4A" ||
              v.nodule_type === "chronic" ||
              v.significant
            ? "warning"
            : "success",
  };
  if (extra) {
    const feature = {
      spiculation: "spiculation",
      lymphadenopathy: "suspicious lymph nodes",
      other: "additional concerning imaging findings",
    };
    result["Additional suspicion"] =
      "Category " +
      base +
      " with " +
      feature[v.suspicious_features] +
      ". Follow 4B management.";
  }
  if (options.note) result["Clinical context"] = options.note;
  if (high && !options.management) {
    result["Multidisciplinary review"] =
      "Discuss slow growth or uncertain next steps with the multidisciplinary team." +
      (options.solid >= 8 || v.nodule_type === "atypical_cyst"
        ? " If PET/CT is negative, seek multidisciplinary advice before returning to screening. A positive study needs tissue diagnosis and staging."
        : "");
  }
  if (v.significant)
    result.Modifier =
      "S — Handle the significant unrelated finding separately under the applicable incidental findings guidance.";
  result.Scope =
    "Screening CT only. Use the most suspicious finding on the exam. Count follow-up from this examination.";
  return result;
}

const checkStep = {
  Error:
    "Review prior category, timing and interval change before downgrading. Use the stepped pathway if eligible. Otherwise consult the ACR table.",
};

// Table pp. 1–2 and note 6. A prior positive screen needs its own
// follow-up decision even when the current measurements fit category 2.
function stableFinding(v, basis) {
  if (v.prior_ct === "yes" && v.stability_history === "routine")
    return report(
      v,
      "2",
      basis + " Prior category 1 or 2, routine screening confirmed.",
    );
  if (v.prior_ct === "after_zero" && v.stability_history === "infection")
    return report(
      v,
      "2",
      basis + " Infection category 0 reassessed, no outstanding workup.",
    );
  if (v.nodule_type === "airway")
    return {
      Error:
        "Review the prior airway referral and diagnostic workup. Do not apply stepped downgrading to an airway finding.",
    };
  return checkStep;
}

// Notes 2, 3 and 12. Compared with the CT 1–3 months ago, a whole-mm
// increase short of growth can reach a threshold but cannot exceed it.
const checkCrossing = {
  Error:
    "Recheck the 1–3 month comparison. Crossing a threshold without growth requires a 1 mm increase to the cutoff. Compare the rounded measurements with the preceding CT and confirm which component changed. An increase of at least 2 mm meets the growth definition.",
};

const slowReview =
  "For growth over multiple screens below 2 mm in any 12 months, confirm the size and trajectory. Discuss slow-growing 4B findings with the multidisciplinary team.";
function solidNodule(v) {
  const mm = v.solid_size;
  const change = v.solid_change || "baseline";
  const description = "Solid nodule, " + mm + " mm. ";
  const score = (code, basis, note) =>
    report(v, code, description + basis, { solid: mm, note });
  if (v.nodule_type === "perifissural") {
    if (mm >= 10)
      return {
        Error:
          "Juxtapleural category 1 requires less than 10 mm. Assess this nodule under the solid criteria with its comparison history.",
      };
    return score(
      "1",
      "Typical smooth solid juxtapleural morphology without tenting or tethering.",
    );
  }
  switch (change) {
    case "new":
      if (v.prior_ct === "after_zero") {
        return score(
          "2",
          "New solid nodule at 1–3 month follow-up of suspected infection (note 12).",
          "Confirm the short-interval exception and assess all other findings, including the original abnormality. Do not repeat infection category 0.",
        );
      }
      return score(
        mm < 4 ? "2" : mm < 6 ? "3" : mm < 8 ? "4A" : "4B",
        "New since comparison.",
      );
    case "growing":
      if (mm < 2)
        return {
          Error:
            "A current solid nodule below 2 mm cannot have grown by at least 2 mm within 12 months. Review the prior measurement and interval history before assigning growth.",
        };
      return score(
        mm < 8 ? "4A" : "4B",
        "Growth of at least 2 mm within 12 months.",
      );
    case "slow":
      return score(
        mm < 8 ? "2" : "4B",
        "Slow growth over several screens (note 8).",
        slowReview,
      );
    case "stable":
      return mm < 6
        ? stableFinding(v, description + "Stable below 6 mm.")
        : checkStep;
    case "crossed":
      if (mm < 6)
        return {
          Error:
            "Confirm the higher size threshold crossed. The first baseline solid nodule cutoff is 6 mm.",
        };
      if (v.prior_ct === "after_zero" && ![6, 8, 15].includes(mm))
        return checkCrossing;
      break;
    case "baseline":
      break;
    default:
      return checkStep;
  }
  return score(
    mm < 6 ? "2" : mm < 8 ? "3" : mm < 15 ? "4A" : "4B",
    change === "baseline"
      ? "Baseline."
      : "Enlarged across a size threshold (note 3).",
  );
}

function partSolid(v) {
  const total = v.part_solid_total,
    part = v.part_solid_solid;
  if (part > total)
    return {
      Error:
        "The solid component cannot exceed the total nodule diameter. Review both measurements.",
    };
  const description = `Part-solid nodule, ${total} mm total with ${part} mm solid component. `;
  const score = (code, basis, note) =>
    report(v, code, description + basis, { solid: part, note });
  switch (v.part_solid_change) {
    case "new":
      if (total < 6 && part >= 4)
        return {
          Error:
            "Review the apparent overlap with a thoracic radiologist. A new whole part-solid nodule under 6 mm fits the category 3 row (6-month low-dose CT), but a new solid component of at least 4 mm fits 4B (diagnostic evaluation). Verify the prior appearance and measurements before assigning management.",
        };
      if (total < 6)
        return score(
          "3",
          "Entire nodule is new and under 6 mm.",
          "If this is a new solid focus in a pre-existing nodule, use the solid-component pathway instead.",
        );
      return score(
        part < 4 ? "4A" : "4B",
        "New nodule at least 6 mm overall with new solid component.",
      );
    case "new_solid":
    case "growing_solid":
      if (v.part_solid_change === "growing_solid" && part < 2)
        return {
          Error:
            "A current solid component below 2 mm cannot have grown by at least 2 mm within 12 months. Review the prior measurement and interval history before assigning growth.",
        };
      return score(
        part < 4 ? "4A" : "4B",
        v.part_solid_change === "new_solid"
          ? "New solid component."
          : "Growing solid component.",
      );
    case "stable":
      return total < 6
        ? stableFinding(v, description + "Stable below 6 mm total.")
        : checkStep;
    case "slow":
      return part >= 4
        ? score(
            "4B",
            "Slow growth of the solid component (note 8).",
            slowReview,
          )
        : {
            Error:
              "The slow-growth 4B criterion requires a solid component of at least 4 mm. Review the serial measurements and whether a new or growing component or another criterion applies.",
          };
    case "growing_total":
      return {
        Error:
          "Clarify which component changed. Review prior measurements, category and any higher size threshold. Growth of the total alone does not establish growth of the solid component.",
      };
    case "crossed":
      if (total < 6) return checkStep;
      if (v.prior_ct === "after_zero" && total !== 6 && ![6, 8].includes(part))
        return checkCrossing;
      break;
  }
  return score(
    total < 6 ? "2" : part < 6 ? "3" : part < 8 ? "4A" : "4B",
    v.part_solid_change
      ? "Crossed a higher size threshold (note 3)."
      : "Baseline.",
  );
}

function groundGlass(v) {
  const mm = v.ggn_size,
    change = v.ggn_change || "baseline";
  const basis = "Pure ground-glass nodule, " + mm + " mm, " + change + ".";
  if (change === "baseline" || change === "new" || change === "crossed") {
    if (change === "crossed") {
      if (mm < 6) return checkStep;
      if (v.prior_ct === "after_zero" && ![6, 30].includes(mm))
        return checkCrossing;
    }
    return report(v, mm < 6 ? "1" : mm < 30 ? "2" : "3", basis);
  }
  if (mm < 6 || (mm >= 30 && change === "decreased")) return checkStep;
  if (change === "stable" || change === "decreased")
    return stableFinding(
      v,
      basis + " Reassess any new solid focus as part-solid.",
    );
  if (mm >= 30 && change === "growing") {
    return report(v, "4B", basis, {
      management:
        "Refer for clinical evaluation and multidisciplinary discussion of the growing ground-glass nodule.",
    });
  }
  return report(v, "2", basis, {
    note: "If any solid component has developed, reassess under part-solid criteria.",
  });
}

// Screening table pp. 1–2 and notes 4–6, 10–12. The clinician confirms
// the time course or morphology, rather than inferring it from size.
export function scoreScreen(v, selectedLabel) {
  const score = (grade, description, management) =>
    report(v, grade, description, { management });
  if (v.prior_ct === "no_expected")
    return score(
      "0",
      "Awaiting the requested prior CT.",
      "Compare with the prior CT and replace this temporary category when available.",
    );
  if (v.prior_ct === "incomplete")
    return score(
      "0",
      "Lungs incompletely evaluated.",
      "Obtain additional lung cancer screening CT imaging.",
    );
  if (v.prior_ct === "cancer")
    return {
      Error:
        "Diagnosed lung cancer requires staging or surveillance outside screening. Do not apply Lung-RADS.",
    };
  switch (v.nodule_type) {
    case "none":
    case "benign":
    case "resolved":
      return score("1", selectedLabel);
    case "chronic":
      return score(
        "2",
        selectedLabel,
        "Screening CT in 12 months and referral for appropriate clinical evaluation. Check the largest nodule and any more suspicious findings separately.",
      );
    case "infection":
      return score(
        "0",
        selectedLabel,
        "Low-dose CT in 1–3 months. Reassess the most suspicious finding then. Do not assign consecutive infection category 0 results.",
      );
    case "solid":
    case "perifissural":
      return solidNodule(v);
    case "part_solid":
      return partSolid(v);
    case "ground_glass":
      return groundGlass(v);
    case "step":
      return score(
        { three: "2", four_a: "3", four_b: "4A" }[v.step],
        selectedLabel,
      );
    case "airway":
      if (v.airway === "secretions")
        return {
          Error:
            "Air without an underlying soft-tissue nodule favors secretions. Do not classify secretions as an airway nodule. Assess the remaining exam.",
        };
      if (v.airway === "sub") return score("2", selectedLabel);
      if (v.airway === "stable_sub")
        return stableFinding(v, selectedLabel + ".");
      if (v.airway === "proximal") return score("4A", selectedLabel);
      return score(
        "4B",
        selectedLabel,
        v.airway === "persistent"
          ? "Refer for further clinical evaluation, typically bronchoscopy for a persistent proximal airway nodule."
          : "Refer for further clinical evaluation of the growing subsegmental airway nodule.",
      );
    case "atypical_cyst": {
      if (v.cyst_features === "thin")
        return {
          Error:
            "Do not score a simple thin-walled unilocular cyst. Assess the rest of the exam.",
        };
      if (v.cyst_features === "associated")
        return {
          Error:
            "Classify the associated nodule and cyst separately and use the more concerning feature. For a wall-dominant cavity select solid nodule and use the total diameter.",
        };
      const cystGrade = {
        multi: "3",
        cyst_grows: "3",
        becomes_multi: "3",
        thick_wall: "4A",
        multi_grows: "4A",
        multi_ggn: "4A",
        wall_grows: "4B",
        mural: "4B",
        multi_solid: "4B",
      };
      return score(cystGrade[v.cyst_features], selectedLabel);
    }
    default:
      return { Error: "Choose the most suspicious finding." };
  }
}
