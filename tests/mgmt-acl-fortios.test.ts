/* FortiOS admin trusted hosts (docs/PLAN-open-items-12-13.md, "Management logins on every OS"): `config system admin` › `edit "admin"` ›
   `set trusthost1 … trusthost10 <ip> <mask>` compiles into users[i].trusthosts ("<ip> <mask>", ordered by N), validates like FortiOS,
   decompiles back to `set trusthostN`, and the engine's admit lines (next free index, `end` straight after `set`) work. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {type Board,type Device,serializeBoard,parseBoard} from '../src/board.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {flavorOf,extOf} from '../src/cli/common.ts';
import {fortiosConfig} from '../src/cli/firewall.ts';
import {dev,board} from './enterprise-kit.ts';

const fgt=(extra:Partial<Device>={})=>dev('firewall','fw','FW','fortigate-100f',extra);
function typeInto(d0:Device,lines:string[]){let b:Board=board([structuredClone(d0)]);let s:any=consoleStartCli(b.devices[0]);if(s.setup){const r=runLiveCli(b,d0.id,s,'no');b=r.board;s=r.session;}const out:string[]=[];for(const l of lines){const r=runLiveCli(b,d0.id,s,l);b=r.board;s=r.session;out.push(r.output);}return {b,d:b.devices[0],out};}
const users=(d:Device)=>extOf(d).users??[];

test('the lab device is a FortiGate running FortiOS',()=>{assert.equal(flavorOf(fgt()),'fortios');});

test('set trusthost1 / trusthost2 compile into users[].trusthosts, ordered by N',()=>{
 const {d,out}=typeInto(fgt(),['config system admin','edit "admin"','set trusthost2 10.1.50.0 255.255.255.0','set trusthost1 10.1.99.0 255.255.255.0','next','end']);
 assert.deepEqual(out.filter(Boolean),[]);
 assert.deepEqual(users(d).find(u=>u.name==='admin')?.trusthosts,['10.1.99.0 255.255.255.0','10.1.50.0 255.255.255.0']);});

test('trusthost3 through trusthost10 are accepted; empty indexes are skipped',()=>{
 const {d,out}=typeInto(fgt(),['config system admin','edit "admin"','set trusthost10 10.1.10.0 255.255.255.0','set trusthost3 10.1.3.0 255.255.255.0','next','end']);
 assert.deepEqual(out.filter(Boolean),[]);
 assert.deepEqual(users(d)[0].trusthosts,['10.1.3.0 255.255.255.0','10.1.10.0 255.255.255.0']);
 const r=typeInto(fgt(),['config system admin','edit "admin"','set trusthost11 10.1.11.0 255.255.255.0']);
 assert.match(r.out[2],/command parse error before 'trusthost11'/,'FortiOS has trusthost1 … trusthost10 only');});

test('a bad mask or address is refused like FortiOS and stores nothing',()=>{
 for(const bad of ['10.1.99.0 255.0.255.0','10.1.99.300 255.255.255.0','10.1.99.0','10.1.99.0 255.255.255.0 extra','banana 255.255.255.0']){
  const {d,out}=typeInto(fgt(),['config system admin','edit "admin"',`set trusthost1 ${bad}`,'end']);
  assert.match(out[2],/value parse error before '.*'\nCommand fail\. Return code -651/,`refused: ${bad}`);
  assert.equal(users(d).find(u=>u.name==='admin')?.trusthosts,undefined,`nothing stored for ${bad}`);}});

test('CIDR is accepted and stored as <ip> <mask>; 0.0.0.0 0.0.0.0 (the FortiOS default) restricts nothing',()=>{
 const {d}=typeInto(fgt(),['config system admin','edit "admin"','set trusthost1 10.1.99.0/24','set trusthost2 0.0.0.0 0.0.0.0','end']);
 assert.deepEqual(users(d)[0].trusthosts,['10.1.99.0 255.255.255.0']);});

test('unset trusthostN clears it; with none left the field is omitted',()=>{
 let {d}=typeInto(fgt(),['config system admin','edit "admin"','set trusthost1 10.1.99.0 255.255.255.0','set trusthost2 10.1.50.0 255.255.255.0','end']);
 let r=typeInto(d,['config system admin','edit "admin"','unset trusthost1','end']);assert.deepEqual(users(r.d)[0].trusthosts,['10.1.50.0 255.255.255.0']);
 r=typeInto(r.d,['config system admin','edit "admin"','unset trusthost2','end']);assert.ok(!('trusthosts' in users(r.d)[0]),'no trusted hosts → no field (the admin trusts every address)');});

test('the engine’s admit lines: next free index on top of existing entries, end straight after set (no next)',()=>{
 const {d}=typeInto(fgt(),['config system admin','edit "admin"','set trusthost1 10.1.99.0 255.255.255.0','set trusthost2 10.1.50.0 255.255.255.0','next','end']);
 const r=typeInto(d,['config system admin','edit "admin"','set trusthost3 10.1.10.25 255.255.255.255','end']);
 assert.deepEqual(r.out.filter(Boolean),[]);
 assert.deepEqual(users(r.d)[0].trusthosts,['10.1.99.0 255.255.255.0','10.1.50.0 255.255.255.0','10.1.10.25 255.255.255.255']);});

test('show prints set trusthostN, and the config survives a board reload',()=>{
 const {b,d,out}=typeInto(fgt(),['config system admin','edit "admin"','set trusthost1 10.1.99.0 255.255.255.0','set trusthost3 10.1.10.25 255.255.255.255','end','show system admin']);
 assert.match(out[5],/edit "admin"\n\s+set trusthost1 10\.1\.99\.0 255\.255\.255\.0\n\s+set trusthost3 10\.1\.10\.25 255\.255\.255\.255/);
 const d2=parseBoard(serializeBoard(b)).devices[0];assert.deepEqual(users(d2)[0].trusthosts,users(d)[0].trusthosts);assert.equal(fortiosConfig(d2),fortiosConfig(d));});

test('users given outside the CLI (no FortiOS tree) decompile to set trusthostN and compile back unchanged',()=>{
 const net={users:[{name:'admin',privilege:15,secret:'S3cret!',trusthosts:['10.1.99.0 255.255.255.0','10.1.50.0 255.255.255.0']},{name:'ro',privilege:1}]} as any;
 const d0=fgt({net});const cfg=fortiosConfig(d0);
 assert.match(cfg,/edit "admin"[\s\S]*set trusthost1 10\.1\.99\.0 255\.255\.255\.0\n\s+set trusthost2 10\.1\.50\.0 255\.255\.255\.0/);
 assert.doesNotMatch(cfg.split('edit "ro"')[1]??'',/trusthost/,'an admin without trusted hosts prints none');
 const {d}=typeInto(d0,['config system admin','edit "admin"','set trusthost3 10.1.10.25 255.255.255.255','end']);
 assert.deepEqual(users(d),[{name:'admin',privilege:15,secret:'S3cret!',trusthosts:['10.1.99.0 255.255.255.0','10.1.50.0 255.255.255.0','10.1.10.25 255.255.255.255']},{name:'ro',privilege:1,secret:undefined}]);});

test('the build plan’s admin (password, super_admin, no trusted hosts) compiles exactly as before',()=>{
 const {d,out}=typeInto(fgt(),['config system admin',' edit "admin"','  set password Ch@ngeMe-Lab1','  set accprofile "super_admin"',' next','end']);
 assert.deepEqual(out.filter(Boolean),[]);
 assert.deepEqual(users(d),[{name:'admin',privilege:15,secret:'Ch@ngeMe-Lab1'}]);
 assert.doesNotMatch(fortiosConfig(d),/trusthost/);});
