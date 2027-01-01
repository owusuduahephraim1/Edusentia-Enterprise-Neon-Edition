(()=>{
  const toggle=document.querySelector('#tutorial-toggle'), options=document.querySelector('#demo-options');
  function show(open){
    toggle.setAttribute('aria-expanded',String(open));
    options.hidden=!open;
  }
  toggle.addEventListener('click',()=>show(options.hidden));
  for(const event of ['click','focusin']) document.addEventListener(event,e=>{
    if(!e.target.closest('.demo-group')) show(false);
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!options.hidden){show(false);toggle.focus()}
  });
})();
