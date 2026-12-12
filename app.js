(() => {
  'use strict';
  const KEY = 'koukouji.bites.v1';
  const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
  const NAMES = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '加餐' };
  const $ = id => document.getElementById(id);
  const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dateObject = key => { const [y,m,d] = key.split('-').map(Number); return new Date(y,m-1,d,12); };
  const shiftDay = (key, n) => { const d = dateObject(key); d.setDate(d.getDate()+n); return dayKey(d); };
  const validDate = key => typeof key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(key) && key >= '2000-01-01' && key <= '2100-12-31' && dayKey(dateObject(key)) === key;
  const blankMeal = () => ({ count: 0, finished: false, updatedAt: 0 });
  let data = { version: 1, days: {} }, failedRead = false, readOnly = false, pendingImport = null;
  let selectedDate = dayKey(), page = 'counter';
  const suggestMeal=()=>new Date().getHours()<11?'breakfast':new Date().getHours()<17?'lunch':'dinner';
  let meal=suggestMeal(),lastDay=dayKey(),filter='all',listIndex=0;
  let toastTimer;

  function validate(input,importing=false) {
    if (!input || input.version !== 1 || !input.days || typeof input.days !== 'object' || Array.isArray(input.days)) throw new Error('备份格式不正确，请选择口口记导出的 JSON 文件。');
    if (Object.keys(input.days).length > 20000) throw new Error('备份记录过多，无法导入。');
    const clean = { version: 1, days: {} };
    for (const [date, row] of Object.entries(input.days)) {
      if (!validDate(date) || !row || typeof row !== 'object' || Array.isArray(row)) throw new Error('备份中有无效日期或记录。');
      const meals = {};
      for (const m of MEALS) {
        if (row[m] == null) continue;
        const v = row[m];
        if (!v || !Number.isInteger(v.count) || v.count < 0 || v.count > 9999 || typeof v.finished !== 'boolean' || !Number.isSafeInteger(v.updatedAt) || v.updatedAt < 0 || v.updatedAt > Date.now()+86400000) throw new Error('备份中的口数或修改时间不正确，未导入任何记录。');
        const record={count:v.count,finished:v.finished,updatedAt:v.updatedAt};
        if(v.elapsedMs!=null){
          if(!Number.isSafeInteger(v.elapsedMs)||v.elapsedMs<0||v.elapsedMs>31536000000)throw Error('备份中的计时无效。');
          record.elapsedMs=v.elapsedMs;
        }
        if(v.runningSince!=null&&v.count&&!v.finished){
          if(!Number.isSafeInteger(v.runningSince)||v.runningSince<0||v.runningSince>Date.now()+86400000)throw Error('备份中的开始时间无效。');
          record.runningSince=v.runningSince;
          if(importing||date!==dayKey())stop(record,date);
        }
        meals[m]=record;
      }
      if (Object.keys(meals).length) clean.days[date] = meals;
    }
    return clean;
  }
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) data = validate(JSON.parse(raw));
  } catch (_) { failedRead = true; readOnly = true; }

  function toast(message) {
    $('toast').textContent = message; $('toast').hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2400);
  }
  function persist() {
    if (readOnly) return false;
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
      $('save-warning').hidden = true;
      return true;
    } catch (_) {
      $('save-warning').textContent = '暂时无法保存记录，请先导出备份，勿关闭页面。';
      $('save-warning').hidden = false;
      return false;
    }
  }
  function current(m = meal, date = selectedDate) { return data.days[date]?.[m] || blankMeal(); }
  function total(date) { return MEALS.reduce((sum, m) => sum + current(m,date).count, 0); }
  function stamp() { return Math.max(Date.now(), current().updatedAt + 1); }
  const isLogged = record => record.count > 0 || record.finished;
  const hasDay = date => MEALS.some(m => isLogged(current(m,date)));
  const endOfDay = date => {
    const end = dateObject(date);
    end.setHours(24,0,0,0);
    return end.getTime();
  };
  function duration(record,date=selectedDate){
    const until = Math.min(Date.now(),endOfDay(date));
    return (record.elapsedMs||0)+(record.runningSince ? Math.max(0,until-record.runningSince) : 0);
  }
  function clock(ms){
    const seconds = Math.floor(ms/1000);
    const two = n => String(n).padStart(2,'0');
    return (seconds>=3600? Math.floor(seconds/3600)+':':'')+two(Math.floor(seconds/60)%60)+':'+two(seconds%60);
  }
  function stop(record,date){
    if(!record.runningSince)return;
    record.elapsedMs=duration(record,date);
    delete record.runningSince;
  }
  function pauseMeal(){
    const c=current();
    if(!c.runningSince||readOnly)return;
    stop(c,selectedDate);
    c.updatedAt=stamp();
    persist();
  }
  function updateMeal(count,finished=false,action='count'){
    if(readOnly){toast('原记录暂时无法读取，请先导出原始备份。');return false}
    if(!Number.isInteger(count)||count<0||count>9999)return false;
    const before=current();
    const entry={...before,count,finished,updatedAt:stamp()};
    const start=action==='resume'||(action==='count'&&!before.count&&count>0);
    if(!count){
      delete entry.elapsedMs;
      delete entry.runningSince;
    }else if(finished||action==='pause'||selectedDate!==dayKey()){
      stop(entry,selectedDate);
    }else if(start&&!entry.runningSince){
      entry.runningSince=Date.now();
    }
    if(!data.days[selectedDate])data.days[selectedDate]={};
    data.days[selectedDate][meal]=entry;
    const saved=persist();
    renderCounter();
    if(!saved)toast('已暂存本次记录，请尽快导出备份。');
    return saved;
  }
  function shortDate(date){
    const d=dateObject(date);
    return (date.slice(0,4)===dayKey().slice(0,4)?'':date.slice(0,4)+'/')+(d.getMonth()+1)+'月'+d.getDate()+'日';
  }
  function renderTime(){
    const c=current(),today=selectedDate===dayKey();
    const running=!!c.runningSince,timed=running||c.elapsedMs!=null;
    const action=running?'暂停':timed?'继续计时':'开始计时';
    $('timer').hidden=!timed&&(!c.count||c.finished||!today);
    $('timer').disabled=!today||c.finished||readOnly;
    $('timer').setAttribute('aria-label','用餐计时 '+($('timer').disabled?'已结束':action));
    $('elapsed').textContent=timed?clock(duration(c)):'';
    $('clock-action').textContent=$('timer').disabled?'用餐时长':action;
    $('counter-hint').textContent=c.finished?'已锁定，防止误点':!today?'补记 '+shortDate(selectedDate):!c.count?'第一口自动开始计时':running?'正在计时':timed?'计时已暂停':'已记录';
  }
  function renderCounter(){
    const today=dayKey(),past=selectedDate!==today;
    $('record-date').value=selectedDate;
    $('record-date').max=today;
    $('record-date').min='2000-01-01';
    $('date-label').textContent=shortDate(selectedDate)+(selectedDate.slice(0,4)===today.slice(0,4)?' 周'+'日一二三四五六'[dateObject(selectedDate).getDay()]:'');
    $('next-date').disabled=selectedDate>=today;
    $('prev-date').disabled=selectedDate<='2000-01-01';
    $('to-today').hidden=!past;
    $('total-label').textContent=past?'当日累计':'今日累计';
    for(const m of MEALS){
      const record=current(m);
      $('meal-'+m).setAttribute('aria-selected',String(m===meal));
      $('meal-'+m).setAttribute('aria-controls','page-counter');
      $('mini-'+m).replaceChildren(document.createTextNode(String(record.count)),Object.assign(document.createElement('span'),{textContent:'口'}));
      $('status-'+m).textContent=record.finished?'已记好 ✓':isLogged(record)?'记录中':'未记录';
    }
    const c=current();
    $('active-meal').textContent=NAMES[meal]+(c.finished?'已记好':past?'补记':'计数');
    $('count').textContent=c.count;
    $('count').className=c.count>=1000?'four':c.count>=100?'three':'';
    $('add-bite').classList.toggle('locked',c.finished);
    $('subtract-bite').disabled=c.count===0||c.finished||readOnly;
    $('add-bite').disabled=c.count>=9999||c.finished||readOnly;
    $('edit-count').disabled=readOnly;
    $('finish-meal').disabled=readOnly||!isLogged(c);
    $('finish-meal').textContent=c.finished?'继续记录': '这餐记好了 ✓';
    $('tap-label').textContent=c.finished?'✓ 已记好':c.count>=9999?'已达上限':'＋ 吃了一口';
    $('day-total').textContent=total(selectedDate);
    const done=MEALS.filter(m=>current(m).finished).length;
    $('meal-progress').textContent=done?'已记好 '+done+' 餐':'三餐与加餐';
    renderTime();
    syncWake();
  }
  function renderHistory(){
    const dates=Object.keys(data.days).filter(d=>d<=dayKey()&&hasDay(d)).sort().reverse();
    const filtered=dates.filter(d=>filter==='all'||isLogged(current(filter,d)));
    $('record-days').textContent=dates.length+' 天记录';
    $('week-chart').replaceChildren();
    const week=Array.from({length:7},(_,i)=>shiftDay(dayKey(),i-6));
    const values=week.map(d=>filter==='all'?(hasDay(d)?total(d):null):
      isLogged(current(filter,d))?current(filter,d).count:null);
    const logged=values.filter(v=>v!==null);
    const max=Math.max(1,...logged);
    const mean=logged.length?Number((logged.reduce((a,b)=>a+b,0)/logged.length).toFixed(1)):null;
    $('average').textContent=logged.length?logged.length+' 天有记录 · 平均 '+mean+' 口':'暂无记录';
    for(const [i,date] of week.entries()){
      const count=values[i];
      const col=document.createElement('button');
      col.className='chart-day'+(date===dayKey()?' today':'');
      const value=document.createElement('span');
      value.className='chart-value';value.textContent=count??'—';
      const bar=document.createElement('span');
      bar.className='bar';bar.style.height=Math.max(3,count/max*72)+'px';
      const label=document.createElement('small');
      label.textContent=date===dayKey()?'今天':(dateObject(date).getMonth()+1)+'/'+dateObject(date).getDate();
      col.setAttribute('aria-label',shortDate(date)+(count===null?'，未记录':'，'+count+'口'));
      col.append(value,bar,label);
      col.onclick=()=>openHistory(date);
      $('week-chart').append(col);
    }
    const size=4,pages=Math.max(1,Math.ceil(filtered.length/size));
    listIndex=Math.max(0,Math.min(listIndex,pages-1));
    $('pager').hidden=pages===1;
    $('position').textContent=(listIndex+1)+' / '+pages;
    $('newer').disabled=listIndex===0;
    $('older').disabled=listIndex===pages-1;
    $('history-list').replaceChildren();
    if(!filtered.length){
      const box=document.createElement('div');box.className='empty-state';
      box.textContent=filter==='all'?'记录第一口后，这里就能看到每天的变化。':'还没有'+NAMES[filter]+'记录。';
      $('history-list').append(box);
    }
    for(const date of filtered.slice(listIndex*size,(listIndex+1)*size)){
      const button=document.createElement('button');button.className='history-row';
      const left=document.createElement('span');
      const label=document.createElement('span');label.className='history-date';
      label.textContent=(date===dayKey()?'今天 · ':'')+shortDate(date);
      const sub=document.createElement('span');sub.className='history-meals';
      const item=current(filter,date);
      if(filter==='all'){
        sub.textContent=MEALS.map(m=>NAMES[m]+' '+(isLogged(current(m,date))?current(m,date).count:'—')).join('　');
      }else{
        sub.textContent=NAMES[filter]+' · '+(item.finished?'已记好':'记录中')+
          (item.runningSince||item.elapsedMs!=null?' · '+clock(duration(item,date)):'');
      }
      left.append(label,sub);
      const count=document.createElement('span');count.className='history-total';
      count.textContent=filter==='all'?total(date):item.count;
      const unit=document.createElement('small');unit.textContent='口 ›';count.append(unit);
      button.append(left,count);button.onclick=()=>openHistory(date);
      $('history-list').append(button);
    }
  }
  let wake=null,requesting=false;
  const wakeKey='koukouji.keepScreenOn';
  const supported=!!navigator.wakeLock?.request;
  $('lit').disabled=!supported;
  try{$('lit').checked=supported&&localStorage.getItem(wakeKey)==='yes'}catch{}
  if(!supported)$('lit-note').textContent='当前浏览器不支持保持亮屏，计数和计时仍可使用。';
  function wantWake(){
    return supported&&$('lit').checked&&page==='counter'&&!document.hidden&&!!current().runningSince;
  }
  async function syncWake(){
    if(!wantWake()){
      if(wake){const old=wake;wake=null;old.release().catch(()=>{})}
      return;
    }
    if(wake||requesting||wakeWarned)return;
    requesting=true;
    try{
      const lock=await navigator.wakeLock.request('screen');
      if(!wantWake()){await lock.release();return}
      wake=lock;
      lock.addEventListener('release',()=>{if(wake===lock)wake=null});
      $('lit-note').textContent='仅在计数页用餐计时运行时生效。';
    }catch{
      $('lit-note').textContent='系统暂未允许保持亮屏，可能受电量或浏览器限制。';
      if(wantWake()&&!wakeWarned){toast('系统暂未允许保持亮屏');wakeWarned=true}
    }finally{requesting=false}
  }
  let wakeWarned=false;
  $('lit').onchange=()=>{
    wakeWarned=false;
    try{localStorage.setItem(wakeKey,$('lit').checked?'yes':'no')}catch{toast('亮屏偏好仅本次有效')}
    syncWake();
  };
  function renderSettings(){
    $('backup-count').textContent=Object.keys(data.days).filter(hasDay).length+' 天';
  }
  function go(next){
    if(page!==next)$('toast').hidden=true;
    page=next;
    for(const p of ['counter','history','settings'])$('page-'+p).hidden=p!==next;
    for(const button of document.querySelectorAll('[data-page]')){
      if(button.dataset.page===next)button.setAttribute('aria-current','page');
      else button.removeAttribute('aria-current');
    }
    $('date-bar').hidden=page!=='counter';
    $('to-today').hidden=page!=='counter'||selectedDate===dayKey();
    if(page==='counter')renderCounter();
    else if(page==='history')renderHistory();
    else renderSettings();
    syncWake();
  }
  function select(date,key){
    if(date!==selectedDate||key!==meal)$('toast').hidden=true;
    if(!validDate(date)||date>dayKey())return;
    if(date!==selectedDate||key!==meal)pauseMeal();
    selectedDate=date;
    meal=key;
    go('counter');
  }
  function openHistory(date){
    select(date,filter==='all'?meal:filter);
  }
  function checkDay(){
    const now=dayKey();
    if(lastDay===now||$('edit-dialog').open)return;
    if(selectedDate===lastDay){
      pauseMeal();
      selectedDate=now;
      meal=suggestMeal();
    }
    lastDay=now;
    go(page);
  }
  for(const button of document.querySelectorAll('[data-page]'))button.onclick=()=>{
    checkDay();go(button.dataset.page);
  };
  for(const button of document.querySelectorAll('[data-meal]'))button.onclick=()=>{
    checkDay();select(selectedDate,button.dataset.meal);
  };
  for(const button of document.querySelectorAll('[data-filter]'))button.onclick=()=>{
    filter=button.dataset.filter;
    listIndex=0;
    for(const b of document.querySelectorAll('[data-filter]'))b.setAttribute('aria-pressed',String(b===button));
    renderHistory();
  };
  $('newer').onclick=()=>{listIndex--;renderHistory()};
  $('older').onclick=()=>{listIndex++;renderHistory()};
  $('add-bite').onclick=()=>{
    checkDay();
    const c=current();
    if(c.finished)return;
    updateMeal(c.count+1);
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
      $('count').animate?.([{transform:'scale(1.12)'},{transform:'scale(1)'}],{duration:155});
  };
  $('subtract-bite').onclick=()=>{
    const c=current();
    if(c.count&&!c.finished)updateMeal(c.count-1);
  };
  $('timer').onclick=()=>{
    const c=current();
    if(!c.count||c.finished||selectedDate!==dayKey())return;
    updateMeal(c.count,false,c.runningSince?'pause':'resume');
  };
  $('finish-meal').onclick=()=>{
    const c=current();
    $('toast').hidden=true;
    if(c.finished){
      updateMeal(c.count,false,'resume');
    }else if(c.count&&updateMeal(c.count,true)){
      toast(NAMES[meal]+'记好了，共 '+c.count+' 口');
    }
  };
  $('record-date').onchange=event=>{
    const date=event.target.value;
    if(!validDate(date)||date>dayKey()){renderCounter();return}
    select(date,meal);
  };
  $('prev-date').onclick=()=>select(shiftDay(selectedDate,-1),meal);
  $('next-date').onclick=()=>select(shiftDay(selectedDate,1),meal);
  $('to-today').onclick=()=>select(dayKey(),suggestMeal());
  $('edit-count').onclick=()=>{
    $('edit-title').textContent='修改'+NAMES[meal]+'口数';
    $('count-input').value=current().count;
    $('edit-error').textContent='';
    $('edit-dialog').showModal();
    $('count-input').focus();$('count-input').select();
  };
  $('edit-dialog').addEventListener('close',checkDay);
  $('cancel-edit').onclick=()=>$('edit-dialog').close();
  $('edit-form').onsubmit=event=>{
    event.preventDefault();
    const raw=$('count-input').value.trim(),count=Number(raw);
    if(!/^\d+$/.test(raw)||!Number.isInteger(count)||count<0||count>9999){
      $('edit-error').textContent='请填写 0 到 9999 之间的整数。';return;
    }
    const saved=updateMeal(count,count>0&&current().finished,'edit');
    $('edit-dialog').close();if(saved)toast('口数已修改');
  };
  function initialMeal(){
    const running=MEALS.find(m=>current(m,dayKey()).runningSince);
    if(running)return running;
    const last=MEALS.filter(m=>current(m).count&&!current(m).finished)
      .sort((a,b)=>current(b).updatedAt-current(a).updatedAt)[0];
    return last&&Date.now()-current(last).updatedAt<3600000?last:suggestMeal();
  }
  meal=initialMeal();
  setInterval(()=>{
    if(document.hidden)return;
    checkDay();
    if(page==='counter'&&current().runningSince)$('elapsed').textContent=clock(duration(current()));
  },1000);
  window.addEventListener('pageshow',()=>{checkDay();go(page)});
  $('export-data').addEventListener('click',() => {
    let payload;
    try { payload = failedRead ? localStorage.getItem(KEY) : JSON.stringify({...validate(data,true), app:'口口记',exportedAt:new Date().toISOString()},null,2); } catch (_) { toast('无法读取本机备份。'); return; }
    if (!payload) { toast('暂无可导出的记录。'); return; }
    const url = URL.createObjectURL(new Blob([payload],{type:'application/json'}));
    const link = document.createElement('a'); link.href=url; link.download=`口口记-${failedRead?'原始记录-':''}${dayKey()}.json`; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url),30000);
    $('backup-status').textContent='已发起备份下载，请确认文件已保存到“文件”App或下载文件夹。';
  });
  $('import-data').addEventListener('click',() => { if (readOnly) { toast('请先导出原始记录，保留原数据以便恢复。'); return; } $('import-file').click(); });
  $('import-file').addEventListener('change',async event => {
    const file = event.target.files[0]; event.target.value=''; if (!file) return;
    if (file.size > 10*1024*1024) { toast('备份文件太大，请选择10MB以内的文件。'); return; }
    try {
      pendingImport=validate(JSON.parse(await file.text()),true);
      const dates=Object.keys(pendingImport.days); const meals=dates.reduce((n,d)=>n+Object.keys(pendingImport.days[d]).length,0);
      if (!dates.length) throw new Error('备份中没有餐次记录。');
      $('import-preview').textContent=`检测到 ${dates.length} 天、${meals} 餐记录。确认导入到这台设备吗？`;
      $('import-dialog').showModal();
    } catch (error) { pendingImport=null; toast(error.message.startsWith('备份')?error.message:'文件无法读取，请选择口口记导出的备份。'); }
  });
  $('cancel-import').addEventListener('click',() => { pendingImport=null; $('import-dialog').close(); });
  $('confirm-import').addEventListener('click',() => {
    if (!pendingImport) return;
    for (const [date,row] of Object.entries(pendingImport.days)) {
      if (!data.days[date]) data.days[date]={};
      for (const m of MEALS) if (row[m] && (!data.days[date][m] || row[m].updatedAt>data.days[date][m].updatedAt)) data.days[date][m]=row[m];
    }
    const saved=persist(); pendingImport=null; $('import-dialog').close(); renderSettings();
    toast(saved?'备份已合并导入':'已合并，请立即导出备份保存');
  });
  $('import-dialog').addEventListener('cancel',() => { pendingImport=null; });
  window.addEventListener('storage',event => {
    if (event.key!==KEY) return;
    try { data=event.newValue?validate(JSON.parse(event.newValue)):{version:1,days:{}}; readOnly=false; failedRead=false; $('save-warning').hidden=true; go(page); }
    catch (_) { readOnly=true; failedRead=true; $('save-warning').textContent='记录无法读取，已停止写入。请先到设置导出原始备份。'; $('save-warning').hidden=false; go(page); }
  });
  document.addEventListener('visibilitychange',() => { if(!document.hidden){wakeWarned=false;checkDay();go(page)}else syncWake(); });
  document.addEventListener('gesturestart',event => event.preventDefault(),{passive:false});
  if (failedRead) { $('save-warning').textContent='记录无法读取，已停止写入。请先到设置导出原始备份。'; $('save-warning').hidden=false; }
  go('counter');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => { $('save-note').textContent='当前无法启用离线缓存，联网时仍可记录。'; });
})();
