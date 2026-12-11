"use strict";
// Automated Edusentia website guide. Public, pre-reviewed replies are computed
// in-browser. No chat messages are transmitted, logged or persisted by this code.
(() => {
  const topics=[
    {pattern:/\b(email|e-mail|mailbox|email address|business inbox|write to)\b/i,
      answer:"For Edusentia business enquiries, email info@edusentia.com. Do not include passwords, security codes or private student records.",
      url:"mailto:info@edusentia.com",link:"Email Edusentia"},
    {pattern:/\b(human|person|representative|agent|support team|contact|whatsapp|phone|talk to|speak to|call)\b/i,
      answer:"To speak with the Edusentia team, use the WhatsApp contact below. This chat is automated and cannot connect you to a live agent inside this window.",
      url:"https://wa.me/233240240898?text=Hello%2C%20I%20would%20like%20to%20speak%20to%20the%20Edusentia%20team.",link:"Speak to the team"},
    {pattern:/\b(verify|verification|certificate|authenticity|document|transcript|revoked|expired)\b/i,
      answer:"Edusentia has a public portal for checking the authenticity of supported issued documents. Enter the verification details on that portal. I cannot retrieve or verify private records in this chat.",
      url:"https://verify.edusentia.com/",link:"Open document verification"},
    {pattern:/\b(teacher|scheme|lesson|planning|curriculum|subject|teaching material|worksheet|weekly plan|resource library)\b/i,
      answer:"The Teacher Planning Library helps authorized teachers organize schemes of learning, teaching resources, lesson-plan layouts and weekly plans by assigned class and subject. Availability depends on school settings and permissions.",
      url:"/#teacher-planning",link:"Explore Teacher Planning Library"},
    {pattern:/\b(price|pricing|cost|subscription|billing|fee for school|charge|payment plan|trial|free)\b/i,
      answer:"The public website does not publish approved fixed prices or a free-trial offer. The Edusentia team can explain subscription and demonstration options for your school.",
      url:"/#plans",link:"View plan information"},
    {pattern:/\b(finance|accountant|accounts office|bursar|school fees|invoice|receipt|collections|guardian follow.up)\b/i,
      answer:"The Accounts Office workspace supports authorized school-fee, invoice, receipt and related financial workflows, including parent and guardian fee follow-up where configured.",
      url:"/#for-schools",link:"Explore school roles"},
    {pattern:/\b(parent|guardian|student portal|results|report card|attendance|student access|family)\b/i,
      answer:"Edusentia supports role-specific access for students, parents and guardians. Schools control what is enabled and published, including supported academic information. I cannot access individual student records.",
      url:"/#for-schools",link:"Explore student and family access"},
    {pattern:/\b(secur|privacy|private|data protect|access control|records safe|gdpr|personal data)\b/i,
      answer:"Edusentia separates school records by institution and applies role-based permissions. This public website guide cannot access authenticated student or staff information.",
      url:"/security.html",link:"Read the security overview"},
    {pattern:/\b(demo|demonstration|presentation|register|registration|sign up|join|onboard|start|setup|implement)\b/i,
      answer:"A guided demonstration is the best way to explore how Edusentia fits your school. You can request one through the official team contact. Please do not share passwords or student records.",
      url:"https://wa.me/233240240898?text=Hello%2C%20I%20would%20like%20to%20book%20an%20Edusentia%20demonstration.",link:"Request a demonstration"},
    {pattern:/\b(feature|platform|product|work|do for|capabilit|software|school management|edusentia|dashboard|all in one)\b/i,
      answer:"Edusentia connects school administration, student and staff records, assessments, attendance, report cards, certificates and supported verification workflows. Available modules depend on school configuration and user role.",
      url:"/#solutions",link:"Explore platform features"}
  ];
  const root=document.createElement("div");
  root.className="ed-chat";
  root.innerHTML=[
    '<button type="button" class="ed-chat-launch" aria-label="Open Edusentia website assistant" aria-expanded="false" aria-controls="ed-chat-panel" data-ed-chat-open>',
      '<span class="ed-chat-launch-logo" aria-hidden="true"><img src="/assets/edusentia-mark.svg" alt="" width="29" height="29"></span>',
      '<span class="ed-chat-launch-text">Ask Edusentia</span><span class="ed-chat-launch-chevron" aria-hidden="true">+</span>',
    '</button>',
    '<section class="ed-chat-panel" id="ed-chat-panel" role="dialog" aria-label="Edusentia automated website assistant" aria-modal="false" hidden>',
      '<header class="ed-chat-head"><span class="ed-chat-avatar"><img src="/assets/edusentia-mark.svg" alt="" width="29" height="29"></span>',
      '<span class="ed-chat-head-copy"><strong>Edusentia Assistant</strong><small>Automated website guide</small></span>',
      '<button type="button" class="ed-chat-close" data-ed-chat-close aria-label="Close website assistant">×</button></header>',
      '<div class="ed-chat-notice">Public product information only. Please do not enter passwords or personal school records.</div>',
      '<div class="ed-chat-log" role="log" aria-label="Website assistant conversation" aria-live="polite" aria-relevant="additions" data-ed-chat-log></div>',
      '<div class="ed-chat-quick" aria-label="Suggested questions" data-ed-chat-quick>',
      '<button type="button" data-ed-chat-topic="What features does Edusentia offer?">Platform features</button>',
      '<button type="button" data-ed-chat-topic="How does teacher lesson planning work?">Teacher planning</button>',
      '<button type="button" data-ed-chat-topic="How can I book a demo?">Book a demo</button></div>',
      '<form class="ed-chat-form" data-ed-chat-form>',
      '<label class="visually-hidden" for="ed-chat-input">Ask Edusentia a question</label>',
      '<input id="ed-chat-input" name="message" type="text" maxlength="320" autocomplete="off" placeholder="Ask about the platform..." required data-ed-chat-input>',
      '<button type="submit" aria-label="Send question"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">',
      '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg></button></form>',
      '<footer class="ed-chat-foot"><a href="https://wa.me/233240240898?text=Hello%2C%20I%20would%20like%20to%20speak%20to%20the%20Edusentia%20team." target="_blank" rel="noopener noreferrer">Speak to our team on WhatsApp ↗</a>',
      '<span>Automated answers, not staffed live chat</span></footer>',
    '</section>'
  ].join("");
  document.body.appendChild(root);
  // Defensive progressive enhancement: do not expose an unstyled widget if
  // stale or blocked CSS is served by a browser/CDN during a site update.
  if(window.getComputedStyle(root).position!=="fixed"){
    root.remove();
    return;
  }
  const openButton=root.querySelector("[data-ed-chat-open]");
  const panel=root.querySelector(".ed-chat-panel");
  const closeButton=root.querySelector("[data-ed-chat-close]");
  const log=root.querySelector("[data-ed-chat-log]");
  const form=root.querySelector("[data-ed-chat-form]");
  const input=root.querySelector("[data-ed-chat-input]");
  const quick=root.querySelector("[data-ed-chat-quick]");
  let greeted=false;
  let questions=0;
  const append=(speaker,message,link)=>{
    const item=document.createElement("div");
    item.className="ed-chat-msg "+(speaker==="visitor"?"ed-chat-msg-visitor":"ed-chat-msg-assistant");
    const bubble=document.createElement("div");
    bubble.className="ed-chat-bubble";
    bubble.textContent=message;
    item.appendChild(bubble);
    if(link&&typeof link.url==="string"){
      const a=document.createElement("a");
      a.href=link.url;
      a.textContent=link.link+" ↗";
      if(link.url.startsWith("https://")){a.target="_blank";a.rel="noopener noreferrer";}
      item.appendChild(a);
    }
    log.appendChild(item);
    log.scrollTop=log.scrollHeight;
  };
  const answerFor=query=>{
    if(/\b(password|passcode|medical record|personal student data|student ID number|secret key|otp)\b/i.test(query)){
      return {answer:"Please do not share private information here. For help with a school account, contact your school's authorized administrator or the Edusentia team.",url:"/privacy.html",link:"Website privacy information"};
    }
    for(const topic of topics)if(topic.pattern.test(query))return topic;
    return {answer:"I can help with Edusentia features, teacher planning, school roles, pricing enquiries, demonstrations and document verification. Could you ask about one of these topics?",url:"/#solutions",link:"Browse platform features"};
  };
  const ask=text=>{
    const value=String(text||"").trim().slice(0,320);
    if(!value)return;
    append("visitor",value);
    if(questions>=19){
      append("assistant","This conversation has reached its question limit. For additional help, please contact the team through WhatsApp.");
      input.disabled=true;
      form.querySelector("button").disabled=true;
      return;
    }
    questions+=1;
    const answer=answerFor(value);
    append("assistant",answer.answer,answer);
  };
  const close=()=>{
    panel.hidden=true;
    openButton.setAttribute("aria-expanded","false");
    openButton.focus();
  };
  const open=()=>{
    panel.hidden=false;
    openButton.setAttribute("aria-expanded","true");
    if(!greeted){
      append("assistant","Hello! I'm Edusentia's automated website guide. I can explain public features, teacher planning, demonstrations and document verification. What would you like to know?");
      greeted=true;
    }
    input.focus();
  };
  openButton.addEventListener("click",()=>panel.hidden?open():close());
  closeButton.addEventListener("click",close);
  form.addEventListener("submit",event=>{
    event.preventDefault();
    ask(input.value);
    input.value="";
    if(!input.disabled)input.focus();
  });
  quick.addEventListener("click",event=>{
    const button=event.target.closest("button[data-ed-chat-topic]");
    if(button&&quick.contains(button))ask(button.dataset.edChatTopic);
  });
  document.addEventListener("keydown",event=>{
    if(event.key==="Escape"&&!panel.hidden)close();
  });
})();