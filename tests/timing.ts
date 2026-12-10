/* Wall-clock bounds in tests are tuned for one `npm test` on an otherwise quiet machine. When several run at once (parallel AI agents),
   real contention (~2x) trips them: set ATLAS_TIME_SCALE (e.g. 3) for those runs, and rerun a single file to confirm a timing-only failure.
   Strict by default on purpose: machine load can't tell us. On Ian's Mac os.loadavg() sits at 100–200 while the machine is responsive
   (security agents' threads count as load), so a load-scaled budget sat at its cap and weakened every bound; a wall/CPU-time probe and a
   work-rate probe didn't see 20–40 competing processes either (measured 2026-12-10). */
export const budgetWith=(ms:number,env:string|undefined):number=>{const o=env===undefined||env.trim()===''?NaN:Number(env);return Number.isFinite(o)&&o>0?ms*o:ms;};
export const budget=(ms:number):number=>budgetWith(ms,process.env.ATLAS_TIME_SCALE);
