import { join } from 'path';
import sharp from 'sharp';

// Our logo in the bottom-right corner of a trip album's photos (gold and white, on a soft
// shadow so it reads on bright skies too). The photo is turned the right way up first
// (phones save it sideways with an "orientation" flag) and its camera data is dropped.

const LOGO = join(process.cwd(), 'assets', 'logo.png');
const LOGO_SHARE = 0.2; // logo width: 20% of the photo's shorter side
const MARGIN_SHARE = 0.03; // space to the edges
const OPACITY = 0.85;

let logoFile: Promise<Buffer> | null = null;
const logoBytes = () => (logoFile ??= sharp(LOGO).png().toBuffer());

// The logo at this width, a little see-through, and its blurred dark shadow
async function logoLayers(width: number) {
  const logo = await sharp(await logoBytes())
    .resize({ width, kernel: 'lanczos3' })
    .ensureAlpha()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = logo.info;
  const alpha = await sharp(logo.data).extractChannel(3).toBuffer();

  // Same shape in black, blurred: the shadow
  const blur = Math.max(2, Math.round(w / 60));
  const pad = blur * 3;
  const shadow = await sharp({
    create: { width: w, height: h, channels: 3, background: '#000000' },
  })
    .joinChannel(alpha)
    .extend({
      top: pad,
      bottom: pad,
      left: pad,
      right: pad,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .blur(blur)
    .ensureAlpha()
    .linear([1, 1, 1, 0.7], [0, 0, 0, 0]) // soft shadow
    .png()
    .toBuffer();

  const faded = await sharp(logo.data)
    .linear([1, 1, 1, OPACITY], [0, 0, 0, 0])
    .png()
    .toBuffer();
  return { logo: faded, shadow, w, h, pad };
}

// The photo, as a JPEG, with the logo on it. maxSide makes a smaller copy (the preview).
export async function watermark(
  input: Buffer,
  options: { maxSide?: number; quality?: number } = {},
) {
  let image = sharp(input, { failOn: 'error' }).rotate();
  if (options.maxSide) {
    image = image.resize({
      width: options.maxSide,
      height: options.maxSide,
      fit: 'inside',
      withoutEnlargement: true,
    });
  }
  const { data, info } = await image
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });

  const shorter = Math.min(info.width, info.height);
  const layers = await logoLayers(
    Math.max(60, Math.round(shorter * LOGO_SHARE)),
  );
  const margin = Math.round(shorter * MARGIN_SHARE);
  const left = Math.max(0, info.width - layers.w - margin);
  const top = Math.max(0, info.height - layers.h - margin);

  return sharp(data, {
    raw: { width: info.width, height: info.height, channels: info.channels },
  })
    .composite([
      {
        input: layers.shadow,
        left: Math.max(0, left - layers.pad),
        top: Math.max(0, top - layers.pad),
      },
      { input: layers.logo, left, top },
    ])
    .jpeg({ quality: options.quality ?? 90, mozjpeg: true })
    .toBuffer();
}

// The photo's width and height once turned the right way up; throws if it is not an image
export async function imageSize(input: Buffer) {
  const meta = await sharp(input, { failOn: 'error' }).metadata();
  if (!meta.width || !meta.height) throw new Error('Not an image');
  const sideways = (meta.orientation ?? 1) >= 5;
  return sideways
    ? { width: meta.height, height: meta.width }
    : { width: meta.width, height: meta.height };
}

// "image/jpeg", "image/png"... from the bytes themselves
export async function imageType(input: Buffer) {
  const { format } = await sharp(input).metadata();
  if (format === 'jpeg') return 'image/jpeg';
  return format ? `image/${format}` : 'image/jpeg';
}
