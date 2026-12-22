# Visit virtually — From above

## Goal
Offer an elevated Google Photo Sphere / lookout panorama (“From above”) for every place, defaulting to that mode, with Street as an explicit switch.

## Modes
- **From above** (default): search up to ~2 km; prefer Photo Spheres / BEST; heading toward the place.
- **Street**: nearest outdoor camera within ~150 m (existing behaviour); Mapillary fallback only in this mode.

## Empty
If From above finds nothing, show a short reason and **Try Street**. Do not silently swap modes.

## Out of scope
Google Aerial View video, 3D tiles, inventing imagery where none exists.
