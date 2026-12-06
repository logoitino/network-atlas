import {newRt,host} from './tests/enterprise-kit.ts';
const mod=await import('./tests/scenario-enterprise.test.ts');
const rt=newRt();const {b}=(mod as any).configureEnterprise(rt);
console.log(JSON.stringify(b.devices.find((d:any)=>d.id==='srv1').net.services));
const r=rt.request(b,'pca1',{app:'dns',target:'10.100.0.10',name:'www.corp.example'});console.log(r.app,r.output);
