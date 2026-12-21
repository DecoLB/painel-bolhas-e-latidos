import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const app=await readFile(new URL('../app.js',import.meta.url),'utf8');
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const elements=[];
const attrs=str=>Object.fromEntries([...str.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(m=>[m[1],m[2]??'']));
function make(tag){
 const a=attrs(tag),dataset=Object.fromEntries(Object.entries(a).filter(([k])=>k.startsWith('data-')).map(([k,v])=>[k.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase()),v]));
 const flags=new Set((a.class||'').split(' ')),listeners=[];
 const e={attrs:a,dataset,id:a.id,hidden:'hidden'in a,classList:{toggle(k,on){if(on)flags.add(k);else flags.delete(k)},contains:k=>flags.has(k)},addEventListener(type,fn){if(type==='click')listeners.push(fn)},click(){for(const fn of listeners)fn()},setAttribute(k,v){a[k]=v},removeAttribute(k){delete a[k]}};
 if(a.id?.startsWith('admin-')&&(a.class||'').split(' ').includes('admin-panel')||dataset.adminGroup||dataset.adminSubgroup||dataset.adminTab)elements.push(e);
}
for(const m of html.matchAll(/<(?:nav|div|button)\s+([^>]+)>/g))make(m[1]);
const queries={
 '[data-admin-tab]':elements.filter(e=>e.dataset.adminTab),
 '[data-admin-group]':elements.filter(e=>e.dataset.adminGroup),
 '[data-admin-subgroup]':elements.filter(e=>e.dataset.adminSubgroup),
 '.admin-panel':elements.filter(e=>(e.attrs.class||'').split(' ').includes('admin-panel'))
};
assert.equal(queries['[data-admin-tab]'].length,11);assert.equal(queries['[data-admin-group]'].length,3);assert.equal(queries['.admin-panel'].length,11);
const document={querySelectorAll:s=>{assert.ok(s in queries,'Seletor inesperado: '+s);return queries[s]}};
const state={role:'admin'};const events=[];
const ctx=vm.createContext({document,state,window:{dispatchEvent(e){events.push(e.detail)}},CustomEvent:class{constructor(type,init){this.type=type;this.detail=init.detail}}});
const from=app.indexOf('const lastAdminTab='),to=app.indexOf('async function getUserRole()',from);
vm.runInContext(app.slice(from,to)+'\nbindAdminNavigation();',ctx);
const tabs=queries['[data-admin-tab]'],hubs=queries['[data-admin-group]'],panels=queries['.admin-panel'],subgroups=queries['[data-admin-subgroup]'];
const clicks=[];for(const t of tabs)t.addEventListener('click',()=>clicks.push(t.dataset.adminTab));
const hub=k=>hubs.find(e=>e.dataset.adminGroup===k),tab=k=>tabs.find(e=>e.dataset.adminTab===k);
function check(k,group){
 assert.deepEqual(panels.filter(e=>!e.hidden).map(e=>e.id),['admin-'+k]);
 assert.deepEqual(subgroups.filter(e=>!e.hidden).map(e=>e.dataset.adminSubgroup),[group]);
 assert.equal(hub(group).attrs['aria-pressed'],'true');
 assert.equal(tab(k).attrs['aria-current'],'page');
 assert.equal(hubs.filter(e=>e.attrs['aria-pressed']==='true').length,1);
 assert.equal(tabs.filter(e=>e.attrs['aria-current']==='page').length,1);
 assert.equal(clicks.at(-1),k);assert.equal(events.at(-1),k);
}
hub('crm').click();check('crm','crm');
hub('financeiro').click();check('producao','financeiro');
hub('gestao').click();check('gerencial','gestao');
for(const group of ['crm','financeiro','gestao']){
 hub(group).click();
 for(const t of tabs.filter(e=>e.dataset.group===group)){t.click();check(t.dataset.adminTab,group);}
}
tab('financeiro').click();check('financeiro','financeiro');
tab('pacotes').click();check('pacotes','crm');
hub('financeiro').click();check('financeiro','financeiro');
hub('crm').click();check('pacotes','crm');
const previous=events.length;state.role='operacional';hub('financeiro').click();assert.equal(events.length,previous);assert.equal(clicks.at(-1),'pacotes');
console.log('V3.2.2: 3 cartões, 11 módulos, carregamentos, estado visual, retorno à última guia e perfil operacional OK.');
