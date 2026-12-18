import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Filter,
} from "lucide-react";

const scepterInstructions =
  "https://assets.ctfassets.net/ka7vsj9fzri4/67Ughn2Vs6441sTO9Q2AWm/4d4105c44b48e9e81b29eb857afa7eff/IFU100302X1.pdf";
const sl10Instructions =
  "https://www.stryker.com/content/dam/stryker/neurovascular/products/excelsior-sl-10-microcatheter/resources/Excelsior-SL-10_DFU_US_Mar19.pdf";
const xt27Instructions =
  "https://www.stryker.com/content/dam/stryker/neurovascular/products/surpass-evolve-flow-diverter/downloads/US_Excelsior%20XT-27%20DFU.pdf";

const miniInstructions =
  "https://assets.ctfassets.net/ka7vsj9fzri4/363JR8wV1htSbGSPOUTZEz/28027f20274aa4d3e60f80bc42313104/PD111516_Rev_H.pdf#page=3";
const viaInstructions =
  "https://assets.ctfassets.net/ka7vsj9fzri4/7AhSP5mix2Tx3ZCR7eL9NC/dcdf8c78ebb4c716c90c8c1661624495/IFU100363_Rev_A__VIA_21__27__33_.pdf#page=4";
const trevoInstructions =
  "https://www.stryker.com/content/dam/stryker/neurovascular/products/trak-21/resources/Trak%2021%20US_7-7-22.pdf";
const prowlerSummary =
  "https://www.accessdata.fda.gov/cdrh_docs/pdf21/K210838.pdf#page=4";
const balloonWarning =
  "Manufacturer warning: the balloon is incompatible with NBCA (n-BCA) and solutions containing ethyl esters of iodized poppy seed oil fatty acids.";

// Device features are search aids. Neither a search result nor the absence
// of a listed warning establishes compatibility with an embolic agent.
const CATHETER_DATABASE = [
  {
    id: "scepter-c",
    name: "Scepter C",
    manufacturer: "Terumo Neuro",
    category: "Balloon Occlusion",
    features: { balloonOcclusion: true, detachableTip: false },
    specifications:
      "BC0410C, BC0415C and BC0420C: 150 cm working length; 0.0165 inch inner lumen.",
    warning: balloonWarning,
    referenceUrl: `${scepterInstructions}#page=2`,
  },
  {
    id: "scepter-xc",
    name: "Scepter XC",
    manufacturer: "Terumo Neuro",
    category: "Balloon Occlusion",
    features: { balloonOcclusion: true, detachableTip: false },
    specifications:
      "BC0411XC: 150 cm working length; 0.0165 inch inner lumen.",
    warning: balloonWarning,
    referenceUrl: `${scepterInstructions}#page=2`,
  },
  {
    id: "scepter-mini",
    name: "Scepter Mini",
    manufacturer: "Terumo Neuro",
    category: "Balloon Occlusion",
    features: { balloonOcclusion: true, detachableTip: false },
    specifications:
      "BC0210M: 165 cm working length; 0.010 inch distal inner diameter.",
    warning: balloonWarning,
    referenceUrl: miniInstructions,
  },
  {
    id: "sniper",
    name: "Sniper",
    manufacturer: "Embolx",
    category: "Balloon Occlusion",
    features: { balloonOcclusion: true, detachableTip: false },
    referenceUrl:
      "https://embolx.com/wp-content/uploads/2022/08/DC-0274-Rev-H-Sniper-IFU-SBC0629-series-normal-PDF-1.pdf",
  },
  {
    id: "transform",
    name: "TransForm",
    manufacturer: "Stryker Neurovascular",
    category: "Balloon Occlusion",
    features: { balloonOcclusion: true, detachableTip: false },
    referenceUrl:
      "https://www.stryker.com/us/en/neurovascular/products/transform-occlusion-balloon-catheter.html",
  },
  {
    id: "headway-duo",
    name: "Headway Duo",
    manufacturer: "Terumo Neuro",
    category: "Microcatheter",
    features: { balloonOcclusion: false, detachableTip: false },
    specifications:
      "Tip inner diameter varies by model: MC162167S is 0.013 inch at 167 cm; MC162156S is 0.0165 inch at 156 cm.",
    referenceUrl: "https://www.terumoneuro.com/products/headway",
  },
  {
    id: "headway-17",
    name: "Headway 17",
    manufacturer: "Terumo Neuro",
    category: "Microcatheter",
    features: { balloonOcclusion: false, detachableTip: false },
    referenceUrl: "https://www.terumoneuro.com/products/headway",
  },
  {
    id: "headway-21",
    name: "Headway 21",
    manufacturer: "Terumo Neuro",
    category: "Microcatheter",
    features: { balloonOcclusion: false, detachableTip: false },
    referenceUrl: "https://www.terumoneuro.com/products/headway",
  },
  {
    id: "headway-27",
    name: "Headway 27",
    manufacturer: "Terumo Neuro",
    category: "Microcatheter",
    features: { balloonOcclusion: false, detachableTip: false },
    referenceUrl: "https://www.terumoneuro.com/products/headway",
  },
  {
    id: "excelsior-sl10",
    name: "Excelsior SL-10",
    manufacturer: "Stryker Neurovascular",
    category: "Microcatheter",
    features: { balloonOcclusion: false, detachableTip: false },
    warning: "Manufacturer warning: do not use with glue or glue mixtures.",
    referenceUrl: sl10Instructions,
  },
  {
    id: "excelsior-xt27",
    name: "Excelsior XT-27",
    manufacturer: "Stryker Neurovascular",
    category: "Microcatheter",
    features: { balloonOcclusion: false, detachableTip: false },
    warning:
      "Manufacturer warning: do not use with glue, glue mixture or non-adhesive liquid embolic agent.",
    referenceUrl: xt27Instructions,
  },
  {
    id: "via-27",
    name: "VIA 27",
    manufacturer: "Terumo Neuro",
    category: "Microcatheter",
    features: { balloonOcclusion: false, detachableTip: false },
    warning: "Manufacturer warning: liquid embolic materials are contraindicated, including n-BCA and ethylene vinyl alcohol with DMSO.",
    referenceUrl: viaInstructions,
  },
  {
    id: "sonic",
    name: "Sonic",
    manufacturer: "Balt Extrusion",
    category: "Detachable-Tip",
    features: { balloonOcclusion: false, detachableTip: true },
    referenceUrl: "https://baltgroup.com/products/sonic/",
  },
  {
    id: "apollo",
    name: "Apollo",
    manufacturer: "Medtronic",
    category: "Flow-Directed / Detachable-Tip",
    features: { balloonOcclusion: false, detachableTip: true },
    referenceUrl:
      "https://www.medtronic.com/en-us/healthcare-professionals/products/neurological/neurovascular/catheters/micro-catheters/apollo-onyx-delivery-micro-catheter.html",
  },
  {
    id: "marathon",
    name: "Marathon",
    manufacturer: "Medtronic",
    category: "Flow-Directed",
    features: { balloonOcclusion: false, detachableTip: false },
    referenceUrl:
      "https://www.medtronic.com/en-us/healthcare-professionals/products/neurological/neurovascular/catheters/micro-catheters/marathon-flow-directed-micro-catheter.html",
  },
  {
    id: "magic-12",
    name: "Magic 1.2",
    manufacturer: "Balt Extrusion",
    category: "Flow-Directed",
    features: { balloonOcclusion: false, detachableTip: false },
    referenceUrl: "https://baltgroup.com/products/magic/",
  },
  {
    id: "magic-15",
    name: "Magic 1.5",
    manufacturer: "Balt Extrusion",
    category: "Flow-Directed",
    features: { balloonOcclusion: false, detachableTip: false },
    referenceUrl: "https://baltgroup.com/products/magic/",
  },
  {
    id: "magic-18",
    name: "Magic 1.8",
    manufacturer: "Balt Extrusion",
    category: "Flow-Directed",
    features: { balloonOcclusion: false, detachableTip: false },
    referenceUrl: "https://baltgroup.com/products/magic/",
  },
  {
    id: "progreat-24",
    name: "Progreat 2.4F",
    manufacturer: "Terumo Interventional Systems",
    category: "Peripheral",
    features: { balloonOcclusion: false, detachableTip: false },
    referenceUrl:
      "https://www.terumois.com/products/product-type/catheters/progreat.html",
  },
  {
    id: "truselect",
    name: "TruSelect",
    manufacturer: "Boston Scientific",
    category: "Peripheral",
    features: { balloonOcclusion: false, detachableTip: false },
    referenceUrl:
      "https://www.bostonscientific.com/us/en/healthcare-professionals/products/embolization-devices/microcatheters/truselect-2-0-microcatheter/fp90000209.html",
  },
  {
    id: "maestro",
    name: "Maestro",
    manufacturer: "Merit Medical",
    category: "Peripheral",
    features: { balloonOcclusion: false, detachableTip: false },
    referenceUrl: "https://www.merit.com/product/merit-maestro-microcatheters/",
  },
  {
    id: "renegade-hiflo",
    name: "Renegade HI-FLO",
    manufacturer: "Boston Scientific",
    category: "Peripheral",
    features: { balloonOcclusion: false, detachableTip: false },
    referenceUrl:
      "https://www.bostonscientific.com/us/en/healthcare-professionals/products/embolization-devices/microcatheters/renegade-hi-flo-microcatheter-kits-systems/fp90000162/renegade-hi-flo-microcatheter-kits-systems-indications-safety-warnings.html",
  },
  {
    id: "direxion-21",
    name: "Direxion 21",
    manufacturer: "Boston Scientific",
    category: "Peripheral",
    features: { balloonOcclusion: false, detachableTip: false },
    referenceUrl:
      "https://www.bostonscientific.com/us/en/healthcare-professionals/products/embolization-devices/microcatheters/direxion-and-direxion-hi-flo-torqueable-microcatheters/fp90000154.html",
  },
  {
    id: "direxion-27",
    name: "Direxion HI-FLO",
    alias: "Direxion 27",
    manufacturer: "Boston Scientific",
    category: "Peripheral",
    features: { balloonOcclusion: false, detachableTip: false },
    referenceUrl:
      "https://www.bostonscientific.com/us/en/healthcare-professionals/products/embolization-devices/microcatheters/direxion-and-direxion-hi-flo-torqueable-microcatheters/fp90000154.html",
  },
  {
    id: "phenom-21",
    name: "Phenom 21",
    manufacturer: "Medtronic",
    category: "Microcatheter",
    features: { balloonOcclusion: false, detachableTip: false },
    referenceUrl:
      "https://www.medtronic.com/en-us/healthcare-professionals/products/neurological/neurovascular/catheters/micro-catheters/phenom-catheter.html",
  },
  {
    id: "phenom-27",
    name: "Phenom 27",
    manufacturer: "Medtronic",
    category: "Microcatheter",
    features: { balloonOcclusion: false, detachableTip: false },
    referenceUrl:
      "https://www.medtronic.com/en-us/healthcare-professionals/products/neurological/neurovascular/catheters/micro-catheters/phenom-catheter.html",
  },
  {
    id: "marksman",
    name: "Marksman",
    manufacturer: "Medtronic",
    category: "Microcatheter",
    features: { balloonOcclusion: false, detachableTip: false },
    referenceUrl:
      "https://www.medtronic.com/en-us/healthcare-professionals/products/neurological/neurovascular/catheters/micro-catheters/marksman-micro-catheter.html",
  },
  {
    id: "rebar-18",
    name: "Rebar 18",
    manufacturer: "Medtronic",
    category: "Microcatheter",
    features: { balloonOcclusion: false, detachableTip: false },
    referenceUrl:
      "https://www.medtronic.com/en-us/healthcare-professionals/products/cardiovascular/peripheral-embolization/rebar-reinforced-micro-catheter.html",
  },
  {
    id: "trevo-trak21",
    name: "Trevo Trak 21",
    manufacturer: "Stryker Neurovascular",
    category: "Microcatheter",
    features: { balloonOcclusion: false, detachableTip: false },
    warning: "Manufacturer warning: contraindicated for delivery of liquid embolic agents, including those containing DMSO or n-BCA.",
    referenceUrl: trevoInstructions,
  },
  {
    id: "prowler-select-plus",
    name: "Prowler Select Plus",
    manufacturer: "Cerenovus (J&J)",
    category: "Microcatheter",
    features: { balloonOcclusion: false, detachableTip: false },
    referenceUrl: prowlerSummary,
  },
];

function filterCatheters({ searchTerm, needsBalloon, needsDetachableTip }) {
  const search = searchTerm.trim().toLowerCase();

  return CATHETER_DATABASE.filter((catheter) => {
    if (
      search &&
      ![catheter.name, catheter.manufacturer, catheter.category, catheter.alias ?? ""].some((value) =>
        value.toLowerCase().includes(search),
      )
    ) {
      return false;
    }

    if (needsBalloon && !catheter.features.balloonOcclusion) return false;
    if (needsDetachableTip && !catheter.features.detachableTip) return false;
    return true;
  });
}

function KhouryCatheterSelectorComponent() {
  const [needsBalloon, setNeedsBalloon] = useState(false);
  const [needsDetachableTip, setNeedsDetachableTip] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [showFilters, setShowFilters] = useState(true);

  const filteredCatheters = filterCatheters({
    searchTerm,
    needsBalloon,
    needsDetachableTip,
  });
  const selectedCatheter = filteredCatheters.find(({ id }) => id === selectedId);

  const clearFilters = () => {
    setNeedsBalloon(false);
    setNeedsDetachableTip(false);
    setSearchTerm("");
    setSelectedId(null);
  };

  const updateFilter = (setter) => (event) => {
    setSelectedId(null);
    setter(event.target.type === "checkbox" ? event.target.checked : event.target.value);
  };

  const activeFilterCount = [searchTerm, needsBalloon, needsDetachableTip].filter(
    Boolean,
  ).length;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Filter className="h-5 w-5" />
              <h3 className="text-lg font-semibold">Filter Catheters</h3>
              {activeFilterCount > 0 && (
                <span className="bg-blue-100 text-blue-800 text-xs px-2 py-1 rounded">
                  {activeFilterCount} active
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {activeFilterCount > 0 && (
                <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                  Clear All
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowFilters(!showFilters)}
                aria-expanded={showFilters}
                aria-controls="khoury-filters"
                aria-label={showFilters ? "Hide catheter filters" : "Show catheter filters"}
              >
                {showFilters ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent id="khoury-filters" hidden={!showFilters} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="search">Search by Name or Manufacturer or Category</Label>
            <input
              id="search"
              type="text"
              value={searchTerm}
              onChange={updateFilter(setSearchTerm)}
              placeholder="e.g., Scepter, Headway, Balt..."
              className="w-full border rounded p-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <p className="text-sm text-muted-foreground">
            Search the catalog or narrow it by device features. Embolic-agent and
            quantitative size compatibility are intentionally not inferred here.
          </p>

          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="needsBalloon"
                checked={needsBalloon}
                onChange={updateFilter(setNeedsBalloon)}
                className="h-4 w-4 rounded border-gray-300"
              />
              <Label htmlFor="needsBalloon" className="cursor-pointer">
                Balloon occlusion required
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="needsDetachableTip"
                checked={needsDetachableTip}
                onChange={updateFilter(setNeedsDetachableTip)}
                className="h-4 w-4 rounded border-gray-300"
              />
              <Label htmlFor="needsDetachableTip" className="cursor-pointer">
                Detachable tip required
              </Label>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-medium text-lg" aria-live="polite">
            Catalog matches ({filteredCatheters.length} results)
          </h3>
        </div>
        <p className="text-sm text-muted-foreground">
          Editing any filter clears your selection. A catalog match is not a
          compatibility determination. Always verify the exact device and agent against
          current manufacturer instructions.
        </p>

        {filteredCatheters.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center">
              <p className="text-gray-500 mb-2">No catheters match your criteria.</p>
              <p className="text-sm text-gray-600">Try adjusting your filters.</p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-2">
            {filteredCatheters.map((catheter) => (
              <Card
                key={catheter.id}
                className={`transition-all ${
                  selectedCatheter?.id === catheter.id
                    ? "ring-2 ring-blue-500 shadow-md"
                    : "hover:shadow-sm"
                }`}
              >
                <CardContent className="p-4">
                  <div className="flex justify-between items-start gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <h4 className="font-semibold text-base">{catheter.name}</h4>
                        <span className="text-xs px-2 py-0.5 bg-gray-100 text-gray-700 rounded">
                          {catheter.category}
                        </span>
                      </div>
                      <p className="text-sm text-gray-600 mb-2">{catheter.manufacturer}</p>
                      {catheter.warning && (
                        <p
                          role="note"
                          className="text-sm font-medium text-red-800 bg-red-50 border border-red-200 rounded p-2"
                        >
                          <strong>Warning:</strong>{" "}
                          {catheter.warning.replace("Manufacturer warning: ", "")}
                        </p>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setSelectedId(catheter.id)}
                      aria-pressed={selectedCatheter?.id === catheter.id}
                      aria-label={
                        selectedCatheter?.id === catheter.id
                          ? `${catheter.name} selected`
                          : `Select ${catheter.name}`
                      }
                      variant={selectedCatheter?.id === catheter.id ? "default" : "outline"}
                    >
                      {selectedCatheter?.id === catheter.id ? "Selected" : "Select"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {selectedCatheter && (
        <Card className="border-blue-200 bg-blue-50/30">
          <CardHeader>
            <h3 className="text-lg font-semibold">Selected Catheter Details</h3>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <h4 className="font-semibold text-lg">{selectedCatheter.name}</h4>
            <p>{selectedCatheter.manufacturer}</p>
            <p>{selectedCatheter.category}</p>
            {selectedCatheter.specifications && <p>{selectedCatheter.specifications}</p>}
            {selectedCatheter.warning && (
              <p
                role="alert"
                className="font-medium text-red-800 bg-red-50 border border-red-200 rounded p-3"
              >
                {selectedCatheter.warning}
              </p>
            )}
            <p>
              This catalog does not verify device or agent compatibility. Confirm
              the exact model, lumen, accessories, volumes and pressure limits in
              the current manufacturer instructions.
            </p>
            <a
              href={selectedCatheter.referenceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-primary underline"
            >
              <ExternalLink className="h-3 w-3" />
              Open device reference
            </a>
          </CardContent>
        </Card>
      )}

      <Card className="border-orange-200 bg-orange-50/30">
        <CardHeader>
          <div className="flex items-center gap-2">
            <AlertCircle className="h-5 w-5 text-orange-600" />
            <h3 className="text-lg font-semibold text-orange-900">Safety Information</h3>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-orange-900">
          <p>
            <strong>Only selected manufacturer warnings are shown.</strong>{" "}
            Absence of a warning does not establish compatibility. Read the
            current instructions for the device and the agent before use.
          </p>
          <p>
            For educational reference only. Device and agent instructions govern
            suitability, preparation, compatibility, priming and injection
            pressure. Check the exact model and configuration.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export const KhouryCatheterSelector = {
  id: "khoury-catheter-selector",
  name: "Khoury Catheter Selector",
  category: "Interventional",
  desc: "Search the microcatheter catalog and check model-specific manufacturer references",
  keywords: [
    "interventional",
    "catheter",
    "microcatheter",
    "embolization",
    "angiography",
  ],
  tags: ["Interventional", "Neuroradiology", "Equipment"],
  metaDesc:
    "Search the Khoury microcatheter catalog by model, manufacturer and device features. Check current manufacturer instructions before use.",
  info: {
    text: "Use these filters to locate catalog entries for review. Verify catheter and agent compatibility against current manufacturer instructions for the exact models. This tool does not provide priming or injection instructions.",
  },
  isCustomComponent: true,
  Component: KhouryCatheterSelectorComponent,
  fields: [],
  compute: () => ({}),
  refs: [
    {
      t: "Scepter C and XC balloon catheter instructions for use. IFU100302 Rev. X1, September 2022. Safety warning on page 2.",
      u: scepterInstructions,
    },
    {
      t: "Terumo Neuro Scepter product specifications.",
      u: "https://www.terumoneuro.com/products/scepter",
    },
    {
      t: "Scepter Mini PD111516 Rev. H, balloon incompatibilities, PDF page 3.",
      u: miniInstructions,
    },
    {
      t: "Terumo Neuro Scepter Mini product specifications.",
      u: "https://www.terumoneuro.com/products/scepter-mini",
    },
    {
      t: "Terumo Neuro Headway product specifications.",
      u: "https://www.terumoneuro.com/products/headway",
    },
    {
      t: "Stryker Excelsior SL-10 DFU. Manufacturer warning against glue or glue mixtures.",
      u: sl10Instructions,
    },
    {
      t: "Stryker Excelsior XT-27 DFU. Manufacturer warning against glue, glue mixture and non-adhesive liquid embolic agent.",
      u: xt27Instructions,
    },
    {
      t: "VIA 21, 27 and 33. IFU100363 Rev. A, contraindications, PDF page 4.",
      u: viaInstructions,
    },
    {
      t: "Balt Sonic detachable-tip microcatheter product page.",
      u: "https://baltgroup.com/products/sonic/",
    },
    {
      t: "Balt Magic catheter product page.",
      u: "https://baltgroup.com/products/magic/",
    },
    {
      t: "Medtronic Apollo Onyx delivery microcatheter product page.",
      u: "https://www.medtronic.com/en-us/healthcare-professionals/products/neurological/neurovascular/catheters/micro-catheters/apollo-onyx-delivery-micro-catheter.html",
    },
    {
      t: "Medtronic Marathon flow-directed microcatheter product page.",
      u: "https://www.medtronic.com/en-us/healthcare-professionals/products/neurological/neurovascular/catheters/micro-catheters/marathon-flow-directed-micro-catheter.html",
    },
    {
      t: "Medtronic Phenom catheter product page.",
      u: "https://www.medtronic.com/en-us/healthcare-professionals/products/neurological/neurovascular/catheters/micro-catheters/phenom-catheter.html",
    },
    {
      t: "Medtronic Marksman microcatheter product page.",
      u: "https://www.medtronic.com/en-us/healthcare-professionals/products/neurological/neurovascular/catheters/micro-catheters/marksman-micro-catheter.html",
    },
    {
      t: "Medtronic Rebar reinforced microcatheter product page.",
      u: "https://www.medtronic.com/en-us/healthcare-professionals/products/cardiovascular/peripheral-embolization/rebar-reinforced-micro-catheter.html",
    },
    {
      t: "Terumo Interventional Systems Progreat microcatheter product page.",
      u: "https://www.terumois.com/products/product-type/catheters/progreat.html",
    },
    {
      t: "Boston Scientific TruSelect 2.0 microcatheter product page.",
      u: "https://www.bostonscientific.com/us/en/healthcare-professionals/products/embolization-devices/microcatheters/truselect-2-0-microcatheter/fp90000209.html",
    },
    {
      t: "Boston Scientific Renegade HI-FLO microcatheter safety page.",
      u: "https://www.bostonscientific.com/us/en/healthcare-professionals/products/embolization-devices/microcatheters/renegade-hi-flo-microcatheter-kits-systems/fp90000162/renegade-hi-flo-microcatheter-kits-systems-indications-safety-warnings.html",
    },
    {
      t: "Boston Scientific Direxion microcatheter product page.",
      u: "https://www.bostonscientific.com/us/en/healthcare-professionals/products/embolization-devices/microcatheters/direxion-and-direxion-hi-flo-torqueable-microcatheters/fp90000154.html",
    },
    {
      t: "Merit Medical Maestro microcatheter product page.",
      u: "https://www.merit.com/product/merit-maestro-microcatheters/",
    },
    {
      t: "Stryker Trevo Trak 21, US contraindications, page 1.",
      u: trevoInstructions,
    },
    {
      t: "Prowler Select Plus and Prowler EX. FDA 510(k) summary K210838, pages 4–6.",
      u: prowlerSummary,
    },
    {
      t: "Embolx Sniper balloon occlusion catheter instructions for use.",
      u: "https://embolx.com/wp-content/uploads/2022/08/DC-0274-Rev-H-Sniper-IFU-SBC0629-series-normal-PDF-1.pdf",
    },
    {
      t: "Stryker TransForm occlusion balloon catheter product page.",
      u: "https://www.stryker.com/us/en/neurovascular/products/transform-occlusion-balloon-catheter.html",
    },
  ],
};
