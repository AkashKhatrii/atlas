/**
 * Builds the landing globe's textures from public-domain NASA imagery.
 *
 *   npm run data:globe
 *
 * Output (public/globe/): earth-day-4k.jpg, earth-day-2k.jpg, earth-ocean-mask-2k.png,
 * earth-clouds-2k.png, earth-static.jpg. Credit: NASA Blue Marble / GIBS.
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const OUT = path.join(process.cwd(), "public/globe");
const wms = (layer: string, time: string | null, w: number, h: number, format: "jpeg" | "png") =>
  "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0" +
  `&LAYERS=${layer}${time ? `&TIME=${time}` : ""}&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=${w}&HEIGHT=${h}` +
  `&FORMAT=image/${format}${format === "png" ? "&TRANSPARENT=TRUE" : ""}`;

const DAY = wms("BlueMarble_ShadedRelief_Bathymetry", null, 4096, 2048, "jpeg");
const CLOUDY_DAY = wms("MODIS_Terra_CorrectedReflectance_TrueColor", "2024-07-15", 2048, 1024, "jpeg");
const CLOUD_FALLBACK = "https://eoimages.gsfc.nasa.gov/images/imagerecords/57000/57747/cloud_combined_2048.jpg";

async function download(url: string, timeoutMs = 120_000): Promise<Buffer> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  const type = res.headers.get("content-type") ?? "";
  if (!type.startsWith("image/")) throw new Error(`Not an image (${type}) for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Clouds are the pixels that are bright and nearly grey in a true-colour image. */
async function cloudsFromTrueColour(jpeg: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(jpeg).resize(2048, 1024).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(info.width * info.height * 4);
  for (let i = 0, p = 0; i < data.length; i += 3, p += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const min = Math.min(r, g, b), max = Math.max(r, g, b);
    const grey = max - min < 40;
    const alpha = grey ? Math.max(0, Math.min(255, Math.round(((min - 120) / 100) * 255))) : 0;
    out[p] = out[p + 1] = out[p + 2] = 255;
    out[p + 3] = alpha;
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).blur(1.2).png().toBuffer();
}

/** White where the Blue Marble ocean is blue-dominant, black over land and ice. */
async function oceanMask(jpeg: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(jpeg).resize(2048, 1024).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(info.width * info.height);
  for (let i = 0, p = 0; i < data.length; i += 3, p++) {
    const r = data[i], b = data[i + 2];
    out[p] = b > r + 12 && b < 200 ? 255 : 0;
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 1 } }).blur(1).png().toBuffer();
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const day = await download(DAY);
  await sharp(day).resize(4096, 2048).jpeg({ quality: 82, mozjpeg: true }).toFile(path.join(OUT, "earth-day-4k.jpg"));
  await sharp(day).resize(2048, 1024).jpeg({ quality: 82, mozjpeg: true }).toFile(path.join(OUT, "earth-day-2k.jpg"));
  await sharp(day).resize(1024, 512).jpeg({ quality: 78, mozjpeg: true }).toFile(path.join(OUT, "earth-static.jpg"));
  await sharp(await oceanMask(day)).toFile(path.join(OUT, "earth-ocean-mask-2k.png"));

  let clouds: Buffer;
  try {
    clouds = await cloudsFromTrueColour(await download(CLOUDY_DAY));
  } catch (e) {
    console.warn(`True-colour clouds unavailable (${(e as Error).message}); trying the Blue Marble cloud mosaic.`);
    const grey = await download(CLOUD_FALLBACK, 180_000);
    // The mosaic is greyscale cloud cover: use it as the alpha of a white image.
    const alpha = await sharp(grey).resize(2048, 1024).greyscale().linear(1.4, -40).toColourspace("b-w").raw().toBuffer();
    const rgba = Buffer.alloc(2048 * 1024 * 4);
    for (let p = 0; p < 2048 * 1024; p++) {
      rgba[p * 4] = rgba[p * 4 + 1] = rgba[p * 4 + 2] = 255;
      rgba[p * 4 + 3] = alpha[p];
    }
    clouds = await sharp(rgba, { raw: { width: 2048, height: 1024, channels: 4 } }).png().toBuffer();
  }
  await sharp(clouds).toFile(path.join(OUT, "earth-clouds-2k.png"));
  console.log("Wrote globe textures to public/globe.");
}

void main();
