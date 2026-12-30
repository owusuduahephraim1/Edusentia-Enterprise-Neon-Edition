const {chromium}=require('playwright-core'),assert=require("node:assert/strict");
(async()=>{
const b=await chromium.launch({executablePath:process.env.CHROME_BIN,args:[]});
try{
for(const [institution_type,academic_paths_enabled] of [['senior_high',true],['basic_jhs',true],['basic_jhs',false]]){
 const page=await b.newPage();
 await page.setContent('<main id="content"></main>');
 await page.evaluate(({institution_type,academic_paths_enabled})=>{window.EdusentiaShell={state:{boot:{tenant:{institution_type,academic_paths_enabled}}},role:()=>'system_admin',registerView:v=>window.view=v,loading:()=>'',api:()=>({ghanaProfile:async()=>({profile:{ownership:'private',levels:['JHS','SHS'],assessmentPolicies:[],curriculumBindings:[]}}),ghanaReadiness:async()=>({}),ghanaExamReadiness:async()=>({}),ghanaAcademicAlignment:async()=>({})})}},{institution_type,academic_paths_enabled});
 await page.addScriptTag({path:'frontend/ghana-standards.js'});
 await page.evaluate(()=>view.render());
 const levels=await page.locator('[name=levels]').evaluateAll(nodes=>nodes.map(n=>n.value));
 console.log(institution_type,academic_paths_enabled,levels);
 assert.deepEqual(levels,!academic_paths_enabled?['NURSERY','KG','PRIMARY','JHS','SHS']:institution_type==='senior_high'?['SHS']:['NURSERY','KG','PRIMARY','JHS']);
 assert.equal(await page.locator('[name=cassPilotEnabled]').count(),!academic_paths_enabled||institution_type==='senior_high'?1:0);
 await page.close()
}
}finally{await b.close()}
})();
