const by = id => document.getElementById(id);
const element = (tag,text) => Object.assign(document.createElement(tag),{textContent:text});
const line = (node,text) => node.append(element('p',text));
const button = (text, action) => {
  const control = element('button',text);
  control.type = 'button';
  control.onclick = action;
  return control;
};
const link = (label,url) => Object.assign(element('a',label),{href:url});
let state;
const embedded = window.parent !== window;
let token;
function request(path, options = {}) {
  const headers = new Headers(options.headers);
  if (token) headers.set('Authorization', 'Bearer ' + token);
  return fetch(path, { ...options, headers, redirect: 'error' });
}
async function download(path, filename) {
  try {
    const response = await request(path);
    if (!response.ok) throw new Error('Could not open this file with the current session.');
    const url = URL.createObjectURL(await response.blob());
    const anchor = link('',url);
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url),30000);
  } catch (error) {
    by('notice').textContent = error.message;
  }
}
async function act(data) {
  try {
    const response = await request('./api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const body = await response.json();
    if (!response.ok) throw new Error(body.error);
    by('notice').textContent = 'Saved.';
    await refresh();
  } catch(error) {
    by('notice').textContent = error.message;
  }
}
document.querySelectorAll('form[data-action]').forEach(form => form.addEventListener('submit',event => {
  event.preventDefault();
  act({action:form.dataset.action,...Object.fromEntries(new FormData(form))});
}));
function cards(id, items, make) {
  const root=by(id);
  root.replaceChildren();
  for (const item of items) {
    const card=element('article','');
    make(card,item);
    root.append(card);
  }
}
function taskCard(card, task) {
  const input=JSON.parse(task.payload), output=task.result && JSON.parse(task.result);
  card.append(element('strong',(input.title || output?.agent || input.email || task.kind) + ' · ' + task.state));
  if (task.error) line(card,task.error);
  if (output?.text) card.append(element('pre',output.subject + '\n\n' + output.text));
  if (output?.skill) card.append(element('pre',output.instruction + '\n\n' + output.brief + '\n' + output.skill));
  if (output?.completion) line(card,output.completion);
  if (task.state === 'ready' && task.kind === 'agent') {
    const form=element('form',''), note=element('input','');
    note.placeholder='Record result or review link';
    note.setAttribute('aria-label','Task result');
    note.required=true;
    form.append(note,button('Record completion',()=>act({action:'complete-agent',id:task.id,note:note.value})));
    form.onsubmit=event=>event.preventDefault();
    card.append(form);
  }
  if (task.kind === 'video' && output) {
    line(card,output.resolution + ' · ' + output.duration.toFixed(1) + ' seconds');
    for (const [label,file] of [['Video','video.mp4'],['Thumbnail','thumbnail.jpg'],['Subtitles','subtitles.srt'],['Caption','caption.txt']]) {
      const path = './media/' + task.id + '/' + file;
      card.append(embedded ? button(label,()=>download(path,file)) : link(label,path));
    }
    for (const entry of state.publications.filter(entry=>entry.task===task.id)) line(card,entry.channel+' · '+entry.state);
  }
  if (task.state === 'review') {
    const actions=element('p','');
    actions.append(button('Approve draft',()=>act({action:'review',id:task.id,state:'approved'})));
    actions.append(button('Withhold',()=>act({action:'review',id:task.id,state:'withheld'})));
    card.append(actions);
  }
  if (task.state === 'failed') card.append(button('Retry',()=>act({action:'retry',id:task.id})));
}
async function refresh() {
  const response = await request('./api/state');
  if (!response.ok) {
    if ([401,403].includes(response.status)) {
      state=undefined;
      for (const id of ['summary','task-list','calendar','leads','report-list','events','agents']) by(id).replaceChildren();
      by('pause').disabled=true;
    }
    const body=await response.json().catch(()=>null);
    throw new Error(body?.error || 'Dashboard data is unavailable.');
  }
  const next = await response.json();
  const first = !state;
  if (first) {
    for (const [key,[name]] of Object.entries(next.agents)) by('agents').add(new Option(name,key));
    document.querySelectorAll('input[type=date]').forEach(input => input.value=next.today);
  }
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state=next;
  by('pause').disabled=false;
  const {summary,paused,tasks,leads,events,busy}=state;
  const count = value => summary.tasks.find(row=>row.state===value)?.count || 0;
  by('summary').replaceChildren(...[
    paused?'Queue paused':busy?'Worker running':'Worker ready',
    leads.length+' employer records', count('review')+' pending approvals', count('failed')+' failed tasks',
    summary.dueFollowups+' follow-ups due'
  ].map(text=>element('span',text)));
  by('pause').textContent=paused?'Resume queue':'Pause queue';
  by('pause').onclick=()=>act({action:'pause',mode:paused?'resume':'pause'});
  cards('task-list',tasks.filter(task=>task.kind!=='report'),taskCard);
  cards('calendar',tasks.filter(task=>JSON.parse(task.payload).due).sort((a,b)=>JSON.parse(a.payload).due.localeCompare(JSON.parse(b.payload).due)),(card,task)=>{
    const input=JSON.parse(task.payload);
    line(card,input.due+' · '+(input.title || state.agents[input.agent]?.[0])+' · '+task.state);
    if(input.brief) line(card,input.brief);
  });
  cards('leads',leads,(card,lead)=>{
    card.append(element('strong',lead.company+' · '+lead.role));
    line(card,lead.location+' · '+lead.status+' · '+lead.email);
    card.append(link('Public source',lead.source));
    if (lead.status==='opted-out') return;
    const form=element('form',''), status=element('select',''), follow=element('input','');
    status.setAttribute('aria-label','Lead status');
    for (const value of ['new','contacted','replied','onboarded','opted-out']) {
      status.add(new Option(value,value,false,value===lead.status));
    }
    follow.type='date';
    follow.value=lead.next_followup || '';
    follow.setAttribute('aria-label','Next follow-up date');
    form.append(status,follow,button('Save status',()=>act({action:'lead-status',email:lead.email,status:status.value,follow:follow.value})),
      button('Draft email',()=>act({action:'outreach',email:lead.email})));
    form.onsubmit=event=>event.preventDefault();
    card.append(form);
  });
  const reports=tasks.filter(task=>task.kind==='report'&&task.result);
  cards('report-list',reports,(card,task)=>{
    const report=JSON.parse(task.result);
    card.append(element('strong','Daily snapshot · '+report.date));
    line(card,report.employerLeads.reduce((total,row)=>total+row.count,0)+' employer leads · '+report.dueFollowups+' follow-ups due');
    for (const metric of report.metrics) line(card,metric.kind+' · '+metric.name+' · '+metric.units+' units · ₹'+metric.rupees);
  });
  const metrics=summary.metrics.map(row=>row.kind+' · '+row.name+' · '+row.units+' units · ₹'+row.rupees);
  if (metrics.length) by('report-list').prepend(element('p','Recorded totals · '+metrics.join(' | ')));
  if (summary.topics?.length) {
    const signals=element('article','');
    signals.append(element('strong','Recent hiring signals from your CRM'));
    for (const signal of summary.topics) {
      const item=element('p',signal.observed+' · '+signal.role+' · '+signal.location+' ');
      item.append(link('Source',signal.source));
      signals.append(item);
    }
    by('report-list').prepend(signals);
  }
  cards('events',events,(card,entry)=>line(card,new Date(entry.at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST · '+entry.action));
}
const update=()=>refresh().catch(error=>{by('notice').textContent=error.message;});
if (embedded) {
  window.addEventListener('message',event=>{
    if (event.origin !== window.location.origin || event.source !== window.parent ||
        event.data?.type !== 'kaamsetu-operations-session' || typeof event.data.token !== 'string') return;
    token=event.data.token;
    update();
  });
  window.parent.postMessage({type:'kaamsetu-operations-ready'},window.location.origin);
} else {
  update();
}
setInterval(()=>{if ((!embedded || token) && !document.activeElement?.closest('form')) update();},4000);
