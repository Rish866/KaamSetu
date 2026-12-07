// Prepare the first real prospect and private educational drafts on the local dashboard.
const origin='http://127.0.0.1:8790';
const state=await (await fetch(origin+'/api/state')).json();
const create=async data=>{
  const response=await fetch(origin+'/api/action',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},
    body:JSON.stringify(data)});
  const result=await response.json();
  if(!response.ok) throw new Error(result.error);
  return result.result;
};
const email='recruitment@snehamumbai.org';
if(!state.leads.some(lead=>lead.email===email)) {
  await create({action:'lead',email,company:'SNEHA',role:'Program Officer - Systems and Community',
    location:'Mira Bhayander and Vasai Virar',source:'https://www.snehamumbai.org/careers/',observed:'2026-12-08'});
  console.log('Saved SNEHA and queued a private draft:',await create({action:'outreach',email}));
}
const briefs = [
  ['en','Before your interview',['Confirm the work location.','Ask about the shift and salary.']],
  ['hi','इंटरव्यू से पहले',['पहले काम की जगह पूछें।','शिफ्ट और वेतन की जानकारी लें।']],
  ['hinglish','Interview se pehle',['Office location confirm karo.','Shift timing aur salary pucho.']],
];
for(const [language,title,lines] of briefs) {
  if(state.tasks.some(task=>task.kind==='video'&&JSON.parse(task.payload).language===language)) continue;
  console.log('Queued private ' + language + ' draft:',await create({
    action:'video',language,title,script:lines.join('\n'),due:state.today}));
}
