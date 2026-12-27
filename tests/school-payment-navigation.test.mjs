import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../frontend/app.js',import.meta.url),'utf8');
function menu(role,fees,school){
 const context={window:{addEventListener(){}},navigator:{},location:{search:''},URLSearchParams,document:{getElementById(){return null},readyState:'loading',addEventListener(){}},roleName:role,fees,school};
 const marker='  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot';
 assert.ok(source.includes(marker));
 vm.runInNewContext(source.slice(0,source.indexOf(marker))+`
  state.session={membership:{role:roleName}};
  state.boot={tenant:{name:school},license:{plan:{feature_flags:{finance_fees:fees,payroll:false}}}};
  const settings=orderedNavItems().filter(item=>item.id==="school_payments");
  window.result=settings.map(item=>({label:navLabel(item),locked:planUpgradeRequired(item)}));
 })();`,context);
 return JSON.parse(JSON.stringify(context.window.result));
}
test('one direct payment workspace for each licensed school administrator without payroll',()=>{
 for(const school of ['First Academy','Second School']){
  assert.deepEqual(menu('system_admin',true,school),[{label:'School Payment Settings',locked:false}]);
  assert.equal(menu('system_admin',false,school)[0].locked,true);
 }
});
test('other roles do not inherit the administrator payment workspace',()=>{
 for(const role of ['accountant','accounts_office','principal','class_teacher','subject_teacher','parent_guardian','student','platform_super_admin']){
  assert.deepEqual(menu(role,true,'Second School'),[]);
 }
});
