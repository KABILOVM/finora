import { vi } from 'vitest';

/**
 * Только для тестов: в jsdom нет ни холста, ни Web Animations. fakeCanvas подставляет 2D-контекст, который принимает любые вызовы и
 * ничего не рисует; fakeAnimate — element.animate, который возвращает управляемую «анимацию».
 */
export function fakeContext(): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => undefined };
  return new Proxy({} as Record<string, unknown>, {
    get(target, key) {
      if (key in target) return target[key as string];
      if (key === 'createRadialGradient' || key === 'createLinearGradient') return () => gradient;
      if (key === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
      return () => undefined;
    },
    set(target, key, value) {
      target[key as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

export function fakeCanvas(): void {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => (kind === '2d' ? fakeContext() : null)) as never);
}

export interface FakeAnimation {
  currentTime: number | null;
  onfinish: (() => void) | null;
  oncancel: (() => void) | null;
  cancel: () => void;
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions | number | undefined;
  target: Element;
}

/** Все анимации, запущенные с последнего fakeAnimate(). */
export const animations: FakeAnimation[] = [];

export function fakeAnimate(): void {
  animations.length = 0;
  Object.defineProperty(Element.prototype, 'animate', {
    configurable: true,
    writable: true,
    value(this: Element, keyframes: Keyframe[], options?: KeyframeAnimationOptions | number): FakeAnimation {
      const a: FakeAnimation = {
        currentTime: 0,
        onfinish: null,
        oncancel: null,
        keyframes,
        options,
        target: this,
        cancel: () => a.oncancel?.(),
      };
      animations.push(a);
      return a;
    },
  });
}

export function dropAnimate(): void {
  delete (Element.prototype as { animate?: unknown }).animate;
}
