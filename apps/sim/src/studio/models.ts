import { carMeshId } from '../scene/car/carMeshes';
import { RENTAL_FLEET, type RentalKey } from '../world/rental';

// These are the earlier MiCar game assets, already processed after generation.
// The rebuild measured these exact donors (assets/cars/exteriors/references.py).
const sources: Record<RentalKey, string> = {
  ronin: 'nissan-370z', civet: 'volkswagen-golf-gti', kanjo: 'honda-fit',
  tsubasa: 'mitsubishi-lancer', brute: 'chevrolet-camaro',
};
export const fleet = RENTAL_FLEET.map(car => ({
  ...car, name: car.make + ' ' + car.model, earlier: sources[car.key],
  current: carMeshId(car.make, car.model)!,
}));
export const paint = [
  ['#2a9df4', 'Pacific blue', 'Azul Pacífico'], ['#ffd23f', 'Canary', 'Amarillo'],
  ['#dd283f', 'Cherry', 'Cereza'], ['#f3f6fb', 'Pearl', 'Perla'],
  ['#088782', 'Teal', 'Turquesa'], ['#424956', 'Graphite', 'Grafito'],
];
export const views = [
  ['studioFront', 'Front', 'Frente'], ['side', 'Side', 'Perfil'],
  ['rear34', 'Rear', 'Atrás'], ['wheel', 'Wheel', 'Rueda'],
];
