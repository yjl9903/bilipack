import type { Position } from 'bilipack';

type Rect = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;
type Size = Pick<Rect, 'width' | 'height'>;
type Matrix = Pick<DOMMatrix, 'a' | 'b' | 'c' | 'd' | 'e' | 'f'>;

// Recover the full image in backing pixels, including the part outside the
// canvas. drawImage may receive a source subrectangle and a centred destination.
export function drawnRect(image: Size, matrix: Matrix, args: number[]): Rect | undefined {
  const { a, b, c, d, e, f } = matrix;
  if (b || c || a <= 0 || d <= 0) return;
  const [sx, sy, sw, sh, dx, dy, dw, dh] =
    args.length === 8
      ? args
      : [
          0,
          0,
          image.width,
          image.height,
          args[0],
          args[1],
          args[2] ?? image.width,
          args[3] ?? image.height
        ];
  if (
    ![sx, sy, dx, dy, a, d, e, f].every(Number.isFinite) ||
    ![sw, sh, dw, dh, image.width, image.height].every((n) => Number.isFinite(n) && n > 0)
  )
    return;
  return {
    left: e + a * (dx - (sx * dw) / sw),
    top: f + d * (dy - (sy * dh) / sh),
    width: (a * dw * image.width) / sw,
    height: (d * dh * image.height) / sh
  };
}

export interface Crop {
  position: Position;
  zoom: number;
}

// Native slider progress is logarithmic. The maximum depends on the image and
// the slot, so measure it on that canvas and never reuse it for another one.
export function zoomStep(zoom: number, maximum: number) {
  if (
    !Number.isFinite(zoom) ||
    !Number.isFinite(maximum) ||
    maximum <= 1 ||
    zoom < 1 ||
    zoom > maximum + 0.00001
  )
    throw new Error('缩放倍数超出当前封面的可用范围');
  return Math.round((100 * Math.log(zoom)) / Math.log(maximum)) / 100;
}

// Both axes can move after zooming. Use the horizontal backing scale on both
// axes because the native 236.25 CSS pixel height is rounded in canvas.height.
export function cropFromDrawing(
  image: Size,
  position: Position,
  drawing: Rect,
  backing: Size,
  bounds: Rect,
  box: Rect,
  previous?: Position
): Crop | undefined {
  const unit = bounds.width / backing.width;
  const width = drawing.width * unit;
  const height = drawing.height * unit;
  const fit = Math.max(box.width / image.width, box.height / image.height);
  const zoom = width / (image.width * fit);
  if (
    ![width, height, box.width, box.height, zoom, backing.height].every(
      (n) => Number.isFinite(n) && n > 0
    ) ||
    Math.abs(backing.height * unit - bounds.height) > 1 ||
    Math.abs(height - (width * image.height) / image.width) > 0.8 ||
    zoom < 0.9999
  )
    return;
  const result: Position = [...position];
  for (const axis of [0, 1] as const) {
    const travel = axis === 0 ? width - box.width : height - box.height;
    const offset =
      axis === 0
        ? box.left - bounds.left - drawing.left * unit
        : box.top - bounds.top - drawing.top * unit;
    if (!Number.isFinite(offset) || offset < -0.8 || offset > travel + 0.8) return;
    if (travel <= 0.001 || Math.abs(offset - (travel * position[axis]) / 100) <= 0.5001) continue;
    // A fixed axis belongs to the local configuration again after zooming out.
    // Reuse the last confirmed pan only for movable axes away from that baseline.
    if (previous && Math.abs(offset - (travel * previous[axis]) / 100) <= 0.5001) {
      result[axis] = previous[axis];
      continue;
    }
    const clamped = Math.min(travel, Math.max(0, offset));
    // At high zoom a tenth of a percent may span several CSS pixels.
    const precision = zoom > 1.000001 ? 1000 : 10;
    result[axis] = Math.round((clamped * 100 * precision) / travel) / precision;
  }
  return { position: result, zoom: Math.max(1, Number(zoom.toFixed(6))) };
}

export interface Drawing {
  rect: Rect;
  backing: Size;
  image: CanvasImageSource;
}

function imageSize(image: CanvasImageSource) {
  if ('naturalWidth' in image) return { width: image.naturalWidth, height: image.naturalHeight };
  if ('width' in image && typeof image.width === 'number' && typeof image.height === 'number')
    return { width: image.width, height: image.height };
}

// Observe only this editor's lower context. Do not change the prototype, retain
// a history of frames, or run pixel reads in the editor's drag handler.
export function watchDrawing(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const original = ctx.drawImage;
  const descriptor = Object.getOwnPropertyDescriptor(ctx, 'drawImage');
  let last: Drawing | undefined;
  function observe(this: CanvasRenderingContext2D, image: CanvasImageSource, ...args: number[]) {
    const result = Reflect.apply(original, this, [image, ...args]);
    if (this !== ctx) return result;
    last = undefined;
    try {
      const size = imageSize(image);
      const rect = size && drawnRect(size, this.getTransform(), args);
      if (rect) last = { image, rect, backing: { width: canvas.width, height: canvas.height } };
    } catch {
      // A browser or renderer may not expose the current transform.
    }
    return result;
  }
  try {
    Object.defineProperty(ctx, 'drawImage', { value: observe, configurable: true, writable: true });
  } catch {
    return;
  }
  return {
    read() {
      if (last?.backing.width === canvas.width && last.backing.height === canvas.height)
        return last;
    },
    stop() {
      last = undefined;
      if (ctx.drawImage !== observe) return;
      if (descriptor) Object.defineProperty(ctx, 'drawImage', descriptor);
      else Reflect.deleteProperty(ctx, 'drawImage');
    }
  };
}

// Watch dynamically mounted editors, including canvases recreated on a ratio
// switch. A pointer press also covers an editor already open at handover.
export function watchCoverDrawings(doc: Document) {
  const watches = new Map<HTMLCanvasElement, NonNullable<ReturnType<typeof watchDrawing>>>();
  const selector = '.cover-editor :is(#editor_16_9, #editor_4_3) canvas.lower-canvas';
  function scan() {
    for (const [canvas, watch] of watches) {
      if (canvas.isConnected && canvas.matches(selector)) continue;
      watch.stop();
      watches.delete(canvas);
    }
    for (const canvas of doc.querySelectorAll<HTMLCanvasElement>(selector)) {
      if (watches.has(canvas)) continue;
      const watch = watchDrawing(canvas);
      if (watch) watches.set(canvas, watch);
    }
  }
  const observer = new MutationObserver((records) => {
    if (
      records.some((record) =>
        [...record.addedNodes, ...record.removedNodes].some(
          (node) =>
            node instanceof Element && (node.matches('canvas') || node.querySelector('canvas'))
        )
      )
    )
      scan();
  });
  const press = (event: Event) => {
    if (event.target instanceof Element && event.target.closest('.cover-editor')) scan();
  };
  observer.observe(doc, { childList: true, subtree: true });
  doc.addEventListener('pointerdown', press, true);
  scan();
  return {
    read: (canvas: HTMLCanvasElement) => watches.get(canvas)?.read(),
    stop() {
      observer.disconnect();
      doc.removeEventListener('pointerdown', press, true);
      for (const watch of watches.values()) watch.stop();
      watches.clear();
    }
  };
}
