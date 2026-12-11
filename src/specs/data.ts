/* SPECS: one datasheet capability record per catalog model key (appliance modelKey or chassis reference). */
import type {DeviceSpec} from './types.ts';
import {NETWORK_SPECS} from './network.ts';
import {OTHER_SPECS} from './other.ts';
import {ADDED_SPECS} from './added.ts';
import {NVIDIA_SPECS} from './nvidia.ts';
import {V28_SPECS} from './v28.ts';
import {SITE_HARDWARE_SPECS} from './siteHardware.ts';
import {applyPhysical} from './physical.ts';
export type {DeviceSpec} from './types.ts';
export const SPECS:Record<string,DeviceSpec>={...NETWORK_SPECS,...OTHER_SPECS,...ADDED_SPECS,...NVIDIA_SPECS,...V28_SPECS,...SITE_HARDWARE_SPECS};
applyPhysical(SPECS);
