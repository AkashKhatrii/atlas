/**
 * Intercity rail network used for estimates when no live timetable is available.
 *
 * This is network topology, not journey results: each edge records which kind of line links two hubs, and
 * the planner derives times from geometry and the line class. Hubs are catalogue destinations (by slug) or,
 * for junctions the catalogue doesn't carry, a named point. Switzerland is left out on purpose: its live
 * timetable provider answers those journeys.
 *
 * Line classes are effective straight-line speeds including stops, calibrated against typical fastest
 * published services (Trenitalia/Italo, SNCF, Renfe, DB, ÖBB, NS, National Rail, CP, ČD). Reviewed 2026-12.
 */
export const RAIL_LINE_CLASSES = {
  /** Dedicated lines at 300 km/h (LGV, AVE). */
  "hsr-300": 195,
  /** High-speed lines at 250–300 km/h with more stops (Italian AV, German NBS, HS1 approaches). */
  hsr: 150,
  /** Upgraded main lines and fast intercity services. */
  fast: 95,
  /** Conventional intercity lines. */
  conventional: 70,
  /** Slow mountain or coastal main lines. */
  mountain: 52,
} as const;
export type RailLineClass = keyof typeof RAIL_LINE_CLASSES;

export interface RailHub {
  /** Catalogue slug when the hub is a catalogue destination; otherwise a junction id. */
  id: string;
  name: string;
  countryCode: string;
  /** City-centre coordinates (catalogue) or the station (junctions). */
  lat: number;
  lng: number;
}

const hub = (id: string, name: string, countryCode: string, lat: number, lng: number): RailHub => ({ id, name, countryCode, lat, lng });

export const RAIL_HUBS: RailHub[] = [
  hub("rome", "Roma Termini", "IT", 41.893, 12.483),
  hub("florence", "Firenze S.M.N.", "IT", 43.771, 11.254),
  hub("venice", "Venezia S. Lucia", "IT", 45.44, 12.332),
  hub("milan", "Milano Centrale", "IT", 45.467, 9.19),
  hub("naples", "Napoli Centrale", "IT", 40.836, 14.249),
  hub("bologna", "Bologna Centrale", "IT", 44.494, 11.343),
  hub("turin", "Torino Porta Nuova", "IT", 45.079, 7.676),
  hub("verona", "Verona Porta Nuova", "IT", 45.439, 10.993),
  hub("bolzano", "Bolzano/Bozen", "IT", 46.498, 11.355),
  hub("padua", "Padova", "IT", 45.418, 11.88),
  hub("paris", "Paris", "FR", 48.857, 2.352),
  hub("lyon", "Lyon Part-Dieu", "FR", 45.767, 4.835),
  hub("marseille", "Marseille St-Charles", "FR", 43.297, 5.376),
  hub("avignon", "Avignon TGV", "FR", 43.949, 4.808),
  hub("nice", "Nice-Ville", "FR", 43.702, 7.268),
  hub("bordeaux", "Bordeaux St-Jean", "FR", 44.838, -0.579),
  hub("strasbourg", "Strasbourg", "FR", 48.573, 7.752),
  hub("lille", "Lille Europe", "FR", 50.639, 3.075),
  hub("brussels", "Bruxelles-Midi", "BE", 50.836, 4.336),
  hub("amsterdam", "Amsterdam Centraal", "NL", 52.367, 4.883),
  hub("rotterdam", "Rotterdam Centraal", "NL", 51.92, 4.48),
  hub("london", "London", "GB", 51.507, -0.128),
  hub("york", "York", "GB", 53.95, -1.083),
  hub("edinburgh", "Edinburgh Waverley", "GB", 55.953, -3.189),
  hub("liverpool", "Liverpool Lime Street", "GB", 53.407, -2.992),
  hub("bath", "Bath Spa", "GB", 51.381, -2.36),
  hub("oxford", "Oxford", "GB", 51.752, -1.258),
  hub("cambridge", "Cambridge", "GB", 52.208, 0.122),
  hub("madrid", "Madrid", "ES", 40.417, -3.703),
  hub("barcelona", "Barcelona Sants", "ES", 41.383, 2.177),
  hub("zaragoza", "Zaragoza-Delicias", "ES", 41.659, -0.911),
  hub("cordoba-spain", "Córdoba", "ES", 37.89, -4.78),
  hub("seville", "Sevilla Santa Justa", "ES", 37.389, -5.995),
  hub("antequera", "Antequera-Santa Ana", "ES", 37.019, -4.561),
  hub("malaga", "Málaga María Zambrano", "ES", 36.717, -4.417),
  hub("granada", "Granada", "ES", 37.175, -3.6),
  hub("valencia", "València Joaquín Sorolla", "ES", 39.47, -0.376),
  hub("toledo-spain", "Toledo", "ES", 39.867, -4.033),
  hub("lisbon", "Lisboa", "PT", 38.708, -9.139),
  hub("coimbra", "Coimbra-B", "PT", 40.211, -8.429),
  hub("porto", "Porto Campanhã", "PT", 41.15, -8.611),
  hub("berlin", "Berlin Hbf", "DE", 52.517, 13.383),
  hub("hamburg", "Hamburg Hbf", "DE", 53.55, 10.0),
  hub("munich", "München Hbf", "DE", 48.138, 11.575),
  hub("cologne", "Köln Hbf", "DE", 50.942, 6.958),
  hub("dresden", "Dresden Hbf", "DE", 51.049, 13.738),
  hub("heidelberg", "Heidelberg Hbf", "DE", 49.409, 8.695),
  hub("frankfurt", "Frankfurt (Main) Hbf", "DE", 50.107, 8.663),
  hub("stuttgart", "Stuttgart Hbf", "DE", 48.784, 9.182),
  hub("nuremberg", "Nürnberg Hbf", "DE", 49.446, 11.082),
  hub("vienna", "Wien Hbf", "AT", 48.208, 16.372),
  hub("salzburg", "Salzburg Hbf", "AT", 47.8, 13.045),
  hub("innsbruck", "Innsbruck Hbf", "AT", 47.268, 11.393),
  hub("graz", "Graz Hbf", "AT", 47.071, 15.439),
  hub("linz", "Linz Hbf", "AT", 48.306, 14.286),
  hub("prague", "Praha hl.n.", "CZ", 50.087, 14.421),
  hub("brno", "Brno hl.n.", "CZ", 49.195, 16.608),
];

/** [hub, hub, line class]. Hubs are catalogue slugs or junction ids. Edges are bidirectional. */
export const RAIL_EDGES: [string, string, RailLineClass][] = [
  // Italy
  ["turin", "milan", "hsr"],
  ["milan", "bologna", "hsr"],
  ["bologna", "florence", "hsr"],
  ["florence", "rome", "hsr"],
  ["rome", "naples", "hsr"],
  ["bologna", "padua", "fast"],
  ["padua", "venice", "fast"],
  ["milan", "verona", "fast"],
  ["verona", "padua", "fast"],
  ["verona", "bolzano", "fast"],
  // France, Belgium, Netherlands, Great Britain
  ["paris", "lyon", "hsr-300"],
  ["lyon", "avignon", "hsr-300"],
  ["avignon", "marseille", "hsr-300"],
  ["marseille", "nice", "conventional"],
  ["paris", "bordeaux", "hsr-300"],
  ["paris", "strasbourg", "hsr-300"],
  ["paris", "lille", "hsr-300"],
  ["lille", "brussels", "hsr-300"],
  ["lille", "london", "hsr-300"],
  ["brussels", "rotterdam", "fast"],
  ["rotterdam", "amsterdam", "fast"],
  ["strasbourg", "stuttgart", "fast"],
  ["lyon", "turin", "mountain"],
  ["london", "york", "hsr"],
  ["york", "edinburgh", "fast"],
  ["london", "liverpool", "hsr"],
  ["london", "bath", "fast"],
  ["london", "oxford", "fast"],
  ["london", "cambridge", "fast"],
  // Spain, Portugal
  ["madrid", "zaragoza", "hsr-300"],
  ["zaragoza", "barcelona", "hsr-300"],
  ["madrid", "cordoba-spain", "hsr"],
  ["cordoba-spain", "seville", "hsr"],
  ["cordoba-spain", "antequera", "hsr"],
  ["antequera", "malaga", "hsr"],
  ["antequera", "granada", "fast"],
  ["madrid", "valencia", "hsr-300"],
  ["madrid", "toledo-spain", "hsr"],
  ["barcelona", "valencia", "fast"],
  ["lisbon", "coimbra", "fast"],
  ["coimbra", "porto", "fast"],
  // Germany, Austria, Czechia
  ["berlin", "hamburg", "hsr"],
  ["berlin", "nuremberg", "hsr"],
  ["nuremberg", "munich", "hsr"],
  ["nuremberg", "frankfurt", "fast"],
  ["frankfurt", "cologne", "hsr-300"],
  ["frankfurt", "stuttgart", "hsr"],
  ["frankfurt", "heidelberg", "fast"],
  ["stuttgart", "munich", "fast"],
  ["hamburg", "cologne", "fast"],
  ["cologne", "brussels", "fast"],
  ["berlin", "dresden", "fast"],
  ["dresden", "prague", "conventional"],
  ["prague", "brno", "conventional"],
  ["brno", "vienna", "conventional"],
  ["vienna", "linz", "hsr"],
  ["linz", "salzburg", "fast"],
  ["salzburg", "munich", "fast"],
  ["salzburg", "innsbruck", "conventional"],
  ["innsbruck", "bolzano", "mountain"],
  ["innsbruck", "munich", "conventional"],
  ["vienna", "graz", "conventional"],
];
