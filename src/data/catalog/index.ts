import { austriaCatalog } from "./austria";
import { czechiaCatalog } from "./czechia";
import { franceCatalog } from "./france";
import { germanyCatalog } from "./germany";
import { greeceCatalog } from "./greece";
import { italyCatalog } from "./italy";
import { maldivesCatalog } from "./maldives";
import { mauritiusCatalog } from "./mauritius";
import { netherlandsCatalog } from "./netherlands";
import { portugalCatalog } from "./portugal";
import { seychellesCatalog } from "./seychelles";
import { spainCatalog } from "./spain";
import { sriLankaCatalog } from "./sri-lanka";
import { uaeCatalog } from "./uae";
import { switzerlandCatalog } from "./switzerland";
import { thailandCatalog } from "./thailand";
import type { EditorialEntry } from "./types";
import { unitedKingdomCatalog } from "./united-kingdom";
import { vietnamCatalog } from "./vietnam";

/**
 * Curated regional catalogues keyed by ISO 3166-1 alpha-2 code. Adding a
 * country means adding a file here and running the import scripts — no
 * architectural changes. Every country listed here is live in the app.
 */
export const catalogs: Record<string, { entries: EditorialEntry[] }> = {
  CH: { entries: switzerlandCatalog },
  FR: { entries: franceCatalog },
  IT: { entries: italyCatalog },
  AT: { entries: austriaCatalog },
  DE: { entries: germanyCatalog },
  ES: { entries: spainCatalog },
  GB: { entries: unitedKingdomCatalog },
  NL: { entries: netherlandsCatalog },
  PT: { entries: portugalCatalog },
  CZ: { entries: czechiaCatalog },
  GR: { entries: greeceCatalog },
  TH: { entries: thailandCatalog },
  MV: { entries: maldivesCatalog },
  AE: { entries: uaeCatalog },
  LK: { entries: sriLankaCatalog },
  SC: { entries: seychellesCatalog },
  MU: { entries: mauritiusCatalog },
  VN: { entries: vietnamCatalog },
};
