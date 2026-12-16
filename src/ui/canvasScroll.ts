/* Pure viewport-to-scrollbar math shared by every 2D pan/zoom canvas
   (Network Builder 2D map, Data Center rack elevation, Logical Diagram, and Data Center Floor Plan). */

export type ScrollBounds={minX:number;maxX:number;minY:number;maxY:number};
export type AxisTrack={
 /** World/canvas coordinate at the start of the scrollable span. */spanMin:number;
 /** World/canvas coordinate at the end of the scrollable span. */spanMax:number;
 /** Minimum valid viewport origin (=== spanMin). */scrollMin:number;
 /** Maximum valid viewport origin (spanMax - viewSize). */scrollMax:number;
 /** Thumb length as a fraction of the track (0.10 .. 1.0). */thumbFrac:number;
 /** Thumb leading-edge offset as a fraction of the track (0 .. 1 - thumbFrac). */offsetFrac:number;
 /** True when scrollMax > scrollMin (the user can scroll along this axis). */scrollable:boolean;
};

/** Compute thumb size & position for one axis. Always includes a generous workspace margin
    around the content and unions with the current viewport so the thumb never jumps while panning. */
export function computeAxisTrack(
 contentMin:number,
 contentMax:number,
 viewMin:number,
 viewSize:number,
 padRatio=0.65,
 minThumbFrac=0.12,
):AxisTrack{
 const vs=Math.max(1e-3,Number.isFinite(viewSize)?viewSize:1);
 const cMin=Number.isFinite(contentMin)?contentMin:0;
 const cMax=Number.isFinite(contentMax)&&contentMax>=cMin?contentMax:cMin+vs;
 const vMin=Number.isFinite(viewMin)?viewMin:cMin;
 const vMax=vMin+vs;
 const pad=Math.max(vs*padRatio,0.25*(cMax-cMin));
 const spanMin=Math.min(cMin-pad,vMin);
 const spanMax=Math.max(cMax+pad,vMax);
 const span=Math.max(vs,spanMax-spanMin);
 const scrollMin=spanMin;
 const scrollMax=Math.max(scrollMin,spanMax-vs);
 const range=scrollMax-scrollMin;
 const rawThumb=Math.min(1,vs/span);
 const thumbFrac=Math.max(Math.min(1,minThumbFrac),rawThumb);
 const progress=range>1e-6?Math.max(0,Math.min(1,(vMin-scrollMin)/range)):0;
 const offsetFrac=progress*(1-thumbFrac);
 return {spanMin,spanMax,scrollMin,scrollMax,thumbFrac,offsetFrac,scrollable:range>1e-3};
}

/** Convert a thumb-leading-edge track fraction (0 .. 1 - thumbFrac) back into a viewport origin coordinate. */
export function viewMinFromThumbOffset(track:AxisTrack,thumbOffsetFrac:number):number{
 const maxOff=Math.max(1e-6,1-track.thumbFrac);
 const progress=Math.max(0,Math.min(1,thumbOffsetFrac/maxOff));
 return track.scrollMin+progress*(track.scrollMax-track.scrollMin);
}

/** Nudge viewport origin by a signed step fraction of the visible size, clamped to the axis track. */
export function nudgeViewMin(track:AxisTrack,viewMin:number,viewSize:number,dir:-1|1,stepRatio=0.22):number{
 const next=viewMin+dir*Math.max(1e-3,viewSize)*stepRatio;
 return Math.max(track.scrollMin,Math.min(track.scrollMax,next));
}
