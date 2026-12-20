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
const CLOUD_W = 2048;
const CLOUD_H = 1024;
const wms = (layer: string, time: string | null, w: number, h: number, format: "jpeg" | "png") =>
  "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0" +
  `&LAYERS=${layer}${time ? `&TIME=${time}` : ""}&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=${w}&HEIGHT=${h}` +
  `&FORMAT=image/${format}${format === "png" ? "&TRANSPARENT=TRUE" : ""}`;

const DAY = wms("BlueMarble_ShadedRelief_Bathymetry", null, 4096, 2048, "jpeg");
const CLOUD_DAYS = ["2024-07-13", "2024-07-14", "2024-07-15", "2024-07-16", "2024-07-17", "2024-07-18", "2024-07-19"];
const CLOUD_FALLBACK = "https://eoimages.gsfc.nasa.gov/images/imagerecords/57000/57747/cloud_combined_2048.jpg";

async function download(url: string, timeoutMs = 120_000): Promise<Buffer> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  const type = res.headers.get("content-type") ?? "";
  if (!type.startsWith("image/")) throw new Error(`Not an image (${type}) for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

function cloudAlpha(r: number, g: number, b: number): number {
  const min = Math.min(r, g, b), max = Math.max(r, g, b);
  const grey = max - min < 40;
  return grey ? Math.max(0, Math.min(255, Math.round(((min - 120) / 100) * 255))) : 0;
}

function isIceOrSnow(r: number, g: number, b: number): boolean {
  return Math.min(r, g, b) > 170 && Math.max(r, g, b) - Math.min(r, g, b) < 40;
}

function quantizeAlpha16(alpha: number): number {
  return Math.round((Math.max(0, Math.min(255, alpha)) / 255) * 15) * 17;
}

async function dayRgb2k(dayJpeg: Buffer): Promise<Buffer> {
  // Match the written 2k day texture so ice tests on public/globe agree with the mask.
  const jpeg = await sharp(dayJpeg).resize(CLOUD_W, CLOUD_H).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  const { data, info } = await sharp(jpeg).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== CLOUD_W || info.height !== CLOUD_H) {
    throw new Error(`Unexpected day size ${info.width}x${info.height}`);
  }
  return data;
}

async function rgbaClouds(alpha: Buffer | Uint8Array, width: number, height: number, day: Buffer): Promise<Buffer> {
  const rgba = Buffer.alloc(width * height * 4);
  for (let p = 0; p < width * height; p++) {
    rgba[p * 4] = rgba[p * 4 + 1] = rgba[p * 4 + 2] = 255;
    rgba[p * 4 + 3] = alpha[p];
  }
  const blurred = await sharp(rgba, { raw: { width, height, channels: 4 } }).blur(1.2).ensureAlpha().raw().toBuffer();
  for (let i = 0, p = 0; p < width * height; i += 3, p++) {
    blurred[p * 4] = blurred[p * 4 + 1] = blurred[p * 4 + 2] = 255;
    // Re-apply after blur and quantisation so snow cannot keep bled cloud alpha.
    blurred[p * 4 + 3] = isIceOrSnow(day[i], day[i + 1], day[i + 2]) ? 0 : quantizeAlpha16(blurred[p * 4 + 3]);
  }
  return sharp(blurred, { raw: { width, height, channels: 4 } })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer();
}

/** Multi-day MODIS clouds: skip no-data, average known days, then mask ice from Blue Marble. */
async function cloudsFromTrueColourDays(jpegs: Buffer[], dayJpeg: Buffer): Promise<Buffer> {
  const pixels = CLOUD_W * CLOUD_H;
  const sum = new Float64Array(pixels);
  const count = new Uint16Array(pixels);

  for (const jpeg of jpegs) {
    const { data, info } = await sharp(jpeg).resize(CLOUD_W, CLOUD_H).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    if (info.width !== CLOUD_W || info.height !== CLOUD_H) {
      throw new Error(`Unexpected true-colour size ${info.width}x${info.height}`);
    }
    for (let i = 0, p = 0; i < data.length; i += 3, p++) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (Math.max(r, g, b) < 12) continue;
      sum[p] += cloudAlpha(r, g, b);
      count[p] += 1;
    }
  }

  const day = await dayRgb2k(dayJpeg);
  const alpha = Buffer.alloc(pixels);
  for (let i = 0, p = 0; p < pixels; i += 3, p++) {
    let a = count[p] === 0 ? 0 : Math.round(sum[p] / count[p]);
    if (isIceOrSnow(day[i], day[i + 1], day[i + 2])) a = 0;
    alpha[p] = a;
  }
  return rgbaClouds(alpha, CLOUD_W, CLOUD_H, day);
}

async function cloudsFromFallback(dayJpeg: Buffer): Promise<Buffer> {
  const grey = await download(CLOUD_FALLBACK, 180_000);
  // The mosaic is greyscale cloud cover: use it as the alpha of a white image.
  const raw = await sharp(grey).resize(CLOUD_W, CLOUD_H).greyscale().linear(1.4, -40).toColourspace("b-w").raw().toBuffer();
  const day = await dayRgb2k(dayJpeg);
  const alpha = Buffer.alloc(CLOUD_W * CLOUD_H);
  for (let i = 0, p = 0; p < alpha.length; i += 3, p++) {
    alpha[p] = isIceOrSnow(day[i], day[i + 1], day[i + 2]) ? 0 : raw[p];
  }
  return rgbaClouds(alpha, CLOUD_W, CLOUD_H, day);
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
    const jpegs: Buffer[] = [];
    for (const time of CLOUD_DAYS) {
      try {
        jpegs.push(await download(wms("MODIS_Terra_CorrectedReflectance_TrueColor", time, CLOUD_W, CLOUD_H, "jpeg")));
      } catch (dayError) {
        console.warn(`Skipping cloud day ${time} (${(dayError as Error).message}).`);
      }
    }
    if (jpegs.length < 5) {
      throw new Error(`Only ${jpegs.length} of ${CLOUD_DAYS.length} true-colour cloud days downloaded`);
    }
    clouds = await cloudsFromTrueColourDays(jpegs, day);
  } catch (e) {
    console.warn(`True-colour clouds unavailable (${(e as Error).message}); trying the Blue Marble cloud mosaic.`);
    try {
      clouds = await cloudsFromFallback(day);
    } catch (fallbackError) {
      throw new Error(`Cloud fallback failed (${(fallbackError as Error).message})`);
    }
  }
  await sharp(clouds).toFile(path.join(OUT, "earth-clouds-2k.png"));
  console.log("Wrote globe textures to public/globe.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
