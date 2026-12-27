import type {Device} from '../board.ts';
/** End hosts (PC-style Desktop tab). The console server (Opengear CM8148) is a managed OOB appliance with its own CLI, not a host.
    In a module of its own, so .ts rules (ui/cliDock.ts) can use it without the Config tab's JSX. */
export const isHost=(d:Device)=>(d.kind==='workstation'||d.kind==='server'||d.kind==='ap'||d.kind==='phone')&&d.modelKey!=='opengear-cm8148'&&d.modelKey!=='zpe-nodegrid-t48r'&&d.modelKey!=='cisco-sns-3615';
