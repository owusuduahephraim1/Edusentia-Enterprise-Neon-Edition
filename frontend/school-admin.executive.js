// Shared School System Administrator content. No tenant data survives the mount.
(()=>{
"use strict";
const shell=window.EdusentiaShell;
if(!shell)return;
const {escapeHtml:esc,certified,state}=shell;
const routes="dashboard operations students staff history teachers headteachers academics school_calendar ghana_standards timetable prospectus delegations reports archive_records certificates id_cards insights school_payments accounts users compliance audit backup_restore plan_upgrade license_capacity notifications settings teacher_library sba_scores".split(" ");
const allowed=id=>shell.role()==='system_admin'&&shell.orderedNavItems().some(item=>item.id===id);
const list=x=>Array.isArray(x)?x:[];
const fmt=n=>n==null?'—':Number(n).toLocaleString('en-GH');
const styles=`
:host .head h2{color:var(--edu-heading-secondary,#1746a2)}
:host .hero h2{color:var(--edu-heading-primary,#0b2a5b)}
:host .axis,:host .legend,:host .metric small,:host .rule small{color:var(--edu-text-secondary,#425a78)}
:host .metric .row{color:var(--edu-heading-secondary,#1746a2)}
:host .card .ring b{color:var(--edu-heading-primary,#0b2a5b)}
:host .card :is(button,a,select):focus-visible{outline:2px solid var(--edu-heading-secondary,#1746a2);outline-offset:2px}

*{box-sizing:border-box}
:host{display:block;min-width:0;margin:0;background:#f2f6fc;color:#12294d;font:14px/1.45 Inter,Arial,sans-serif;--nav:244px;--blue:#125edb;--mut:#60748f;--rule:#e5ecf5}
button,input,select{font:inherit;color:inherit}
button,select{cursor:pointer}
button{padding:0;border:0;background:transparent;text-align:left}
button:hover{filter:brightness(.95)}
button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #52baff;outline-offset:2px}
h1,h2,h3,p{margin:0}
h1{font-size:clamp(18px,1.65vw,25px);letter-spacing:-.7px;line-height:1.18}
h2{font-size:17px;letter-spacing:-.5px}
h3{font-size:14px}
small{color:var(--mut);font-size:12px;display:block;margin-top:3px}
svg{display:block}
.i{flex:none;width:19px;height:19px}
.row,.bt,.btn,.badge,nav button,.link,.line,.keys button{display:flex;align-items:center;gap:10px}
.bt,.keys button{justify-content:space-between}
.grow{flex:1;min-width:0}
.wrap{flex-wrap:wrap}

main{max-width:1580px;margin:auto;display:grid;gap:18px;grid-template-columns:minmax(0,1fr);padding:0}
.card{min-width:0;border-radius:18px;overflow:hidden;border:1px solid #e0e8f3;background:#fff;box-shadow:0 3px 12px #183c7108,0 1px 2px #183c7105}
.pad{padding:20px 22px}
.hero{background:linear-gradient(110deg,#fcfeff,#e3f2ff 49%,#afe0ff);border-color:#d1e6f9;position:relative;isolation:isolate;padding:24px 28px}
.campus{position:absolute;bottom:0;right:0;height:100%;width:54%;z-index:-1}
.over{font-size:10.5px;color:#115bd2;letter-spacing:1.3px;text-transform:uppercase;font-weight:bold}
.hero h2{font-size:clamp(25px,2.12vw,35px);line-height:1.15;letter-spacing:-1.25px;margin:9px 0}
.hero h2 span{color:var(--blue)}
.hero p{font-size:13px;color:#455f80}
.actions{margin-top:17px;flex-wrap:wrap}
select,input,.btn{border-radius:9px;padding:10px 13px;border:1px solid #d5e1ef;font-size:12px;font-weight:bold;line-height:1.35;background:white;max-width:100%}
.btn{justify-content:center;gap:7px}
.primary{background:var(--blue);border-color:var(--blue);color:white;box-shadow:0 3px 7px #063b9321}
.link{color:var(--blue);font-size:12px;font-weight:bold;gap:5px}
.link:hover{text-decoration:underline}
.link svg,.btn svg,.over svg{width:16px;height:16px}
.badge{width:36px;height:36px;border-radius:11px;justify-content:center;flex:none;color:var(--ink);background:var(--tint)}
.badge svg{width:21px;height:21px}
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}
.metric{padding:18px 19px;position:relative;background:linear-gradient(130deg,white 48%,var(--light));transition:.16s}
.metric:hover,.tile:hover{border-color:var(--ink);transform:translateY(-2px)}
.metric .badge{background:var(--ink);color:white}
.metric .row{font-size:13px;font-weight:bold;color:#405678}
.num{font-weight:bold;font-size:30px;letter-spacing:-1px;line-height:1.2;margin:10px 0 6px}
.metric small{font-size:11px}
.metric b{color:var(--ink)}
.spark{position:absolute;right:15px;bottom:37px;width:36%;max-width:110px;color:var(--ink)}
.split{display:grid;grid-template-columns:minmax(0,1.58fr) minmax(328px,1fr);gap:18px}
.head{margin-bottom:18px}
.head select{font-size:11px;background:#f8faff;padding:8px}
.legend{color:#536987;font-size:11px;gap:18px}
.dot{display:inline-block;width:9px;height:9px;background:var(--ink);border-radius:3px;margin-right:6px}
.plot{height:164px;margin:23px 0 38px 34px;position:relative}
.rule{position:absolute;width:100%;border-top:1px dashed #dae4f1}
.rule small{position:absolute;right:calc(100% + 9px);font-size:10px;top:-11px}
.groups{display:flex;justify-content:space-around;position:absolute;top:0;left:0;right:0;bottom:0}
.pair{display:flex;justify-content:center;align-items:flex-end;gap:5px;position:relative;width:15%}
.bar{background:linear-gradient(#3871da,var(--edu-chart-blue,#2456ce));width:26%;max-width:25px;border-radius:5px 5px 0 0}
.pair .old{background:var(--edu-chart-teal,#08786e)}
.pair:hover .bar:first-child{background:#0a3f9c}
.axis{position:absolute;top:calc(100% + 8px);font-size:11px;color:#586d88;white-space:nowrap}
.pair:hover:before,.pair:focus-visible:before{content:attr(aria-label);position:absolute;top:-20px;background:#112c53;color:#fff;padding:4px 7px;white-space:nowrap;border-radius:6px;font-size:11px;z-index:2}
.tip{background:#f0f6ff;color:#27538d;border-radius:9px;font-size:12px;padding:9px 12px}
.stack{display:flex;flex-direction:column}
.ringarea{margin:12px 0 23px;gap:6%}
.ring{flex:none;width:46%;max-width:185px;position:relative}
.ring svg{width:100%;transform:rotate(-90deg)}
.ring div{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);text-align:center}
.ring b{font-size:clamp(23px,2.1vw,35px);letter-spacing:-1px;line-height:1.2}
.keys{flex:1}
.keys button{font-size:12px;width:100%;padding:10px 0;border-bottom:1px solid var(--rule)}
.keys button:last-child{border:0}
.keys button:hover{color:var(--blue)}
.wide{width:100%;color:var(--blue);background:#f4f8ff;border-color:#d9e8ff;margin-top:auto}
.line{width:100%;gap:12px;border-top:1px solid var(--rule);padding:13px 0}
.line:hover{background:#f7faff}
.line b{font-size:13px}
.pill{display:inline-block;white-space:nowrap;font-size:11px;background:var(--tint);color:var(--ink);font-weight:bold;padding:5px 9px;border-radius:7px}
.time{font-weight:bold;font-size:11px;min-width:67px;border-right:3px solid var(--ink);padding:6px 6px 6px 0}
.grid{display:grid;gap:14px;grid-template-columns:repeat(3,minmax(0,1fr))}
.tile{display:grid;align-content:start;gap:12px}
.tile h2{font-size:18px}
.tile small{font-size:13px}
.meta{text-align:center;color:var(--mut);font-size:11px}
.search{font-weight:400;width:200px}
.sheet{display:grid;grid-template-columns:2fr 1fr 1fr 1fr auto;align-items:center;border-top:1px solid var(--rule);gap:12px;padding:13px 20px;font-size:13px}
.sheet .badge{border-radius:50%;font-size:11px;font-weight:bold}
.sheet:hover{background:#f7faff}
.sheet.labels{background:#f6f9ff;font-size:11px;color:#536a87;font-weight:bold}
.dialog{position:fixed;top:0;bottom:0;right:0;left:0;background:#06183180;display:flex;align-items:center;justify-content:center;padding:15px;z-index:20}
[hidden]{display:none!important}
.box{width:460px;max-width:100%;max-height:92vh;overflow:auto;padding:24px}
.box .circle{background:#f2f6fc}
.box h2{font-size:21px;margin:15px 0 8px}
.box p{color:#576e89;margin-bottom:16px}
.box .btn{margin-top:12px}
.toast{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);padding:12px 20px;border-radius:12px;background:#102a50;color:white;z-index:23;pointer-events:none}

@media(max-width:1220px){body{--nav:220px}
.stats{gap:11px}
.metric{padding:14px}
.metric .row{font-size:12px;gap:7px}
.pad{padding:17px}
.num{font-size:26px}
.spark{width:30%}
.split{grid-template-columns:minmax(0,1.38fr) minmax(303px,1fr);gap:14px}
.keys button{font-size:11px}
.ringarea{gap:4%}
.hero{padding:21px}
.campus{width:49%}
}

@media(max-width:1060px){body{--nav:0px}
aside{width:250px;transform:translateX(-105%);transition:.2s}
#mark{display:none}
#menu{display:block}
.open aside{transform:none}
.open #shade{display:block;position:fixed;top:0;left:0;right:0;bottom:0;background:#0a214d90;z-index:7}
}

@media(max-width:798px){.stats,.grid{grid-template-columns:repeat(2,minmax(0,1fr))}
.split{grid-template-columns:minmax(0,1fr)}
.campus{width:46%}
.demo{display:none}
.ringarea{justify-content:space-evenly;gap:8%;margin:10px 0 24px}
.keys{max-width:280px}
.keys button{font-size:13px}
.hero h2{font-size:24px}
}

@media(max-width:620px){main{gap:12px;padding:0}
header{padding:11px;min-height:68px}
h1{font-size:16px;letter-spacing:-.35px}
header small{font-size:10px}
.circle{padding:7px}
#refresh{display:none}
.hero{padding:17px 17px 103px;background:linear-gradient(145deg,#f9fcff,#cdeaff)}
.campus{width:100%;height:108px}
.hero p{font-size:11px}
.hero h2{font-size:23px}
.over{font-size:9px}
.actions{margin-top:12px;gap:6px}
.btn,select{font-size:11px;padding:9px}
.metric{padding:13px 11px}
.metric .row{font-size:11px;gap:7px}
.metric .badge{width:29px;height:29px;border-radius:9px}
.metric .i{width:18px;height:18px}
.num{font-size:24px;margin:10px 0 4px}
.metric small{font-size:10px}
.spark{width:33%;right:10px;bottom:34px}
.pad{padding:16px}
.card{border-radius:15px}
.grid{grid-template-columns:minmax(0,1fr)}
.axis{font-size:10px}
.plot{height:145px}
.head{flex-wrap:wrap;gap:8px;margin-bottom:14px}
.ringarea{gap:5%}
.keys button{font-size:11px}
.tip,.pill{font-size:10px}
.line{gap:8px}
.line b{font-size:12px}
small{font-size:11px}
.sheet{grid-template-columns:1fr auto;padding:12px 16px;font-size:12px;gap:6px}
.sheet.labels,.sheet .badge{display:none}
.sheet>span:nth-child(even){text-align:right}
.search{width:150px}
.pair{gap:3px}
h2{font-size:16px}
.toast{width:90%}
}

@media(max-width:355px){.hero h2{font-size:20px}
.metric .row{font-size:10px}
.metric small{font-size:9px}
.badge{width:26px;height:26px}
.hero{padding-left:13px}
.hero .btn,.hero select{font-size:10px;padding:8px}
.keys button,.axis{font-size:9px}
.line .pill{display:none}
.hero p{font-size:10px}
.metric{padding:10px}
h1{font-size:14px}
}


main{overflow-wrap:anywhere}.record-pages button:disabled{opacity:.5;cursor:default}
:host{background:transparent}
.metric:disabled{cursor:default}
.hero .actions{flex-wrap:wrap}
select{max-width:100%}
.sheet{width:100%}
.sheet>*,.line>*,.head>*,.row>*{min-width:0}
.pair{flex:1;min-width:0}
.rule small{white-space:nowrap}.line b{text-transform:capitalize}
.axis{max-width:100%;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.quick{display:flex;gap:8px;flex-wrap:wrap}
[hidden]{display:none!important}
.tile small{margin-top:5px}
main.compact{margin-bottom:18px}
.ring svg{background:radial-gradient(circle,transparent 50%,#edf3fa 51% 66%,transparent 67%);border-radius:50%}
@media(max-width:620px){.hero select{max-width:54%}.hero .row{flex-wrap:wrap}.head select{max-width:40%}.head h2{font-size:15px}.hero h2{max-width:100%}.axis{font-size:10px}}
`;
const campus=`<svg class="campus" viewBox="0 0 600 200" preserveAspectRatio="xMaxYMax meet" aria-hidden="true">
<defs><linearGradient id="fade"><stop stop-color="#fff" stop-opacity="0"/><stop offset=".3" stop-color="white"/></linearGradient><mask id="left"><path fill="url(#fade)" d="M0 0h600v200H0z"/></mask>
<linearGradient id="roof" x2="0" y2="1"><stop stop-color="#438de8"/><stop offset="1" stop-color="#1a4698"/></linearGradient>
<g id="palm"><path d="M0 0Q-6-52 6-94" stroke="#945c43" stroke-width="6" fill="none"/><path fill="#168579" d="M6-89Q-9-138-43-109Q-20-115 6-89Q-39-117-52-74Q-23-96 6-89Q-28-84-21-48Q-8-74 6-89Q34-137 59-98Q29-108 6-89Q50-103 55-63Q38-84 6-89"/><path fill="#38b681" d="M6-89Q-3-133 26-139Q8-122 6-89Q44-84 32-52Q20-81 6-89Q-23-109-46-86Q-24-96 6-89"/></g>
<g id="bush"><ellipse rx="28" ry="14" fill="#0d796f"/><circle cx="-15" cy="-7" r="11" fill="#1d9e6b"/><circle cx="4" cy="-12" r="16" fill="#58bd68"/><circle cx="18" cy="-4" r="11" fill="#2bac77"/></g></defs>
<g mask="url(#left)"><circle cx="466" cy="50" r="40" fill="#fff" opacity=".35"/><circle cx="466" cy="50" r="29" fill="#ffcf5b"/>
<path d="M37 85q8-15 34-10c10-29 49-24 52-7q33-5 40 17M425 74q7-9 25-7c5-16 24-22 35-9q27-12 36 7l30 9M175 39q11-12 24-8q22-29 43 1l27 7" fill="#fff" opacity=".84"/>
<path fill="#9bcdf3" d="M0 154Q67 114 111 127T243 113T414 134Q500 86 548 102T620 80V200H0"/><path d="M0 175Q97 105 181 149T368 151L620 115V200H0" fill="#66bcb7"/><path d="M0 185Q210 125 620 164V200H0" fill="#75bf75"/><path d="M0 197Q150 166 620 182V200H0" fill="#39a677"/>
<path stroke="#4079aa" stroke-width="2" fill="none" d="M155 61q6-2 10 5q3-6 10-6M183 49q4-1 7 4q2-5 7-5M510 30q5-2 8 4q2-5 8-5"/>
<use href="#palm" transform="translate(139 177) scale(.82)"/>
<path fill="#ffdfa2" d="M177 100h331v74H177z"/><path fill="url(#roof)" d="M164 106l24-26h309l25 26Z"/><path fill="#194387" d="M165 104h356v6H165z"/><g transform="translate(183 112)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(183 144)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(207 112)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(207 144)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(231 112)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(231 144)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(255 112)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(255 144)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(279 112)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(279 144)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(303 112)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(303 144)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(327 112)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(327 144)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(351 112)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(351 144)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(375 112)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(375 144)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(399 112)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(399 144)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(423 112)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(423 144)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(447 112)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(447 144)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(471 112)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(471 144)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(495 112)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><g transform="translate(495 144)"><path d="M0 0h18v24H0z" fill="white"/><path d="M2 2h14v19H2z" fill="#2f5186"/><path d="M2 2h14v5L2 19z" fill="#5c94c8"/><path d="M9 2v19M2 9h14" stroke="white"/></g><path d="M173 136h340v5H173z" fill="white"/><path fill="#ffda94" d="M284 82h118v93H284z"/><path fill="#fffae9" d="M281 85l62-39 62 39z"/><path d="M274 86l69-43 69 43" stroke="#163b83" stroke-width="9" fill="none"/><path d="M274 81l69-43 69 43" stroke="#468be0" stroke-width="4" fill="none"/><circle cx="343" cy="68" r="11" fill="white" stroke="#194785" stroke-width="3"/><path d="M343 61v7l6 3" stroke="#194785" stroke-width="2" fill="none"/>
<path d="M300 89h86v85h-86z" fill="#294e85"/><path fill="#487cbb" d="M305 94h76v24h-76zM317 134h52v38h-52z"/><path stroke="#dbe6fa" stroke-width="2" d="M343 133v41M317 145h52"/><path fill="white" d="M281 82h124v7H281zM286 119h114v6H286zM292 88h10v84h-10zM315 88h10v84h-10zM361 88h10v84h-10zM384 88h10v84h-10z"/><path fill="#edc888" d="M282 170h122v5H282z"/><path fill="#acbdcc" d="M278 175h130v5H278z"/><path fill="#ffe1b4" d="M300 180h86l35 20H268Z"/>
<path d="M343 43V4" stroke="#174370" stroke-width="2"/><path d="M344 5q15-4 34 0v6q-15-3-34 0" fill="#e73942"/><path d="M344 11q15-4 34 0v6q-15-3-34 0" fill="#ffd350"/><path d="M344 17q15-4 34 0v6q-15-3-34 0" fill="#19885a"/><path d="M360 9l1 2h3l-2 2 1 3-3-2-3 2 1-3-2-2h3z" fill="#142645"/>
<use href="#palm" transform="translate(532 178) scale(1.04)"/><use href="#palm" transform="translate(570 178) scale(-.65 .65)"/><use href="#bush" transform="translate(74 181) scale(0.9)"/><use href="#bush" transform="translate(117 180) scale(0.6)"/><use href="#bush" transform="translate(168 178) scale(0.8)"/><use href="#bush" transform="translate(218 180) scale(0.55)"/><use href="#bush" transform="translate(251 178) scale(0.68)"/><use href="#bush" transform="translate(438 178) scale(0.6)"/><use href="#bush" transform="translate(476 182) scale(0.5)"/><use href="#bush" transform="translate(518 180) scale(0.8)"/><use href="#bush" transform="translate(573 186) scale(1.2)"/></g></svg>`;
const paths={bell:"M5 10a7 7 0 0 1 14 0c0 6 2 6 2 8H3c0-2 2-2 2-8M10 21q2 2 4 0M12 2V1",
    people:"M3 21v-2a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v2M9.5 3a4 4 0 1 0 .01 0M17 4a4 4 0 0 1 0 7M18 15q4 1 4 6",
    cap:"M2 9l10-5 10 5-10 5zM6 12v5q6 5 12 0v-5M22 9v7",
    calendar:"M3 5h18v16H3zM7 3v4m10-4v4M3 10h18M8 15l3 3 5-5",
    file:"M5 2h9l5 5v15H5zM14 2v6h5M9 12h6M9 16h4",
    chart:"M3 3v18h18M7 16v-4m5 4V6m5 10V9",
    check:"M12 2a10 10 0 1 0 .01 0M7 12l3 3 7-7",
    shield:"M12 2l9 4v6q-1 7-9 10-8-3-9-10V6zM8 12l3 3 5-6",
    school:"M2 21h20M4 21V9l8-5 8 5v12M10 21v-6h4v6M8 11h1m6 0h1M12 4V1h4",
    heart:"M12 21L4 13C-3 5 7 0 12 7c5-7 15-2 8 6zM9 12h6m-3-3v6",
    mail:"M2 5h20v14H2zM2 6l10 7 10-7",
    work:"M2 7h20v13H2zM8 7V3h8v4M2 12q10 4 20 0m-10 0v3",
    clock:"M12 2a10 10 0 1 0 .01 0M12 6v6l4 2",
    storage:"M3 6a9 4 0 1 0 18 0 9 4 0 1 0-18 0v12a9 4 0 0 0 18 0V6M3 12a9 4 0 0 0 18 0",
    copy:"M9 9h12v12H9zM5 15H3V3h12v2",
    book:"M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15",
    key:"M14 12a6 6 0 1 0-3-3l-9 9v4h5v-3h4v-4zM16 7h.1",
arrow:'M4 12h16m-6-6 6 6-6 6',right:'M9 6l6 6-6 6',plus:'M12 4v16M4 12h16',menu:'M3 6h18M3 12h18M3 18h18',refresh:'M21 11a9 9 0 1 0-2 7M21 4v7h-7',close:'M5 5l14 14M19 5L5 19',exit:'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5',wallet:'M4 6l13-3v4M3 6h18v15H3zM21 12h-7v5h7M17 14.5h.2',sun:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M7 12a5 5 0 1 0 10 0a5 5 0 1 0-10 0',grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',trend:'M3 17l7-7 4 4 7-8m-6 0h6v6',card:'M3 5h18v14H3zM3 10h18m-13 5h4',award:'M6 9a6 6 0 1 0 12 0 6 6 0 1 0-12 0M8 14 7 22l5-3 5 3-1-8'}
function ic(k){return '<svg class="i" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+(paths[k]||paths.grid)+'"/></svg>'}
const palette=[['#1649bb','#e1eeff','#edf6ff'],['#046448','#d7f6ee','#effdf9'],['#7445da','#f0e9ff','#f7f3ff'],['#884009','#fff0d9','#fff8ea'],['#ad1138','#ffe5ec','#fff6fa']];
function tone(i){let a=palette[i%5];return '--ink:'+a[0]+';--tint:'+a[1]+';--light:'+a[2]}
const badge=(k,i)=>'<span class="badge" style="'+tone(i)+'">'+ic(k)+'</span>';
const btn=(name,a,k='',c='btn')=>'<button class="'+c+'" data-a="'+a+'">'+(k?ic(k):'')+name+'</button>';
const link=(name,a)=>btn(name+ic('arrow'),a,'','link');
const pill=(name,i)=>'<span class="pill" style="'+tone(i)+'">'+name+'</span>';

const head=(title,desc,action='')=>'<div class="bt head"><div><h2>'+title+'</h2><small>'+desc+'</small></div>'+action+'</div>';
const safeDate=d=>/^\d{4}-\d\d-\d\d/.test(d||'')?String(d).slice(0,10):'';
const day=d=>safeDate(d)?new Date(safeDate(d)+'T00:00Z').toLocaleDateString('en-GB',{timeZone:'UTC',day:'numeric',month:'short'}):'';
function create(root,view,replace){
 const mount=document.createElement('div');
 mount.dataset.executive=view;
 const shadow=mount.attachShadow({mode:'open'});
 shadow.innerHTML='<style>'+styles+'</style><main></main>';
 const main=shadow.querySelector('main');
 if(replace){root.textContent="";root.append(mount)}
 else {main.className='compact';root.prepend(mount)}
 return {mount,main};
}
const group=name=>/jhs|junior high/i.test(name)?'Junior high':/primary|basic\s*[1-6]\b/i.test(name)?'Primary':/kg|nursery|kindergarten/i.test(name)?'Early years':'Other';
function plot(rows,before,selected){
 const levels=[...new Set(rows.map(r=>group(r.class_name)))];
 const options=levels.flatMap(l=>{
   const data=rows.filter(r=>group(r.class_name)===l);
   return Array.from({length:Math.ceil(data.length/6)},(_,i)=>({name:l+(data.length>6?' '+(i+1):''),rows:data.slice(i*6,i*6+6)}));
 });
 const current=options[selected]||options[0];
 const title=head('Class performance','Average score on published reports',current?'<select aria-label="School level" id="level">'+options.map((o,i)=>'<option value="'+i+'" '+(o===current?'selected':'')+'>'+o.name+'</option>').join('')+'</select>':'');
 if(!current)return '<section class="card pad">'+title+'<div class="tip">No published results for this term.</div></section>';
 const scores=current.rows.map(row=>{
   const prev=before.find(r=>row.class_id&&r.class_id?r.class_id===row.class_id:r.class_name===row.class_name);
   const n=Number(row.average),b=prev?.average==null?null:Number(prev.average);
   return {n,b,label:esc(row.class_name||'Class'),text:n.toFixed(1)+'%'+(b==null?'':' / '+b.toFixed(1)+'%')};
 });
 const best=scores.reduce((a,b)=>b.n>a.n?b:a);
 return '<section class="card pad">'+title+'<div class="row legend"><span><i class="dot" style="--ink:#226ee6"></i>Selected term</span>'+
 (scores.some(r=>r.b!=null)?'<span><i class="dot" style="--ink:var(--edu-chart-teal,#08786e)"></i>Previous term</span>':'')+'</div><div class="plot">'+
 [0,25,50,75,100].map(n=>'<div class="rule" style="bottom:'+n+'%"><small>'+n+'%</small></div>').join('')+
 '<div class="groups">'+scores.map(({label,n,b,text})=>'<button class="pair" data-a="score" title="'+label+'" aria-label="'+text+'"><span class="bar" style="height:'+Math.min(100,n)+'%"></span>'+
 (b==null?'':'<span class="bar old" style="height:'+Math.min(100,b)+'%"></span>')+'<span class="axis">'+label+'</span></button>').join('')+
 '</div></div><div class="tip row" aria-live="polite">'+ic('trend')+'<span><b>'+best.label+'</b> leads at '+best.n.toFixed(1)+'%.</span></div></section>';
}
function ringCard(m){
 const total=Number(m.reports||0),published=Number(m.published||0),draft=Number(m.by_status?.draft||0);
 const counts=[published,Math.max(0,total-published-draft),draft],states=['Published','Other stages','Draft'],sc=[1,2,3];
 const rate=total?Math.round(published/total*100):0;
 let start=0;
 const ring='<section class="card pad stack">'+head('Report cards','Publication status by report',badge('file',2))+'<div class="ringarea row"><div class="ring"><svg viewBox="0 0 120 120" role="img" aria-label="'+rate+'% published">'+counts.map((n,i)=>{const f=n/(total||1)*314.16,arc='<circle cx="60" cy="60" r="50" fill="none" stroke="'+palette[sc[i]][0]+'" stroke-width="14" stroke-dasharray="'+Math.max(0,f-(rate===100?0:3))+' 315" stroke-dashoffset="'+(-start)+'"/>';start+=f;return arc}).join('')+'</svg><div><b>'+rate+'%</b><small>Published</small></div></div><div class="keys">'+counts.map((n,i)=>'<button data-a="status'+i+'"><span><i class="dot" style="'+tone(sc[i])+'"></i>'+states[i]+'</span><b>'+fmt(n)+'</b></button>').join('')+'</div></div>'+btn('View report cards '+ic('arrow'),'reports','','btn wide')+'</section>';
 return ring;
}
function metrics(m,prev){
 return '<div class="stats">'+['Active students','Active teachers','Active users','Report cards'].map((n,i)=>{
   const key=['active_students','active_teachers','active_users','reports'][i],id=routes[[2,5,20,13][i]];
   const diff=i===3&&prev?.reports!=null&&m.reports!=null?m.reports-prev.reports:null;
   const art=['cap','people','key','file'][i];
   return '<button class="card metric stat-card sa-kpi" style="'+tone(i)+'" data-a="'+id+'" '+(allowed(id)?'':'disabled')+'><div class="row">'+badge(art,i)+n+'</div><div class="num">'+fmt(m[key])+'</div><div class="spark" aria-hidden="true" style="opacity:.18">'+ic(art).replace('class="i"','style="width:100%;height:40px"')+'</div><small>'+(diff==null?(i===3?'Selected term':'Current total'):'<b>'+(diff>0?'+':'')+diff+'</b> vs. last term')+'</small></button>';
 }).join('')+'</div>';
}
function work(m,term,closures){
 const tasks=Object.entries(m.by_status||{}).filter(([s,n])=>s!=='published'&&Number(n)>0);
 const todo=tasks.map(([s,n],i)=>'<button class="line" data-a="reports">'+badge('file',i)+'<span class="grow"><b>'+esc(s.replace(/_/g,' '))+'</b><small>Review report cards</small></span>'+pill(fmt(n),i)+ic('right')+'</button>').join('');
 const events=[...list(closures).map(c=>[c.start_date,c.reason||c.closure_type,c.end_date]),[term?.start_date,'Term begins'],[term?.end_date,'Term ends']].filter(r=>safeDate(r[0])).sort((a,b)=>a[0].localeCompare(b[0]));
 const agenda=events.map(([d,n,end],i)=>'<button class="line" data-a="school_calendar"><span class="time" style="'+tone(i)+'">'+day(d)+'</span><span class="grow"><b>'+esc(n||'School closure')+'</b>'+(end&&end!==d?'<small>Until '+day(end)+'</small>':'')+'</span>'+ic('right')+'</button>').join('');
 return '<div class="split"><section class="card pad">'+head('Needs attention','Follow up with your team',pill(fmt(tasks.reduce((sum,r)=>sum+Number(r[1]),0))+' open',3))+(todo||'<small>No outstanding report stages.</small>')+'</section><section class="card pad">'+head('School agenda',esc(term?.name||'Academic calendar'),link('Calendar','school_calendar'))+(closures===null?'<small>Closure dates unavailable.</small>':'')+(agenda||'<small>No term dates available.</small>')+'</section></div>';
}
function recent(m,status){
 const rows=list(m.recent).filter(r=>status==null||(['published','draft'].includes(r.status)?r.status: 'other')===status);
 return '<section class="card" id="recent"><div class="bt pad"><h2>Recent report cards</h2>'+(status?link('Clear filter','clear'):link('All reports','reports'))+'</div><div class="sheet labels"><span>Student</span><span>Class</span><span>Term</span><span>Status</span><span>Average</span></div>'+
 (rows.map((r,i)=>{
  const name=r.student_name||r.full_name||'—';
  return '<button data-a="reports" class="sheet"><span class="row"><span class="badge" style="'+tone(i)+'">'+esc(name.slice(0,1))+'</span>'+esc(name)+'</span><span>'+esc(r.class_name||'—')+'</span><span>'+esc(r.term_name||'—')+'</span><span>'+pill(esc(r.status||'—'),r.status==='published'?1:3)+'</span><b>'+(r.average==null?'—':Number(r.average).toFixed(1)+'%')+'</b></button>';
 }).join('')||'<small class="pad">No matching recent reports.</small>')+'</section>';
}
// These cards live in a shadow root outside the shared table observer.
function pageCards(main){
 const size=shell.recordPageSize??6;
 for(const card of main.querySelectorAll('section.card')){
   const rows=Array.from(card.querySelectorAll(':scope > button.line,:scope > button.sheet'));
   if(rows.length<=size||card.querySelector('.record-pages'))continue;
   const footer=document.createElement('div');
   footer.className='bt wrap record-pages';
   footer.style.padding='12px';
   footer.innerHTML='<small role="status"></small><div class="row"><button class="btn">Previous</button><button class="btn">Next</button></div>';
   const [prev,next]=footer.querySelectorAll('button');
   let start=0;
   function show(){
     rows.forEach((row,i)=>row.hidden=i<start||i>=start+size);
     footer.firstElementChild.textContent='Showing '+(start+1)+'–'+Math.min(start+size,rows.length)+' of '+rows.length;
     prev.disabled=start===0;
     next.disabled=start+size>=rows.length;
   }
   prev.onclick=()=>{start-=size;show()};
   next.onclick=()=>{start+=size;show()};
   card.append(footer);show();
 }
}
function dashboard(root,academic,term,initial,view='dashboard',host){
 const {mount,main}=host||create(root,view,true),session=state.session,boot=state.boot;
 const live=()=>mount.isConnected&&state.session===session&&state.boot===boot&&state.view===view&&shell.role()==='system_admin';
 const terms=list(academic?.terms).filter(t=>!t.deleted_at).sort((a,b)=>String(a.start_date||'').localeCompare(String(b.start_date||''))||a.sequence-b.sequence);
 let index=Math.max(0,terms.findIndex(t=>term?.id===t.id)),level=0,status=null,request=0;
 let m=initial||{},prev=null,closures=[],pending=false,error=false,quick=false;
 const isHome=view==='dashboard',performance=isHome||['reports','insights'].includes(view);
 const withWork=!['reports','insights'].includes(view);
 const actions=()=>'<div class="quick card pad" '+(quick?'':'hidden')+'>'+shell.orderedNavItems().filter(o=>['students','staff','teachers','headteachers','delegations','reports','school_payments','users','school_calendar'].includes(o.id)).map(o=>btn(esc(o.label),esc(o.id),'arrow')).join('')+'</div>';
 function draw(){
   if(!live())return;
   const current=terms[index],now=new Date(),hour=now.getUTCHours(),today=now.toISOString().slice(0,10);
   const name=String(session?.user?.displayName||boot?.profile?.first_name||'Administrator').trim().split(/\s+/)[0];
   const date=now.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'Africa/Accra'});
   const week=d=>Math.floor((Date.parse(d)-Date.parse(current?.start_date))/604800000)+1;
   const weekText=current?.start_date<=today&&today<=current.end_date?'Week '+week(today)+' of '+week(current.end_date):esc(current?.name||'No active term');
   const period=terms.length?'<select id="term" aria-label="Overview term">'+terms.map((t,i)=>{
     const year=list(academic.academic_years).find(y=>y.id===t.academic_year_id);
     return '<option value="'+i+'" '+(i===index?'selected':'')+'>'+esc(t.name)+(year?' · '+esc(year.name):'')+'</option>';
   }).join('')+'</select>':'';
   const hero='<section class="card hero">'+campus+'<div class="over row">'+ic('sun')+date+'</div><h2>Good '+(hour<12?'morning':hour<17?'afternoon':'evening')+', <span>'+esc(name)+'.</span></h2><p>'+weekText+
   (m.reports!=null?' &nbsp; · &nbsp; '+fmt(Math.max(0,m.reports-(m.published||0)))+' unpublished reports':'')+
   (closures?.length?' &nbsp; · &nbsp; '+closures.length+' calendar entries':'')+'</p><div class="actions row">'+btn('Quick actions','quick','plus','btn primary')+period+'</div></section>';
   main.innerHTML=(isHome?hero+actions():sectionHeading(view,period))+
   (pending?'<small role="status">Loading selected term…</small>':error?'<p role="alert">Overview unavailable. '+btn('Retry','retry')+'</p>':
   ((isHome||view==='insights'?metrics(m,prev):'')+(performance?'<div class="split">'+plot(list(m.class_performance).filter(r=>r.average!=null),list(prev?.class_performance),level)+ringCard(m)+'</div>':'')+
   (withWork?work(m,current,closures):'')+(isHome?recent(m,status):'')));
   pageCards(main);
 }
 async function load(first=false){
   const n=++request,current=terms[index],previous=terms[index-1];
   const read=(key,t)=>certified(key,{target_term_id:t?.id||null}).catch(()=>null);
   prev=null;closures=[];error=false;pending=!first;level=0;status=null;
   if(!first)m={};
   draw();
   const [data,prior,dates]=await Promise.all([first?initial:read('get_role_dashboard',current),
    performance&&previous?read('get_role_dashboard',previous):null,
    withWork&&current&&allowed('school_calendar')?read('list_school_closures',current):[]]);
   if(!live()||request!==n)return;
   pending=false;error=!data||!Object.keys(data).length;m=data||{};prev=prior;closures=dates;
   draw();
 }
 main.onchange=e=>{
   if(!live())return;
   if(e.target.id==='term'){index=e.target.selectedIndex;load()}
   if(e.target.id==='level'){level=e.target.selectedIndex;draw();main.querySelector('#level')?.focus()}
 };
 main.onclick=e=>{
   const button=e.target.closest('[data-a]'),a=button?.dataset.a;
   if(!a||!live())return;
   if(a==='quick'){quick=!quick;main.querySelector('.quick').hidden=!quick;button.setAttribute('aria-expanded',String(quick));return}
   if(a==='retry'){load();return}
   if(a==='score'){main.querySelector('.tip span').textContent=button.title+' · '+button.getAttribute('aria-label');return}
   if(a.startsWith('status')||a==='clear'){
     status=['published','other','draft'][Number(a.slice(6))]||null;
     if(a==='clear')status=null;
     if(!isHome){
       const existing=main.querySelector('#recent');
       if(existing)existing.remove();
       main.insertAdjacentHTML('beforeend',recent(m,status));
       pageCards(main);
     }else draw();
     main.querySelector('#recent').scrollIntoView({block:'nearest'});return;
   }
   if(allowed(a)){
     if(a===view)root.querySelector('table,.panel')?.scrollIntoView({block:'center'});
     else shell.navigate(a);
   }
 };
 load(true);
}
function sectionHeading(view,extra=''){
 const title=document.getElementById('pageTitle')?.textContent||shell.orderedNavItems().find(o=>o.id===view)?.label||'';
 return '<div class="bt wrap"><div><div class="over">School administration</div><h2 style="font-size:24px;margin-top:4px">'+esc(title)+'</h2></div><div class="row wrap">'+btn('Dashboard','dashboard','grid')+extra+'</div></div>';
}
function section(root,view){
 if(view==='dashboard'||!routes.includes(view)||!root.childElementCount||state.access?.mode==='restricted'||root.querySelector('.eds-restricted-notice,#openUpgradePlan'))return;
 const old=root.querySelector(':scope>[data-executive]');
 if(old?.dataset.executive===view)return;
 old?.remove();
 const host=create(root,view,false),{main,mount}=host,session=state.session;
 main.innerHTML=sectionHeading(view);
 main.onclick=e=>{if(e.target.closest('[data-a="dashboard"]')&&allowed('dashboard'))shell.navigate('dashboard')};
 if(['reports','insights','operations','school_calendar','notifications'].includes(view)&&state.view===view){
   const live=()=>mount.isConnected&&state.session===session&&state.view===view&&shell.role()==='system_admin';
   (async()=>{
     const cfg=await certified('get_academic_configuration');
     if(!live())return;
     const term=list(cfg?.terms).find(t=>t.is_active)||list(cfg?.terms)[0];
     const data=await certified('get_role_dashboard',{target_term_id:term?.id||null});
     if(live())dashboard(root,cfg,term,data,view,host);
   })().catch(()=>{}); // Native workspace remains usable when summaries are unavailable.
 }else if(!['students','staff','teachers','history','users','school_payments'].includes(view)){
   const targets=Array.from(root.querySelectorAll('.panel-header h3,.panel>h3,.section-title h4,.hr-panel>h3')).filter(n=>n.getClientRects().length&&n.textContent.trim()).slice(0,3);
   if(targets.length>1){
     main.insertAdjacentHTML('beforeend','<div class="grid">'+targets.map((h,i)=>'<button class="card tile pad" style="'+tone(i)+'">'+badge(['book','grid','file'][i],i)+'<h2>'+esc(h.textContent.trim())+'</h2><span class="link">View details '+ic('arrow')+'</span></button>').join('')+'</div>');
     main.querySelectorAll('.tile').forEach((button,i)=>button.onclick=()=>targets[i].scrollIntoView({block:'center'}));
   }
 }
}
function payments(panel,orders){
 if(shell.role()!=='system_admin'||state.view!=='school_payments'||!panel.isConnected)return;
 const posted=orders.filter(o=>o.state==='posted');
 const net=posted.reduce((n,o)=>n+Number(o.net_pesewas??(o.amount-(o.refunded||0))),0);
 const amounts=['GHS '+(net/100).toLocaleString('en-GH',{minimumFractionDigits:2}),posted.length,orders.filter(o=>o.state==='review').length];
 let holder=panel.querySelector('[data-payment-summary]');
 if(!holder){holder=document.createElement('div');holder.dataset.paymentSummary='';panel.prepend(holder);holder.attachShadow({mode:'open'})}
 holder.shadowRoot.innerHTML='<style>'+styles+'</style><div class="grid">'+['Net posted · loaded records','Posted payments','Payments in review'].map((label,i)=>'<section class="card tile pad">'+badge(['wallet','file','clock'][i],i)+'<h2>'+amounts[i]+'</h2><small>'+label+'</small></section>').join('')+'</div>';
}
window.EdusentiaExecutive=Object.freeze({dashboard,section,payments});
})();
