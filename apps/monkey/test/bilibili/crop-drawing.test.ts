import { expect, it, vi } from 'vitest';
import {
  drawnRect,
  cropFromDrawing,
  zoomStep,
  watchDrawing
} from '../../src/bilibili/crop-drawing';
import { trackConfirmations } from '../../src/bilibili/crop-position';
import { coverPan } from '../../src/bilibili/cover';

const bounds = { left: 140.5, top: 56.25, width: 420, height: 236.25 };
const box = { ...bounds, left: bounds.left + 52.5, width: 315 };
const image = { width: 1280, height: 720 };
const identity = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

it('projects all drawImage signatures, including a source subrectangle', () => {
  const matrix = { ...identity, a: 0.5, d: 0.5, e: 200, f: 100 };
  const expected = { left: -120, top: -80, width: 640, height: 360 };
  expect(drawnRect(image, matrix, [-640, -360])).toEqual(expected);
  expect(drawnRect(image, matrix, [-640, -360, 1280, 720])).toEqual(expected);
  expect(drawnRect(image, matrix, [240, 160, 800, 400, -400, -200, 800, 400])).toEqual(expected);
  expect(drawnRect(image, { ...matrix, b: 1 }, [0, 0])).toBeUndefined();
  expect(drawnRect(image, { ...matrix, d: -1 }, [0, 0])).toBeUndefined();
});

it.each([1, 1.25, 1.5, 2, 3])(
  'round trips fractional and repeated native pans at scale %s',
  (dpr) => {
    const backing = {
      width: Math.round(bounds.width * dpr),
      height: Math.round(bounds.height * dpr)
    };
    for (const viewport of [bounds, box]) {
      for (const size of [
        image,
        { width: 1600, height: 1000 },
        { width: 900, height: 1600 },
        { width: 2500, height: 800 }
      ]) {
        const scale = Math.max(viewport.width / size.width, viewport.height / size.height);
        const width = size.width * scale;
        const height = size.height * scale;
        const axis = width > viewport.width + 1 ? 0 : 1;
        for (const value of [0, 74.2, 100, 9, 50, 0]) {
          const pan = coverPan(size.width, size.height, viewport.width, viewport.height, [
            value,
            value
          ]);
          const drawing = {
            left: ((bounds.width - width) / 2 + pan.x) * dpr,
            top: ((bounds.height - height) / 2 + pan.y) * dpr,
            width: width * dpr,
            height: height * dpr
          };
          const actual = cropFromDrawing(size, [30, 65], drawing, backing, bounds, viewport);
          expect(actual?.zoom).toBe(1);
          if (height === viewport.height && width === viewport.width)
            expect(actual?.position).toEqual([30, 65]);
          else expect(actual?.position).toEqual(axis === 0 ? [value, 65] : [30, value]);
        }
      }
    }
  }
);

it('reads zoom and rejects a displaced fixed axis and an out-of-range pan', () => {
  const rect = { left: 0, top: 0, width: 420, height: 236.25 };
  const read = (patch: Partial<typeof rect>) =>
    cropFromDrawing(image, [65, 50], { ...rect, ...patch }, bounds, bounds, box);
  expect(read({ width: 462, height: 259.875 })?.zoom).toBe(1.1);
  expect(read({ top: 10 })).toBeUndefined();
  expect(read({ left: -64 })).toBeUndefined();
  expect(read({ left: -15.6 })?.position).toEqual([65, 50]);
  expect(read({ left: -16.8 })?.position).toEqual([66, 50]);
});

it('records only this canvas and removes its own wrapper without changing the renderer', () => {
  const drawImage = vi.fn();
  const prototype = { drawImage, getTransform: () => identity };
  const ctx = Object.create(prototype) as CanvasRenderingContext2D;
  const canvas = { width: 420, height: 236, getContext: () => ctx } as unknown as HTMLCanvasElement;
  const layer = document.createElement('canvas');
  const watch = watchDrawing(canvas)!;
  expect(prototype.drawImage).toBe(drawImage);
  ctx.drawImage(layer, 1, 2);
  ctx.drawImage(layer, -34, 0, 420, 236);
  expect(drawImage).toHaveBeenLastCalledWith(layer, -34, 0, 420, 236);
  expect(watch.read()?.rect.left).toBe(-34);
  canvas.width = 840;
  expect(watch.read()).toBeUndefined();
  watch.stop();
  expect(Object.hasOwn(ctx, 'drawImage')).toBe(false);
  expect(ctx.drawImage).toBe(drawImage);
  const again = watchDrawing(canvas)!;
  const replacement = vi.fn();
  ctx.drawImage = replacement;
  again.stop();
  expect(ctx.drawImage).toBe(replacement);
});

it('keeps only the latest confirmed pan across fast reopens, cancellation and teardown', () => {
  const changed = vi.fn();
  const tracker = trackConfirmations(changed);
  const a = document.createElement('div');
  const b = document.createElement('div');
  const first = tracker.start(a);
  tracker.cancel(b);
  expect(first.signal.aborted).toBe(false);
  first.finish({ 'cover.standard_position': [65, 50] });
  const superseded = tracker.start(b);
  const latest = tracker.start(a);
  expect(superseded.signal.aborted).toBe(true);
  latest.finish({ 'cover.standard_position': [80, 50] });
  superseded.finish({ 'cover.standard_position': [40, 50] });
  expect(changed).toHaveBeenLastCalledWith({ 'cover.standard_position': [80, 50] });
  const cancelled = tracker.start(b);
  tracker.cancel(b);
  cancelled.finish({ 'cover.standard_position': [10, 50] });
  expect(changed).toHaveBeenLastCalledWith({ 'cover.standard_position': [80, 50] });
  const stale = tracker.start(a);
  tracker.stop();
  changed.mockClear();
  stale.finish({ 'cover.standard_position': [20, 50] });
  expect(changed).not.toHaveBeenCalled();
});

it.each([
  [3.6, 0.74],
  [4.8, 0.29],
  [4.8, 1],
  [3.6, 0]
])('recovers the native step for maximum %s and progress %s', (maximum, step) => {
  expect(zoomStep(Number((maximum ** step).toFixed(6)), maximum)).toBe(step);
});
it('does not silently clamp an unsupported zoom', () => {
  expect(() => zoomStep(5, 4.8)).toThrow('缩放');
  expect(() => zoomStep(2, 1)).toThrow('缩放');
});
it('round trips both axes after zoom, including images matching the crop ratio', () => {
  for (const viewport of [bounds, box]) {
    for (const zoom of [1.576014, 2, 3.6]) {
      for (const position of [
        [44.321, 30.51],
        [0, 100],
        [100, 0]
      ] as [number, number][]) {
        const { x, y } = coverPan(
          image.width,
          image.height,
          viewport.width,
          viewport.height,
          position,
          zoom
        );
        const width = 420 * zoom,
          height = 236.25 * zoom;
        const drawing = {
          left: (bounds.width - width) / 2 + x,
          top: (bounds.height - height) / 2 + y,
          width,
          height
        };
        expect(cropFromDrawing(image, [50, 50], drawing, bounds, bounds, viewport)).toEqual({
          position,
          zoom
        });
      }
    }
  }
});

it('drops stale pans on fixed axes when zoom returns to minimum', () => {
  const drawing = { ...bounds, left: 0, top: 0 };
  expect(cropFromDrawing(image, [65, 70], drawing, bounds, bounds, bounds, [32, 17])).toEqual({
    position: [65, 70],
    zoom: 1
  });
  expect(cropFromDrawing(image, [65, 70], drawing, bounds, bounds, box, [32, 17])).toEqual({
    position: [50, 70],
    zoom: 1
  });
});
