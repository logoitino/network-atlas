/* v46: Settings ▸ Sound — optional UI sounds (seat click, link-up chime, error tick), off by default; plays a preview when turned on. */
import {useState} from 'react';
import {setUiSounds,uiSound,uiSoundsOn} from '../graphics/sounds';

export function UiSoundsToggle(){
 const [on,setOn]=useState(uiSoundsOn);
 return <label className="srv-toggle"><input type="checkbox" role="switch" aria-checked={on} checked={on} onChange={e=>{const v=e.target.checked;setUiSounds(v);setOn(v);if(v)uiSound('link');}}/>UI sounds</label>;
}
