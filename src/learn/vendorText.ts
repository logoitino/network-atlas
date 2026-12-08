/* v41 vendor-correct prose: any command mentioned in Why / fault text is rendered in the device's own syntax.
   - Teaching text uses tokens `{{intent|neutral words|k=v,k=v}}`: with a device the token becomes that device's command
     (src/cli/intents.ts actionPhrase), without one it reads as the neutral words.
   - Engine fault text (src/net/diagnose.ts) may quote Cisco IOS commands; for a non-IOS device each known IOS phrase is
     replaced by the device's own command for the same intent (or neutral words where the platform has none). */
import type {Device} from '../board.ts';
import {actionPhrase,familyOf} from '../cli/intents.ts';

const isIos=(d:Device)=>{try{const f=familyOf(d);return f==='ios-sw'||f==='ios-rt';}catch{return false;}};
const phrase=(d:Device,intent:string,p:Record<string,unknown>={})=>{try{return [...new Set((actionPhrase(d,intent,p as never)??'').split('; ').map(x=>x.trim()))].join('; ');}catch{return '';}};
const params=(s?:string):Record<string,unknown>=>Object.fromEntries((s??'').split(',').filter(Boolean).map(kv=>{const [k,v]=kv.split('=');return [k.trim(),/^\d+$/.test(v??'')?Number(v):v==='true'?true:v==='false'?false:(v??'').trim()];}));
const TOKEN=/\{\{([\w-]+)\|([^|}]*)(?:\|([^}]*))?\}\}/g;
/** Render `{{intent|neutral|params}}` tokens for a device (or as neutral words). */
export function renderTokens(text:string,d?:Device):string{return text.replace(TOKEN,(_m,intent:string,neutral:string,ps?:string)=>{if(!d)return neutral;const x=phrase(d,intent,params(ps));return x||neutral;});}

/** Known IOS command phrases in prose → intent (+ params from the match) and neutral words. */
const IOS:[RegExp,string,(m:RegExpMatchArray)=>Record<string,unknown>,string][]=[
 [/switchport mode access\s*\/\s*(?:switchport )?access vlan (\d+)/gi,'access-port',m=>({vlan:Number(m[1])}),'an access port in that VLAN'],
 [/switchport access vlan (\d+)/gi,'access-port',m=>({vlan:Number(m[1])}),'an access port in that VLAN'],
 [/switchport trunk allowed vlan (?:add )?([\d,-]+)/gi,'trunk-allow-add',m=>({vlans:m[1].split(',').map(Number).filter(Boolean)}),'allow the VLAN on the trunk'],
 [/switchport trunk native vlan (\d+)/gi,'trunk-port',m=>({native:Number(m[1])}),'matching native VLANs'],
 [/switchport mode trunk/gi,'trunk-port',()=>({}),'a trunk port'],
 [/ip helper-address (\d+\.\d+\.\d+\.\d+)/gi,'dhcp-relay',m=>({helper:m[1]}),'a DHCP relay toward the server'],
 [/ip helper-address/gi,'dhcp-relay',()=>({}),'a DHCP relay'],
 [/\bno channel-group\b/gi,'port-channel',()=>({}),'not in the link bundle'],
 [/channel-group \d+ mode (active|passive|on)/gi,'port-channel',m=>({lacp:m[1]}),'an LACP bundle member'],
 [/\bchannel-group\b/gi,'port-channel',()=>({}),'the link bundle (LACP)'],
 [/\brouter ospf( \d+)?\b/gi,'ospf',()=>({}),'OSPF'],
 [/\bpassive-interface\b/gi,'ospf-passive-off',()=>({}),'a passive OSPF interface'],
 [/\bip routing\b/gi,'ip-routing',()=>({}),'IP routing'],
 [/copy running-config startup-config|\bwrite memory\b/gi,'save',()=>({}),'saving the configuration'],
 [/\bno shutdown\b/gi,'no-shutdown',()=>({}),'enabling the port'],
 [/standby (\d+) preempt/gi,'hsrp',m=>({group:Number(m[1]),preempt:true}),'preempt on the gateway group'],
 [/spanning-tree portfast/gi,'portfast',()=>({}),'edge-port mode (PortFast)'],
 [/ip nat inside\b/gi,'nat-inside',()=>({}),'the NAT inside interface'],
 [/ip nat outside\b/gi,'nat-outside',()=>({}),'the NAT outside interface'],
 [/\bip mtu (\d+)|\bmtu (\d+)\b/gi,'interface-mtu',m=>({mtu:Number(m[1]??m[2])}),'a matching MTU'],
 [/errdisable recovery/gi,'errdisable-recover',()=>({}),'error-disable recovery'],
 [/default-information originate/gi,'default-route',()=>({}),'originating a default route'],
];
/** Rewrite IOS commands quoted in prose for a non-IOS device (and render tokens). IOS devices keep the text. */
export function vendorize(text:string,d?:Device):string{
 let t=renderTokens(text,d);if(!d||isIos(d))return t;
 for(const [re,intent,ps,neutral] of IOS)t=t.replace(re,(...a)=>{const m=a.slice(0,-2) as unknown as RegExpMatchArray;const x=phrase(d,intent,ps(m));return x&&!/nothing (extra|to enable)/i.test(x)?x:neutral;});
 return t;
}
/** IOS-only syntax that must not appear in text rendered for a Junos / AOS-CX / FortiOS device (test oracle). */
export const IOS_ONLY=/\bswitchport\b|ip helper-address|channel-group|copy running-config|\binterface Vlan\b|encapsulation dot1q|default-information originate|login local/i;
/** The same for AOS-CX, which shares `ip helper-address` with IOS. */
export const IOS_ONLY_ARUBA=/\bswitchport\b|channel-group|copy running-config|\binterface Vlan\b|encapsulation dot1q|default-information originate|login local/i;
