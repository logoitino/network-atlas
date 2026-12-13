/* PSU wording for the swap bench (B4-3): with the device known, name its own power-supply command (planner/commission psuShow, passed in by
   Builder as SwapJob.psuCmd); with no CLI for it, the power status page; only with no device at all, the per-OS example list (cli-vendors-6 / F5). */
export const PSU_STATUS_GENERIC='the power-supply status (e.g. "show environment power" on IOS / NX-OS / EOS, "show chassis environment" on Junos)';
/** `cmd`: the device's own command; null = the device has no CLI for it (UniFi, …); undefined = no device known. */
export const psuSeatedTip=(cmd:string|null|undefined):string=>cmd?`PSU LED green: confirm it with "${cmd}".`:cmd===null?'PSU LED green: confirm it on the device\'s power status page.':`PSU LED green: confirm it in ${PSU_STATUS_GENERIC}.`;
