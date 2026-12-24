import type { Entry } from './entry';

/** The driving itself: gear changes, nitrous, lost time, prompts, controls and comfort settings. */
export const DRIVE_STRINGS: Record<string, Entry> = {
  // what the race calls out over the road (words.ts)
  'msg.go': { en: 'GO', es: '¡YA!' },
  'msg.lap': { en: 'Lap {n}', es: 'Vuelta {n}' },
  'msg.wrongWay': { en: 'Wrong way', es: 'Sentido contrario' },
  'msg.finish': { en: 'Finish', es: 'Meta' },
  'msg.outOfTime': { en: 'Out of time', es: 'Se acabó el tiempo' },
  'msg.falseStart': { en: 'False start', es: 'Salida en falso' },
  'msg.driftLost': { en: 'Crash: drift lost', es: 'Choque: derrape perdido' },
  'msg.blown': { en: 'Engine blown', es: 'Motor averiado' },
  'msg.crashedTraffic': { en: 'Crashed into traffic', es: 'Chocó contra el tráfico' },
  'msg.perfect': { en: 'Perfect shift', es: 'Cambio perfecto' },
  'msg.outrun': { en: 'Outrun: get {n} m ahead', es: 'Carrera libre: saque {n} m de ventaja' },
  'msg.outrunWon': { en: 'Outrun won', es: 'Carrera libre ganada' },
  'msg.outrunLost': { en: 'Outrun lost', es: 'Carrera libre perdida' },
  'msg.outrunOff': { en: 'Outrun lost: off the route', es: 'Carrera libre perdida: fuera de la ruta' },
  // the phone's driving controls (TouchSticks.tsx) and the fuel readout
  'ctl.steer': { en: 'Steering', es: 'Volante' },
  'ctl.pedals': { en: 'Gas and brake', es: 'Acelerador y freno' },
  'ctl.gas': { en: 'GAS', es: 'ACELERAR' },
  'ctl.brakeR': { en: 'BRAKE / R', es: 'FRENO / R' },
  'ctl.nos': { en: 'NOS', es: 'Nitro' },
  'ctl.nos.aria': { en: 'Nitrous (hold)', es: 'Nitro (mantener)' },
  'ctl.drift': { en: 'Drift', es: 'Derrape' },
  'ctl.drift.aria': { en: 'Drift (hold)', es: 'Derrape (mantener)' },
  'ctl.gearDn': { en: '▼ Gear', es: '▼ Marcha' },
  'ctl.gearUp': { en: '▲ Gear', es: '▲ Marcha' },
  'ctl.gearDn.aria': { en: 'Shift down', es: 'Reducir marcha' },
  'ctl.gearUp.aria': { en: 'Shift up', es: 'Subir marcha' },
  'fuel.deliver': { en: 'Roadside fuel delivery (~$1,200)', es: 'Pedir gasolina a domicilio (~$1,200)' },
  'fuel.left': { en: 'Low fuel: {n}%', es: 'Poco combustible: {n} %' },
};
