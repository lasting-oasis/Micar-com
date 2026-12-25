import { afterEach, describe, expect, it } from 'vitest';
import { ROWS, askFor, at, bindActs, fillIn, groupFields, kitLine, rowsFor, shownHolds, stepped, valueOf } from './optionRows';
import { HOLDS, OPTION_DEFAULTS, getOption, parseOptions, resetOptions, setOption, type DriveOptions } from './options';
import { ACTS, DEFAULTS, PadEar, keyLabel } from './bindings';
import { useDriveUi } from './driveUi';
import { GarageModel, type GarageCtx } from './garage';
import { STOCK_CFG } from './data';
import { t } from '../i18n';

const words = (k: string) => (['en', 'es'] as const).map(l => t(l, k));
describe('the option rows', () => {
  it('every row, value, note and group has words in both languages, none of them the key', () => {
    for (const k of [...ROWS.flatMap(r => ['opt.' + r.id, ...r.lab, ...(r.note ? ['opt.' + r.id + '.d'] : [])]), ...ROWS.map(r => 'opt.g.' + r.group), ...ACTS.map(a => 'act.' + a), ...HOLDS.flatMap(h => ['ctl.' + h, 'ctl.' + h + '.aria'])]) for (const w of words(k)) { expect(w, k).toBeTruthy(); expect(w, k).not.toBe(k); }
  });
  it('steps through every value and round, each one a value the storage keeps', () => {
    for (const r of ROWS) { let o: DriveOptions = { ...OPTION_DEFAULTS }; const seen = new Set<unknown>(), from = at(r, o); for (let i = 0; i < r.vals.length; i++) { o = parseOptions(JSON.stringify({ ...o, [r.k]: stepped(r, o) })); seen.add(valueOf(r, o)); } expect(seen.size, r.id).toBe(r.vals.length); expect(at(r, o), r.id).toBe(from); }
  });
  it('a default is one of each row\'s values', () => { for (const r of ROWS) expect(r.vals, r.id).toContain(valueOf(r, OPTION_DEFAULTS)); });
  it('the two hold buttons never do the same thing: taking the other one\'s swaps them', () => { const h1 = ROWS.find(r => r.id === 'hold1')!; expect(stepped(h1, OPTION_DEFAULTS)).toEqual(['drift', 'nos']); });
  it('hold buttons: none for a bottle the car does not have, none in a drag but nitrous and looking back', () => {
    expect(shownHolds(['nos', 'drift'], false, false)).toEqual([null, 'drift']); expect(shownHolds(['nos', 'drift'], true, true)).toEqual(['nos', null]); expect(shownHolds(['handbrake', 'lookBack'], false, true)).toEqual([null, 'lookBack']);
  });
  it('the sound: on or off, then five volumes with the main one first, each down in five steps to off and round, then the quiet room and one speaker', () => {
    const rows = ROWS.filter(r => r.group === 'sound'), vols = rows.slice(1, 6); expect(rows.map(r => r.id)).toEqual(['mute', 'volMaster', 'volEngine', 'volWorld', 'volFx', 'volUi', 'night', 'mono']); expect(rows.map(r => r.k)).toEqual(rows.map(r => r.id));
    for (const r of vols) { let o: DriveOptions = { ...OPTION_DEFAULTS }; const said: string[][] = []; for (let i = 0; i < 6; i++) { said.push(words(r.lab[at(r, o)])); o = parseOptions(JSON.stringify({ ...o, [r.k]: stepped(r, o) })); } expect(said, r.id).toEqual([['100%', '100 %'], ['80%', '80 %'], ['60%', '60 %'], ['40%', '40 %'], ['20%', '20 %'], ['Off', 'Sin sonido']]); expect(o[r.k]).toBe(1); }
    // the Garage lists every row with no heading over it: each says by itself what it turns down
    for (const l of [0, 1]) { const names = rows.map(r => words('opt.' + r.id)[l]); expect(new Set(names).size).toBe(rows.length); expect(names.every(n => n.length <= 34)).toBe(true); }
    expect(groupFields('sound')).toEqual(['mute', 'volMaster', 'volEngine', 'volWorld', 'volFx', 'volUi', 'night', 'mono']);
  });
  it('without a touch screen there are no touch rows', () => { expect(rowsFor(false).some(r => r.touch)).toBe(false); expect(rowsFor(true).length).toBe(ROWS.length); expect(groupFields('controls')).toEqual(['steer', 'controls', 'leftHanded', 'holds']); });
  it('with the old buttons the two hold buttons are always nitrous and hand brake, so they have no rows', () => {
    const ids = (controls: 'sticks' | 'buttons') => rowsFor(true, { controls }).map(r => r.id); expect(ids('sticks')).toEqual(ROWS.map(r => r.id)); expect(ids('buttons')).toEqual(ROWS.map(r => r.id).filter(id => !/^hold/.test(id)));
    setOption('controls', 'buttons'); expect(rowsFor(true).map(r => r.id)).toEqual(ids('buttons')); resetOptions(); // the Garage's list asks without them
  });
});

describe('the hydraulic kit', () => {
  afterEach(() => { resetOptions(); useDriveUi.setState({ device: 'keys', pad: 'xbox' }); });
  it('has its two rows on the key cards of a driver with the kit, and no action is left out there', () => { expect(bindActs(true)).toEqual(ACTS); expect(ACTS.filter(a => !bindActs(false).includes(a))).toEqual(['hydraulics', 'hop']); });
  it('is told by the keys it is on, or says that it has none', () => {
    const say = (o: Partial<DriveOptions>, dev: 'keys' | 'pad' | 'touch' = 'keys', l: 'en' | 'es' = 'en', pad: 'xbox' | 'ps' = 'xbox') => kitLine(l, { ...OPTION_DEFAULTS, ...o }, { device: dev, pad });
    expect(say({})).toBe('Hold H and steer, accelerate or brake to lift each end. J to hop.'); expect(say({}, 'keys', 'es')).toBe('Mantenga H y gire, acelere o frene para levantar cada extremo. J para saltar.');
    expect(say({ keys: { hydraulics: ['KeyK', 'KeyL'], hop: [] } })).toBe('Hold K/L and steer, accelerate or brake to lift each end. With the kit on your car, pause on The Strip and choose in Options › Keyboard what to press for: hop.');
    expect(say({}, 'pad')).toBe('With the kit on your car, pause on The Strip and choose in Options › Gamepad what to press for: hydraulics, hop.'); expect(say({}, 'pad', 'es')).toBe('Con el kit en su auto, haga una pausa en La Pista y elija en Opciones › Control qué presionar para: hidráulicos, saltar.'); expect(say({ pad: { hydraulics: ['b3'], hop: ['a3-'], camera: [] } }, 'pad', 'en', 'ps')).toBe('Hold △ and steer, accelerate or brake to lift each end. R↑ to hop.');
  });
  it('names the cards that can do it by what is written on their buttons (the Garage\'s own Options have none), and who has them: a driver with the kit', () => {
    for (const l of ['en', 'es'] as const) for (const dev of ['keys', 'pad'] as const) { const s = kitLine(l, { keys: { hydraulics: [], hop: [] }, pad: {} }, { device: dev, pad: 'xbox' }); expect(s).toContain(`${t(l, 'opt.title')} › ${t(l, 'opt.' + dev)} `); expect(s).toContain(l === 'en' ? 'on The Strip' : 'en La Pista'); expect(s).not.toMatch(/[{}]/); }
  });
  it('says before it is bought on a phone that a phone alone cannot work it', () => {
    const o = { keys: {}, pad: {} } as Parameters<typeof kitLine>[1];
    expect(kitLine('en', o, { device: 'touch', pad: 'xbox' })).toBe('Works only with a keyboard or a gamepad.'); expect(kitLine('es', o, { device: 'touch', pad: 'xbox' })).toBe('Solo funciona con un teclado o un control.');
  });
  it('in the Garage too, where it is sold', () => {
    const g = new GarageModel({ money: () => 0, stage: () => 1, car: () => ({ id: 'a', state: { cfg: STOCK_CFG, tune: {}, owned: [] } }), cars: () => [], sfx() {}, toast() {}, getOpt: getOption } as unknown as GarageCtx);
    g.state.stack.push({ cat: 'hydraulics', sel: 0 }); expect(g.desc()).toBe(''); g.state.stack[1].sel = 1; expect(g.desc()).toMatch(/^Hold H .* J to hop\.$/);
    setOption('keys', { nos: ['KeyH', 'AltRight'], hydraulics: ['AltLeft'] }); expect(g.desc()).toMatch(/^Hold Alt left /); useDriveUi.setState({ device: 'pad' }); expect(g.desc()).toMatch(/^With the kit on your car, pause on The Strip /);
  });
});

describe('a line of the cards with its names put in', () => {
  const es = (k: string, m: Record<string, string>) => fillIn(t('es', k), m);
  it('ends in one full stop, also when the last name is short for something', () => {
    expect(es('opt.swap', { key: 'G', act: 'luces', now: keyLabel('AltLeft', 'es') })).toBe('G era para: luces. Eso ahora se hace con Alt izq.');
    expect(es('opt.swap', { key: 'W', act: 'nitro', now: 'Mayús izq., Num Enter' })).toBe('W era para: nitro. Eso ahora se hace con Mayús izq., Num Enter.');
    expect(es('opt.swap', { key: 'W', act: 'nitro', now: keyLabel('Period', 'es') })).toBe('W era para: nitro. Eso ahora se hace con ..'); // here the first one is the key
    for (const c of [...Object.values(DEFAULTS.keys).flat(), 'NumpadEnter']) for (const l of ['en', 'es'] as const) expect(fillIn(t(l, 'opt.swap'), { key: 'Q', act: 'nitro', now: keyLabel(c, l) }), c).toMatch(/[^.]\.$/);
    expect(es('opt.swap', { key: keyLabel('ShiftLeft', 'es'), act: 'subir marcha', now: 'Q' })).toBe('Mayús izq. era para: subir marcha. Eso ahora se hace con Q.'); expect(fillIn('{key} to hop.', {})).toBe(' to hop.');
  });
  it('says of an action that lost its last key that it has none, whether its name is one or many', () => {
    for (const a of ACTS) for (const l of ['en', 'es'] as const) expect(fillIn(t(l, 'opt.swapNone'), { key: 'T', act: t(l, 'act.' + a) })).toBe(l === 'en' ? `T was for: ${t(l, 'act.' + a)}. That is now unassigned.` : `T era para: ${t(l, 'act.' + a)}. Esa acción queda ahora sin asignar.`);
  });
  it('that asks for a button says of Menu what it does there: it gives up, but on pause, which comes with it, it is bound like the rest', () => {
    const pad = (down: number) => ({ axes: [], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === down, value: +(i === down) })) });
    for (const a of ACTS) for (const l of ['en', 'es'] as const) {
      const heard = new PadEar(a, pad(-1)).hear(pad(9)), line = fillIn(t(l, askFor('pad', a)), { act: t(l, 'act.' + a), menu: 'Menu' });
      expect(line, a).toContain(`: ${t(l, 'act.' + a)}. Menu `); expect(/\. Menu (or Esc cancels|o Esc cancela)\.$/.test(line), line).toBe(heard === 'cancel'); expect(line, a).toMatch(/Esc (cancels|cancela)\.$/);
    }
    for (const a of ACTS) expect(askFor('keys', a)).toBe('opt.pressKey');
  });
  it('every answer to a key has its words: refused as fixed, as the last one, and as one that does not say which it is', () => { for (const r of ['fixed', 'last', 'unknown']) for (const w of words('opt.' + r)) { expect(w).not.toBe('opt.' + r); expect(w.startsWith('{key}')).toBe(r !== 'unknown'); } });
});
