import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fleet } from './models';
import { parseMicar } from '../scene/car/carMeshes';

function body(directory: string, id: string) {
  const file = readFileSync(new URL('../../' + directory + '/' + id + '.glb', import.meta.url));
  expect(file.toString('ascii', 0, 4)).toBe('glTF');
  const doc = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
  const node = doc.nodes.find((n: { name: string }) => n.name === 'body');
  expect(doc.nodes.some((n: { name: string }) => n.name === 'far')).toBe(true);
  const meta = JSON.parse(node.extras.micar);
  expect(parseMicar(meta).id).toBe(id);
  return meta;
}

describe('Studio pairs', () => {
  it('offers five distinct earlier and current rental bodies', () => {
    expect(fleet).toHaveLength(5);
    expect(new Set(fleet.flatMap(c => [c.current, c.earlier])).size).toBe(10);
  });
  for (const car of fleet) it(car.name + ' compares its archived source to its shipped body', () => {
    const old = body('public/studio/cars', car.earlier);
    const current = body('public/cars', car.current);
    expect(current.reference).toBe(old.id);
    expect(car.current.startsWith('rental-')).toBe(true);
  });
});
