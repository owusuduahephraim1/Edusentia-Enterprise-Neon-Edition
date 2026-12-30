const {schoolName,profileId,government,senior}=window.demoProfile;
const picker=document.createElement('div');
picker.className='demo-choices';
function pair(legend,values,selected){
 return '<fieldset><legend>'+legend+'</legend><div>'+values.map(([id,title])=>'<button type="button" data-school="'+id+'" aria-pressed="'+(id===selected)+'">'+title+'</button>').join('')+'</div></fieldset>';
}
picker.innerHTML=pair('1 · School ownership',[['private','Private'],['public','Public']],government?'public':'private')+
 pair('2 · Institution type',[['basic','Basic / JHS'],['shs','Senior High']],senior?'shs':'basic')+
 '<div class="demo-selected"><small>✓ Platform verified · Simulation</small><strong>'+schoolName+'</strong><span>'+(government?'Public funds & independent review':'School fees & family payments')+' · '+(senior?'Programmes & electives':'Basic / JHS classes')+'</span></div>';
lobby.querySelector('article').after(picker);
lobby.querySelector('article svg').nextSibling.textContent='DEMO PLAY  /  FICTIONAL SCHOOL';
lobby.querySelector('h1').innerHTML=roles.length===7?'Senior High.<br>Seven perspectives.':'Four schools.<br>Six perspectives.';
lobby.querySelector('article p').textContent='Choose a school and explore its workspaces with sample records. Changes stay in this browser. Payments and approvals are simulated.';
picker.onclick=e=>{
 const b=e.target.closest('[data-school]');
 if(!b||b.getAttribute('aria-pressed')==='true')return;
 const choice=b.dataset.school,parts=profileId.split('-');
 parts[['private','public'].includes(choice)?0:1]=choice;
 const u=new URL(location.href);u.hash='';u.searchParams.set('school',parts.join('-'));
 location.assign(u.href);
};
if(new URLSearchParams(location.search).has('school')&&!location.hash){
 const b=picker.querySelector('[aria-pressed=true]');
 b.focus({preventScroll:true});
 if(innerWidth<800)requestAnimationFrame(()=>picker.scrollIntoView({block:'start'}));
}
