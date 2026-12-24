import { useGameStore } from '../store';
import { kitOf, resolveVehicle, type Kit } from './vehicle';

/** What the car being driven has to work (vehicle.ts kitOf). Two plain answers from the store, so a page that asks is drawn again only when one of them changes. */
export function useKit(): Kit {
  const power = useGameStore(s => { const c = s.drivingCarId && s.playerId ? s.gameState?.players[s.playerId]?.inventory.find(x => x.id === s.drivingCarId) : undefined; return c ? resolveVehicle(c).power : 'combustion'; });
  return kitOf(power, useGameStore(s => s.strip?.cars[s.drivingCarId ?? '']?.cfg.perf.nos ?? 0));
}
