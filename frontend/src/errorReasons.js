// The reasons of the backend (error_service.py), in words for the page.
export const KINDS = { fp: "False positives", fn: "Missed objects", confusion: "Confusions" };

export const REASONS = {
  bad_fit:         "Box fits badly",
  no_label:        "No such label there",
  wrong_class:     "Wrong class",
  second_box:      "Second box on one object",
  duplicate:       "Mostly under a higher box of its class",
  below_threshold: "Found, but below the threshold",
  rejected:        "Rejected by the specialist",
  not_found:       "No box of its own",
};

export const RULES = { match: "One box to one label (COCO)", overlap: "By overlap" };

export const SIZES = { small: "Small", medium: "Medium", large: "Large" };
