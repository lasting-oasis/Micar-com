// The driving game's strings, one file for each part of it, so that two people working on different parts do not
// edit the same lines. i18n.tsx reads them all as part of its dictionary; a key may appear in one file only.
import type { Entry } from './entry';
import { DRIVE_STRINGS } from './drive';
import { RULES_STRINGS } from './rules';
import { ROUTE_STRINGS } from './route';
import { START_STRINGS } from './start';
import { ONLINE_STRINGS } from './online';
import { GARAGE_STRINGS } from './garage';
import { CITY_STRINGS } from './city';

export const WORLD_STRING_FILES: Readonly<Record<string, Record<string, Entry>>> = {
  drive: DRIVE_STRINGS,
  rules: RULES_STRINGS,
  route: ROUTE_STRINGS,
  start: START_STRINGS,
  online: ONLINE_STRINGS,
  garage: GARAGE_STRINGS,
  city: CITY_STRINGS,
};
export const WORLD_STRINGS: Record<string, Entry> = Object.assign({}, ...Object.values(WORLD_STRING_FILES));
