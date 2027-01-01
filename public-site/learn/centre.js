(()=>{
  const $=id=>document.getElementById(id);
  const roles=['system_admin','principal','class_teacher','subject_teacher','accountant','parent_guardian','student'];
  const names=['School Administrator','Principal','Class Teacher','Subject Teacher','Accountant','Parent / Guardian','SHS Student'];
  const paths=['M3 21V8l9-5 9 5v13H3M9 21v-7h6v7M12 8v2','M3 19V5h18v14H3M7 15v-3m5 3V8m5 7v-5','M4 5h16v16H4zM8 3v4m8-4v4M8 13l3 3 5-5','M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14','M20 8H4V5l14-2v5M4 8v13h16V8M20 12h-6v5h6','M9 10a3 3 0 1 0 0-6 3 3 0 1 0 0 6M2 20a7 7 0 0 1 14 0M16 5q6 3 0 6m1 3q5 0 5 6','M2 9l10-5 10 5-10 5-10-5M6 12v5q6 5 12 0v-5M22 9v7'];
  const media=matchMedia('(max-width:720px), (pointer:coarse) and (max-width:1024px)');
  const video=$('movie'), dialog=$('player');
  let visible=[],current,mode,revision=0;
  function render(){
    const active=roles.indexOf(location.hash.slice(1));
    const query=$('query').value.toLowerCase().trim().split(/\s+/);
    $('roles').querySelectorAll('button').forEach((btn,i)=>btn.setAttribute('aria-pressed',String(i-1===active)));
    visible=window.lessons.filter(([key,...words])=>{
      const i=Number(key[0]), hay=[names[i],...words].join(' ').toLowerCase();
      return (active<0||active===i)&&query.every(w=>hay.includes(w));
    });
    $('heading').textContent=names[active]||'All tutorials';
    $('count').textContent=visible.length+' guide'+(visible.length===1?'':'s');
    $('grid').replaceChildren(...visible.map(lesson=>{
      const [key,title,first]=lesson, i=key[0], btn=document.createElement('button');
      btn.className='lesson';
      btn.dataset.role=i;
      btn.innerHTML='<div><span class="icon"><svg aria-hidden="true" viewBox="0 0 24 24" width="23" height="23" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" fill="none"><path d="'+paths[i]+'"/></svg></span><small></small></div><strong></strong><p></p><div>▶ Watch guide<span>17 sec</span></div>';
      btn.querySelector('small').textContent=names[i];
      btn.querySelector('strong').textContent=title;
      btn.querySelector('p').textContent=first;
      btn.onclick=()=>watch(lesson);
      return btn;
    }));
    if(!visible.length) $('grid').textContent='Try another search or choose All portals.';
  }
  ['All portals',...names].forEach((name,i)=>{
    const btn=document.createElement('button');
    btn.dataset.role=i-1;
    btn.textContent=name;
    btn.onclick=()=>{location.hash=roles[i-1]||'all';render()};
    $('roles').append(btn);
  });
  function load(reset=false){
    if(!dialog.open)return;
    const layout=$('layout').value;
    const choice=layout==='auto'?(media.matches?'m':'d'):layout;
    if(!reset&&mode===choice)return;
    const t=reset?0:video.currentTime, play=reset||!video.paused;
    const version=++revision;
    mode=choice;
    video.classList.toggle('portrait',mode==='m');
    $('notice').textContent=(mode==='m'?'Phone':'Desktop')+' guide · AI narration · Demo records';
    video.onloadedmetadata=()=>{if(version===revision&&t)video.currentTime=t};
    video.onerror=()=>{if(version===revision)$('notice').textContent='Video unavailable. Read the steps below or download the MP4.'};
    video.preload='metadata';
    video.src=$('download').href='media/'+current[0]+'-'+mode+'.mp4';
    if(play)video.play().catch(()=>{if(version===revision&&!video.error)$('notice').textContent='Press play to start the narrated guide.'});
  }
  function watch(lesson){
    current=lesson;
    const [key,title,...lines]=lesson,i=Number(key[0]);
    $('role').dataset.role=i;
    $('role').textContent=names[i];
    $('title').textContent=title;
    $('steps').replaceChildren(...lines.map(line=>{const li=document.createElement('li');li.textContent=line;return li}));
    $('try').href='/demo/?school=private-'+(i===6?'shs':'basic')+'#'+roles[i];
    $('next').hidden=visible.indexOf(current)===visible.length-1;
    dialog.querySelector('details').open=false;
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
    load(true);
  }
  $('next').onclick=()=>watch(visible[visible.indexOf(current)+1]);
  $('close').onclick=()=>dialog.close();
  dialog.onclose=()=>{revision++;video.pause();video.removeAttribute('src');video.load()};
  $('layout').onchange=()=>load();
  media.addListener(()=>load());
  $('query').oninput=render;
  window.addEventListener('hashchange',()=>{dialog.close();render()});
  render();
})();
