import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { whenCompiled } from './whenCompiled';

type Program = { isReady(): boolean };
const renderer = (programs: Map<THREE.Material, Program>) => ({ compile: () => new Set(programs.keys()), properties: { get: (m: THREE.Material) => ({ currentProgram: programs.get(m) }) } }) as unknown as THREE.WebGLRenderer;
const go = (r: THREE.WebGLRenderer, done: (e?: unknown) => void) => whenCompiled(r, new THREE.Scene(), new THREE.PerspectiveCamera(), done);
beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });

describe('whenCompiled', () => {
  it('is done once every program is ready, and at once when they are ready already', () => {
    const a = new THREE.Material(), b = new THREE.Material(), ready = { a: false, b: false }, done = vi.fn();
    go(renderer(new Map([[a, { isReady: () => ready.a }], [b, { isReady: () => ready.b }]])), done);
    ready.a = true; vi.advanceTimersByTime(50); expect(done).not.toHaveBeenCalled();
    ready.b = true; vi.advanceTimersByTime(10); expect(done).toHaveBeenCalledTimes(1); expect(done).toHaveBeenCalledWith();
    vi.advanceTimersByTime(100); expect(done).toHaveBeenCalledTimes(1);
    const now = vi.fn(); go(renderer(new Map([[a, { isReady: () => true }]])), now); expect(now).toHaveBeenCalledTimes(1);
  });
  it('a material disposed meanwhile has no program any more: it is not waited for', () => {
    const a = new THREE.Material(), b = new THREE.Material(), programs = new Map<THREE.Material, Program>([[a, { isReady: () => false }], [b, { isReady: () => false }]]), done = vi.fn();
    go(renderer(programs), done); programs.delete(a); vi.advanceTimersByTime(10); expect(done).not.toHaveBeenCalled();
    programs.set(b, { isReady: () => true }); vi.advanceTimersByTime(10); expect(done).toHaveBeenCalledWith();
  });
  it('an error while it waits is handed on, not thrown from a timer', () => {
    const a = new THREE.Material(); let bad = false; const done = vi.fn();
    go(renderer(new Map([[a, { isReady: () => { if (bad) throw new Error('gone'); return false; } }]])), done);
    bad = true; vi.advanceTimersByTime(10); expect(done).toHaveBeenCalledTimes(1); expect(String(done.mock.calls[0][0])).toContain('gone');
    vi.advanceTimersByTime(100); expect(done).toHaveBeenCalledTimes(1);
  });
});
