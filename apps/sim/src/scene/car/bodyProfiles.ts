// Art-directed proportions of catalog cars that have no scanned body. Dimensions are in the
// game's art scale, relative to the loft. Rake moves the top fore/aft per unit of height.
import type { BodyStyle } from '../../world/data';

type BodyProfile = { style: BodyStyle; width: number; height: number; length: number; rake: number };
function profile(style: BodyStyle, width: number, height: number, length: number, rake: number): BodyProfile {
    return { style, width, height, length, rake };
}
export const BODY_PROFILES: Readonly<Record<string, BodyProfile | undefined>> = {
    'toyota-rav4':        profile('suv',       .94, .94, .92, -.06),
    'toyota-prius':       profile('hatchback', .98, .92, 1.10, -.15),
    'toyota-supra':       profile('sports',    .96, 1.02, .94, .12),
    'ford-ranger':        profile('truck',     .94, .97, .98, .02),
    'ford-mustang':       profile('coupe',    1.04, 1.01, 1.03, .11),
    'ford-explorer':      profile('suv',      1.05, 1.04, 1.05, .04),
    'honda-accord':       profile('sedan',    1.01, .95, 1.04, -.08),
    'honda-pilot':        profile('suv',      1.07, 1.06, 1.04, -.05),
    'chevrolet-silverado':profile('truck',    1.08, 1.07, 1.10, -.03),
    'chevrolet-colorado': profile('truck',     .96, .93, .99, .07),
    'chevrolet-corvette': profile('sports',   1.02, .92, 1.03, -.24),
    'bmw-x5':             profile('suv',      1.04, .97, 1.01, .06),
    'bmw-m4':             profile('coupe',    1.01, .97, 1.01, .04),
};
