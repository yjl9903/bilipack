import type { CoverPositionField, Position } from 'bilipack';
import type { CoverImage } from '../input/types';
import type { CoverReadings } from '../workflow/port';
import { unique, visible } from './controls';

// A minimum-fit image travels along just one axis. Compare narrow strips along
// that axis, including the visible margins outside the fixed crop (important
// for a flat-colour image). Never choose arbitrarily between tied positions.
export function matchOffset(
  original: Uint8ClampedArray,
  screen: Uint8ClampedArray,
  stride: number,
  margin: number,
  travel: number
) {
  const scores: number[] = [];
  let best = 0;
  for (let offset = 0; offset <= travel; offset++) {
    let error = 0;
    const shift = (offset - margin) * stride;
    for (let i = 0; i < screen.length; i++) {
      error += Math.abs(screen[i] - (original[i + shift] ?? 0));
    }
    scores.push(error / screen.length);
    if (scores[offset] < scores[best]) best = offset;
  }
  if (
    scores[best] > 12 ||
    scores.some(
      (score, x) => Math.abs(x - best) > Math.max(1, travel / 100) && score <= scores[best] + 0.15
    )
  )
    throw new Error('无法唯一匹配原图，已保留本地裁剪位置');
  return best;
}

function strip(doc: Document, image: CanvasImageSource, horizontal: boolean, length: number) {
  const canvas = doc.createElement('canvas');
  canvas.width = 16;
  canvas.height = length;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法读取封面画布');
  ctx.imageSmoothingQuality = 'high';
  if (horizontal) {
    ctx.setTransform(0, 1, 1, 0, 0, 0);
    ctx.drawImage(image, 0, 0, length, 16);
  } else ctx.drawImage(image, 0, 0, 16, length);
  return ctx.getImageData(0, 0, 16, length).data;
}

function sampleCrop(dialog: Element, { ratio, source }: CoverImage) {
  if (source.mode !== 'single') return;
  const slot = unique(dialog, '#editor_' + ratio.replace(':', '_'));
  const canvas = unique<HTMLCanvasElement>(slot, 'canvas.lower-canvas');
  const box = unique(slot, '.crop-box-fixed').getBoundingClientRect();
  const bounds = canvas.getBoundingClientRect();
  if (!box.width || !box.height || !bounds.width || !bounds.height)
    throw new Error('封面画布尚未就绪');
  const scale = Math.max(box.width / source.width, box.height / source.height);
  const horizontal = source.width * scale - box.width > 1;
  const span = (horizontal ? source.width : source.height) * scale;
  const size = horizontal ? box.width : box.height;
  if (span - size <= 1) return;
  const dot = slot.parentElement?.querySelector<HTMLElement>('.scale-slider .vue-slider-dot');
  if (dot && parseFloat(dot.style.left) > 0)
    throw new Error('缩放无法用裁剪位置表示，已保留本地配置');
  const precision = Math.min(2, 1600 / span);
  const length = Math.round(span * precision);
  const margin = Math.round(
    (horizontal ? box.left - bounds.left : box.top - bounds.top) * precision
  );
  const travel = length - Math.round(size * precision);
  const screen = strip(
    dialog.ownerDocument,
    canvas,
    horizontal,
    Math.round((horizontal ? bounds.width : bounds.height) * precision)
  );
  return (image: ImageBitmap) => {
    const original = strip(dialog.ownerDocument, image, horizontal, length);
    const offset = matchOffset(original, screen, 16 * 4, margin, travel);
    const position: Position = [...source.position];
    const axis = horizontal ? 0 : 1;
    // Native dragging and CSS coordinates round to pixels.
    if (Math.abs((position[axis] * travel) / 100 - offset) > precision)
      position[axis] = Math.round((offset * 1000) / travel) / 10;
    return position;
  };
}

/** Read the canvas before the native confirmation destroys it. Only publish
 * after the dialog closes, and discard a cancelled or superseded confirmation. */
export function observeCoverPositions(
  doc: Document,
  files: readonly CoverImage[],
  changed: (values: CoverReadings) => void
) {
  const source = files[0]?.source;
  if (source?.mode !== 'single') return () => {};
  let pending: AbortController | undefined;
  let confirmed: CoverReadings = {};
  const onClick = (event: MouseEvent) => {
    const button =
      event.target instanceof Element
        ? event.target.closest('.cover-editor-button .button, .cover-editor-button .submit')
        : null;
    const dialog = button?.closest('.cover-editor');
    if (!button || !dialog) return;
    if (button.classList.contains('disabled')) return;
    if (pending) {
      pending.abort();
      pending = undefined;
      changed(confirmed);
    }
    if (!button.classList.contains('submit')) return;
    // Block stale writes while Bilibili is still applying the new crop.
    changed({});
    pending = new AbortController();
    const signal = pending.signal;
    const readings: CoverReadings = {};
    const samples = new Map<CoverPositionField, (image: ImageBitmap) => Position>();
    for (const file of files) {
      const field = file.ratio === '16:9' ? 'cover.wide_position' : 'cover.standard_position';
      try {
        const sample = sampleCrop(dialog, file);
        if (sample) samples.set(field, sample);
      } catch (error) {
        readings[field] = (error as Error).message;
      }
    }
    const read = async () => {
      if (!samples.size) return;
      const image = await createImageBitmap(source.file, { imageOrientation: 'from-image' });
      try {
        if (signal.aborted) return;
        for (const [field, sample] of samples) {
          try {
            readings[field] = sample(image);
          } catch (error) {
            readings[field] = (error as Error).message;
          }
        }
      } finally {
        image.close();
      }
    };
    const ready = read().catch(() => {
      for (const field of samples.keys()) readings[field] = '无法读取原图，已保留本地裁剪位置';
    });
    const end = Date.now() + 30000;
    const check = () => {
      if (signal.aborted) return;
      if (Date.now() > end) {
        pending = undefined;
        changed(confirmed);
        return;
      }
      if (dialog.isConnected && visible(dialog)) {
        window.setTimeout(check, 100);
        return;
      }
      void ready.then(() => {
        if (signal.aborted) return;
        pending = undefined;
        if (doc.querySelector('.cover-module-main .cover-img')) confirmed = readings;
        changed(confirmed);
      });
    };
    window.setTimeout(check, 100);
  };
  doc.addEventListener('click', onClick, true);
  return () => {
    pending?.abort();
    doc.removeEventListener('click', onClick, true);
  };
}
