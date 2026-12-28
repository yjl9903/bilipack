import type { CoverSource } from '../input/types';
import { unique } from './controls';
import { cropFromDrawing, zoomStep, type watchCoverDrawings } from './crop-drawing';
import { waitFor, type Operation } from './operation';

type Drawings = ReturnType<typeof watchCoverDrawings>;

function measure(slot: Element, source: CoverSource, drawings: Drawings) {
  const canvas = unique<HTMLCanvasElement>(slot, 'canvas.lower-canvas');
  const frame = drawings.read(canvas);
  if (!frame) return;
  const bounds = canvas.getBoundingClientRect();
  const box = unique(slot, '.crop-box-fixed').getBoundingClientRect();
  const crop = cropFromDrawing(source, source.position, frame.rect, frame.backing, bounds, box);
  if (!crop) return;
  return { frame, crop };
}

export async function applyZoom(
  slot: Element,
  source: CoverSource,
  drawings: Drawings,
  operation: Operation
) {
  const root = unique(slot.parentElement!, '.scale-slider');
  const rail = unique(root, '.vue-slider-rail');
  const dot = unique<HTMLElement>(root, '.vue-slider-dot');
  const view = slot.ownerDocument.defaultView!;
  async function set(step: number) {
    const previous = measure(slot, source, drawings)?.frame;
    const rect = rail.getBoundingClientRect();
    if (!rect.width) throw new Error('封面缩放滑块不可用');
    const x = rect.left + step * rect.width;
    const event = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      view,
      clientX: x,
      clientY: rect.top + rect.height / 2
    });
    // The native rail has more steps than CSS pixels. MouseEvent rounds its
    // coordinates to integers, which would skip some valid slider values.
    Object.defineProperties(event, { clientX: { value: x }, pageX: { value: x + view.scrollX } });
    operation.write(() => rail.dispatchEvent(event));
    return waitFor(() => {
      const result = measure(slot, source, drawings);
      if (
        result &&
        result.frame !== previous &&
        Math.abs(parseFloat(dot.style.left) - step * 100) < 0.001
      )
        return result.crop;
    }, operation);
  }
  const maximum = await set(1);
  const step = zoomStep(source.zoom ?? 1, maximum.zoom);
  const actual = step === 1 ? maximum : await set(step);
  if (Math.abs(actual.zoom - Math.pow(maximum.zoom, step)) > 0.0001)
    throw new Error('封面缩放与目标不一致');
  return actual.zoom;
}

export function verifyZoom(
  slot: Element,
  source: CoverSource,
  drawings: Drawings,
  zoom: number,
  operation: Operation
) {
  return waitFor(() => {
    const current = measure(slot, source, drawings)?.crop;
    if (!current) return;
    if (current.zoom !== zoom || current.position.some((v, i) => v !== source.position[i])) return;
    return true;
  }, operation).catch((error) => {
    operation.check();
    throw new Error('重开后无法确认封面缩放和裁剪位置', { cause: error });
  });
}
