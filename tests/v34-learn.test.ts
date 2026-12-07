import test from 'node:test';
import assert from 'node:assert/strict';
import {EXERCISES,PENDING_EXERCISES} from '../src/exercises/index.ts';
import {glossTerms} from '../src/learn/glossary.ts';
import {setMailAccount,sendMail,receiveMail,inboxOf,clearInboxes} from '../src/net/mailClient.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {board,dev,host,wire} from '../src/exercises/kit.ts';

test('v34 exercises are live (EIGRP, IPv6 SLAAC/DHCPv6, VTP, DHCP snooping, HSRP tracking, QoS); PPP/PPPoE wait on the CLI',()=>{
 for(const id of ['eigrp-basics','ipv6-slaac','vtp-basics','dhcp-snooping','hsrp-tracking','qos-voice','rip-v2'])assert.ok(EXERCISES.some(e=>e.id===id),id);
 for(const id of ['ppp-chap','pppoe-dialer'])assert.ok(EXERCISES.some(e=>e.id===id),id);
 assert.equal(PENDING_EXERCISES.length,0);
});

test('glossary covers the v34 terms',()=>{
 for(const [t,term] of [['SLAAC address','SLAAC'],['NDP cache','NDP'],['the DUID','DUID'],['VTP server','VTP'],['enable DAI','DAI'],['ppp authentication chap','CHAP'],['PPPoE dialer','PPPoE'],['DSCP EF','DSCP'],['a policer at 10 Mb/s','policer'],['DHCP snooping trust','DHCP snooping'],['stateless DHCPv6','DHCPv6']] as const)
  assert.ok(glossTerms(t).some(g=>g.term===term),term);
});

test('Email app: account → send (SMTP) → receive (POP3) with real server replies',()=>{
 clearInboxes();const LAN='255.255.255.0';
 let b=board([dev('sw','switch','SW1',500,200),
  dev('mail','server','MAIL',800,200,{net:{host:{mode:'static',ip:'10.0.0.25',mask:LAN},services:{email:{smtp:true,pop3:true,domain:'lab.local',users:[{name:'ann',password:'Str0ng!Lab'},{name:'bob',password:'Str0ng!Lab'}]}}} as never}),
  host('pc1','PC1',300,400,'10.0.0.11',LAN,''),host('pc2','PC2',700,400,'10.0.0.12',LAN,'')],
  [wire('a','mail','Cu1','sw','Cu1','cat6-ethernet'),wire('b','pc1','Cu1','sw','Cu2','cat6-ethernet'),wire('c','pc2','Cu1','sw','Cu3','cat6-ethernet')]);
 assert.match(setMailAccount(b,'pc1',{address:'not-an-address',user:'ann',password:'x',smtp:'10.0.0.25',pop3:'10.0.0.25'}).problem!,/user@domain/);
 b=setMailAccount(b,'pc1',{name:'Ann',address:'ann@lab.local',user:'ann',password:'Str0ng!Lab',smtp:'10.0.0.25',pop3:'10.0.0.25'}).board!;
 b=setMailAccount(b,'pc2',{name:'Bob',address:'bob@lab.local',user:'bob',password:'Str0ng!Lab',smtp:'10.0.0.25',pop3:'10.0.0.25'}).board!;
 const rt=createNetRuntime();
 assert.match(sendMail(b,rt,'pc1',{to:'carol@lab.local',subject:'x',body:'y'}).message,/550 .*user unknown/);
 const s=sendMail(b,rt,'pc1',{to:'bob@lab.local',subject:'Hello',body:'Lab mail works'});assert.ok(s.ok,s.message);assert.ok(s.events.length>0,'SMTP packets for the simulation');
 const r=receiveMail(b,rt,'pc2');assert.ok(r.ok,r.message);assert.equal(r.fresh,1);assert.equal(inboxOf('pc2')[0].subject,'Hello');
 assert.equal(receiveMail(b,rt,'pc2').fresh,0,'POP3 emptied the server mailbox; the inbox keeps the message');assert.equal(inboxOf('pc2').length,1);
 const wrong=setMailAccount(b,'pc2',{address:'bob@lab.local',user:'bob',password:'nope',smtp:'10.0.0.25',pop3:'10.0.0.25'}).board!;assert.match(receiveMail(wrong,rt,'pc2').message,/authentication failed/);
 const away=setMailAccount(b,'pc1',{address:'ann@lab.local',user:'ann',password:'Str0ng!Lab',smtp:'10.9.9.9',pop3:'10.9.9.9'}).board!;assert.match(sendMail(away,rt,'pc1',{to:'bob@lab.local',subject:'',body:''}).message,/cannot connect|unreachable/i);
});
