import { zoomField, type CoverPositionField, type Position } from 'bilipack';
import type { CoverImage, CoverSource } from '../input/types';
import type { CoverReadings } from '../workflow/port';
import { unique, visible } from './controls';
import { cropFromDrawing, watchCoverDrawings, type Crop, type Drawing } from './crop-drawing';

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

function strip(
  doc: Document,
  image: HTMLCanvasElement | ImageBitmap,
  horizontal: boolean,
  length: number,
  start = 0,
  fraction = 1
) {
  const canvas = doc.createElement('canvas');
  canvas.width = 16;
  canvas.height = length;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法读取封面画布');
  ctx.imageSmoothingQuality = 'high';
  if (horizontal) {
    ctx.setTransform(0, 1, 1, 0, 0, 0);
    ctx.drawImage(
      image,
      0,
      start * image.height,
      image.width,
      fraction * image.height,
      0,
      0,
      length,
      16
    );
  } else
    ctx.drawImage(
      image,
      start * image.width,
      0,
      fraction * image.width,
      image.height,
      0,
      0,
      16,
      length
    );
  return ctx.getImageData(0, 0, 16, length).data;
}

// Verify the drawing source against the selected file. Dimensions alone do
// not identify a cover, and a canvas may show a cache or a different image.
function thumbnail(doc: Document, image: CanvasImageSource) {
  const canvas = doc.createElement('canvas');
  canvas.width = canvas.height = 48;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法读取封面画布');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, 48, 48);
  return ctx.getImageData(0, 0, 48, 48).data;
}

function sameImage(a: Uint8ClampedArray, b: Uint8ClampedArray) {
  let error = 0;
  let visible = false;
  for (let i = 0; i < a.length; i++) {
    error += Math.abs(a[i] - b[i]);
    if (i % 4 === 3 && a[i] > 0) visible = true;
  }
  return visible && error / a.length <= 3;
}

function sampleCrop(
  dialog: Element,
  { ratio, source }: CoverImage,
  drawings: ReturnType<typeof watchCoverDrawings>,
  previous?: Position | string
) {
  const slot = unique(dialog, '#editor_' + ratio.replace(':', '_'));
  const canvas = unique<HTMLCanvasElement>(slot, 'canvas.lower-canvas');
  const box = unique(slot, '.crop-box-fixed').getBoundingClientRect();
  const dot = slot.parentElement?.querySelector<HTMLElement>('.scale-slider .vue-slider-dot');
  const slider = dot ? parseFloat(dot.style.left) : undefined;
  return captureCrop(canvas, box, source, drawings.read(canvas), previous, slider);
}

// Take all editor-dependent readings before confirmation removes the canvases.
// The original file can be decoded and checked asynchronously afterwards.
export function captureCrop(
  canvas: HTMLCanvasElement,
  box: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  source: CoverSource,
  frame: Drawing | undefined,
  previous?: Position | string,
  slider?: number
) {
  const doc = canvas.ownerDocument;
  const bounds = canvas.getBoundingClientRect();
  if (!box.width || !box.height || !bounds.width || !bounds.height)
    throw new Error('封面画布尚未就绪');
  const scale = Math.max(box.width / source.width, box.height / source.height);
  const horizontal = source.width * scale - box.width > 1;
  const span = (horizontal ? source.width : source.height) * scale;
  const size = horizontal ? box.width : box.height;
  const reference = Array.isArray(previous) ? previous : source.position;
  if (frame) {
    const measured = cropFromDrawing(
      source,
      source.position,
      frame.rect,
      frame.backing,
      bounds,
      box,
      reference
    );
    if (measured) {
      if (slider !== undefined && slider > 0 !== measured.zoom > 1)
        throw new Error('缩放尚未稳定，已保留本地构图');
      const native = thumbnail(doc, frame.image);
      return (image: ImageBitmap) => {
        if (!sameImage(native, thumbnail(doc, image)))
          throw new Error('封面与本地原图不一致，已保留本地裁剪位置');
        return measured;
      };
    }
  }
  if ((slider ?? 0) > 0 || (source.zoom ?? 1) > 1)
    throw new Error('无法确认封面缩放，已保留本地构图');
  if (span - size <= 1) return;
  const precision = Math.min(2, 1600 / span);
  const length = Math.round(span * precision);
  const margin = Math.round(
    (horizontal ? box.left - bounds.left : box.top - bounds.top) * precision
  );
  const travel = length - Math.round(size * precision);
  const screen = strip(
    doc,
    canvas,
    horizontal,
    Math.round((horizontal ? bounds.width : bounds.height) * precision),
    horizontal ? (box.top - bounds.top) / bounds.height : (box.left - bounds.left) / bounds.width,
    horizontal ? box.height / bounds.height : box.width / bounds.width
  );
  return (image: ImageBitmap) => {
    const original = strip(doc, image, horizontal, length);
    const offset = matchOffset(original, screen, 16 * 4, margin, travel);
    const position: Position = [...source.position];
    const axis = horizontal ? 0 : 1;
    // Native dragging and CSS coordinates round to pixels.
    if (Math.abs((position[axis] * travel) / 100 - offset) > precision)
      position[axis] =
        Math.abs((reference[axis] * travel) / 100 - offset) <= precision
          ? reference[axis]
          : Math.round((offset * 1000) / travel) / 10;
    return { position, zoom: 1 };
  };
}

// A second confirmation supersedes the first. Cancelling a newly opened
// dialog, however, must not discard the last image still being decoded.
export function trackConfirmations(changed: (values: CoverReadings) => void) {
  let pending: { dialog: Element; controller: AbortController } | undefined;
  let confirmed: CoverReadings = {};
  function stop() {
    pending?.controller.abort();
    pending = undefined;
  }
  return {
    start(dialog: Element) {
      stop();
      const controller = new AbortController();
      pending = { dialog, controller };
      changed({}); // Block stale writes until the current confirmation settles.
      return {
        signal: controller.signal,
        previous: confirmed,
        finish(values = confirmed) {
          if (pending?.controller !== controller) return;
          pending = undefined;
          confirmed = values;
          changed(confirmed);
        }
      };
    },
    cancel(dialog: Element) {
      if (pending?.dialog !== dialog) return;
      stop();
      changed(confirmed);
    },
    stop
  };
}

/** Read the canvas before the native confirmation destroys it. Only publish
 * after the dialog closes, and discard a cancelled or superseded confirmation. */
export function observeCoverPositions(
  doc: Document,
  files: () => readonly CoverImage[],
  changed: (values: CoverReadings) => void
) {
  if (!files().length) return () => {};
  const drawings = watchCoverDrawings(doc);
  const confirmations = trackConfirmations(changed);
  const onClick = (event: MouseEvent) => {
    const button =
      event.target instanceof Element
        ? event.target.closest('.cover-editor-button .button, .cover-editor-button .submit')
        : null;
    const dialog = button?.closest('.cover-editor');
    if (!button || !dialog) return;
    if (button.matches('.disabled,:disabled')) return;
    if (!button.classList.contains('submit')) {
      confirmations.cancel(dialog);
      return;
    }
    const { signal, previous, finish } = confirmations.start(dialog);
    const readings: CoverReadings = {};
    const samples = new Map<File, Map<CoverPositionField, (image: ImageBitmap) => Crop>>();
    for (const file of files()) {
      const field = file.ratio === '16:9' ? 'cover.wide_position' : 'cover.standard_position';
      try {
        const sample = sampleCrop(dialog, file, drawings, previous[field]);
        if (!sample) continue;
        let group = samples.get(file.source.file);
        if (!group) {
          group = new Map();
          samples.set(file.source.file, group);
        }
        group.set(field, sample);
      } catch (error) {
        readings[field] = (error as Error).message;
      }
    }
    const ready = Promise.all(
      Array.from(samples, async ([file, group]) => {
        let image: ImageBitmap | undefined;
        try {
          image = await createImageBitmap(file, { imageOrientation: 'from-image' });
          if (signal.aborted) return;
          for (const [field, sample] of group) {
            try {
              const crop = sample(image);
              readings[field] = crop.position;
              readings[zoomField(field)] = crop.zoom;
            } catch (error) {
              readings[field] = (error as Error).message;
            }
          }
        } catch {
          for (const field of group.keys()) readings[field] = '无法读取原图，已保留本地裁剪位置';
        } finally {
          image?.close();
        }
      })
    );
    const end = Date.now() + 30000;
    const check = () => {
      if (signal.aborted) return;
      if (Date.now() > end) {
        finish();
        return;
      }
      if (
        (dialog.isConnected && visible(dialog)) ||
        !doc.querySelector('.cover-module-main .cover-img')
      ) {
        timer = window.setTimeout(check, 100);
        return;
      }
      void ready.then(() => finish(readings));
    };
    let timer = window.setTimeout(check, 100);
    signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true });
  };
  doc.addEventListener('click', onClick, true);
  return () => {
    drawings.stop();
    confirmations.stop();
    doc.removeEventListener('click', onClick, true);
  };
}
