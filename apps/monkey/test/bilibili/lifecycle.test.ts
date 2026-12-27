import { expect, it, vi } from 'vitest';
import { observeFields } from '../../src/bilibili/lifecycle';

it('batches native inputs and DOM-only changes and cancels pending reads on teardown', async () => {
  vi.useFakeTimers();
  const form = document.createElement('form');
  const input = document.createElement('input');
  form.append(input);
  const changed = vi.fn();
  const stop = observeFields(form, changed);
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new Event('change'));
  await vi.advanceTimersByTimeAsync(150);
  expect(changed).toHaveBeenCalledTimes(1);
  form.append('标签');
  input.classList.add('active');
  await vi.advanceTimersByTimeAsync(150);
  expect(changed).toHaveBeenCalledTimes(2);
  input.dispatchEvent(new Event('input'));
  stop();
  form.append('其他');
  input.dispatchEvent(new Event('change'));
  await vi.advanceTimersByTimeAsync(300);
  expect(changed).toHaveBeenCalledTimes(2);
});

it('captures newly revealed controls before a fast first edit without sampling animation styles', async () => {
  vi.useFakeTimers();
  const form = document.createElement('form');
  const field = document.createElement('input');
  field.type = 'checkbox';
  field.style.display = 'none';
  form.append(field);
  const seen: boolean[] = [];
  const stop = observeFields(form, () => seen.push(field.checked));
  field.style.display = '';
  await Promise.resolve();
  field.dispatchEvent(new Event('pointerdown'));
  field.checked = true;
  field.dispatchEvent(new Event('change'));
  await vi.advanceTimersByTimeAsync(160);
  expect(seen).toEqual([false, true]);
  field.style.width = '90%';
  await vi.advanceTimersByTimeAsync(160);
  expect(seen).toEqual([false, true]);
  stop();
});
