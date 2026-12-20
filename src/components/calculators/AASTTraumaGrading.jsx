/**
 * AAST Trauma Grading Calculator
 * American Association for the Surgery of Trauma Organ Injury Scale
 *
 * Standardized grading system for solid organ injuries (liver, spleen, kidney, pancreas)
 * based on imaging findings. Used to guide management decisions in trauma.
 *
 * Kidney supports both 2018 and 2025 OIS revisions (version selector).
 * Pancreas uses 2024 OIS revision (ductal integrity as primary grading determinant).
 *
 * Grade-advance modifiers (docs/evidence/aast-injury-modifiers.md):
 * - Liver and spleen 2018: multiple grade I-II injuries advance one grade (max III)
 *   (Kozar 2018, Tables 1-2 notes).
 * - Kidney 2018: bilateral renal injuries advance one grade (max III); several
 *   injuries in one kidney take the highest grade (Kozar 2018, Table 3 notes).
 * - Pancreas 2024: the 1990 AAST pancreas scale's multiple-injury advance (max III)
 *   is kept; whether the 2024 revision keeps it is not verified.
 * - Kidney 2025 (also the default): use the highest injury in each kidney
 *   separately. No advance for multiple or bilateral injuries (Jeon, Table 1).
 * Hidden or stale checkbox values never change the grade on a path that does not
 * use them.
 *
 * Primary Sources:
 * - Kozar RA, et al. J Trauma Acute Care Surg. 2018;85(6):1119-1122 (2018 AAST-OIS Update)
 * - Keihani S, et al. J Trauma Acute Care Surg. 2025;98(3):448-451 (2025 Kidney OIS Update)
 * - Notrica DM, et al. J Trauma Acute Care Surg. 2025;98(3):442-447 (2024 Pancreas OIS Update)
 * - Santo IDE, et al. RadioGraphics. 2023;43(9):e230040 (Imaging Review)
 * - Coccolini F, et al. World J Emerg Surg. 2020;15:24 (WSES Liver Guidelines)
 */

export const AASTTraumaGrading = {
  id: "aast-trauma-grading",
  category: "Trauma",
  name: "AAST Trauma Grading",
  desc: "AAST-OIS solid organ injury grading for liver, spleen, kidney, and pancreas trauma",
  guidelineVersion: "AAST OIS 2018/2025",
  keywords: [
    "trauma",
    "organ injury",
    "spleen injury",
    "liver injury",
    "kidney injury",
    "pancreas injury",
    "pancreatic trauma",
    "pancreatic duct",
  ],
  tags: ["Trauma", "Emergency", "Abdominal"],
  metaDesc:
    "Free AAST Trauma Grading Calculator. AAST-OIS for liver, spleen, kidney (2018/2025), and pancreas (2024) injury grading. CT-based classification with management guidelines.",

  info: {
    text: `The AAST Organ Injury Scale (OIS) is the standard grading system for solid organ trauma. Supports liver, spleen, kidney (2018/2025), and pancreas (2024 revision).

GRADING SYSTEM (Grades I-V):
• Grade I: Minor injury (subcapsular hematoma <10%, capsular tear <1 cm)
• Grade II: Moderate injury (hematoma 10-50%, laceration 1-3 cm)
• Grade III: Serious injury (large hematoma, deep laceration, contained bleeding)
• Grade IV: Severe injury (parenchymal disruption, segmental vessel injury)
• Grade V: Critical injury (massive disruption, hilar/main vessel injury)

PANCREAS (2024 Revision):
• Ductal integrity is the PRIMARY grading determinant
• Location (head vs. body/tail) differentiates Grade III from IV
• Head lacerations without duct injury reclassified from Grade IV to Grade II

GRADE-ADVANCE MODIFIERS (AAST OIS table notes):
• Liver and spleen: multiple grade I–II injuries advance one grade, up to Grade III
• Kidney (2018 scale): bilateral renal injuries advance one grade, up to Grade III
• Pancreas: the 1990 scale's multiple-injury advance is kept, up to Grade III, until the 2024 revision's notes are verified
• Kidney (2025 scale, default): grade each kidney separately by its highest injury without an increase for multiple injuries.

MANAGEMENT PRINCIPLES (WSES Guidelines):
• Hemodynamic stability is the PRIMARY determinant of management
• Anatomic grade alone does NOT dictate operative vs. non-operative management
• Low-grade injuries (I-II): Usually non-operative
• Higher grades (III-V): May still be managed non-operatively if hemodynamically stable`,
    link: {
      label: "View 2018 AAST-OIS Update",
      url: "https://doi.org/10.1097/TA.0000000000002058",
    },
  },

  fields: [
    // ORGAN SELECTION
    {
      id: "organ",
      label: "Injured Organ",
      clearOnChange: ["kidney_2018_exclusions_confirmed"],
      type: "radio",
      opts: [
        { value: "liver", label: "Liver" },
        { value: "spleen", label: "Spleen" },
        { value: "kidney", label: "Kidney" },
        { value: "pancreas", label: "Pancreas" },
      ],
    },

    // KIDNEY VERSION SELECTOR
    {
      id: "kidney_ois_version",
      label: "Kidney OIS Version",
      clearOnChange: ["kidney_2018_exclusions_confirmed"],
      subLabel:
        "Default 2025. Grade one kidney at a time using its highest injury. Reset before grading the other side. In 2018 only, bilateral injuries advance one grade up to Grade III.",
      type: "radio",
      showIf: (vals) => vals.organ === "kidney",
      opts: [
        { value: "2025", label: "2025 Revision (Keihani et al.)" },
        { value: "2018", label: "2018 Revision (Kozar et al.)" },
      ],
    },

    // ============================================
    // LIVER FIELDS
    // ============================================
    {
      id: "liver_hematoma",
      label: "Liver Hematoma",
      type: "radio",
      showIf: (vals) => vals.organ === "liver",
      opts: [
        { value: "none", label: "None" },
        {
          value: "subcapsular_lt10",
          label: "Subcapsular, <10% surface area (Grade I)",
        },
        {
          value: "subcapsular_10_50",
          label: "Subcapsular, 10-50% surface area (Grade II)",
        },
        {
          value: "intraparenchymal_lt10",
          label: "Intraparenchymal, <10 cm diameter (Grade II)",
        },
        {
          value: "subcapsular_gt50",
          label: "Subcapsular, >50% surface area (Grade III)",
        },
        {
          value: "ruptured_subcapsular",
          label: "Ruptured subcapsular or parenchymal hematoma (Grade III)",
        },
        {
          value: "intraparenchymal_gt10",
          label: "Intraparenchymal hematoma >10 cm (Grade III)",
        },
      ],
    },

    {
      id: "liver_laceration",
      label: "Liver Laceration",
      type: "radio",
      showIf: (vals) => vals.organ === "liver",
      opts: [
        { value: "none", label: "None" },
        {
          value: "capsular_lt1cm",
          label: "Capsular tear, <1 cm parenchymal depth (Grade I)",
        },
        {
          value: "1_3cm",
          label: "1-3 cm parenchymal depth, ≤10 cm length (Grade II)",
        },
        { value: "gt3cm", label: ">3 cm parenchymal depth (Grade III)" },
        {
          value: "disruption_25_75",
          label: "Parenchymal disruption 25-75% of hepatic lobe (Grade IV)",
        },
        {
          value: "disruption_gt75",
          label: "Parenchymal disruption >75% of hepatic lobe (Grade V)",
        },
      ],
    },

    {
      id: "liver_vascular",
      label: "Liver Vascular Injury",
      type: "radio",
      showIf: (vals) => vals.organ === "liver",
      opts: [
        { value: "none", label: "None" },
        {
          value: "contained",
          label:
            "Active bleeding contained within liver parenchyma (Grade III)",
        },
        {
          value: "free_peritoneum",
          label:
            "Active bleeding extending beyond liver into peritoneum (Grade IV)",
        },
        {
          value: "juxtahepatic",
          label:
            "Juxtahepatic venous injury (retrohepatic IVC/central major hepatic veins) (Grade V)",
        },
      ],
    },

    {
      id: "liver_major_vein",
      label: "Major Hepatic Vein or IVC Injury",
      type: "checkbox",
      subLabel: "Injury to retrohepatic IVC or central hepatic veins → Grade V",
      showIf: (vals) => vals.organ === "liver",
    },

    // ============================================
    // SPLEEN FIELDS
    // ============================================
    {
      id: "spleen_hematoma",
      label: "Spleen Hematoma",
      type: "radio",
      showIf: (vals) => vals.organ === "spleen",
      opts: [
        { value: "none", label: "None" },
        {
          value: "subcapsular_lt10",
          label: "Subcapsular, <10% surface area (Grade I)",
        },
        {
          value: "subcapsular_10_50",
          label: "Subcapsular, 10-50% surface area (Grade II)",
        },
        {
          value: "intraparenchymal_lt5",
          label: "Intraparenchymal, <5 cm diameter (Grade II)",
        },
        {
          value: "subcapsular_gt50",
          label: "Subcapsular, >50% surface area (Grade III)",
        },
        {
          value: "intraparenchymal_gte5",
          label: "Intraparenchymal hematoma ≥5 cm or expanding (Grade III)",
        },
        {
          value: "ruptured",
          label:
            "Ruptured subcapsular or intraparenchymal hematoma (Grade III)",
        },
      ],
    },

    {
      id: "spleen_laceration",
      label: "Spleen Laceration",
      type: "radio",
      showIf: (vals) => vals.organ === "spleen",
      opts: [
        { value: "none", label: "None" },
        {
          value: "capsular_lt1cm",
          label: "Capsular tear, <1 cm parenchymal depth (Grade I)",
        },
        {
          value: "1_3cm",
          label: "1-3 cm parenchymal depth (Grade II)",
        },
        { value: "gt3cm", label: ">3 cm parenchymal depth (Grade III)" },
        {
          value: "segmental_gt25",
          label:
            "Laceration involving segmental or hilar vessels with >25% devascularization (Grade IV)",
        },
        { value: "shattered", label: "Shattered spleen (Grade V)" },
      ],
    },

    {
      id: "spleen_vascular",
      label: "Spleen Vascular Injury",
      type: "radio",
      showIf: (vals) => vals.organ === "spleen",
      opts: [
        { value: "none", label: "None" },
        {
          value: "psa_avf",
          label: "Pseudoaneurysm or arteriovenous fistula (Grade IV)",
        },
        {
          value: "contained",
          label: "Active bleeding confined within splenic capsule (Grade IV)",
        },
        {
          value: "free_peritoneum",
          label:
            "Active bleeding extending beyond spleen into peritoneum (Grade V)",
        },
        {
          value: "hilar_devascularized",
          label:
            "Hilar vascular injury with complete splenic devascularization (Grade V)",
        },
      ],
    },

    // ============================================
    // KIDNEY FIELDS — 2025 Revision (Keihani et al.)
    // Active bleeding is the primary Grade III↔IV differentiator
    // ============================================
    {
      id: "kidney_hematoma",
      label: "Kidney Hematoma/Contusion",
      subLabel:
        "Measure HRD perpendicular to the renal border on axial CT, using the thickest part of the renal hematoma within the kidney’s upper and lower limits. Exclude thin extensions and bleeding from other organs.",
      type: "radio",
      showIf: (vals) =>
        vals.organ === "kidney" && vals.kidney_ois_version !== "2018",
      opts: [
        { value: "none", label: "None" },
        { value: "contusion", label: "Contusion (Grade I if isolated)" },
        {
          value: "subcapsular_lt3_5",
          label:
            "Subcapsular hematoma <3.5 cm without active bleeding (Grade I)",
        },
        {
          value: "perinephric_hrd_lt3_5",
          label:
            "Perinephric hematoma, HRD <3.5 cm without active bleeding (Grade II)",
        },
        {
          value: "hrd_gte3_5",
          label:
            "Hematoma rim distance (HRD) ≥3.5 cm without active bleeding (Grade III)",
        },
        {
          value: "pararenal_extension",
          label: "Pararenal hematoma extension (Grade IV)",
        },
      ],
    },

    {
      id: "kidney_laceration",
      label: "Kidney Laceration",
      subLabel:
        "Use the longest length on one axial image. Multifragmentation requires at least three injured parenchymal segments separated by blood or fluid.",
      type: "radio",
      showIf: (vals) =>
        vals.organ === "kidney" && vals.kidney_ois_version !== "2018",
      opts: [
        { value: "none", label: "None" },
        {
          value: "lt2_5cm",
          label:
            "Laceration <2.5 cm (Grade II if isolated, without collecting system injury or leak)",
        },
        {
          value: "gte2_5cm_no_cs",
          label:
            "Laceration ≥2.5 cm (Grade III if isolated)",
        },
        {
          value: "into_collecting",
          label: "Laceration extending into collecting system (Grade III)",
        },
        {
          value: "upj_disruption",
          label: "Complete or near-complete UPJ disruption (Grade IV)",
        },
        {
          value: "shattered",
          label: "Multifragmented kidney (Grade IV-V)",
        },
      ],
    },

    {
      id: "kidney_upj_disruption",
      label:
        "Complete or near-complete UPJ disruption also present",
      subLabel:
        "Confirm complete or near-complete UPJ disruption when it coexists with the selected 2025 kidney injury; this preserves the separate avulsion warning without replacing the highest injury.",
      type: "checkbox",
      showIf: (vals) =>
        vals.organ === "kidney" && vals.kidney_ois_version !== "2018",
    },

    {
      id: "kidney_urinary_extrav",
      label: "Urinary Extravasation on delayed excretory phase",
      type: "checkbox",
      subLabel: "Contrast extravasation on delayed excretory phase",
      showIf: (vals) =>
        vals.organ === "kidney" && vals.kidney_ois_version !== "2018",
    },

    {
      id: "kidney_vascular",
      label: "Kidney Vascular Injury",
      subLabel:
        "If there is active bleeding elsewhere in this kidney, select the applicable bleeding injury. A contained lesion alone does not establish the bleeding status of the entire kidney.",
      type: "radio",
      showIf: (vals) =>
        vals.organ === "kidney" && vals.kidney_ois_version !== "2018",
      opts: [
        { value: "none", label: "No vascular injury and no active renal bleeding" },
        {
          value: "psa_avf",
          label: "Contained PSA or AVF (Grade III at this site)",
        },
        {
          value: "psa_avf_no_bleed",
          label:
            "Contained PSA or AVF, no active bleeding in this kidney (Grade III)",
        },
        {
          value: "active_from_kidney",
          label: "Active bleeding from kidney (Grade IV)",
        },
        {
          value: "active_beyond_gerota",
          label: "Active bleeding extending beyond Gerota fascia (Grade IV)",
        },
        {
          value: "main_vessel",
          label:
            "Main renal artery or vein laceration or transection with active bleeding (Grade V)",
        },
      ],
    },

    {
      id: "kidney_infarction",
      label: "Kidney Infarction",
      type: "radio",
      showIf: (vals) =>
        vals.organ === "kidney" && vals.kidney_ois_version !== "2018",
      opts: [
        { value: "none", label: "None" },
        {
          value: "partial",
          label: "Partial/segmental infarction (Grade III)",
        },
        {
          value: "complete_no_bleed",
          label:
            "Complete/near-complete infarction without active bleeding (Grade IV)",
        },
        {
          value: "complete_with_bleed",
          label:
            "Complete/near-complete infarction with active bleeding (Grade V)",
        },
      ],
    },

    // ============================================
    // KIDNEY FIELDS — 2018 Revision (Kozar et al.)
    // ============================================
    {
      id: "kidney_2018_hematoma",
      label: "Kidney Hematoma/Contusion",
      type: "radio",
      showIf: (vals) =>
        vals.organ === "kidney" && vals.kidney_ois_version === "2018",
      opts: [
        { value: "none", label: "None" },
        {
          value: "contusion",
          label: "Subcapsular hematoma and/or parenchymal contusion (Grade I)",
        },
        {
          value: "perirenal_gerota",
          label: "Perirenal hematoma confined to Gerota fascia (Grade II)",
        },
      ],
    },

    {
      id: "kidney_2018_laceration",
      label: "Kidney Laceration",
      clearOnChange: ["kidney_2018_exclusions_confirmed"],
      type: "radio",
      showIf: (vals) =>
        vals.organ === "kidney" && vals.kidney_ois_version === "2018",
      opts: [
        { value: "none", label: "None" },
        {
          value: "lte1cm",
          label:
            "≤1 cm parenchymal depth (Grade II if no urinary extravasation)",
        },
        {
          value: "gt1cm_no_cs",
          label:
            ">1 cm depth (Grade III if no collecting system rupture or urinary extravasation)",
        },
        {
          value: "into_collecting",
          label: "Into collecting system with urinary extravasation (Grade IV)",
        },
        {
          value: "renal_pelvis_upj",
          label: "Into renal pelvis and/or complete UPJ disruption (Grade IV)",
        },
        {
          value: "shattered",
          label:
            "Shattered kidney with loss of identifiable parenchymal anatomy (Grade V)",
        },
      ],
    },

    {
      id: "kidney_2018_urinary_extrav",
      label: "Urinary Extravasation on delayed excretory phase",
      clearOnChange: ["kidney_2018_exclusions_confirmed"],
      type: "checkbox",
      subLabel:
        "Excreted contrast leaking outside the collecting system on delayed (excretory) phase → Grade IV",
      showIf: (vals) =>
        vals.organ === "kidney" && vals.kidney_ois_version === "2018",
    },

    {
      id: "kidney_2018_exclusions_confirmed",
      label:
        "Delayed images confirm no urinary extravasation and, for depth >1 cm, no collecting system rupture",
      type: "checkbox",
      showIf: (vals) =>
        vals.organ === "kidney" &&
        vals.kidney_ois_version === "2018" &&
        ["lte1cm", "gt1cm_no_cs"].includes(vals.kidney_2018_laceration) &&
        !vals.kidney_2018_urinary_extrav,
    },

    {
      id: "kidney_2018_vascular",
      label: "Kidney Vascular Injury",
      type: "radio",
      showIf: (vals) =>
        vals.organ === "kidney" && vals.kidney_ois_version === "2018",
      opts: [
        { value: "none", label: "None" },
        {
          value: "contained_gerota",
          label:
            "Vascular injury or active bleeding contained within Gerota fascia (Grade III)",
        },
        {
          value: "segmental_no_bleed",
          label: "Segmental renal artery/vein injury (Grade IV)",
        },
        {
          value: "active_beyond_gerota",
          label:
            "Active bleeding extending beyond Gerota fascia into retroperitoneum (Grade IV)",
        },
        {
          value: "main_vessel",
          label:
            "Main renal artery or vein laceration or avulsion of hilum (Grade V)",
        },
      ],
    },

    {
      id: "kidney_2018_infarction",
      label: "Kidney Infarction",
      type: "radio",
      showIf: (vals) =>
        vals.organ === "kidney" && vals.kidney_ois_version === "2018",
      opts: [
        { value: "none", label: "None" },
        {
          value: "segmental_complete_no_bleed",
          label:
            "Segmental or complete kidney infarction without active bleeding (Grade IV)",
        },
        {
          value: "devascularized_with_bleed",
          label: "Devascularized kidney with active bleeding (Grade V)",
        },
      ],
    },

    // Kidney 2018 table note: the kidney's advance trigger is bilateral injury
    // (not multiple injuries in one kidney, which take the highest grade).
    {
      id: "kidney_2018_bilateral",
      label: "Bilateral Renal Injuries",
      type: "checkbox",
      subLabel:
        "Both kidneys injured: advance one grade, up to Grade III (2018 kidney OIS)",
      showIf: (vals) =>
        vals.organ === "kidney" && vals.kidney_ois_version === "2018",
    },

    // ============================================
    // PANCREAS FIELDS — 2024 Revision (Notrica et al.)
    // Ductal integrity is the primary grading determinant
    // ============================================
    {
      id: "pancreas_parenchymal",
      label: "Pancreatic Parenchymal Injury",
      type: "radio",
      showIf: (vals) => vals.organ === "pancreas",
      opts: [
        { value: "none", label: "None" },
        {
          value: "minor_contusion",
          label: "Minor contusion without duct injury (Grade I)",
        },
        {
          value: "superficial_laceration",
          label: "Superficial laceration without duct injury (Grade I)",
        },
        {
          value: "major_contusion",
          label:
            "Major contusion without duct injury or tissue loss (Grade II)",
        },
        {
          value: "major_laceration",
          label: "Major laceration without duct injury (Grade II)",
        },
      ],
    },

    {
      id: "pancreas_duct",
      label: "Pancreatic Duct Injury",
      subLabel: "Ductal integrity is the primary determinant of injury grade",
      type: "radio",
      showIf: (vals) => vals.organ === "pancreas",
      opts: [
        { value: "none", label: "No duct injury" },
        {
          value: "deep_no_interrogation",
          label:
            "Deep parenchymal injury without ductal interrogation (subgrade a)",
        },
        {
          value: "partial",
          label: "Partial ductal injury (subgrade b)",
        },
        {
          value: "complete_transection",
          label: "Complete ductal transection (subgrade c)",
        },
      ],
    },

    {
      id: "pancreas_duct_location",
      label: "Location of Duct Injury",
      subLabel: "Neck/body/tail = Grade III; Head = Grade IV",
      type: "radio",
      showIf: (vals) =>
        vals.organ === "pancreas" &&
        vals.pancreas_duct &&
        vals.pancreas_duct !== "none",
      opts: [
        {
          value: "body_tail",
          label: "Neck/body/tail (left of portal vein/SMV) — Grade III",
        },
        {
          value: "head",
          label: "Head (right of portal vein/SMV) — Grade IV",
        },
      ],
    },

    {
      id: "pancreas_destructive",
      label: "Destructive Pancreatic Head Injury",
      type: "checkbox",
      subLabel:
        "Pancreatic head destruction with nonviable parenchyma (2024 revision) → Grade V",
      showIf: (vals) => vals.organ === "pancreas",
    },

    // ============================================
    // Multiple injuries increase the grade only for liver, spleen and
    // the retained historical pancreas rule. Neither kidney revision uses it.
    // ============================================
    {
      id: "multiple_injuries",
      label: "Multiple Injuries in Same Organ",
      type: "checkbox",
      subLabel:
        "Multiple grade I–II injuries: advance one grade, up to Grade III",
      showIf: (vals) =>
        vals.organ === "liver" ||
        vals.organ === "spleen" ||
        vals.organ === "pancreas",
    },
  ],

  compute: (vals) => {
    const {
      organ = "",
      liver_hematoma = "",
      liver_laceration = "",
      liver_vascular = "",
      liver_major_vein = false,
      spleen_hematoma = "",
      spleen_laceration = "",
      spleen_vascular = "",
      // 2025 kidney fields
      kidney_ois_version = "",
      kidney_hematoma = "",
      kidney_laceration = "",
      kidney_urinary_extrav = false,
      kidney_upj_disruption = false,
      kidney_vascular = "",
      kidney_infarction = "",
      // 2018 kidney fields
      kidney_2018_hematoma = "",
      kidney_2018_laceration = "",
      kidney_2018_urinary_extrav = false,
      kidney_2018_exclusions_confirmed = false,
      kidney_2018_vascular = "",
      kidney_2018_infarction = "",
      kidney_2018_bilateral = false,
      // pancreas fields
      pancreas_parenchymal = "",
      pancreas_duct = "",
      pancreas_duct_location = "",
      pancreas_destructive = false,
      multiple_injuries = false,
    } = vals;

    if (!organ) {
      return {
        Error: "Please select the injured organ to calculate the AAST grade.",
      };
    }

    const urinaryLeak =
      kidney_ois_version === "2018"
        ? kidney_2018_urinary_extrav
        : kidney_urinary_extrav;
    const confirmed2025Upj =
      organ === "kidney" &&
      kidney_ois_version !== "2018" &&
      kidney_upj_disruption === true;
    const renalAvulsion =
      organ === "kidney" &&
      (kidney_ois_version === "2018"
        ? kidney_2018_laceration === "renal_pelvis_upj"
        : kidney_laceration === "upj_disruption" || confirmed2025Upj);
    const renalAvulsionEdition = kidney_ois_version === "2018" ? "2018" : "2025";
    const renalAvulsionWarning = renalAvulsion
      ? `Suspected renal pelvis or proximal ureteral avulsion (${renalAvulsionEdition} kidney OIS) warrants prompt intervention. Involve urology and trauma surgery. Choose endoscopic or open management according to the clinical scenario.`
      : "";
    const withRenalAvulsionWarning = (message) =>
      renalAvulsion ? `${message} ${renalAvulsionWarning}` : message;
    if (organ === "kidney") {
      if (!["", "2018", "2025"].includes(kidney_ois_version)) {
        return { Error: "Select the 2018 or 2025 kidney OIS revision." };
      }
      if (typeof urinaryLeak !== "boolean") {
        return {
          Error: withRenalAvulsionWarning(
            "Check urinary extravasation for the selected kidney revision.",
          ),
        };
      }
    }

    let grade = 0;
    let gradeFindings = [];
    let gradeDescription = "";
    // Description table of the organ/version path; read after any grade advance.
    let gradeDescriptions = {};

    // ============================================
    // LIVER GRADING
    // ============================================
    if (organ === "liver") {
      if (liver_major_vein || liver_vascular === "juxtahepatic") {
        grade = Math.max(grade, 5);
        gradeFindings.push(
          "Juxtahepatic venous injury (retrohepatic IVC/central hepatic veins)",
        );
      }

      if (liver_laceration === "disruption_gt75") {
        grade = Math.max(grade, 5);
        gradeFindings.push("Parenchymal disruption >75% of hepatic lobe");
      } else if (liver_laceration === "disruption_25_75") {
        grade = Math.max(grade, 4);
        gradeFindings.push("Parenchymal disruption 25-75% of hepatic lobe");
      } else if (liver_laceration === "gt3cm") {
        grade = Math.max(grade, 3);
        gradeFindings.push(">3 cm parenchymal depth laceration");
      } else if (liver_laceration === "1_3cm") {
        grade = Math.max(grade, 2);
        gradeFindings.push("1-3 cm parenchymal depth laceration");
      } else if (liver_laceration === "capsular_lt1cm") {
        grade = Math.max(grade, 1);
        gradeFindings.push("Capsular tear <1 cm depth");
      }

      if (liver_vascular === "free_peritoneum") {
        grade = Math.max(grade, 4);
        gradeFindings.push(
          "Active bleeding extending beyond liver into peritoneum",
        );
      } else if (liver_vascular === "contained") {
        grade = Math.max(grade, 3);
        gradeFindings.push("Active bleeding contained within liver parenchyma");
      }

      if (
        liver_hematoma === "subcapsular_gt50" ||
        liver_hematoma === "ruptured_subcapsular" ||
        liver_hematoma === "intraparenchymal_gt10"
      ) {
        grade = Math.max(grade, 3);
        if (liver_hematoma === "subcapsular_gt50") {
          gradeFindings.push("Subcapsular hematoma >50% surface area");
        } else if (liver_hematoma === "ruptured_subcapsular") {
          gradeFindings.push("Ruptured subcapsular/parenchymal hematoma");
        } else {
          gradeFindings.push("Intraparenchymal hematoma >10 cm");
        }
      } else if (
        liver_hematoma === "subcapsular_10_50" ||
        liver_hematoma === "intraparenchymal_lt10"
      ) {
        grade = Math.max(grade, 2);
        if (liver_hematoma === "subcapsular_10_50") {
          gradeFindings.push("Subcapsular hematoma 10-50% surface area");
        } else {
          gradeFindings.push("Intraparenchymal hematoma <10 cm");
        }
      } else if (liver_hematoma === "subcapsular_lt10") {
        grade = Math.max(grade, 1);
        gradeFindings.push("Subcapsular hematoma <10% surface area");
      }

      const liverGrades = {
        1: "Minor - Subcapsular hematoma <10% or capsular tear <1 cm",
        2: "Moderate - Subcapsular 10-50% or laceration 1-3 cm",
        3: "Serious - Large hematoma or deep laceration or contained bleeding",
        4: "Severe - Major lobe disruption or intraperitoneal bleeding",
        5: "Critical - Massive disruption or juxtahepatic venous injury",
      };
      gradeDescriptions = liverGrades;
    }

    // ============================================
    // SPLEEN GRADING
    // ============================================
    else if (organ === "spleen") {
      if (
        spleen_vascular === "free_peritoneum" ||
        spleen_vascular === "hilar_devascularized"
      ) {
        grade = Math.max(grade, 5);
        if (spleen_vascular === "free_peritoneum") {
          gradeFindings.push(
            "Active bleeding extending beyond spleen into peritoneum",
          );
        } else {
          gradeFindings.push(
            "Hilar vascular injury with complete devascularization",
          );
        }
      } else if (
        spleen_vascular === "psa_avf" ||
        spleen_vascular === "contained"
      ) {
        grade = Math.max(grade, 4);
        if (spleen_vascular === "psa_avf") {
          gradeFindings.push("Pseudoaneurysm or AV fistula");
        } else {
          gradeFindings.push("Active bleeding confined within splenic capsule");
        }
      }

      if (spleen_laceration === "shattered") {
        grade = Math.max(grade, 5);
        gradeFindings.push("Shattered spleen");
      } else if (spleen_laceration === "segmental_gt25") {
        grade = Math.max(grade, 4);
        gradeFindings.push(
          "Segmental/hilar vessel injury with >25% devascularization",
        );
      } else if (spleen_laceration === "gt3cm") {
        grade = Math.max(grade, 3);
        gradeFindings.push(">3 cm parenchymal depth laceration");
      } else if (spleen_laceration === "1_3cm") {
        grade = Math.max(grade, 2);
        gradeFindings.push("1-3 cm parenchymal depth laceration");
      } else if (spleen_laceration === "capsular_lt1cm") {
        grade = Math.max(grade, 1);
        gradeFindings.push("Capsular tear <1 cm depth");
      }

      if (
        spleen_hematoma === "subcapsular_gt50" ||
        spleen_hematoma === "intraparenchymal_gte5" ||
        spleen_hematoma === "ruptured"
      ) {
        grade = Math.max(grade, 3);
        if (spleen_hematoma === "subcapsular_gt50") {
          gradeFindings.push("Subcapsular hematoma >50% surface area");
        } else if (spleen_hematoma === "intraparenchymal_gte5") {
          gradeFindings.push("Intraparenchymal hematoma ≥5 cm");
        } else {
          gradeFindings.push("Ruptured subcapsular/intraparenchymal hematoma");
        }
      } else if (
        spleen_hematoma === "subcapsular_10_50" ||
        spleen_hematoma === "intraparenchymal_lt5"
      ) {
        grade = Math.max(grade, 2);
        if (spleen_hematoma === "subcapsular_10_50") {
          gradeFindings.push("Subcapsular hematoma 10-50% surface area");
        } else {
          gradeFindings.push("Intraparenchymal hematoma <5 cm");
        }
      } else if (spleen_hematoma === "subcapsular_lt10") {
        grade = Math.max(grade, 1);
        gradeFindings.push("Subcapsular hematoma <10% surface area");
      }

      const spleenGrades = {
        1: "Minor - Subcapsular hematoma <10% or capsular tear <1 cm",
        2: "Moderate - Subcapsular 10-50% or laceration 1-3 cm",
        3: "Serious - Large hematoma or deep laceration",
        4: "Severe - Vascular injury (PSA/AVF) or >25% devascularization",
        5: "Critical - Shattered spleen or hilar avulsion or free bleeding",
      };
      gradeDescriptions = spleenGrades;
    }

    // ============================================
    // KIDNEY GRADING — 2025 Revision (Keihani et al.)
    // Active bleeding is the primary Grade III↔IV differentiator
    // ============================================
    else if (organ === "kidney" && kidney_ois_version !== "2018") {
      // Jeon, Table 1. Bleeding distinguishes grades IV and V in a
      // multifragmented kidney or complete/near-complete infarction.
      const activeBleeding = [
        "main_vessel",
        "active_from_kidney",
        "active_beyond_gerota",
      ].includes(kidney_vascular);
      // A contained lesion excludes active bleeding only at that site.
      const noActiveBleeding = ["none", "psa_avf_no_bleed"].includes(
        kidney_vascular,
      );
      const infarctWithBleeding = kidney_infarction === "complete_with_bleed";
      const infarctWithoutBleeding = kidney_infarction === "complete_no_bleed";
      const hasUpjDisruption =
        kidney_laceration === "upj_disruption" || confirmed2025Upj;
      if (
        (activeBleeding && infarctWithoutBleeding) ||
        (noActiveBleeding && infarctWithBleeding)
      ) {
        return {
          Error: withRenalAvulsionWarning(
            "Conflicting bleeding findings. Escalate possible active bleeding to the trauma team immediately and reconcile the vascular and infarction entries.",
          ),
        };
      }
      if (
        kidney_laceration === "shattered" &&
        !activeBleeding &&
        !noActiveBleeding &&
        !infarctWithBleeding &&
        !infarctWithoutBleeding
      ) {
        return {
          Error: withRenalAvulsionWarning(
            "Check Kidney Vascular Injury for active bleeding. Multifragmentation is grade IV without active bleeding and grade V with it. Seek urgent trauma assessment.",
          ),
        };
      }

      // VASCULAR
      if (kidney_vascular === "main_vessel") {
        grade = Math.max(grade, 5);
        gradeFindings.push(
          "Main renal artery/vein laceration or transection with active bleeding",
        );
      } else if (
        kidney_vascular === "active_from_kidney" ||
        kidney_vascular === "active_beyond_gerota"
      ) {
        grade = Math.max(grade, 4);
        if (kidney_vascular === "active_from_kidney") {
          gradeFindings.push("Active bleeding from kidney");
        } else {
          gradeFindings.push("Active bleeding extending beyond Gerota fascia");
        }
      } else if (["psa_avf", "psa_avf_no_bleed"].includes(kidney_vascular)) {
        grade = Math.max(grade, 3);
        gradeFindings.push(
          noActiveBleeding
            ? "Contained PSA/AVF without active bleeding in this kidney"
            : "Contained PSA/AVF without active bleeding at that site",
        );
      }

      // INFARCTION
      if (kidney_infarction === "complete_with_bleed") {
        grade = Math.max(grade, 5);
        gradeFindings.push(
          "Complete/near-complete infarction with active bleeding",
        );
      } else if (kidney_infarction === "complete_no_bleed") {
        grade = Math.max(grade, 4);
        gradeFindings.push(
          "Complete/near-complete infarction without active bleeding",
        );
      } else if (kidney_infarction === "partial") {
        grade = Math.max(grade, 3);
        gradeFindings.push("Partial/segmental infarction");
      }

      // LACERATION
      if (kidney_laceration === "shattered") {
        if (activeBleeding || infarctWithBleeding) {
          grade = Math.max(grade, 5);
          gradeFindings.push("Multifragmented kidney with active bleeding");
        } else {
          grade = Math.max(grade, 4);
          gradeFindings.push("Multifragmented kidney without active bleeding");
        }
      } else if (kidney_laceration === "upj_disruption") {
        grade = Math.max(grade, 4);
        gradeFindings.push("Complete or near-complete UPJ disruption");
      } else if (
        kidney_laceration === "into_collecting" ||
        kidney_laceration === "gte2_5cm_no_cs"
      ) {
        grade = Math.max(grade, 3);
        if (kidney_laceration === "into_collecting") {
          gradeFindings.push("Laceration extending into collecting system");
        } else {
          gradeFindings.push("Laceration ≥2.5 cm");
        }
      } else if (kidney_laceration === "lt2_5cm") {
        grade = Math.max(grade, 2);
        gradeFindings.push("Laceration <2.5 cm");
      }

      // The additional confirmation field allows UPJ disruption to coexist with
      // multifragmentation. Keep both findings: the 2025 table grades the kidney
      // by its highest injury (Grade V for multifragmentation with active bleeding)
      // while the UPJ finding retains its separate avulsion warning.
      if (hasUpjDisruption && kidney_laceration !== "upj_disruption") {
        grade = Math.max(grade, 4);
        gradeFindings.push("Complete or near-complete UPJ disruption");
      }

      // HEMATOMA
      if (kidney_hematoma === "pararenal_extension") {
        grade = Math.max(grade, 4);
        gradeFindings.push("Pararenal hematoma extension");
      } else if (kidney_hematoma === "hrd_gte3_5") {
        grade = Math.max(grade, 3);
        gradeFindings.push("Hematoma rim distance ≥3.5 cm");
      } else if (kidney_hematoma === "perinephric_hrd_lt3_5") {
        grade = Math.max(grade, 2);
        gradeFindings.push("Perinephric hematoma with HRD <3.5 cm");
      } else if (
        kidney_hematoma === "contusion" ||
        kidney_hematoma === "subcapsular_lt3_5"
      ) {
        grade = Math.max(grade, 1);
        if (kidney_hematoma === "contusion") {
          gradeFindings.push("Parenchymal contusion");
        } else {
          gradeFindings.push("Subcapsular hematoma <3.5 cm");
        }
      }

      // URINARY EXTRAVASATION (Grade III in 2025)
      if (urinaryLeak) {
        grade = Math.max(grade, 3);
        gradeFindings.push("Urinary extravasation present");
      }

      const kidneyGrades = {
        1: "Minor - Contusion or subcapsular hematoma <3.5 cm",
        2: "Moderate - Small laceration <2.5 cm or limited perinephric hematoma",
        3: "Serious - Laceration ≥2.5 cm, HRD ≥3.5 cm without active bleeding, collecting system injury, urinary extravasation, contained vascular injury or partial infarction",
        4: "Severe - Renal bleeding, pararenal extension, complete or near-complete infarction without bleeding, multifragmentation without bleeding or complete or near-complete UPJ disruption",
        5: "Critical - Active bleeding with main vessel laceration or transection, complete or near-complete infarction, or multifragmentation",
      };
      gradeDescriptions = kidneyGrades;
    }

    // ============================================
    // KIDNEY GRADING — 2018 Revision (Kozar et al.)
    // ============================================
    else if (organ === "kidney" && kidney_ois_version === "2018") {
      // VASCULAR
      if (kidney_2018_vascular === "main_vessel") {
        grade = Math.max(grade, 5);
        gradeFindings.push(
          "Main renal artery or vein laceration or avulsion of hilum",
        );
      } else if (
        kidney_2018_vascular === "segmental_no_bleed" ||
        kidney_2018_vascular === "active_beyond_gerota"
      ) {
        grade = Math.max(grade, 4);
        if (kidney_2018_vascular === "segmental_no_bleed") {
          gradeFindings.push("Segmental renal artery/vein injury");
        } else {
          gradeFindings.push(
            "Active bleeding extending beyond Gerota fascia into retroperitoneum",
          );
        }
      } else if (kidney_2018_vascular === "contained_gerota") {
        grade = Math.max(grade, 3);
        gradeFindings.push(
          "Vascular injury or active bleeding contained within Gerota fascia",
        );
      }

      // INFARCTION
      if (kidney_2018_infarction === "devascularized_with_bleed") {
        grade = Math.max(grade, 5);
        gradeFindings.push("Devascularized kidney with active bleeding");
      } else if (kidney_2018_infarction === "segmental_complete_no_bleed") {
        grade = Math.max(grade, 4);
        gradeFindings.push(
          "Segmental or complete kidney infarction without active bleeding",
        );
      }

      // LACERATION
      if (kidney_2018_laceration === "shattered") {
        grade = Math.max(grade, 5);
        gradeFindings.push(
          "Shattered kidney with loss of identifiable parenchymal anatomy",
        );
      } else if (
        kidney_2018_laceration === "renal_pelvis_upj" ||
        kidney_2018_laceration === "into_collecting"
      ) {
        grade = Math.max(grade, 4);
        if (kidney_2018_laceration === "renal_pelvis_upj") {
          gradeFindings.push(
            "Laceration into renal pelvis and/or complete UPJ disruption",
          );
        } else {
          gradeFindings.push(
            "Laceration into collecting system with urinary extravasation",
          );
        }
      } else if (["lte1cm", "gt1cm_no_cs"].includes(kidney_2018_laceration)) {
        const deep = kidney_2018_laceration === "gt1cm_no_cs";
        const exclusions = deep
          ? "collecting system rupture and urinary extravasation"
          : "urinary extravasation";
        gradeFindings.push(
          deep ? "Laceration >1 cm depth" : "Laceration ≤1 cm depth",
        );
        // Kozar, Table 3. An unchecked leak flag is not a negative study.
        // Retain any independent IV/V injury and any observed leak.
        if (!urinaryLeak && kidney_2018_exclusions_confirmed === true) {
          grade = Math.max(grade, deep ? 3 : 2);
          gradeFindings.push(`Delayed images exclude ${exclusions}`);
        } else if (!urinaryLeak) {
          const review = `Check for ${exclusions} on delayed images.`;
          if (grade < 4) {
            return {
              Error: `${review} Report any leak or confirm the exclusions. If unresolved, defer grading and review with urology. If bleeding is suspected, seek urgent trauma assessment.`,
            };
          }
          gradeFindings.push(review);
        }
      }

      // HEMATOMA
      if (kidney_2018_hematoma === "perirenal_gerota") {
        grade = Math.max(grade, 2);
        gradeFindings.push("Perirenal hematoma confined to Gerota fascia");
      } else if (kidney_2018_hematoma === "contusion") {
        grade = Math.max(grade, 1);
        gradeFindings.push("Subcapsular hematoma and/or parenchymal contusion");
      }

      // URINARY EXTRAVASATION (Grade IV in 2018)
      if (urinaryLeak) {
        grade = Math.max(grade, 4);
        gradeFindings.push("Urinary extravasation present");
      }

      const kidneyGrades = {
        1: "Minor - Subcapsular hematoma and/or contusion",
        2: "Moderate - Perirenal hematoma, laceration ≤1 cm or bilateral adjustment from grade I",
        3: "Serious - Laceration >1 cm, contained vascular injury or bilateral adjustment from grade II",
        4: "Severe - Collecting system involvement, segmental vessel injury, or urinary extravasation",
        5: "Critical - Main vessel injury, shattered kidney, or devascularized with bleeding",
      };
      gradeDescriptions = kidneyGrades;
    }

    // ============================================
    // PANCREAS GRADING — 2024 Revision (Notrica et al.)
    // Ductal integrity is the primary grading determinant
    // ============================================
    else if (organ === "pancreas") {
      // The 2024 revision grades a duct injury by location (neck/body/tail =
      // Grade III, head = Grade IV). Without a location the grade is unknown, so
      // fail closed instead of assuming the lower grade. A destructive head injury
      // is Grade V whatever the duct location, so it never waits for one.
      if (
        !pancreas_destructive &&
        pancreas_duct &&
        pancreas_duct !== "none" &&
        pancreas_duct_location !== "head" &&
        pancreas_duct_location !== "body_tail"
      ) {
        return {
          Error:
            "Select the Location of Duct Injury (neck/body/tail or head) to grade this pancreatic duct injury: it is Grade III in the neck, body or tail and Grade IV in the head.",
        };
      }

      // DESTRUCTIVE (Grade V) — check first
      if (pancreas_destructive) {
        grade = Math.max(grade, 5);
        gradeFindings.push(
          "Destructive injury to pancreatic head with nonviable parenchyma",
        );
      }

      // DUCTAL INJURY (primary grading determinant)
      if (pancreas_duct && pancreas_duct !== "none") {
        let ductSubgrade = "";
        if (pancreas_duct === "deep_no_interrogation") {
          ductSubgrade = "Deep parenchymal without ductal interrogation (a)";
        } else if (pancreas_duct === "partial") {
          ductSubgrade = "Partial ductal injury (b)";
        } else if (pancreas_duct === "complete_transection") {
          ductSubgrade = "Complete ductal transection (c)";
        }

        if (pancreas_duct_location === "head") {
          grade = Math.max(grade, 4);
          gradeFindings.push(
            `Duct injury in pancreatic head — ${ductSubgrade}`,
          );
        } else if (pancreas_duct_location === "body_tail") {
          grade = Math.max(grade, 3);
          gradeFindings.push(`Duct injury in neck/body/tail — ${ductSubgrade}`);
        }
      }

      // PARENCHYMAL INJURY (Grades I-II, no duct involvement)
      if (
        pancreas_parenchymal === "major_contusion" ||
        pancreas_parenchymal === "major_laceration"
      ) {
        grade = Math.max(grade, 2);
        if (pancreas_parenchymal === "major_contusion") {
          gradeFindings.push(
            "Major contusion without duct injury or tissue loss",
          );
        } else {
          gradeFindings.push("Major laceration without duct injury");
        }
      } else if (
        pancreas_parenchymal === "minor_contusion" ||
        pancreas_parenchymal === "superficial_laceration"
      ) {
        grade = Math.max(grade, 1);
        if (pancreas_parenchymal === "minor_contusion") {
          gradeFindings.push("Minor contusion without duct injury");
        } else {
          gradeFindings.push("Superficial laceration without duct injury");
        }
      }

      const pancreasGrades = {
        1: "Minor - Contusion or superficial laceration without duct injury",
        2: "Moderate - Major contusion or laceration without duct injury",
        3: "Serious - Duct injury in neck/body/tail (left of portal vein/SMV)",
        4: "Severe - Duct injury in head (right of portal vein/SMV)",
        5: "Critical - Destructive injury to pancreatic head with nonviable parenchyma",
      };
      gradeDescriptions = pancreasGrades;
    }

    // Check the active path even when another organ's checkbox remains set.
    // The 2025 kidney grade already represents the highest selected injury.
    const baseGrade = grade;
    const bilateralRenalInjuries =
      organ === "kidney" &&
      kidney_ois_version === "2018" &&
      kidney_2018_bilateral === true;
    let gradeAdvance = null;
    if (baseGrade > 0 && baseGrade < 3) {
      if (
        (organ === "liver" || organ === "spleen" || organ === "pancreas") &&
        multiple_injuries === true
      ) {
        gradeAdvance = "multiple";
      } else if (
        organ === "kidney" &&
        kidney_ois_version === "2018" &&
        bilateralRenalInjuries
      ) {
        gradeAdvance = "bilateral";
      }
    }
    if (gradeAdvance === "multiple") {
      grade += 1;
      gradeFindings.push("Multiple injuries (+1 grade)");
    } else if (gradeAdvance === "bilateral") {
      grade += 1;
      gradeFindings.push("Bilateral renal injuries (+1 grade)");
    } else if (bilateralRenalInjuries) {
      gradeFindings.push(
        "Bilateral renal injuries (no grade adjustment above Grade III)",
      );
    }
    // Describe the final grade; the adjustment line names the base grade.
    gradeDescription = gradeDescriptions[grade] || "";

    if (grade === 0) {
      return {
        Error:
          "Please select at least one injury finding to calculate the AAST grade.",
      };
    }

    // Management recommendations, imaging guidance, and pitfalls
    let management = "";
    let interventionConsideration = "";
    let followUp = "";
    let imagingRecommendation = "";
    let imagingPitfalls = "";

    if (organ === "liver") {
      imagingRecommendation =
        "Dual-phase CT (arterial + portal venous) is standard. Add delayed phase (5-10 min) if biliary injury or bile leak suspected. Arterial phase is critical for identifying active extravasation and pseudoaneurysm.";

      switch (grade) {
        case 1:
        case 2:
          management =
            "Non-operative management (NOM) - Observation with serial clinical and laboratory monitoring";
          interventionConsideration =
            "Intervention rarely needed; proceed to angiography only if hemodynamic deterioration";
          followUp =
            "Repeat imaging only if clinical deterioration; early mobilization";
          imagingPitfalls =
            "Subcapsular hematomas may be isoattenuating on unenhanced CT. Portal venous phase best demonstrates parenchymal laceration extent. Small contained hematomas can be missed on arterial phase alone.";
          break;
        case 3:
          management =
            "Non-operative management with close monitoring; consider angioembolization if contrast blush on CT";
          interventionConsideration =
            "Angioembolization for contained bleeding (15-25% may require); repeat CT if clinical change";
          followUp =
            "ICU observation 24-48h; serial hemoglobin; follow-up CT at 48-72h if vascular injury";
          imagingPitfalls =
            "Contained bleeding may be subtle — look for sentinel clot sign near active extravasation. Periportal tracking can mimic bile duct injury. Delayed peritoneal bleeding may develop 24-72h after initial stable imaging.";
          break;
        case 4:
          management =
            "Non-operative management in selected hemodynamically stable patients; higher likelihood of intervention";
          interventionConsideration =
            "Angioembolization for active bleeding (33-40% require intervention); operative management if unstable";
          followUp =
            "ICU observation mandatory; frequent reassessment; low threshold for intervention";
          imagingPitfalls =
            "Active extravasation extending into peritoneum may be intermittent — absence on CT does not exclude ongoing bleeding. Hepatic artery PSA may develop days after injury. Biloma formation may be delayed 1-2 weeks.";
          break;
        case 5:
          management =
            "High-risk injury requiring aggressive management; consider early operative intervention";
          interventionConsideration =
            "Operative management often required (43-57% require surgery); damage control surgery for unstable patients";
          followUp =
            "Intensive care; anticipate complications (biloma, abscess); multidisciplinary approach";
          imagingPitfalls =
            "Juxtahepatic venous injuries may show flat IVC and periportal edema rather than obvious extravasation. Retrohepatic IVC injury may be difficult to differentiate from hepatic vein injury. Hepatic devascularization can mimic normal enhancement if collateral flow is present.";
          break;
      }
    } else if (organ === "spleen") {
      imagingRecommendation =
        "Dual-phase CT (arterial + portal venous). Arterial phase is critical for detecting pseudoaneurysm, AV fistula, and active bleeding. Consider delayed imaging at 48-72h for Grade III+ to detect evolving vascular injuries.";

      switch (grade) {
        case 1:
        case 2:
          management =
            "Non-operative management (NOM) - Observation; NOM success rate >95%";
          interventionConsideration =
            "Intervention rarely needed; maintain high transfusion threshold";
          followUp =
            "Activity restriction 4-6 weeks; follow-up imaging not routinely required";
          imagingPitfalls =
            "Perisplenic clot from adjacent rib fracture or diaphragm injury may mimic splenic laceration. Motion artifact can simulate splenic injury on single-phase CT.";
          break;
        case 3:
          management =
            "Non-operative management with close monitoring; consider prophylactic angioembolization";
          interventionConsideration =
            "Proximal splenic artery embolization may improve NOM success; repeat imaging for clinical change";
          followUp =
            "ICU observation 24-48h; serial hemoglobin; activity restriction 6-8 weeks";
          imagingPitfalls =
            "Delayed splenic rupture occurs in 3-5% of cases, most within 2 weeks. Pseudoaneurysms may develop days after injury — not visible on initial CT. Contrast blush may be transient and absent on portal venous phase despite active arterial bleeding.";
          break;
        case 4:
          management =
            "Non-operative management possible with angioembolization for vascular injuries";
          interventionConsideration =
            "Angioembolization for PSA/AVF or contained bleeding; up to 80% splenic salvage with intervention";
          followUp =
            "ICU observation; anticipate possible splenectomy; vaccination planning if splenectomy likely";
          imagingPitfalls =
            "PSA/AVF may enlarge rapidly — repeat CT recommended at 48-72h even if clinically stable. Segmental devascularization may be underestimated if collateral flow partially perfuses ischemic segments.";
          break;
        case 5:
          management =
            "High-risk injury; operative management (splenectomy) often required for unstable patients";
          interventionConsideration =
            "Splenectomy for hemodynamic instability or free intraperitoneal bleeding; consider partial splenectomy if feasible";
          followUp =
            "If splenectomy: Vaccinations (pneumococcal, meningococcal, H. influenzae); lifelong infection awareness";
          imagingPitfalls =
            "Complete devascularization may show absence of enhancement without obvious extravasation — do not mistake for normal. Hilar vascular injury may present as abrupt vessel cutoff. Free intraperitoneal blood may layer dependently, mimicking ascites.";
          break;
      }
    } else if (organ === "kidney") {
      // AUA Urotrauma Guideline, renal trauma statements 3–8. The guidance
      // predates the 2025 grading update. Do not transfer old grade triggers.
      imagingRecommendation =
        "When stable for imaging, assess suspected renal injury with IV contrast CT of the abdomen and pelvis including immediate images and a delayed excretory phase.";
      management =
        "Base care on hemodynamic stability, associated injuries and bleeding. Stable patients generally start with noninvasive management and close monitoring.";
      interventionConsideration =
        "Involve trauma surgery and urology. Active bleeding warrants urgent assessment for hemorrhage control. Treatment depends on response to resuscitation and available resources.";
      followUp =
        "For deep renal lacerations, plan follow-up CT after 48 hours. Promptly reassess for complications such as fever, worsening flank pain, ongoing blood loss or abdominal distension and obtain CT when stable. AUA guidance predates the 2025 scale.";
      imagingPitfalls =
        "Hematuria can be absent. Review delayed images for urinary leakage and distinguish it from vascular contrast extravasation.";
    } else if (organ === "pancreas") {
      imagingRecommendation =
        "Dual-phase CT (arterial + portal venous) for initial assessment. MRCP or secretin-enhanced MRCP recommended when CT is indeterminate for ductal injury. Repeat CT at 12-24h if clinical suspicion persists despite normal initial scan.";

      switch (grade) {
        case 1:
        case 2:
          management =
            "Non-operative management (NOM) - Observation with serial clinical monitoring and enzyme levels";
          interventionConsideration =
            "Intervention rarely needed; NPO status and serial lipase/amylase monitoring";
          followUp =
            "Repeat imaging if clinical deterioration or rising pancreatic enzymes; advance diet as tolerated";
          imagingPitfalls =
            "Pancreatic injuries are missed on initial CT in 20-40% of cases. Contusions may appear as subtle peripancreatic fat stranding without visible parenchymal abnormality. Elevated lipase with normal CT warrants repeat imaging.";
          break;
        case 3:
          management =
            "Distal pancreatectomy (with or without splenectomy) for body/tail duct injuries; ERCP and stenting may be attempted in stable patients";
          interventionConsideration =
            "MRCP or ERCP for ductal assessment if CT indeterminate; distal pancreatectomy for confirmed transection";
          followUp =
            "Monitor for pancreatic fistula, pseudocyst formation; long-term endocrine/exocrine function surveillance";
          imagingPitfalls =
            "Ductal transection may show only as a subtle linear defect or peripancreatic fluid without clear laceration. Fluid between the splenic vein and pancreas (peripancreatic fluid sign) is a key indirect indicator of ductal injury. MRCP is more sensitive than CT for partial ductal injuries.";
          break;
        case 4:
          management =
            "Complex pancreatic head duct injuries; drainage procedures preferred over Whipple in acute setting";
          interventionConsideration =
            "Wide drainage and damage control; Whipple (pancreaticoduodenectomy) only as last resort for destruction — high morbidity";
          followUp =
            "ICU observation; anticipate pancreatic fistula/abscess; serial cross-sectional imaging; multidisciplinary hepatopancreatobiliary involvement";
          imagingPitfalls =
            "Head injuries may be obscured by adjacent duodenal injury or hematoma. Pancreatic duct injury in the head is harder to detect on CT — ERCP provides definitive assessment. Associated common bile duct injury should be actively excluded.";
          break;
        case 5:
          management =
            "Destructive pancreatic head injury requiring operative management; damage control surgery";
          interventionConsideration =
            "Damage control with wide drainage in acute phase; delayed reconstruction or Whipple if viable tissue permits";
          followUp =
            "Prolonged ICU course; high complication rate (fistula, sepsis, endocrine insufficiency); long-term pancreatic function monitoring";
          imagingPitfalls =
            "Massive pancreatic head disruption may be accompanied by duodenal, CBD, and vascular injuries — evaluate all adjacent structures. Nonviable parenchyma may show heterogeneous or absent enhancement. Vascular involvement (SMA/SMV/portal vein) must be assessed.";
          break;
      }
    }

    const organName = organ.charAt(0).toUpperCase() + organ.slice(1);
    const oisVersion =
      organ === "kidney"
        ? kidney_ois_version === "2018"
          ? "2018"
          : "2025"
        : organ === "pancreas"
          ? "2024"
          : "2018";
    const result = {
      "AAST Grade": `Grade ${grade}`,
      Organ: organName,
      ...((organ === "kidney" || organ === "pancreas") && {
        "OIS Version": oisVersion,
      }),
      "Grade Description": gradeDescription,
      "Key Findings": gradeFindings.join("; "),
      "Management Approach": management,
      "Intervention Consideration": interventionConsideration,
      "Follow-up": followUp,
      "Imaging Recommendation": imagingRecommendation,
      "Key Imaging Pitfalls": imagingPitfalls,
    };

    if (gradeAdvance === "multiple") {
      result["Multiple Injury Adjustment"] =
        `Base grade ${baseGrade} advanced to Grade ${grade} due to multiple injuries`;
    } else if (gradeAdvance === "bilateral") {
      result["Bilateral Injury Adjustment"] =
        `Base grade ${baseGrade} advanced to Grade ${grade} due to bilateral renal injuries (2018 kidney OIS)`;
    }
    // The pancreas keeps the 1990 scale's advance; a base grade I-II result says
    // where it comes from, advanced or not.
    if (organ === "pancreas" && baseGrade > 0 && baseGrade <= 2) {
      result["Grade-Advance Note"] =
        "The 2024 pancreas OIS revision's table notes could not be verified, so the multiple-injury advance of the earlier 1990 AAST pancreas scale is kept: multiple injuries raise a grade I–II result by one, to at most Grade III. Clinical judgment applies.";
    }

    result["CRITICAL NOTE"] =
      organ === "kidney"
        ? "Hemodynamic instability with absent or transient response to resuscitation requires immediate intervention by the trauma team. Surgery or, in selected situations, angioembolization may be required."
        : "HEMODYNAMIC STABILITY IS PARAMOUNT. Unstable patients require OPERATIVE MANAGEMENT regardless of anatomic grade. All management decisions should be made in consultation with trauma surgery.";

    result._severity =
      grade <= 2
        ? organ === "kidney"
          ? "info"
          : "success"
        : grade === 3
          ? "warning"
          : "danger";

    if (organ === "liver" && grade >= 4) {
      result["Liver-Specific Note"] =
        "High-grade liver injuries have significant risk of delayed bleeding, biliary complications, and hepatic necrosis. Consider damage control surgery for unstable patients.";
    } else if (organ === "spleen" && grade >= 4) {
      result["Spleen-Specific Note"] =
        "Post-splenectomy patients require immunizations and have lifelong increased infection risk. Splenic preservation should be attempted when feasible.";
    } else if (organ === "kidney") {
      if (oisVersion === "2025") {
        result["Renal Grading"] =
          "Grade each kidney separately by its highest injury. Multiple or bilateral injuries do not increase the 2025 grade. This estimate covers only the imaging findings entered.";
      }
      if (renalAvulsion) {
        result["Renal Avulsion Warning"] = renalAvulsionWarning;
      }
      if (
        urinaryLeak ||
        (oisVersion === "2018" && kidney_2018_laceration === "into_collecting")
      ) {
        result["Kidney-Specific Note"] =
          "Review urinary leakage with urology. Suspected renal pelvis or proximal ureteral avulsion needs prompt intervention. Urinary drainage is indicated for complications such as an enlarging urinoma or infection.";
      } else if (oisVersion === "2025" && kidney_laceration === "into_collecting") {
        result["Kidney-Specific Note"] =
          "Review delayed images for urinary leakage. Suspected renal pelvis or proximal ureteral avulsion warrants prompt intervention.";
      }
    } else if (organ === "pancreas") {
      if (pancreas_duct && pancreas_duct !== "none") {
        result["Pancreas-Specific Note"] =
          "Ductal integrity is the primary determinant of pancreatic injury grade and management. MRCP or secretin-enhanced MRCP is recommended when CT is indeterminate for ductal injury. ERCP may serve both diagnostic and therapeutic roles.";
      }
      if (pancreas_destructive) {
        result["Pancreas-Specific Note"] =
          "Destructive pancreatic head injuries carry high mortality. Damage control surgery with wide drainage is preferred in the acute setting. Delayed reconstruction may be considered once the patient is stabilized.";
      }
    }

    return result;
  },

  refs: [
    {
      t: "Kozar RA, Crandall M, Shanmuganathan K, et al. Organ injury scaling 2018 update: Spleen, liver, and kidney. J Trauma Acute Care Surg. 2018;85(6):1119-1122.",
      u: "https://doi.org/10.1097/TA.0000000000002058",
    },
    {
      t: "Keihani S, Tominaga GT, Matta R, et al. Kidney organ injury scaling: 2025 update. J Trauma Acute Care Surg. 2025;98(3):448-451.",
      u: "https://pubmed.ncbi.nlm.nih.gov/39836096/",
    },
    {
      t: "Jeon CH. Interventional Radiology in the Management of Urologic Trauma. Korean J Interv Radiol. 2025;30:9–18. Table 1 reproduces the 2025 renal imaging criteria and notes.",
      u: "https://kjironline.org/upload/pdf/kjir-2025-00052.pdf#page=3",
    },
    {
      t: "American Urological Association. Urotrauma Guideline, amended 2020. Renal trauma statements 3–8.",
      u: "https://www.auanet.org/Documents/education/clinical-guidance/Urotrauma.pdf#page=9",
    },
    {
      t: "Notrica DM, Tominaga GT, Gross JA, et al. American Association for the Surgery of Trauma pancreatic organ injury scale: 2024 revision. J Trauma Acute Care Surg. 2025;98(3):442-447.",
      u: "https://doi.org/10.1097/TA.0000000000004522",
    },
    {
      t: "Moore EE, Shackford SR, Pachter HL, et al. Organ injury scaling: spleen, liver, and kidney. J Trauma. 1989;29(12):1664-1666.",
      u: "https://pubmed.ncbi.nlm.nih.gov/2593197/",
    },
    {
      t: "Santo IDE, Sailer A, Solomon N, et al. Grading Abdominal Trauma: Changes in and Implications of the Revised 2018 AAST-OIS for the Spleen, Liver, and Kidney. RadioGraphics. 2023;43(9):e230040.",
      u: "https://doi.org/10.1148/rg.230040",
    },
    {
      t: "Coccolini F, Coimbra R, Ordonez C, et al. Liver trauma: WSES 2020 guidelines. World J Emerg Surg. 2020;15:24.",
      u: "https://doi.org/10.1186/s13017-020-00302-7",
    },
    {
      t: "Coccolini F, Montori G, Catena F, et al. Splenic trauma: WSES classification and guidelines for adult and pediatric patients. World J Emerg Surg. 2017;12:40.",
      u: "https://doi.org/10.1186/s13017-017-0151-4",
    },
    {
      t: "Coccolini F, Moore EE, Kluger Y, et al. Kidney and uro-trauma: WSES-AAST guidelines. World J Emerg Surg. 2019;14:54.",
      u: "https://doi.org/10.1186/s13017-019-0274-x",
    },
    {
      t: "Tinkoff G, Esposito TJ, Reed J, et al. American Association for the Surgery of Trauma Organ Injury Scale I: Spleen, Liver, and Kidney, Validation Based on the National Trauma Data Bank. J Am Coll Surg. 2008;207(5):646-655.",
      u: "https://doi.org/10.1016/j.jamcollsurg.2008.06.342",
    },
    {
      t: "Morell-Hofert D, Primavesi F, Gassner E, et al. Validation of the revised 2018 AAST-OIS classification. Eur Radiol. 2020;30(12):6570-6581.",
      u: "https://doi.org/10.1007/s00330-020-07061-8",
    },
    {
      t: "Bhullar IS, Frykberg ER, Siragusa D, et al. AAST Organ Injury Scale 2018 update for CT-based grading of renal trauma. Emerg Radiol. 2019;26(6):635-643.",
      u: "https://doi.org/10.1007/s10140-019-01721-z",
    },
    // No link: the AAST's public injury scoring scale page no longer serves
    // the scales (it is a reprint-permissions notice), so only the citation
    // text is kept (docs/evidence/aast-injury-modifiers.md).
    {
      t: "AAST Official Website - Organ Injury Scale",
    },
  ],
};
