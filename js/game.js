/* Game state, screens, wardrobe, word list editor and the game flow (levels, words, finishers, report, chest).
   (plain script: shares the global scope with the other files in js/, load order matters - see index.html) */
'use strict';

/* =====================================================================
   GAME STATE
   ===================================================================== */
const G={state:'title',heroIdx:save.hero||0,rigs:[],rig:null,x0:0,level:1,pool:[],cur:null,idx:0,wordMistakes:0,wrongRow:0,
         combo:0,bossHP:5,boss:null,dummies:[],lock:true,chest:null,prevState:'play',camX:0,shake:0,t:0,
         results:[],rec:null,hover:-1,sumDone:null,wordDone:false,again:{},
         lives:LIVES_PER_BOSS,blanks:[],timeLeft:null,     // blanks: the letter positions to spell in this word; timeLeft: seconds left for this letter (null = not running)
         practice:false,practiceList:[],power:0,items:[],shield:false,mission:null,lastMission:null,think:0,livesLost:0,
         wmode:null,peek:false};   // practice: a run of only the tricky words; power/items: power meter and power-ups held; think: seconds spent on this letter; wmode: the twist of this word (gold / flash / mystery)
let timerOn=true; try{ timerOn=localStorage.getItem('sh_timer')!=='off'; }catch(e){}
window.__game=G;
const camT=V3(0,1.8,0);
const run=fn=>fn().catch(recover);     // every game-flow chain goes through here, so any error ends up in recover() instead of freezing the game
const show=(id,on)=>$(id).classList.toggle('show',on);
const setScreens=name=>{ ['title','select','venue','shop','locker','pause','reveal','words','summary'].forEach(s=>show(s,s===name)); };

function refreshStats(){ $('coins').textContent=save.coins; $('stars').textContent=save.stars; $('lvl').textContent=G.level; }
function addCoins(n){ save.coins+=n; refreshStats(); persist(); }
function banner(small,big,ms=1900){ const b=$('banner'); b.querySelector('small').textContent=small; b.querySelector('b').textContent=big; b.classList.add('show'); return wait(ms).then(()=>b.classList.remove('show')); }
function toScreen(v){
  const w=engine.getRenderWidth(), h=engine.getRenderHeight();
  const p=BABYLON.Vector3.Project(v,BABYLON.Matrix.IdentityReadOnly,scene.getTransformMatrix(),camera.viewport.toGlobal(w,h));
  return {x:p.x/w*canvas.clientWidth,y:p.y/h*canvas.clientHeight};       // in the game frame (the canvas fills it; see ROT in engine.js)
}
function popText(txt,world,color){ const p=toScreen(world), e=document.createElement('div'); e.className='popt'; e.textContent=txt; e.style.left=p.x+'px'; e.style.top=p.y+'px';
  if(color) e.style.color=color; document.body.appendChild(e); setTimeout(()=>e.remove(),1050); }
function flyEl(html,from,toEl,ms=700){
  return new Promise(res=>{ const e=document.createElement('div'); e.className='fly'; e.textContent=html; e.style.left=from.x+'px'; e.style.top=from.y+'px'; document.body.appendChild(e);
    const c=rectCenter(toEl);
    requestAnimationFrame(()=>requestAnimationFrame(()=>{ const tr=`${ms}ms cubic-bezier(.3,.7,.4,1)`;
      e.style.transition=`left ${tr},top ${tr},transform ${ms}ms,opacity ${ms}ms`; e.style.left=c.x+'px'; e.style.top=c.y+'px'; e.style.transform='translate(-50%,-50%) scale(.7)'; }));
    setTimeout(()=>e.remove(),ms+30);
    wait(ms+30).then(res); });      // on the tween clock (not setTimeout), so resetting the game also stops whatever is waiting for this
}
/* slots: given (already filled in, grey) · filled (spelled, green) · cur (the one to spell now) · todo (still to come, faded) */
function renderWord(){
  const w=G.cur.w; $('emoji').textContent=G.wmode==='mystery'&&!G.wordDone?'❓':G.cur.e;
  $('blanks').style.setProperty('--n',w.length);                // long words get narrower slots (style.css)
  $('wordbox').classList.toggle('gold',G.wmode==='gold');
  $('blanks').innerHTML=[...w].map((ch,i)=>{
    if(G.peek) return `<div class="slot peek" id="slot${i}">${ch}</div>`;          // "look": the whole word is shown for a moment
    const given=!G.blanks.includes(i), cls=given?'given':i<G.idx?'filled':i===G.idx?'cur':'todo';
    return `<div class="slot ${cls}${i===G.justFilled?' just':''}" id="slot${i}">${given||i<G.idx?ch:''}</div>`; }).join('');
  G.justFilled=-1;
}
function setTag(txt,cls){ const t=$('wtag'); t.textContent=txt||''; t.className=txt?'show '+(cls||''):''; }
/* which letters of a word the child has to spell on this level (see BLANK_SHARE in settings.js); vowels are blanked first */
function pickBlanks(w){
  const all=[...w].map((_,i)=>i), share=BLANK_SHARE[G.level-1];
  if(!share) return all;
  const h=save.hist[w], missed=h&&h.pos?Object.keys(h.pos).map(Number).filter(i=>i<w.length&&h.pos[i]>0).sort((a,b)=>h.pos[b]-h.pos[a]):[];
  const n=Math.max(1,Math.min(all.length,Math.max(Math.round(all.length*share),missed.length)));
  const vow=shuffle(all.filter(i=>VOWELS.includes(w[i]))), con=shuffle(all.filter(i=>!VOWELS.includes(w[i])));
  return [...new Set(missed.concat(vow,con))].slice(0,n).sort((a,b)=>a-b);      // the letters you slipped on before come first, then vowels
}
function renderHearts(hit){
  $('hearts').innerHTML='❤️'.repeat(Math.max(0,G.bossHP))+(hit&&G.bossHP<WORDS_PER_LEVEL?'<i class="lost">💔</i>'+'🖤'.repeat(Math.max(0,WORDS_PER_LEVEL-G.bossHP-1)):'🖤'.repeat(Math.max(0,WORDS_PER_LEVEL-G.bossHP)));
  if(hit){ const b=$('bossbox'); b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); }
}
function renderLives(){ $('livesbox').textContent=(G.shield?'🛡️':'')+'💚'.repeat(Math.max(0,G.lives))+'🖤'.repeat(Math.max(0,LIVES_PER_BOSS-G.lives)); $('livesbox').classList.toggle('shielded',G.shield); }
function loseLife(){
  const b=$('livesbox'); b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake');
  if(G.shield){ G.shield=false; renderLives(); SFX.shield(); if(G.rig) popText('🛡️ Blocked!',G.rig.root.position.add(V3(0,3.4,0)),'#6ba3ff'); return; }   // the shield takes the hit
  G.lives=Math.max(0,G.lives-1); G.livesLost++; renderLives();
  if(G.mission&&G.mission.id==='nolife'&&!G.mission.done){ G.mission.failed=true; renderMission(); }
}

/* ---------------- power meter + power-ups ---------------- */
function renderPower(){
  $('pmeter').innerHTML=Array.from({length:POWER_FILL},(_,i)=>`<i class="${i<G.power?'on':''}"></i>`).join('')+'<b>⚡</b>';
  $('pitems').innerHTML=G.items.map((k,i)=>`<button class="pw" data-act="P${i+1}" title="${esc(POWERUPS[k].name)}: ${esc(POWERUPS[k].desc)} (key ${i+5})">${POWERUPS[k].icon}<small>${i+5}</small></button>`).join('')
    ||'<span class="pw-none">power-ups</span>';
}
function chargePower(){
  if(++G.power<POWER_FILL){ renderPower(); return; }
  G.power=0;
  if(G.items.length>=2){ addCoins(5); popText('⚡ +5 🪙',G.rig.root.position.add(V3(0,3.8,0)),'#ffe066'); renderPower(); return; }   // hands full: coins instead
  const pool=['lens','lens','shield','shield'].concat(G.lives<LIVES_PER_BOSS?['heart','heart','heart']:['heart']), k=rnd(pool), P=POWERUPS[k];
  G.items.push(k); renderPower(); SFX.powerup();
  const b=$('powerbox'); b.classList.remove('gain'); void b.offsetWidth; b.classList.add('gain');
  toast(`${P.icon} You won a ${P.name}! Click it (or press ${G.items.length+4}) - ${P.desc}`);
}
function usePower(slot){
  if(G.state!=='play'||G.lock) return; const k=G.items[slot]; if(!k) return;
  if(k==='heart'&&G.lives>=LIVES_PER_BOSS){ toast('Your lives are full - keep it for later 💚'); return; }
  if(k==='shield'&&G.shield){ toast('Your shield is already on 🛡️'); return; }
  const wrongs=G.dummies.filter(d=>d.alive&&d.letter!==G.cur.w[G.idx]);
  if(k==='lens'&&wrongs.length<2){ toast('Only one wrong sign left - you can do it! 🔍'); return; }
  G.items.splice(slot,1); renderPower(); SFX.powerup(true);
  if(k==='lens'){
    callout('🔍 MAGNIFIER!','#9fe8ff');
    shuffle(wrongs).slice(0,2).forEach(d=>{ d.alive=false; const p=d.root.position.add(V3(0,2.4,0));
      burst(p,{tex:'dot',count:16,power:4,size:.6,c1:[.7,.9,1],c2:[1,1,1],life:.7,grav:-.5}); SFX.pop();
      tween(320,k=>d.root.scaling.setAll(Math.max(.001,1-k)),E.in).then(()=>disposeDummy(d)); });
  } else if(k==='shield'){ G.shield=true; renderLives(); callout('🛡️ SHIELD ON!','#6ba3ff'); ringFx(G.rig.root.position.clone(),'#6ba3ff'); }
  else { G.lives++; renderLives(); callout('💚 EXTRA LIFE!','#2fbf80'); popText('+1 💚',G.rig.root.position.add(V3(0,3.4,0)),'#2fbf80'); }
}

/* ---------------- missions: one small goal per level, for a bonus ---------------- */
const MISSIONS=[
  {id:'perfect', goal:()=>Math.min(3,WORDS_PER_LEVEL), text:n=>`Spell ${n} words with no slips`},
  {id:'combo',   goal:()=>5,                            text:()=>'Reach a 🔥 x5 combo'},
  {id:'quick',   goal:()=>6,                            text:n=>`Pick ${n} letters fast ⚡`},
  {id:'nolife',  goal:()=>1,                            text:()=>'Beat the boss without losing a 💚'},
  {id:'tricky',  goal:()=>Math.min(2,playList().filter(o=>weakOf(o.w)>=1).length), text:n=>`Spell ${n} 🎯 tricky word${n>1?'s':''} perfectly`},
];
function pickMission(){
  const ok=MISSIONS.filter(m=>m.id!==G.lastMission&&m.goal()>0&&(m.id!=='combo'||WORDS_PER_LEVEL>=2));
  const m=rnd(ok); G.lastMission=m.id; G.mission={id:m.id,goal:m.goal(),prog:0,done:false,failed:false,text:m.text(m.goal())}; renderMission();
}
function renderMission(){
  const m=G.mission, el=$('mission'); if(!m){ el.style.display='none'; return; } el.style.display='';
  el.className='chip'+(m.done?' done':m.failed?' failed':'');
  el.innerHTML=`🎯 ${esc(m.text)} <b>${m.done?'✅':m.failed?'❌':m.id==='nolife'?'':`${Math.min(m.prog,m.goal)}/${m.goal}`}</b>`;
}
function missionEvent(kind,val){
  const m=G.mission; if(!m||m.done||m.failed) return;
  if(kind==='perfect'&&m.id==='perfect') m.prog++;
  else if(kind==='combo'&&m.id==='combo') m.prog=Math.max(m.prog,val);
  else if(kind==='quick'&&m.id==='quick') m.prog++;
  else if(kind==='tricky'&&m.id==='tricky') m.prog++;
  else if(kind==='boss'&&m.id==='nolife') m.prog=1;
  else return;
  if(m.prog>=m.goal){ m.done=true; addCoins(25); save.stars++; persist(); refreshStats(); SFX.mission(); callout('🎯 MISSION COMPLETE! +25 🪙','#ffe066');
    const el=$('mission'); el.classList.remove('gain'); void el.offsetWidth; el.classList.add('gain'); }
  renderMission();
}
/* ---- letter timer ---- */
function updateTimerBar(){
  const t=$('timer'), on=timerOn&&G.timeLeft!=null; t.classList.toggle('on',on); if(!on) return;
  const f=Math.max(0,G.timeLeft/LETTER_TIME); t.firstElementChild.style.transform=`scaleX(${f.toFixed(4)})`;   // (a transform, not a width: no page layout every frame)
  t.classList.toggle('warn',G.timeLeft<=10&&G.timeLeft>5); t.classList.toggle('low',G.timeLeft<=5);
}
function startTimer(){ G.timeLeft=LETTER_TIME; G.think=0; updateTimerBar(); }
function stopTimer(){ G.timeLeft=null; updateTimerBar(); }
function tickLetterTimer(dt){          // called from the main loop (it does not run while paused)
  if(G.state!=='play'||G.lock) return;
  G.think+=dt/1000;                    // how long this letter is taking (counts with the timer switched off too)
  if(!timerOn||G.timeLeft==null) return;
  const before=Math.ceil(G.timeLeft); G.timeLeft-=dt/1000; updateTimerBar();
  if(G.timeLeft<=5&&Math.ceil(G.timeLeft)<before&&G.timeLeft>0) SFX.tick();       // a tick every second in the last 5 seconds
  if(G.timeLeft<=0){ G.lock=true; G.timeLeft=null; updateTimerBar(); run(timeUp); }
}
/* say the word again (once) as a reminder */
const remindWord=()=>{ if(G.cur) say(G.cur.w,.72); };
function setCombo(){ const c=$('combo'); if(G.combo>=2){ c.textContent=`🔥 x${Math.min(G.combo,5)} combo!`; c.style.opacity=1; c.classList.toggle('hot',G.combo>=3); } else c.style.opacity=0; }

/* ---------------- menu bar helpers ---------------- */
function updateMenuLabels(){
  $('mbMusic').textContent=musicOn?'🎵 Music: On':'🔇 Music: Off';
  $('mbGfx').textContent='✨ Graphics: '+QNAME[QUAL];
  document.querySelectorAll('[data-act="music"]').forEach(b=>{ if(b.id!=='mbMusic') b.textContent=musicOn?'🎵 Music: On':'🔇 Music: Off'; });
  document.querySelectorAll('[data-act="timer"]').forEach(b=>{ b.textContent=timerOn?'⏱️ Timer: On':'⏱️ Timer: Off'; });
}
/* calm mode: no countdown (lives are still lost on wrong letters) */
function toggleTimer(){ timerOn=!timerOn; try{ localStorage.setItem('sh_timer',timerOn?'on':'off'); }catch(e){} toast(timerOn?'Timer on ⏱️':'Timer off - take your time 😌'); updateMenuLabels(); updateTimerBar(); }
function toggleMusic(){ musicOn=!musicOn; try{ localStorage.setItem('sh_music',musicOn?'on':'off'); }catch(e){} toast(musicOn?'Music on 🎵':'Music off'); try{ Music.update(); }catch(err){} updateMenuLabels(); }
function cycleGfx(){ setQuality(QUAL==='balanced'?'high':QUAL==='high'?'low':'balanced',true); updateMenuLabels(); }

/* ---------------- select screen ---------------- */
function layoutSelect(){
  G.rigs.forEach((r,i)=>{ r.root.setEnabled(true); r.pod.setEnabled(true); r.cheer=(i===G.heroIdx); r.moving=false; r.busy=false; r.root.position.set((i-1)*4.6,0,0); });
  const h=HEROES[G.heroIdx]; $('heroName').textContent=h.name; $('heroDesc').textContent=h.desc;
}
function enterSelect(){
  const home=placeForLevel(1); if(home&&PLACE.id!==home.id) setPlace(home.id);        // coming back from a run of other places: show the start place again
  G.state='select'; document.body.classList.remove('playing'); setScreens('select'); layoutSelect(); G.camTarget=0; refreshStats(); updateMenuLabels(); updateWordsCard();
}

/* ---------------- places (see places.js): chosen on the select screen, or a different one on every level ---------------- */
/* ---------------- step 2 after PLAY: where and how (the "venue" screen) ----------------
   Picture cards for the places (images/places/, captured from the game), the tour and "Surprise me"; below them how to play:
   all ticked words or only the tricky ones, and the timer. Keys / pad: ◀ ▶ choose, ▲ ▼ switch between the two rows. */
const PLACE_PIC=id=>`images/places/${id}.jpg`;
let vRow=0, playMode='all', vKeys=false;            // vRow: 0 = places, 1 = how to play; vKeys: show the keyboard / pad focus (only after arrow keys were used)
const VMODES=()=>{ const trl=trickyWords(), tr=trl.length, off=trl.filter(o=>!WORDS.some(x=>x.w===o.w)).length; return [
  {id:'all',   icon:'⚔️', name:'All my words', sub:`${WORDS.length} word${WORDS.length===1?'':'s'} that you ticked`, off:!WORDS.length},
  {id:'tricky',icon:'🎯', name:'Tricky words', sub:tr?`only the ${tr} word${tr===1?' that was':'s that were'} hard`+(off?` (${off} not ticked)`:''):'none yet - well done!', off:!tr},
  {id:'timer', icon:timerOn?'⏱️':'😌', name:timerOn?'Timer on':'No timer', sub:timerOn?'20 seconds for each letter':'take your time', toggle:true},
]; };
function openVenue(){
  if(!WORDS.length&&!trickyWords().length){ toast('Tick some words first! 📝'); openWords(); return; }
  save.hero=G.heroIdx; persist();
  if(playMode==='tricky'&&!trickyWords().length) playMode='all';
  if(playMode==='all'&&!WORDS.length) playMode='tricky';
  vRow=0; vKeys=false; G.state='venue'; setScreens('venue'); $('vHero').textContent=HEROES[G.heroIdx].name.split(' ')[0]; renderVenue(); SFX.swap();
}
function renderVenue(){
  $('vPlaces').innerHTML=PLACE_CHOICES.map(c=>`<button class="vcard${c.id===save.place?' sel':''}${vKeys&&vRow===0&&c.id===save.place?' focus':''}" data-vplace="${esc(c.id)}" title="${esc(c.desc)}">`+
    `<span class="vpic" style="background-image:url('${PLACE_PIC(c.id)}')"></span><b>${esc(c.icon)} ${esc(c.name)}</b></button>`).join('');
  const ch=PLACE_CHOICES.find(c=>c.id===save.place)||PLACE_CHOICES[0];
  $('vPlaces').insertAdjacentHTML('beforeend',`<div class="vdesc">${esc(ch.icon)} <b>${esc(ch.name)}</b> - ${esc(ch.desc)}</div>`);
  $('vModes').innerHTML=VMODES().map((m,i)=>`<button class="vmode${m.toggle?' tog':''}${!m.toggle&&m.id===playMode?' sel':''}${m.off?' off':''}${vKeys&&vRow===1&&i===vModeIdx()?' focus':''}" data-vmode="${m.id}">`+
    `<span class="ic">${m.icon}</span><span><b>${esc(m.name)}</b><small>${esc(m.sub)}</small></span></button>`).join('');
}
let vFocusMode=0; const vModeIdx=()=>vFocusMode;
function choosePlace(id){
  if(!PLACE_CHOICES.some(c=>c.id===id)) return;
  save.place=id; persist(); SFX.swap();
  const to=placeForLevel(1);
  if(to&&to.id!==PLACE.id){ setPlace(to.id); flash('#ffffff',.3); }        // the scene behind the menu changes right away
  renderVenue();
}
function chooseMode(id){
  const m=VMODES().find(x=>x.id===id); if(!m) return;
  if(m.toggle){ toggleTimer(); renderVenue(); return; }
  if(m.off){ SFX.wrong(); toast(id==='tricky'?'No tricky words yet - well done! 🌟':'Tick some words first! 📝'); return; }
  playMode=id; SFX.swap(); renderVenue();
}
function venueInput(a){
  if(a==='B'){ enterSelect(); SFX.swap(); return; }
  if(a==='A'){ if(playMode==='tricky'&&!trickyWords().length) playMode='all';
    if(playMode==='all'&&!WORDS.length){ toast('Tick some words first! 📝'); openWords('venue'); return; }
    run(()=>startRun(playMode==='tricky')); return; }
  if(a==='up'||a==='down'||a==='left'||a==='right') vKeys=true;
  if(a==='up'||a==='down'){ vRow=a==='down'?1:0; SFX.tick(); renderVenue(); return; }
  if(a==='left'||a==='right'){ const d=a==='right'?1:-1;
    if(vRow===0){ const i=Math.max(0,PLACE_CHOICES.findIndex(c=>c.id===save.place)); choosePlace(PLACE_CHOICES[(i+d+PLACE_CHOICES.length)%PLACE_CHOICES.length].id); }
    else { const n=VMODES().length; vFocusMode=(vFocusMode+d+n)%n; const m=VMODES()[vFocusMode]; if(!m.toggle&&!m.off) playMode=m.id; SFX.tick(); renderVenue(); } return; }
  if(a==='X'&&vRow===1){ const m=VMODES()[vFocusMode]; chooseMode(m.id); }      // □ on the "how" row: toggle the timer card
}
$('venue').addEventListener('click',e=>{
  const t=e.target.closest('[data-vplace],[data-vmode]'); if(!t) return; vKeys=false;
  if(t.dataset.vplace!==undefined){ vRow=0; choosePlace(t.dataset.vplace); }
  else { vRow=1; vFocusMode=VMODES().findIndex(m=>m.id===t.dataset.vmode); chooseMode(t.dataset.vmode); }
  t.blur();
});
/* at the start of every level: a fixed place stays; the tour moves to the next place; "Surprise me" to a random other one (the flash hides the swap) */
function pickLevelPlace(){
  const next=placeForLevel(G.level)||rnd(PLACES.filter(p=>p.id!==PLACE.id));
  if(next.id!==PLACE.id){ setPlace(next.id); flash('#ffffff',.7); }
  prepNextPlace(G.level);
}

/* ---------------- wardrobe ---------------- */
let shopIdx=0;
const SHOP_COLS=6;
function shopIcon(it){ return it.color&&!it.kind?`<span class="sw" style="background:${it.color}"></span>`:it.icon; }
function renderShop(){
  $('shopCoins').textContent=save.coins;
  $('shopGrid').innerHTML=SHOP.map((it,i)=>{
    const owned=save.owned[it.id], eq=save.equip[it.slot]===it.id, cant=!owned&&save.coins<it.price;
    return `<div class="item ${i===shopIdx?'sel':''} ${eq?'eq':''} ${owned?'':'lock'} ${cant?'poor':''}" data-i="${i}"><div class="slotTag">${SLOT_NAME[it.slot]}</div><div class="ic">${shopIcon(it)}</div>${esc(it.name)}<br>${eq?'✅ wearing':owned?'owned':'🪙 '+it.price}</div>`; }).join('');
  const it=SHOP[shopIdx], owned=save.owned[it.id], eq=save.equip[it.slot]===it.id;
  $('shopInfo').innerHTML=`<b>${esc(it.name)}</b>${it.desc?' - '+esc(it.desc):''} &nbsp; ${owned?(eq?'(✕ / click to take it off)':'(✕ / click to wear it)'):`costs 🪙 ${it.price}${save.coins<it.price?` - you need ${it.price-save.coins} more!`:''}`}`;
  $('shopAct').textContent=owned?(eq?'Take off':'Wear it!'):`Buy 🪙 ${it.price}`;
  const sel=$('shopGrid').children[shopIdx]; if(sel) sel.scrollIntoView({block:'nearest'});
}
/* wear (or take off) a wardrobe item on every hero */
function equipItem(it,on){ save.equip[it.slot]=on?it.id:(save.equip[it.slot]===it.id?null:save.equip[it.slot]); persist(); G.rigs.forEach(applyCosmetics); setAuraColor(); }
async function shopAct(){
  const it=SHOP[shopIdx];
  if(!save.owned[it.id]){
    if(save.coins<it.price){ SFX.wrong(); $('shopCoins').parentElement.classList.remove('shake'); void $('shopCoins').offsetWidth; $('shopCoins').parentElement.classList.add('shake'); return; }
    save.coins-=it.price; save.owned[it.id]=true; persist(); SFX.buy(); confettiDom(); refreshStats(); renderShop();
    // something new: ask, the same way as for a treasure prize
    const wear=await askReveal({title:'🛍️ It is yours!',item:it,sub:SLOT_NAME[it.slot]});
    if(wear) equipItem(it,true);
    G.state='shop'; setScreens('shop'); renderShop(); return;
  }
  equipItem(it,save.equip[it.slot]!==it.id); SFX.swap(); renderShop(); refreshStats();
}
/* the wardrobe can be opened from the hero screen or, during a game, from the pause menu / the 👗 button (the game stays paused) */
let shopFrom='select';
function openShop(from){ shopFrom=from; G.state='shop'; shopIdx=0; setScreens('shop'); renderShop(); SFX.swap(); }
function closeShop(){ if(shopFrom==='pause'){ G.state='pause'; setScreens('pause'); updateMenuLabels(); SFX.swap(); } else enterSelect(); }
/* the one "you got something" window (treasure prize or a purchase). With an item: "Wear it!" (✕) or "Later" (○).
   Resolves true = wear it (or "continue" when there is nothing to wear). */
function askReveal({title,item,icon,name,sub}){
  return new Promise(res=>{
    $('revTitle').textContent=title;
    $('revIcon').innerHTML=item?shopIcon(item):esc(icon||'🎁'); $('revName').textContent=item?item.name:(name||'');
    const worn=item&&save.equip[item.slot]&&save.equip[item.slot]!==item.id?SHOP.find(s=>s.id===save.equip[item.slot]):null;
    $('revSub').textContent=item?(sub?sub+' - ':'')+(worn?`Wear it instead of the ${worn.name}?`:'Do you want to wear it now?'):(sub||'');
    $('revBtns').innerHTML=item?`<button class="btn lg go" data-act="A">✅ Wear it!</button><button class="btn" data-act="B">🎒 Later</button>`
                                :`<button class="btn lg go" data-act="A">Continue ▶</button>`;
    G.revealPrev=G.state; G.state='reveal'; G.revealRes=v=>{ G.revealRes=null; res(item?v:true); }; setScreens('reveal');
    setTimeout(()=>say(item?item.name+'! Do you want to wear it?':(name||''),.85),300);
  });
}
function confettiDom(){ const c=rectCenter($('shopAct')), r={left:c.x,top:c.y-20,width:0}; for(let i=0;i<14;i++){ const e=document.createElement('div'); e.className='cdot';
  e.textContent=rnd(['🎉','✨','⭐','💖','🪙']); e.style.left=(r.left+r.width/2)+'px'; e.style.top=r.top+'px';
  e.style.setProperty('--dx',(Math.random()*300-150)+'px'); e.style.setProperty('--dy',(-80-Math.random()*200)+'px'); document.body.appendChild(e); setTimeout(()=>e.remove(),1100); } }
function renderLocker(){
  const seen=new Set(), list=[]; WORDS.concat(save.list.filter(o=>save.stickers[o.w])).forEach(o=>{ if(!seen.has(o.w)){ seen.add(o.w); list.push(o); } });   // the words you play now, then any other word you have a sticker for
  const got=list.filter(w=>save.stickers[w.w]).length; $('lockerCount').textContent=`(${got}/${list.length})`;
  $('lockerGrid').innerHTML=list.map(w=>{ const s=save.stickers[w.w];
    return s?`<div class="item"><div class="ic">${esc(w.e)}</div>${esc(w.w)}<br>${'⭐'.repeat(s)}${'☆'.repeat(3-s)}</div>`:`<div class="item lock"><div class="ic">❓</div>???<br>☆☆☆</div>`; }).join('');
}

/* ---------------- word list editor (menu bar -> 📝 Words) ---------------- */
/* "More..." picture picker: a category grid that fills the picture box (Auto clears it again) */
let pkCat=0;
function renderPicker(){
  const cur=$('eIn').value.trim();
  $('pkTabs').innerHTML=EMOJI_CATS.map((c,i)=>`<button class="pk-tab${i===pkCat?' on':''}" data-cat="${i}">${c.icon} ${esc(c.name)}</button>`).join('');
  $('pkGrid').innerHTML=EMOJI_CATS[pkCat].list.map(e=>`<button class="pk-e${e===cur?' sel':''}" data-emo="${esc(e)}">${e}</button>`).join('');
}
function togglePicker(open){
  const p=$('picker'), show=open===undefined?!p.classList.contains('show'):open;
  p.classList.toggle('show',show); if(show) renderPicker();
}
/* the word list: every word has a ✅ box (save.list = [{w,e,on,from}]); only the ticked words are played (WORDS, see settings.js).
   The list is shown in sections - "My words" (typed in) and one per ready-made pack that was added - which can be folded. */
function saveWords(){
  save.perLevel=WORDS_PER_LEVEL; rebuildWords();
  Object.keys(save.weak).forEach(k=>{ if(!inList(k)) delete save.weak[k]; });     // forget practice scores of words that are not in the list any more
  Object.keys(save.hist).forEach(k=>{ if(!inList(k)) delete save.hist[k]; });
  persist(); G.pool=[]; updateWordsCard();
}
/* the card next to PLAY on the hero screen: what will be played */
function updateWordsCard(){
  const c=$('wordsCard'); if(!c) return; const k=WORDS.length;
  c.classList.toggle('empty',!k);
  $('wcPics').textContent=k?WORDS.slice(0,6).map(o=>o.e).join(' ')+(k>6?' …':''):'👆';
  $('wcN').textContent=k?`${k} word${k===1?'':'s'} ready`:'Choose your words!';
}
/* every tricky word (practice score 1+) in the list, trickiest first */
const trickyWords=()=>save.list.filter(o=>weakOf(o.w)>=1).map(o=>({w:o.w,e:o.e})).sort((a,b)=>weakOf(b.w)-weakOf(a.w));
const SEC_MINE='mine';
const packById=id=>WORD_PACKS.find(p=>p.id===id);
/* the sections of the list: [{id,icon,name,items:[{o,i}]}] ("My words" first, always there; then the packs, only if they have words in the list) */
function wordSections(){
  const map={}; save.list.forEach((o,i)=>{ const id=packById(o.from)?o.from:SEC_MINE; (map[id]=map[id]||[]).push({o,i}); });
  const out=[{id:SEC_MINE,icon:'✏️',name:'My words',items:map[SEC_MINE]||[]}];
  WORD_PACKS.forEach(p=>{ if(map[p.id]) out.push({id:p.id,icon:p.icon,name:p.name,items:map[p.id]}); });
  return out;
}
let wFilter='all', openSec=new Set(), wordsFrom='select';
const FILTERS=[['all','All'],['on','Playing'],['off','Not playing'],['tricky','🎯 Tricky']];
const wMatch=o=>wFilter==='all'||(wFilter==='on'&&o.on)||(wFilter==='off'&&!o.on)||(wFilter==='tricky'&&weakOf(o.w)>=1);
/* from: where the screen was opened ('select' = hero screen, 'venue' = the Where to? step): Done goes back there */
function openWords(from){
  wordsFrom=from==='venue'?'venue':'select'; wFilter='all';
  openSec=new Set(wordSections().filter(s=>s.items.some(x=>x.o.on)).map(s=>s.id));          // sections with ticked words start open, the others folded
  G.state='words'; setScreens('words'); renderWords(); togglePicker(false); togglePacks(false); SFX.swap();
}
function closeWords(){ if(wordsFrom==='venue'&&(WORDS.length||trickyWords().length)) openVenue(); else enterSelect(); }
function renderWords(){
  const n=save.list.length, k=WORDS.length;
  $('playing').innerHTML=!n?'<i>The list is empty - type some words above, or add a ready-made pack</i>'
    :k?`▶ Playing <b>${k}</b> of <b>${n}</b> word${n===1?'':'s'} <span class="pics">${esc(WORDS.slice(0,10).map(o=>o.e).join(' '))}${k>10?' …':''}</span>`
      :'<i>No words ticked yet - tick ✅ the words you want to play</i>';
  const cnt={all:n,on:k,off:n-k,tricky:save.list.filter(o=>weakOf(o.w)>=1).length};
  $('wFilter').innerHTML=FILTERS.map(([id,l])=>`<button class="fchip${wFilter===id?' on':''}" data-filter="${id}">${l} <small>${cnt[id]}</small></button>`).join('');
  const secs=wordSections().map(s=>{
    const tot=s.items.length, on=s.items.filter(x=>x.o.on).length, vis=s.items.filter(x=>wMatch(x.o));
    if(wFilter!=='all'&&!vis.length) return '';                                      // a filter hides sections without a match
    if(!tot&&s.id!==SEC_MINE) return '';
    const open=wFilter!=='all'||openSec.has(s.id);
    const state=!tot?'':on===tot?'✅':on?'➖':'⬜';
    const head=`<div class="whead">`+(tot?`<button class="stick" data-secall="${esc(s.id)}" title="${on===tot?'leave all of these out':'play all of these'}">${state}</button>`:'<span class="stick"></span>')+
      `<button class="sname" data-sectog="${esc(s.id)}" title="${open?'fold':'show the words'}"><span class="car">${open?'▾':'▸'}</span> ${esc(s.icon)} ${esc(s.name)} <small>${on}/${tot}</small>`+
      (!open&&tot?`<span class="sp">${esc(s.items.slice(0,6).map(x=>x.o.e).join(' '))}${tot>6?' …':''}</span>`:'')+`</button></div>`;
    const body=!open?'':`<div class="wsbody">`+(vis.length?vis.map(({o,i})=>`<span class="wchip${o.on?' on':' off'}${weakOf(o.w)>=1?' weak':''}"><button class="tick" data-tog="${i}" title="${o.on?'playing - click to leave it out':'click to play this word'}">${o.on?'✅':'⬜'}</button>`+
        `<span class="say" data-say="${i}" title="hear it${weakOf(o.w)>=1?(o.on?' - tricky word, it comes back more often':' - tricky word, not ticked: only the Tricky words practice plays it'):''}">${weakOf(o.w)>=1?'🎯 ':''}${esc(o.e)} ${esc(o.w)}</span><button class="x" data-del="${i}" title="remove this word">✖</button></span>`).join('')
      :'<i class="empty">Type a word above - it will appear here</i>')+`</div>`;
    return `<div class="wsec${open?' open':''}">${head}${body}</div>`;
  }).join('');
  $('wList').innerHTML=secs||'<i class="empty">No words here</i>';
  const tr=trickyWords();
  $('tricky').innerHTML=tr.length?`<span class="lbl">🎯 Tricky words:</span> ${tr.slice(0,12).map(o=>`<span class="tw" data-sayw="${esc(o.w)}">${esc(o.e)} ${esc(o.w)}</span>`).join(' ')}${tr.length>12?' …':''} <button class="btn sm" data-wact="untricky" title="Forget which words were tricky">🧽 Reset</button>`:'';
  $('perN').textContent=WORDS_PER_LEVEL;
}
const cleanWord=s=>s.toLowerCase().replace(/[^a-z]/g,'').slice(0,14);
function addWords(){
  const parts=$('wIn').value.split(/[\s,;]+/).map(cleanWord).filter(Boolean), myE=$('eIn').value.trim().slice(0,8);
  let added=0, again=0; const fresh=[];
  parts.forEach(w=>{ const has=save.list.find(o=>o.w===w)||fresh.find(o=>o.w===w);
    if(has){ if(!has.on){ has.on=true; again++; } return; }                       // already there: just tick it
    fresh.push({w,e:(parts.length===1&&myE)||EMOJI_DICT[w]||'✏️',on:true,from:SEC_MINE}); added++; });
  if(!added&&!again){ SFX.wrong(); toast(parts.length?'Those words are already in your list':'Type a word first ✏️'); return; }
  save.list.unshift(...fresh);                                                      // the newest words come first in "My words"
  if(added) openSec.add(SEC_MINE); wFilter='all';
  $('wIn').value=''; $('eIn').value=''; $('eIn').placeholder='🙂'; togglePicker(false); saveWords(); renderWords(); SFX.pop();
  toast(added?`Added ${added} word${added>1?'s':''}! ✅`:'Ticked it again ✅');
  if(parts.length===1) sayWord(parts[0]);
  $('wList').scrollTop=0;                                                           // "My words" is the first section
}
/* the "Browse word packs" window: a card per pack (a search box helps once there are many) */
function renderPacks(){
  const q=($('pSearch').value||'').trim().toLowerCase();
  const list=WORD_PACKS.filter(p=>!q||p.name.toLowerCase().includes(q)||p.words.some(o=>o.w.includes(q)));
  $('pGrid').innerHTML=list.length?list.map(p=>{ const missing=p.words.filter(o=>!inList(o.w)).length, have=!missing;
    return `<div class="pcard${have?' have':''}"><div class="ppics">${p.words.slice(0,6).map(o=>esc(o.e)).join(' ')}</div><b>${esc(p.icon)} ${esc(p.name)}</b>`+
      `<small>${p.words.length} words${!have&&missing<p.words.length?` · ${missing} not in your list yet`:''}</small>`+
      `<button class="btn sm${have?'':' go'}" data-pack="${esc(p.id)}"${have?' disabled':''}>${have?'✓ In your list':'➕ Add'+(missing<p.words.length?` ${missing} more`:'')}</button></div>`; }).join('')
    :'<i class="empty">No pack found</i>';
}
function togglePacks(open){
  const el=$('packs'), show=open===undefined?!el.classList.contains('show'):open;
  el.classList.toggle('show',show); if(show){ $('pSearch').value=''; renderPacks(); }
}
function addPack(id){
  const p=packById(id); if(!p) return;
  let added=0; p.words.forEach(o=>{ const has=save.list.find(x=>x.w===o.w); if(has){ has.on=true; } else { save.list.push({w:o.w,e:o.e,on:true,from:p.id}); added++; } });
  openSec.add(p.id); saveWords(); renderWords(); renderPacks(); SFX.buy(); toast(added?`Added ${added} word${added>1?'s':''} from ${p.name} ✅`:`${p.name}: all ticked ✅`);
}
function wordsClick(e){
  const t=e.target.closest('[data-tog],[data-del],[data-say],[data-sayw],[data-pack],[data-secall],[data-sectog],[data-filter],[data-wact],[data-emo],[data-cat]'); if(!t) return;
  if(t.dataset.tog!==undefined){ const o=save.list[+t.dataset.tog]; if(o){ o.on=!o.on; saveWords(); renderWords(); SFX.tick(); } }
  else if(t.dataset.del!==undefined){ const o=save.list[+t.dataset.del]; if(!o) return;
    if(weakOf(o.w)>=1&&!confirm(`"${o.w}" is a tricky word.\nRemove it and forget its practice score?`)) return;
    save.list.splice(+t.dataset.del,1); saveWords(); renderWords(); SFX.tick(); }
  else if(t.dataset.say!==undefined){ const o=save.list[+t.dataset.say]; if(o) sayWord(o.w); }
  else if(t.dataset.sayw!==undefined) sayWord(t.dataset.sayw);
  else if(t.dataset.pack!==undefined) addPack(t.dataset.pack);
  else if(t.dataset.secall!==undefined){ const items=wordSections().find(s=>s.id===t.dataset.secall); if(items){ const all=items.items.every(x=>x.o.on); items.items.forEach(x=>{ x.o.on=!all; }); saveWords(); renderWords(); SFX.swap(); } }
  else if(t.dataset.sectog!==undefined){ const id=t.dataset.sectog; if(openSec.has(id)) openSec.delete(id); else openSec.add(id); renderWords(); SFX.tick(); }
  else if(t.dataset.filter!==undefined){ wFilter=t.dataset.filter; renderWords(); SFX.tick(); }
  else if(t.dataset.emo!==undefined){ $('eIn').value=t.dataset.emo; togglePicker(false); SFX.pop(); }
  else if(t.dataset.cat!==undefined){ pkCat=+t.dataset.cat; renderPicker(); SFX.tick(); }
  else { const a=t.dataset.wact;
    if(a==='add') addWords();
    else if(a==='more'){ togglePicker(); SFX.swap(); }
    else if(a==='auto'){ $('eIn').value=''; togglePicker(false); SFX.swap(); toast('Auto picture ✨'); }
    else if(a==='packs'){ togglePacks(true); SFX.swap(); }
    else if(a==='packsclose'){ togglePacks(false); SFX.swap(); }
    else if(a==='per-'||a==='per+'){ WORDS_PER_LEVEL=Math.max(2,Math.min(10,WORDS_PER_LEVEL+(a==='per+'?1:-1))); saveWords(); renderWords(); SFX.swap(); }
    else if(a==='untricky'){ if(confirm('Forget which words were tricky? (they will come back as often as the others)')){ save.weak={}; save.hist={}; saveWords(); renderWords(); } } }
  t.blur();
}
$('pSearch').addEventListener('input',renderPacks);
$('words').addEventListener('click',wordsClick);
$('wIn').addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); addWords(); } });
$('wIn').addEventListener('input',()=>{ const w=cleanWord($('wIn').value); $('eIn').placeholder=EMOJI_DICT[w]||'🙂'; });

/* ---------------- clicks on any on-screen button ---------------- */
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]'); if(!b) return; e.preventDefault(); b.blur(); audio();
  const a=b.dataset.act;
  if(a==='wardrobe'){ if(G.state==='play'||G.state==='busy'||G.state==='chest'){ pauseGame(true); openShop('pause'); } return; }   // mid-game: the game waits
  if(a==='fullscreen') toggleFullscreen(); else if(a==='music') toggleMusic(); else if(a==='timer') toggleTimer(); else if(a==='gfx') cycleGfx(); else if(a==='words'){ if(G.state==='select'||G.state==='venue') openWords(G.state); } else onInput(a);
});
$('shopGrid').addEventListener('click',e=>{ const it=e.target.closest('[data-i]'); if(!it) return; const i=+it.dataset.i;
  if(i===shopIdx) shopAct(); else { shopIdx=i; SFX.swap(); renderShop(); } });

/* ---------------- input dispatch ---------------- */
function onInput(a){
  audio();
  // while playing (waiting for a letter, or watching an animation) Esc pauses and Enter/Space do nothing
  if(G.state==='play'||G.state==='busy'){ if(a==='ok') return; if(a==='back') a='start'; } else { if(a==='ok') a='A'; if(a==='back') a='B'; }
  switch(G.state){
    case 'title': SFX.ding(0); enterSelect(); break;
    case 'select':
      if(a==='left'||a==='right'){ G.heroIdx=(G.heroIdx+(a==='right'?1:-1)+HEROES.length)%HEROES.length; SFX.swap(); layoutSelect(); }
      else if(a==='A') openVenue();
      else if(a==='Y') openShop('select');
      else if(a==='X'){ G.state='locker'; setScreens('locker'); renderLocker(); SFX.swap(); }
      else if(a==='L1') openWords();
      break;
    case 'venue': venueInput(a); break;
    case 'shop':
      if(a==='left') shopIdx=(shopIdx+SHOP.length-1)%SHOP.length; else if(a==='right') shopIdx=(shopIdx+1)%SHOP.length;
      else if(a==='up') shopIdx=(shopIdx+SHOP.length-SHOP_COLS)%SHOP.length; else if(a==='down') shopIdx=(shopIdx+SHOP_COLS)%SHOP.length;
      else if(a==='A'){ shopAct(); break; } else if(a==='B'||(a==='start'&&shopFrom==='pause')){ closeShop(); break; } else break;
      SFX.swap(); renderShop(); break;
    case 'locker': if(a==='B'||a==='A') enterSelect(); break;
    case 'words': if(a==='B'||a==='start'){ if($('packs').classList.contains('show')) togglePacks(false); else closeWords(); } break;
    case 'play':
      if(a==='A'||a==='B'||a==='X'||a==='Y') run(()=>pick({A:0,B:1,X:2,Y:3}[a]));
      else if(a==='R1'){ if(G.cur) sayWord(G.cur.w); }
      else if(a==='L1'||a==='P1') usePower(0);
      else if(a==='P2') usePower(1);
      else if(a==='start') pauseGame(true);
      break;
    case 'busy': if(a==='start') pauseGame(true); break;     // animations (dashes, finishers, banners...) can be paused too
    case 'chest': if(a==='A') run(chestPress); else if(a==='start') pauseGame(true); break;
    case 'reveal': if((a==='A'||a==='B')&&G.revealRes){ G.revealRes(a==='A'); SFX.swap(); } break;
    case 'summary': if(a==='A'&&G.sumDone){ const f=G.sumDone; G.sumDone=null; setScreens(null); G.state='busy'; f(); } break;
    case 'pause':
      if(a==='A'||a==='start') pauseGame(false); else if(a==='B') resetToSelect(); else if(a==='Y') openShop('pause');
      break;
  }
}
function pauseGame(on){
  if(on){ G.prevState=G.state; G.state='pause'; paused=true; setScreens('pause'); updateMenuLabels(); }
  else { G.state=G.prevState; paused=false; setScreens(null); }
}
/* pause by itself when the tab/window is hidden (the animation clock stops, so the timers that drive speech and effects must not run on without it) */
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden) return;
  try{ speechSynthesis.cancel(); }catch(e){}
  if(G.state==='play'||G.state==='busy'||G.state==='chest') pauseGame(true);
});

/* ---------------- full screen (phones held upright are handled by turning the page, see ROT in engine.js) ---------------- */
const canFull=!!(document.fullscreenEnabled||document.webkitFullscreenEnabled);       // (not on iPhone: there "Add to Home Screen" gives full screen)
if(canFull) $('mbFull').style.display='';
function toggleFullscreen(){
  const d=document, el=d.documentElement;
  try{
    if(d.fullscreenElement||d.webkitFullscreenElement){ (d.exitFullscreen||d.webkitExitFullscreen).call(d); return; }
    const p=(el.requestFullscreen||el.webkitRequestFullscreen).call(el,{navigationUI:'hide'});
    if(p&&p.then) p.then(()=>{ try{ screen.orientation.lock('landscape').catch(()=>{}); }catch(e){} }).catch(()=>{});
  }catch(e){}
}

/* =====================================================================
   RESET & ERROR RECOVERY
   ===================================================================== */
/* everything that exists when the game has finished starting up (rigs, corridor, lights...) is remembered, so that
   "back to hero select" can throw away whatever a run created (boss, letter signs, flying projectiles, effects...) */
let BASE=null;
function snapshotScene(){ BASE=new Set([...scene.meshes,...scene.transformNodes]); }
function sweepScene(){
  if(!BASE) return;
  [...scene.meshes,...scene.transformNodes].forEach(n=>{ if(!BASE.has(n)&&!PLACE_KEEP.has(n)&&!n.parent&&!n.isDisposed()){ try{ n.dispose(); }catch(e){} } });     // (the scenery of the places is built later on demand, see places.js)
}
function resetRigPose(rig){
  JN.forEach(n=>{ const p=REST[n]||[0,0,0]; rig.j[n].rotation.set(p[0],p[1],p[2]); });
  rig.j.body.position.set(0,0,0); rig.busy=false; rig.moving=false; rig.dashing=false; rig.cheer=false;
}
function hideRunUi(){
  ['banner','sticker','callout'].forEach(id=>$(id).classList.remove('show')); $('prompt').style.display='none'; $('flash').style.opacity=0; setTag('');
  stopTimer();
  document.querySelectorAll('.popt,.fly,.cdot').forEach(e=>e.remove());
}
/* Back to the hero select screen WITHOUT reloading the page: stop everything the run was doing, remove what it built, and put the world back at the start. */
function resetToSelect(){
  cancelTweens(); paused=false; slowMul=1; clearTimeout(slowT);          // every await in the old run now simply never continues
  try{ speechSynthesis.cancel(); }catch(e){}
  G.dummies.forEach(d=>{ try{ disposeDummy(d); }catch(e){} }); G.dummies=[];
  if(G.boss){ try{ G.boss.dispose(); }catch(e){} }
  if(G.chest){ try{ G.chest.ch.root.dispose(); }catch(e){} }
  sweepScene();
  G.boss=null; G.chest=null; G.cur=null; G.rec=null; G.rig=null; G.lock=true; G.sumDone=null; G.wordDone=false; G.again={};
  G.combo=0; setCombo(); G.shake=0; camPunch=0; G.hover=-1; G.pool=[]; G.results=[]; G.lives=LIVES_PER_BOSS; G.blanks=[];
  G.camShift=0; shopFrom='select';
  G.practice=false; G.practiceList=[]; G.power=0; G.items=[]; G.shield=false; G.mission=null; G.wmode=null; G.peek=false; $('bossbox').classList.remove('rage');
  hideRunUi(); $('hud').style.display='';
  G.rigs.forEach(r=>{ resetRigPose(r); r.root.rotation.y=PI; r.root.scaling.setAll(1); });
  setEmit(aura,0); setEmit(streak,0);
  G.camX=0; SEGS.forEach((s,i)=>{ s.position.x=i*4-24; });                // the corridor scrolls forever, so put it back where it started
  enterSelect();
}
/* Something went wrong in the middle of a run. A child should never get stuck: first try the current word again, and if that keeps
   failing (or we are not in the middle of a word) go back to the hero select screen. */
let recoverN=0, recoverT=0;
function recover(err){
  console.error('[recover]',err);
  const now=performance.now(); recoverN=now-recoverT<20000?recoverN+1:1; recoverT=now;
  const midWord=!!(G.rig&&G.boss&&G.cur&&G.bossHP>0&&!G.chest);
  if(!midWord||recoverN>2){ toast('Oops, something went wrong - back to the hero menu'); resetToSelect(); return; }
  toast('Oops! Let us try that word again 🔄'); paused=false; slowMul=1; G.state='busy'; setScreens(null);
  run(retryWord);
}
async function retryWord(){
  G.dummies.forEach(d=>{ try{ disposeDummy(d); }catch(e){} }); G.dummies=[];
  resetRigPose(G.rig); hideRunUi();
  if(G.wordDone){ await nextWord(); return; }                      // the word was already finished: just carry on with the next one
  G.idx=G.blanks[0]; G.wordMistakes=0; G.wrongRow=0; G.peek=false; if(!G.rec) G.rec={w:G.cur.w,e:G.cur.e,miss:[],tricky:weakOf(G.cur.w)>=1};
  renderWord(); await spawnOptions();
}

/* =====================================================================
   GAME FLOW
   ===================================================================== */
async function startRun(practice){
  G.practice=!!practice; G.practiceList=practice?trickyWords():[]; G.power=0; G.items=[]; G.shield=false; G.lastMission=null; renderPower();
  G.state='busy'; setScreens(null); document.body.classList.add('playing');
  G.rigs.forEach((r,i)=>{ r.cheer=false; r.pod.setEnabled(false); r.root.setEnabled(i===G.heroIdx); });
  G.rig=G.rigs[G.heroIdx]; const rig=G.rig; rig.root.position.set(0,0,0); rig.root.rotation.y=PI/2+.45; rig.root.scaling.setAll(1);
  G.x0=0; G.level=1; G.pool=[]; G.again={}; G.wordDone=false; G.combo=0; G.camTarget=5.5; refreshStats(); setCombo();
  await startLevel();
}
async function startLevel(){
  G.state='play'; G.lock=true; G.bossHP=WORDS_PER_LEVEL; G.results=[]; G.lives=LIVES_PER_BOSS; G.livesLost=0; renderLives(); stopTimer(); refreshStats();
  $('bossbox').classList.remove('rage'); G.mission=null; renderMission(); renderPower();
  pickLevelPlace();
  const mk=bossForLevel(G.level), rig0=G.rig; const boss=await mk();                   // a boss can be a .glb model, which loads asynchronously (the place can have its own order of bosses)
  if(!G.rig||G.rig!==rig0){ boss.dispose(); return; }                                  // the player went back to hero select while it was loading
  G.boss=boss; G.boss.root.position.set(G.rig.root.position.x+30,0,1.8);
  blob(G.boss.root,2.4).position.z=-.2; outlineNode(G.boss.root,.045); G.bossArrived=false;
  $('bossName').textContent=G.boss.name; renderHearts(); $('hud').style.display='block';
  SFX.thud(); await banner(G.practice?`🎯 Practice time - level ${G.level} boss!`:`Level ${G.level} boss!`,G.boss.name,2200);
  pickMission(); const mc=$('mission'); mc.classList.remove('gain'); void mc.offsetWidth; mc.classList.add('gain'); SFX.swap();
  await nextWord();
}
/* ---- which word comes next: words the child struggles with come back more often ----
   save.weak[word] is a "needs practice" score (0-5): it goes up when the word had mistakes and down when it was spelled perfectly. */
const weakOf=w=>save.weak[w]||0;
/* the words this run plays: the ticked words, or only the tricky words (🎯 practice run) */
const playList=()=>G.practice&&G.practiceList.length?G.practiceList:WORDS;
function buildPool(last){
  const items=[]; playList().forEach(o=>{ const k=weakOf(o.w), copies=1+(k>=3?2:k>=1?1:0); for(let i=0;i<copies;i++) items.push(o); });   // weak words get 1-2 extra turns per round
  // draw the playing order one word at a time, never the same word as the one before (also not the one just played)
  // (a word whose copies would no longer fit between the other words is placed right away, so copies never end up bunched at the end)
  // weighted draw: a tricky word (and a word never played yet) tends to come early in the round, so with many words ticked it is not left to the end
  const weight=o=>1+weakOf(o.w)*1.5+((save.hist[o.w]||{}).n?0:.6);
  const wpick=a=>{ let r=Math.random()*a.reduce((t,o)=>t+weight(o),0); for(const o of a){ r-=weight(o); if(r<=0) return o; } return a[a.length-1]; };
  const seq=[]; let prev=last;
  while(items.length){
    const cnt={}; items.forEach(o=>{ cnt[o.w]=(cnt[o.w]||0)+1; });
    const must=Object.keys(cnt).find(w=>w!==prev&&cnt[w]*2>items.length), ok=items.filter(o=>o.w!==prev);
    const pick=must?rnd(items.filter(o=>o.w===must)):wpick(ok.length?ok:items);
    items.splice(items.indexOf(pick),1); seq.push(pick); prev=pick.w; }
  return seq.reverse();      // words are taken from the END of the pool, so the first word drawn must be last
}
/* after a word with mistakes: get it back in about 3 words' time (twice at most per run), so it is practised while it is fresh */
function requeueWord(w){
  if(playList().length<3||(G.again[w.w]||0)>=2) return;
  G.again[w.w]=(G.again[w.w]||0)+1;
  if(!G.pool.length) G.pool=buildPool(w.w);
  G.pool.splice(Math.max(0,G.pool.length-3),0,w);
}
/* the twist of a word: tricky words (and words coming back after a slip) are "look, cover, spell"; others can be golden,
   flashed (from level 2) or a mystery word without its picture (from level 3, only words met before). See TWIST in settings.js. */
function chooseWordMode(o){
  if(weakOf(o.w)>=2||(G.again[o.w]||0)>0) return 'flash';
  const r=Math.random(), seen=(save.hist[o.w]||{}).n>0;
  if(r<TWIST.gold) return 'gold';
  if(G.level>=2&&r<TWIST.gold+TWIST.flash) return 'flash';
  if(G.level>=3&&seen&&r<TWIST.gold+TWIST.flash+TWIST.mystery) return 'mystery';
  return null;
}
async function nextWord(){
  if(!G.pool.length) G.pool=buildPool(G.cur&&G.cur.w);
  G.cur=G.pool.pop(); G.wmode=chooseWordMode(G.cur); G.blanks=pickBlanks(G.cur.w); G.idx=G.blanks[0]; G.wordMistakes=0; G.wrongRow=0; G.wordDone=false;
  const tricky=weakOf(G.cur.w)>=1, back=(G.again[G.cur.w]||0)>0;
  G.rec={w:G.cur.w,e:G.cur.e,miss:[],tricky,mode:G.wmode};
  if(G.wmode==='flash'){                                   // look... cover... spell: the whole word is shown, then hidden
    G.peek=true; renderWord(); setTag(tricky||back?'🎯 Tricky word - look carefully!':'👀 Look carefully...','flash'); SFX.peek();
    setTimeout(()=>sayWord(G.cur.w),250);
    const wd=G.cur; await wait(2600+G.cur.w.length*120); if(G.cur!==wd) return;
    G.peek=false; renderWord(); setTag('🙈 Now spell it from memory!','flash'); SFX.whoosh();
  } else {
    G.peek=false; renderWord();
    if(G.wmode==='gold'){ setTag('⭐ Golden word - double coins!','gold'); SFX.goldWord(); }
    else if(G.wmode==='mystery'){ setTag('🙈 Mystery word - listen carefully! (+5 🪙)','mystery'); }
    else setTag(tricky?'🎯 Tricky word':'',tricky?'flash':'');
    setTimeout(()=>sayWord(G.cur.w),250);
  }
  await spawnOptions();
}
/* the 4 letter choices: the right letter + the letters kids really mix it up with (see CONFUSABLE in settings.js) */
function makeOptions(){
  const word=G.cur.w, correct=word[G.idx], set=new Set([correct]);
  const conf=(CONFUSABLE[correct]||'').split('').filter(c=>c!==correct);
  if(conf.length) set.add(conf[0]);                                   // the most confusing one is always there (a -> e)
  shuffle(conf.slice(1)).forEach(c=>{ if(set.size<4) set.add(c); });
  const kind=VOWELS.includes(correct)?VOWELS:'bcdfghjklmnprstvwz';      // rare letters: same kind of letter
  shuffle(kind.split('')).forEach(c=>{ if(set.size<4) set.add(c); });
  return shuffle([...set]);
}
async function spawnOptions(){
  G.lock=true; G.dummies=[]; const opts=makeOptions(), x0=G.rig.root.position.x; G.x0=x0;
  const jobs=opts.map((l,i)=>{ const d=makeDummy(l,i); d.root.position.set(x0+3.3+i*2.45,0,0); d.root.scaling.setAll(.001); G.dummies.push(d);
    return (async()=>{ await wait(i*90); SFX.pop(); await tween(380,k=>d.root.scaling.setAll(Math.max(.001,k)),E.back); })(); });
  await Promise.all(jobs); G.lock=false; G.state='play'; startTimer();
}
async function dashTo(rig,x,ms=320){
  const x0=rig.root.position.x; rig.moving=true; rig.dashing=x>x0;
  if(Math.abs(x-x0)>1) burst(V3(x0-.3,.2,0),{tex:'dot',count:10,power:2.5,size:.5,c1:[1,1,1],c2:[.8,.85,1],life:.6,grav:-.5});
  await tween(ms,k=>{ rig.root.position.x=x0+(x-x0)*k; }); rig.moving=false; rig.dashing=false;
}
async function pick(i){
  if(G.state!=='play'||G.lock) return; const d=G.dummies[i]; if(!d||!d.alive) return;
  G.lock=true; stopTimer();
  if(d.letter===G.cur.w[G.idx]) await correct(d); else await wrong(d);
}
async function launchDummy(d){
  d.alive=false; const p=d.root.position, p0=p.clone(), vx=2+Math.random()*3, vy=8+Math.random()*3, vz=-(2+Math.random()*3), sp=(Math.random()<.5?-1:1)*(5+Math.random()*5);
  await tween(950,k=>{ p.x=p0.x+vx*k*2; p.z=p0.z+vz*k*2; p.y=p0.y+vy*k*2-9*k*k*2.2; d.root.rotation.z=k*sp; d.root.rotation.x=k*sp*.6; },E.lin);
  disposeDummy(d);
}
/* a wrong letter: the dummy hits back first. It winds up, whirls its arms and smacks the hero, who is knocked back, seeing stars
   (the hero then dashes in again and does the normal attack that launches the dummy). */
async function dummyCounter(d){
  const rig=G.rig, p=rig.root.position, dp=d.root.position, dx=dp.x, hx=p.x;
  d.alive=false; rig.busy=true; rig.moving=false;               // not alive: the idle wobble in main.js must not fight the swing
  SFX.whoosh();
  await tween(160,k=>{ dp.x=dx+.5*k; d.root.rotation.z=-.3*k; d.root.scaling.set(1-.08*k,1+.12*k,1); });             // wind up: lean back
  await tween(110,k=>{ dp.x=dx+.5-1.5*k; d.root.rotation.z=-.3+.6*k; d.root.scaling.setAll(1); d.arms.rotation.y=k*PI*2; },E.in);   // smack
  d.arms.rotation.y=0;
  const hit=p.add(V3(0,1.6,0));
  SFX.bonk(); setTimeout(()=>SFX.boing(),120); G.shake=.4; camPunch=.4; freeze(80,.06); flash('#ff4040',.25);
  shock(hit.add(V3(0,0,-.6)),{color:'#ff6b6b',size:3.2,ms:340}); popText(rnd(['OUCH!','BONK!','OOF!','YOWCH!']),hit.add(V3(0,.4,0)),'#ff6b6b');
  burst(hit,{count:18,power:5,size:.4,c1:[1,.4,.3],c2:[1,.85,.4]}); powFx(hit);
  const settle=tween(300,k=>{ dp.x=dx-1+k; d.root.rotation.z=.3*(1-k); });          // the dummy settles back onto its spot
  poseTo(rig,{upper:[-.5,0,0],head:[-.5,0,0],armR:[-.8,0,1.2],armL:[-.8,0,-1.2],legR:[.3,0,0],legL:[-.3,0,0]},90);
  await tween(340,k=>{ p.x=hx-2.2*k; p.y=Math.sin(k*PI)*.9; },E.out);               // the hero is knocked back with a little hop
  p.y=0; emojiBurst(p.add(V3(0,2.4,0)),['💫'],{count:3,size:.6,power:2,life:.9,grav:-1});
  await Promise.all([settle,poseTo(rig,{},160)]); rig.busy=false;
}
async function wrong(d){
  const rig=G.rig, x0=rig.root.position.x; G.combo=0; setCombo(); G.wordMistakes++; G.wrongRow++;
  if(G.rec) G.rec.miss.push({i:G.idx,l:d.letter});
  SFX.wrong(); SFX.whoosh(); Music.stinger('wrong'); loseLife();
  await dashTo(rig,d.root.position.x-1.75,260);
  await dummyCounter(d); await dashTo(rig,d.root.position.x-1.75,180);          // the dummy hits back, then the hero charges in again
  let mv; do{ mv=rnd(rig.hero.moves); }while(mv===rig.lastMove&&rig.hero.moves.length>1); rig.lastMove=mv;
  const tp=d.root.position.clone(); tp.y=1.6;
  await seq(rig,MOVES[mv],lvl=>{
    if(lvl==='light'){ SFX.tick(); d.root.rotation.z=.25; setTimeout(()=>{ if(d.root) d.root.rotation.z=0; },80); if(Math.random()<.5) slashFx(tp); return; }
    SFX.bonk(); setTimeout(()=>SFX.boing(),120); G.shake=.35; shock(tp.add(V3(0,0,-.6)),{size:3,ms:340}); freeze(70,.08); camPunch=.35;
    popText(rnd(COMIC),tp,rnd(['#fff','#ffe066','#9fe8ff','#ffb3d9'])); burst(tp,{count:18,power:5,size:.4,c1:[1,1,1],c2:[.8,.85,1]});
    hitFx(tp); launchDummy(d);
  });
  await dashTo(rig,x0,300);
  if(G.wrongRow>=2){ const c=G.dummies.find(x=>x.alive&&x.letter===G.cur.w[G.idx]); if(c) c.hint=true; }
  const lg=G.boss&&G.boss.laugh();
  if(G.lives<=0){ await lg; await gameOver(); return; }       // let the laugh finish before the boss strikes back
  remindWord(); G.lock=false; startTimer();
}
/* the 20 seconds ran out: lose a life, hear the word again, same signs, fresh 20 seconds */
async function timeUp(){
  G.combo=0; setCombo(); G.wordMistakes++; G.wrongRow++;
  if(G.rec) G.rec.miss.push({i:G.idx,l:'⏰'});
  SFX.wrong(); Music.stinger('wrong'); loseLife(); callout('⏰ Time is up!','#ff6b6b'); G.shake=.25;
  if(G.boss) await G.boss.laugh();
  if(G.lives<=0){ await gameOver(); return; }
  if(G.wrongRow>=2){ const c=G.dummies.find(x=>x.alive&&x.letter===G.cur.w[G.idx]); if(c) c.hint=true; }
  remindWord(); G.lock=false; startTimer();
}
/* The boss strikes back (mirror of the hero's attack): it winds up, lunges at the hero with the same kind of impact effects
   (shake, hit-stop, shockwave, comic text), and the hero is knocked flat on the ground, seeing stars. */
async function bossWins(){
  const rig=G.rig, b=G.boss; if(!rig||!b) return;
  const w=b.wob, j=rig.j, p=rig.root.position, x0=p.x; rig.busy=true; rig.moving=false; rig.cheer=false;
  callout('😈 BOSS SMASH!','#ff6b6b'); SFX.whoosh();
  if(b.roam) b.roam.hold(3);                                            // the boss stops wandering while it strikes
  const reach=Math.max(6,b.root.position.x+(b.off||0)-x0-3);            // the boss root keeps following the hero, so lunge with the wob node
  await tween(420,k=>{ w.position.x=k*1.8; w.rotation.z=-k*.25; w.scaling.set(1-k*.06,1+k*.14,1); });          // wind up: lean back, stretch
  SFX.whoosh();
  await tween(190,k=>{ w.position.x=1.8-(1.8+reach)*k; w.rotation.z=-.25+.55*k; w.scaling.set(.94+k*.06,1.14-k*.14,1); },E.in);   // lunge
  // impact
  const hit=p.add(V3(0,1.6,0));
  SFX.bossHit(); SFX.bonk(); setTimeout(()=>SFX.boing(),120); G.shake=.9; camPunch=1; freeze(180,.06); flash('#ff4040',.5);
  shock(hit.add(V3(0,0,-.6)),{color:'#ff6b6b',size:5,ms:420});
  popText(rnd(['SMASH!','WHAM!','KA-BOOM!','THWACK!']),hit.add(V3(0,.4,0)),'#ff6b6b');
  burst(hit,{count:32,power:6,size:.5,c1:[1,.4,.3],c2:[1,.85,.4]}); powFx(hit); slashFx(hit,'#ff9fd0'); ringFx(p.clone(),'#ff6b6b');
  // the boss pulls back while the hero is thrown away from it, spinning, and lands on its back
  const back=tween(520,k=>{ w.position.x=-reach*(1-k); w.rotation.z=.3*(1-k); w.scaling.setAll(1); });
  await tween(720,k=>{ p.x=x0-5.5*k; p.y=Math.sin(k*PI)*3; j.body.rotation.x=-(PI*2+1.5)*k;
    j.armR.rotation.set(-.6,0,1.4+Math.sin(k*22)*.3); j.armL.rotation.set(-.6,0,-1.4-Math.sin(k*22)*.3); j.legR.rotation.x=Math.sin(k*18)*.6; j.legL.rotation.x=-Math.sin(k*18)*.6; },E.out);
  p.y=0; SFX.thud(); G.shake=.5; burst(V3(p.x,.2,p.z),{tex:'dot',count:20,power:3,size:.7,c1:[1,1,1],c2:[.8,.85,1],life:.8,grav:-1}); ringFx(p.clone(),'#ffffff');
  await Promise.all([back,poseTo(rig,{body:[-1.5,0,0],pos:[0,.4,0],armR:[0,0,1.7],armL:[0,0,-1.7],legR:[0,0,.35],legL:[0,0,-.35],head:[-.2,0,0]},260)]);
  // dizzy stars over the knocked-out hero
  popText('K.O.!',p.add(V3(0,2,0)),'#ffe066');
  for(let i=0;i<4;i++){ emojiBurst(p.add(V3(0,1.4,0)),[rnd(['💫','⭐'])],{count:3,size:.6,power:2.5,life:1,grav:-1}); await wait(260); }
  await b.laugh();
}
/* out of lives: the boss wins this round. Show the report (so the words can be practised), then back to hero select. */
async function gameOver(){
  G.state='busy'; G.lock=true; stopTimer();
  if(G.rec){ recordWord(G.rec,false); G.results.push(G.rec); G.rec=null; }          // the word you were on counts too...
  if(G.cur){ save.weak[G.cur.w]=Math.min(5,weakOf(G.cur.w)+1); persist(); }       // ...and it goes on the "needs practice" list
  try{ await bossWins(); }catch(e){ console.warn('boss victory animation skipped:',e); }      // the report must always come, even if the animation fails
  SFX.skull(); await banner('Oh no!','The boss wins this time... 😈',2200);
  await showSummary(true);
  resetToSelect();
}
async function correct(d){
  const quick=G.wrongRow===0&&G.think<=QUICK_TIME;       // first try, and fast
  const rig=G.rig; G.combo++; setCombo(); G.wrongRow=0; d.alive=false; missionEvent('combo',G.combo); chargePower();
  if(quick){ missionEvent('quick'); addCoins(1); popText('⚡ Quick!',d.root.position.add(V3(0,4.4,0)),'#9fe8ff'); }
  if(G.combo%5===0&&G.lives<LIVES_PER_BOSS){ G.lives++; renderLives(); popText('+1 💚',rig.root.position.add(V3(0,3.4,0)),'#2fbf80'); }     // every 5 right in a row wins a life back
  if(G.combo===3) callout('🔥 ON FIRE!'); else if(G.combo===5) callout('⚡ SUPER COMBO!','#ffe066'); else if(G.combo===8) callout('🌟 UNSTOPPABLE!','#9fe8ff');
  const mult=Math.min(G.combo,5); SFX.ding(G.idx); sayLetter(d.letter); SFX.coin();
  const from=toScreen(d.root.position.add(V3(0,3,0))); const slot=$('slot'+G.idx);
  const coinFly=flyEl(G.wmode==='gold'?'🌟':'🪙',from,$('coins'),900).then(()=>addCoins(mult*(G.wmode==='gold'?2:1)));
  const letterFly=flyEl(d.letter,from,slot,650);
  const fxPos=d.root.position.add(V3(0,2,0));
  burst(fxPos,{count:24,power:5,size:.45}); shock(d.root.position.add(V3(0,2,-.6)),{color:'#ffd23f',size:3.4,ms:420}); camPunch=.2;
  if(Math.random()<.5) emojiBurst(fxPos,[rnd(['⭐','✨','🎉','💖','🌟','🪙'])],{count:6,size:.7,power:5}); else confetti(fxPos,12);
  powerHit(fxPos,false);
  G.dummies.forEach(o=>{ if(o!==d&&o.alive){ o.alive=false; } });
  const others=G.dummies.filter(o=>o!==d);
  tween(300,k=>{ d.root.scaling.setAll(1+Math.sin(k*PI)*.3); d.root.rotation.y=k*PI*2; });
  others.forEach(o=>tween(300,k=>o.root.scaling.setAll(Math.max(.001,1-k)),E.in).then(()=>disposeDummy(o)));
  SFX.pop(); await letterFly;
  const nb=G.blanks.find(b=>b>G.idx); G.justFilled=G.idx; G.idx=nb===undefined?G.cur.w.length:nb; renderWord();     // on to the next blank (letters that are already filled in are skipped)
  await wait(100); tween(260,k=>d.root.scaling.setAll(Math.max(.001,1-k)),E.in).then(()=>disposeDummy(d));
  if(G.idx>=G.cur.w.length){ await wordComplete(); return; }
  const wd=G.cur; wait(350).then(()=>{ if(G.cur===wd) remindWord(); });          // after the letter name: say the word again
  rig.cheer=true; await wait(520); rig.cheer=false;
  await dashTo(rig,rig.root.position.x+STEP,STEP*125); await spawnOptions();
}
function bossTarget(){ const t=G.boss.root.position.clone(); t.x+=G.boss.off||0; t.y=2.3; return t; }      // (off: how far the boss has wandered from its place, see bossRoam)
/* throwProj, makeStar, POSE_*, FIN and SHARED_FIN live in finishers.js */
let lastFin=null;
function chooseFinisher(rig){ let k, n=0; do{ k=Math.random()<.3?rig.hero.finisher:rnd(SHARED_FIN); }while(k===lastFin&&++n<10); lastFin=k; return k; }
function petShot(rig,tgt,jobs){
  if(!rig.pet||!PET_SHOT[rig.petId]) return; const s=PET_SHOT[rig.petId], from=rig.pet.getAbsolutePosition().clone();
  for(let i=0;i<3;i++){ const h=nd(null,0,0,0); h.setEnabled(false);
    if(s.emoji) emojiPlane(s.emoji,.8,h); else sp(.4,GM(s.color),h);
    jobs.push(throwProj(h,from,tgt.add(V3(0,(i-1)*.6,-.5)),560,{arc:1.4,spin:s.emoji?PI*3:0,delay:200+i*120})); }
}
async function finisher(rig,mega){
  const tgt=bossTarget(), from=rig.root.position.add(V3(.4,1.8,0)); rig.busy=true;
  const kind=chooseFinisher(rig), F=FIN[kind];
  callout(mega?'💥 MEGA '+F.name:F.name, mega?'#ffe066':null);
  for(const [p,ms] of F.pose) await poseTo(rig,p,ms);
  SFX.whoosh();
  const jobs=F.fire(from,tgt,mega);
  if(mega){ const extra=rnd(['meteor','lightning','fireworks'].filter(k=>k!==kind)); jobs.push(...FIN[extra].fire(from,tgt,true)); }
  petShot(rig,tgt,jobs);
  jobs.push(poseTo(rig,{},380)); await Promise.all(jobs); rig.busy=false;
  const bt=bossTarget().add(V3(0,0,-2));
  SFX.bossHit(); Music.stinger('boss'); G.shake=mega?.9:.45; popText(mega?'MEGA BLAST!':rnd(['POW!','BAM!','ZAP!','KABOOM!','WHAM!']),bossTarget().add(V3(-2,1.5,-1)),mega?'#ffd23f':'#fff');
  burst(bt,{count:mega?90:40,power:mega?11:7,size:mega?.9:.6,c1:[1,.8,.2],c2:[1,.4,.6]});
  shock(bossTarget().add(V3(0,0,-2.5)),{color:mega?'#ffd23f':'#ffffff',size:mega?8:4.5,ms:mega?560:420});
  powFx(bt); powerHit(bt,true); if(mega) confetti(bt,30);
  freeze(mega?210:110); camPunch=mega?1:.6; flash(mega?'#ffffff':'#fff6d8',mega?.55:.35);
}
/* per-word history: how often played / perfect, and which letter positions were missed (those are always blanks next time,
   see pickBlanks). A position spelled right fades its miss count again. */
function recordWord(rec,perfect){
  const h=save.hist[rec.w]||(save.hist[rec.w]={n:0,ok:0,pos:{}}); h.n++; if(perfect) h.ok++;
  const missed=new Set(rec.miss.map(m=>m.i));
  missed.forEach(i=>{ h.pos[i]=Math.min(3,(h.pos[i]||0)+1); });
  Object.keys(h.pos).forEach(i=>{ if(!missed.has(+i)&&G.blanks.includes(+i)&&--h.pos[i]<=0) delete h.pos[i]; });
}
async function wordComplete(){
  const rig=G.rig, w=G.cur; const stars=G.wordMistakes===0?3:G.wordMistakes<=2?2:1, perfect=G.wordMistakes===0;
  const missedAt=new Set(G.rec?G.rec.miss.map(m=>m.i):[]), fixed=!!(G.rec&&G.rec.tricky&&perfect), mode=G.wmode;
  if(G.rec){ recordWord(G.rec,perfect); G.rec.fixed=fixed; G.results.push(G.rec); G.rec=null; }
  G.wordDone=true; renderWord(); setTag('');
  if(perfect) missionEvent('perfect'); if(fixed) missionEvent('tricky');
  // practice score: mistakes push it up (3+ mistakes count double), a perfect spelling lowers it again
  const wk=weakOf(w.w), nk=G.wordMistakes===0?Math.max(0,wk-1):Math.min(5,wk+(G.wordMistakes>=3?2:1));
  if(nk) save.weak[w.w]=nk; else delete save.weak[w.w];
  if(G.wordMistakes>0) requeueWord(w);
  save.stickers[w.w]=Math.max(save.stickers[w.w]||0,stars); save.stars+=stars; addCoins(stars*3*(mode==='gold'?2:1)+(mode==='mystery'?5:0)); persist();
  SFX.fanfare(perfect);
  const st=$('sticker'); st.querySelector('.e').textContent=w.e; st.querySelector('.w').textContent=fixed?'✨ Fixed it! ✨':w.w;
  // after a slip: the word is spelled out, letter by letter, with the tricky letters in red (and said the same way), so the right spelling sticks
  const sp=st.querySelector('.sp'); sp.innerHTML=perfect?'':[...w.w].map((ch,i)=>`<span class="${missedAt.has(i)?'bad':''}" style="--d:${.35+i*.38}s">${esc(ch)}</span>`).join('');
  if(perfect) setTimeout(()=>say(fixed?w.w+'! You fixed it!':w.w,.75),200);
  else setTimeout(()=>say(`${w.w}. ${[...w.w].map(c=>c.toUpperCase()).join(', ')}. ${w.w}.`,.7),200);
  st.querySelector('.s').textContent='⭐'.repeat(stars)+'☆'.repeat(3-stars); st.classList.toggle('fixed',fixed); st.classList.add('show'); burst(rig.root.position.add(V3(0,2.5,0)),{count:50,power:8,size:.7});
  if(stars===3) confetti(rig.root.position.add(V3(0,2.5,0)),20);
  if(fixed){ SFX.perfect(); emojiBurst(rig.root.position.add(V3(0,3,0)),['✨','🎯','🌟'],{count:9,size:.7,power:5}); }
  if(mode==='gold') emojiBurst(rig.root.position.add(V3(0,3,0)),['🌟','🪙'],{count:10,size:.7,power:6});
  rig.cheer=true; await wait(perfect?1500:1700+w.w.length*380); rig.cheer=false; st.classList.remove('show'); await wait(250);
  const mega=G.bossHP===1; await finisher(rig,mega); G.bossHP--; renderHearts(true); await G.boss.hit(WORDS_PER_LEVEL-G.bossHP);
  if(G.bossHP<=0){ missionEvent('boss'); $('bossbox').classList.remove('rage'); await G.boss.defeat();
    try{ await victoryDance(rig); }catch(e){ console.warn('victory dance skipped:',e); }        // the report must always come
    await showSummary(); await chestScene(); return; }
  if(G.bossHP===1&&WORDS_PER_LEVEL>1){ $('bossbox').classList.add('rage'); callout('😡 LAST HEART - THE BOSS IS ANGRY!','#ff6b6b'); Music.stinger('rage'); }
  await dashTo(rig,rig.root.position.x+STEP,STEP*125); await nextWord();
}

/* ---------------- victory dance: the boss is beaten ----------------
   The hero turns to the player and dances (arms up, sway, disco points, a jump spin) to a little tune, with confetti.
   Poses are joint angles, like the attack moves (MOVES in rig.js); the .glb heroes copy them onto their bones. */
const DANCE=[
  [{armR:[-3,0,.45],armL:[-3,0,-.45],pos:[0,.12,0]},240],
  [{armR:[-2.7,0,.95],armL:[-2.9,0,-.15],upper:[0,0,.28],body:[0,0,.12],legL:[0,0,-.3],pos:[0,.05,0]},250],
  [{armR:[-2.9,0,.15],armL:[-2.7,0,-.95],upper:[0,0,-.28],body:[0,0,-.12],legR:[0,0,.3],pos:[0,.05,0]},250],
  [{armR:[-2.7,0,.95],armL:[-2.9,0,-.15],upper:[0,0,.28],body:[0,0,.12],legL:[0,0,-.3],pos:[0,.05,0]},250],
  [{armR:[-2.9,0,.15],armL:[-2.7,0,-.95],upper:[0,0,-.28],body:[0,0,-.12],legR:[0,0,.3],pos:[0,.05,0]},250],
  [{armR:[-2.95,0,.2],armL:[.35,0,-.45],upper:[0,-.35,0],body:[0,.45,0],legR:[-.3,0,0]},240],          // disco point up...
  [{armL:[-2.95,0,-.2],armR:[.35,0,.45],upper:[0,.35,0],body:[0,-.45,0],legL:[-.3,0,0]},240],          // ...and the other way
  [{armR:[-2.95,0,.2],armL:[.35,0,-.45],upper:[0,-.35,0],body:[0,.45,0],legR:[-.3,0,0]},240],
  [{legR:[.65,0,0],legL:[.65,0,0],upper:[.35,0,0],pos:[0,-.28,0],armR:[-.5,0,.55],armL:[-.5,0,-.55]},200],   // crouch...
  [{body:[0,PI*2,0],pos:[0,1.25,0],armR:[-3,0,.65],armL:[-3,0,-.65],legR:[-.5,0,0],legL:[.35,0,0]},460,'jump'],   // ...jump spin!
  [{pos:[0,0,0],armR:[-2.6,0,.85],armL:[-2.6,0,-.85],legR:[.2,0,.15],legL:[.2,0,-.15]},200,'land'],
];
async function victoryDance(rig){
  if(!rig) return;
  const r=rig.root, ry0=r.rotation.y, p=()=>r.position.add(V3(0,2.4,0));
  rig.busy=true; rig.moving=false; rig.cheer=false; G.camShift=-3.5;                    // the camera centres on the hero
  callout(rnd(['🎉 VICTORY DANCE!','🕺 DANCE PARTY!','🌟 YOU WIN!']),'#ffe066'); SFX.victory();
  await tween(260,k=>{ r.rotation.y=ry0+(PI-ry0)*k; });                                    // turn to the player
  confetti(p(),24);
  for(let i=0;i<DANCE.length;i++){ const [pose,ms,tag]=DANCE[i];
    if(i%2===0) emojiBurst(p().add(V3(0,.6,0)),[rnd(['🎵','🎶','⭐','✨','🎉'])],{count:2,size:.55,power:2.5,life:1,grav:-1});
    await poseTo(rig,pose,ms,tag==='jump'?E.out:tag==='land'?E.in:E.inOut);
    if(tag==='jump'){ confetti(p().add(V3(0,1,0)),20); burst(p().add(V3(0,1,0)),{count:30,power:6,size:.6}); }
    if(tag==='land'){ SFX.thud(); G.shake=.35; camPunch=.4; ringFx(r.position.clone(),'#ffe066'); }
  }
  await wait(300); await poseTo(rig,{},280);
  await tween(260,k=>{ r.rotation.y=PI+(ry0-PI)*k; }); rig.busy=false; G.camShift=0;
}

/* ---------------- spelling report after each boss ---------------- */
function showSummary(lost){
  return new Promise(res=>{
    const R=G.results, total=R.reduce((s,r)=>s+r.miss.length,0), perfect=R.filter(r=>!r.miss.length).length;
    $('sumTitle').textContent=lost?`💔 Level ${G.level} - out of lives!`:`📜 Level ${G.level} Spelling Report`;
    $('summary').querySelector('[data-act="A"]').textContent=lost?'🏠 Back to heroes':'🎁 Open the treasure!';
    const m=G.mission;
    $('sumStats').innerHTML=`🌟 <b>${perfect}</b> perfect &nbsp;·&nbsp; 💀 <b>${total}</b> mistake${total===1?'':'s'}`+(m?` &nbsp;·&nbsp; 🎯 mission ${m.done?'<b>done ✅</b>':'not done'}`:'');
    $('sumList').innerHTML=R.map((r,ri)=>{
      const letters=[...r.w].map((ch,i)=>{ const bad=r.miss.filter(m=>m.i===i);
        return `<span class="lt${bad.length?' bad':''}">${esc(ch)}${bad.length?`<small>${bad.map(m=>esc(m.l)).join(' ')}</small>`:''}</span>`; }).join('');
      const n=r.miss.length, skulls=n?(n>8?'💀 x'+n:'💀'.repeat(n)):r.fixed?'✨ Fixed!':'✅';
      return `<div class="srow ${n?'wrong':'ok'}${r.fixed?' fixed':''}" style="--i:${ri}"><span class="em">${r.tricky?'<i class="tk">🎯</i>':''}${esc(r.e)}</span><span class="wd">${letters}</span><span class="sk">${skulls}</span></div>`; }).join('');
    const fixedN=R.filter(r=>r.fixed).length, toDo=[...new Set(R.filter(r=>r.miss.length).map(r=>r.w))];
    $('sumNote').textContent=(fixedN?`✨ You fixed ${fixedN} tricky word${fixedN>1?'s':''}! `:'')+(lost?'Red letters = where you slipped (the small letters show what you picked, ⏰ = time ran out). Practise these and come back!'
      :total?`Red letters = where you slipped (the small letters show what you picked, ⏰ = time ran out). 🎯 ${toDo.join(', ')} will come back soon for practice.`:'WOW! Every word spelled perfectly!');
    G.state='summary'; G.sumDone=res; setScreens('summary'); updateMenuLabels();
    if(lost){ setTimeout(()=>say('Good try! Let us practise these words, and try again.',.85),300); }
    else if(!total){ SFX.perfect(); setTimeout(()=>say('Perfect spelling! Amazing!',.9),300); }
    else { R.forEach((r,ri)=>{ if(r.miss.length) setTimeout(()=>SFX.skull(),350+ri*150); }); setTimeout(()=>say('Great job! Here are your words.',.9),300); }
  });
}

/* ---------------- treasure chest ---------------- */
function makeChest(){
  const root=nd(null,0,0,0), lav=M('#7f86d8'), gold=M('#ffd23f',.65);
  bx(1.9,.9,1.2,lav,root,0,.45,0); [-.6,.6].forEach(x=>bx(.2,.92,1.25,gold,root,x,.46,0)); bx(2.0,.1,1.3,gold,root,0,.02,0);
  const hinge=nd(root,0,.92,.6); bx(1.9,.5,1.2,lav,hinge,0,.25,-.6); [-.6,.6].forEach(x=>bx(.2,.52,1.25,gold,hinge,x,.25,-.6)); bx(2,.1,1.3,gold,hinge,0,.52,-.6);
  bx(.32,.38,.1,gold,root,0,.85,-.62); blob(root,1.3); outlineNode(root);
  const beam=cy(.6,2.6,7,GM('#fff2a8',.28),root,0,4.6,0); beam.setEnabled(false);
  return {root,hinge,beam};
}
async function chestScene(){
  const rig=G.rig, cx=rig.root.position.x+5; const ch=makeChest(); G.chest={ch,opened:false,busy:true}; ch.root.position.set(cx,14,0);
  await tween(900,k=>{ ch.root.position.y=14*(1-k); },E.bounce); SFX.thud(); G.shake=.5;
  rig.cheer=true; setTimeout(()=>{ rig.cheer=false; },900);
  $('prompt').style.display='block'; G.chest.busy=false; G.state='chest';
}
async function chestPress(){
  const C=G.chest; if(!C||C.busy||C.opened) return; C.busy=true; C.opened=true;
  $('prompt').style.display='none'; SFX.chest(); G.state='busy';
  await tween(650,k=>{ C.ch.hinge.rotation.x=1.9*k; },E.out); C.ch.beam.setEnabled(true);
  const top=C.ch.root.position.add(V3(0,1.6,0)); burst(top,{count:80,power:10,size:.8}); confetti(top,24); G.shake=.4;
  const un=SHOP.filter(s=>!save.owned[s.id]); addCoins(20);
  if(un.length&&Math.random()<.9){
    const it=rnd(un); save.owned[it.id]=true; persist();
    const wear=await askReveal({title:'🎁 Treasure!',item:it,sub:'+20 🪙'});        // the same question as after buying in the wardrobe
    if(wear){ equipItem(it,true); SFX.buy(); toast(`${it.icon} You are wearing the ${it.name}!`); } else toast('🎒 It is waiting for you in the wardrobe');
  } else { addCoins(60); persist(); await askReveal({title:'🎁 Treasure!',icon:'🪙',name:'60 coins!',sub:'Wow, so rich!  (+20 🪙)'}); }
  setScreens(null); G.state='busy'; C.ch.root.dispose(); G.boss.dispose(); G.boss=null; G.chest=null; G.level++; refreshStats();
  await dashTo(G.rig,G.rig.root.position.x+STEP,STEP*125); await startLevel();
}
