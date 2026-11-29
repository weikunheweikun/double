/* Exhibition uses the exact same point kernel and broadcast stage as career play. */
const MDQuick=(()=>{
  let game=null,rally=null,clock=0,tick=0,frame=0,speed=1,paused=true,book=[],lastPaint='',auto=false,skipMode=null;
  const styleLabels={attack:'进攻',defense:'防反',net:'网前',control:'拉吊',allround:'均衡'};
  function field(){return preview.length?preview:globalThis.MDQuickPairs;}
  function teams(){return game.ids.map(id=>field()[id]);}
  function options(index){return field().map((x,i)=>'<option value="'+i+'" '+(i===index?'selected':'')+'>'+esc(x.name)+' · CA '+Number(x.ability??SmashParts.ATTR.reduce((v,k,j)=>v+(x.attributes?.[k]??85)*(j<7?.45/7:j<12?.35/5:.20/4),0)).toFixed(1)+'</option>').join('');}
  function coachPanel(i){return `<details class="md-coach" ${i===0?'open':''}><summary>${i?'B':'A'} 组男双战术 · 下一分生效</summary><div class="md-coach-grid">${SmashMD.tacticFields.map(([k,label,opts])=>`<label>${label}<select title="${esc(opts.auto[1])}" id="qTactic-${k}-${i}">${Object.entries(opts).map(([v,t])=>`<option value="${v}">${esc(t[0])}</option>`).join('')}</select></label>`).join('')}</div></details>`;}
  function readCoach(i){return SmashMD.normalizeTactics(Object.fromEntries(SmashMD.tacticFields.map(([k])=>[k,$('qTactic-'+k+'-'+i).value])));}
  function open(){
    cancelAnimationFrame(frame);
    game={ids:[0,1],seed:crypto.getRandomValues(new Uint32Array(1))[0],server:0,ends:0,score:[0,0],games:[0,0],
      history:[],right:[0,0],total:0,interval_done:false,strain:[0,0],carry:[0,0],chronic:[0,0],tacticalState:[],done:false};
    game.server=game.seed%2;game.ends=(game.seed>>>1)%2;
    rally=null;clock=0;tick=0;speed=1;paused=true;auto=false;skipMode=null;book=[];lastPaint='';spatialArena.setCamera('low');
    $('root').innerHTML=`<main class="md-quick"><header class="md-head"><div><small>SMASH &nbsp; / &nbsp; MD v2.9</small><h1>男双快速对打</h1></div><button onclick="MDQuick.exitGame()">组合生涯 →</button></header>
      <section class="md-quick-body"><div class="md-quick-match"><div class="md-score" id="quickScore"></div>
      <div class="md-stage"><canvas id="spatialCourt" aria-label="男双四人球场"></canvas></div>
      <div class="md-quick-controls"><button class="primary" id="mdGo" onclick="MDQuick.toggle()">开始第一分</button><button id="mdReplay" onclick="MDQuick.replay()" disabled>回放本分</button>
      <label>倍速 <select aria-label="回放倍速" onchange="MDQuick.rate(+this.value)"><option value="0.25">0.25×</option><option value="0.5">0.5×</option><option value="0.75">0.75×</option><option value="1" selected>1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option><option value="2">2×</option><option value="4">4×</option></select></label>
      <label>视角 <select aria-label="比赛视角" onchange="MDQuick.camera(this.value)"><option value="court">8°</option><option value="flat">10°</option><option value="low" selected>15°</option><option value="broadcast">24°</option><option value="medium">35°</option></select></label>
      <label><input id="qAuto" type="checkbox" onchange="MDQuick.setAuto(this.checked)">连续播放</label>
      <button id="qInterval" onclick="MDQuick.skip('interval')">至休息</button><button id="qGame" onclick="MDQuick.skip('game')">至局末</button><button id="qFinish" onclick="MDQuick.skip('match')">结算全场</button>
      <label><input id="arenaTrail" type="checkbox" checked onchange="MDQuick.repaint()">球路</label><input id="arenaCrowd" type="checkbox" hidden checked></div>
      <div id="quickLine" class="md-line" role="status"></div></div>
      <aside class="md-desk"><h2>场边指挥</h2><label>A 组<select id="qA" onchange="MDQuick.choose(0,+this.value)">${options(0)}</select></label><label>B 组<select id="qB" onchange="MDQuick.choose(1,+this.value)">${options(1)}</select></label>
      ${coachPanel(0)}${coachPanel(1)}
      <div id="quickNames" class="md-roster"></div>
      <h3>逐拍记录</h3><div id="quickShots" class="md-log"></div>
      <div class="md-metrics" id="quickMetrics"></div><button id="qNew" onclick="MDQuick.restart()">新对局</button></aside></section></main>`;
    status();repaint();
  }
  function choose(side,id){
    if(game.total||rally)return;
    const other=side^1;if(game.ids[other]===id) game.ids[other]=game.ids[side];
    game.ids[side]=id;$('qA').value=game.ids[0];$('qB').value=game.ids[1];
    status();repaint();
  }
  function status(){
    const names=teams(), finished=rally&&clock>=rally.duration;
    const scr=rally?(finished?rally.scoreAfter:rally.scoreBefore):game.score;
    const games=rally?(finished?rally.gamesAfter:rally.gamesBefore):game.games;
    const serving=rally?(finished?rally.winner:rally.server):game.server;
    $('quickScore').innerHTML=names.map((team,i)=>`<div><small>${i?'B':'A'} 组 · ${esc(team.country)}${!(game.done&&finished)&&serving===i?' · 发球':''}</small><b>${esc(team.name)}</b><strong>${scr[i]}</strong></div>`).join('')+
      `<p>第 ${rally?.game||1} 局　·　局数 ${games.join(' – ')}${game.history.length&&finished?'　·　已完局 '+game.history.map(s=>s.join('–')).join(' / '):''}</p>`;
    const list=book.filter((r,i)=>i<book.length-1||finished);
    const stats=Array.from({length:4},()=>({hits:0,distance:0,winners:0,errors:0}));
    for(const point of list)point.members.forEach((v,i)=>{for(const k in v)stats[i][k]+=v[k];});
    const load=rally?(finished?rally.memberFatigueEnd:rally.memberFatigueStart):[0,0,0,0];
    $('quickNames').innerHTML=names.flatMap((team,t)=>team.members.map((m,k)=>{
      const i=t*2+k,v=stats[i],f=Math.round(load?.[i]||0);return `<div class="md-person"><div class="md-person-name"><i class="md-dot ${t?'away':''}"></i><b>${t?'B':'A'}${k+1}</b> ${esc(m.name)} <small>${esc(m.role||'')}</small></div><div class="md-person-load"><span id="qLoadText${i}">负荷 ${f}/75</span><progress id="qLoad${i}" max="75" value="${f}"></progress></div><small>击球 ${v.hits} · 跑动 ${v.distance.toFixed(0)}m · 制胜 ${v.winners} · 失误 ${v.errors}</small></div>`;})).join('');
    const sec=list.reduce((s,x)=>s+x.duration,0),shots=list.reduce((s,x)=>s+x.shots,0);
    const won=[0,0];for(const point of list)won[point.winner]++;
    
    $('quickMetrics').textContent=list.length?`${list.length} 分 · A/B 得分率 ${(100*won[0]/list.length).toFixed(1)}% / ${(100*won[1]/list.length).toFixed(1)}% · ${(shots/list.length).toFixed(1)} 拍/回合 · ${(sec/list.length).toFixed(1)} 秒/回合`:'三局两胜 · 每局 15 分';
    $('qA').disabled=$('qB').disabled=!!rally||!!skipMode;
    $('qAuto').disabled=!!skipMode||!!(game.done&&finished);
    for(let i=0;i<2;i++)for(const [key] of SmashMD.tacticFields)$('qTactic-'+key+'-'+i).disabled=!!skipMode;
    $('mdReplay').disabled=!finished||!!skipMode||rally?.events.at(-1)?.outcome==='net';$('qNew').disabled=!!skipMode;
    for(const key of ['qInterval','qGame','qFinish'])$(key).disabled=!!skipMode||!!(game.done&&finished);
    $('qAuto').checked=auto;
    $('mdGo').disabled=!!skipMode||!!(game.done&&finished);
    $('mdGo').textContent=!rally?'开始第一分':finished?(game.done?'全场结束':'下一分'):paused?'继续播放':'暂停';
    if(!rally){const f=SmashMD.service(game.server,game.score,game.right),ps=names.flatMap(t=>t.members);
      $('quickLine').textContent=ps[f.hitter].name+' 发球　→　'+ps[f.receiver].name+' 接发';
      $('quickShots').textContent='比赛开始后显示击球人与球路。';}
  }
  function next(){
    const players=teams().map((p,i)=>({name:p.name,attrs:p.attributes,raw:p.attributes,members:p.members.map(m=>({...m,attributes:Object.fromEntries(Object.entries(p.attributes).map(([k,v])=>[k,m.attributes?.[k]??v+Math.max(-Math.min(v-35,99-v),Math.min(Math.min(v-35,99-v),m.delta?.[k]||0))]))})),chemistry:p.chemistry||{seam:70,rotation:70,coverage:70,linkage:70},
      style:styleLabels[p.synthetic_archetype]||'均衡',coach:readCoach(i)}));
    const seed=(game.seed+Math.imul(game.total,0x9e3779b1))>>>0;
    rally=SmashMD.point({...game,seed,matchSeed:game.seed,players,detail:true});clock=-.21;tick=0;lastPaint='';
    game.right=rally.nextRight;game.server=rally.winner;game.games=rally.gamesAfter.slice();game.score=rally.nextScore.slice();
    game.strain=rally.strain;game.carry=rally.carry;game.memberLoad=rally.memberLoad;game.tacticalState=rally.tacticalState;
    game.total++;game.done=rally.matchEnd;
    if(rally.gameEnd){game.history.push(rally.scoreAfter.slice());game.interval_done=false;if(!game.done)game.ends^=1;}
    else if(rally.interval){game.interval_done=true;if(rally.game===3)game.ends^=1;}
    const members=Array.from({length:4},()=>({hits:0,distance:0,winners:0,errors:0}));
    let adjustments=0,unresolved=0;
    for(const e of rally.events){members[e.hitter].hits++;e.memberDistance.forEach((d,i)=>members[i].distance+=d);
      if(e.terminal==='winner')members[e.hitter].winners++;else if(e.terminal?.endsWith('_error'))members[e.hitter].errors++;
      adjustments+=e.coordination?.adjustments||0;unresolved+=e.coordination?.unresolved||0;}
    book.push({winner:rally.winner,shots:rally.events.length,duration:rally.duration,members,adjustments,unresolved});
  }
  function repaint(){
    if(!game||!$('quickScore'))return;
    const m={a:0,b:1,event_id:'MD-EXHIBITION',ends:game.ends,server:game.server,score:game.score,
      service_right:game.right,body_profiles:teams().map(p=>({members:p.members}))};
    if(!rally){spatialArena.draw(m,null,null,0,game.ends,false,null,0);return;}
    const done=clock>=rally.duration,last=rally.events.at(-1);
    const e=rally.events.find(q=>clock<q.time+q.duration)||last;
    const t=clampClock(clock-e.time,clock<0?-.21:0,e.duration);
    spatialArena.draw(m,rally,e,t,rally.ends,done,null,done?.45:0);
    const key=rally.number+'/'+e.n+'/'+done;
    if(key!==lastPaint) {
      lastPaint=key;const name=id=>rally.bodyProfiles[id].name;
      $('quickShots').innerHTML=rally.events.slice(0,e.n).map(q=>`<div><small>${q.n}</small><span>${esc(name(q.hitter))}</span><b>${SmashMD.eventLabel(q)}</b></div>`).join('');
      $('quickShots').scrollTop=$('quickShots').scrollHeight;
      $('quickLine').textContent=done?`${teams()[rally.winner].name}${rally.matchEnd?' 赢得全场':rally.gameEnd?' 赢得本局':' 得分'} · ${rally.reason} · ${rally.events.length} 拍 / ${rally.duration.toFixed(2)} 秒`:
        `第 ${e.n} 拍 · ${name(e.hitter)} · ${SmashMD.eventLabel(e)} · 离拍 ${Math.round((e.launchSpeed??(spatialKmh(e.ball,0)/3.6))*3.6)} km/h${Number.isFinite(e.incomingSpeed)?` / 来球 ${Math.round(e.incomingSpeed*3.6)} km/h`:""}　｜　A 组 ${SmashMD.forms[e.formation[0]]} / B 组 ${SmashMD.forms[e.formation[1]]}${SmashMD.comboLabel(e)?' · '+SmashMD.comboLabel(e):''}`;
      if(!done&&clock>=0){matchAudio.hit(e);const values=e.n===1?rally.memberFatigueStart:rally.events[e.n-2].memberFatigue;values?.forEach((f,i)=>{$('qLoadText'+i).textContent='负荷 '+Math.round(f)+'/75';$('qLoad'+i).value=f;});}
    }
  }
  const clampClock=(v,a,b)=>Math.max(a,Math.min(b,v));
  function animate(now){
    if(!game||paused)return;
    if(tick)clock=Math.min(rally.duration,clock+Math.min(.12,(now-tick)/1000)*speed);
    tick=now;repaint();if(clock>=rally.duration){paused=true;status();if(auto&&!game.done&&!rally.interval&&!rally.gameEnd){next();paused=false;status();frame=requestAnimationFrame(animate);}return;}
    frame=requestAnimationFrame(animate);
  }
  function toggle(){
    if(!game||skipMode)return;
    matchAudio.unlock();
    if(!rally||clock>=rally.duration){if(game.done)return;next();paused=true;}
    paused=!paused;tick=0;status();cancelAnimationFrame(frame);if(!paused)frame=requestAnimationFrame(animate);
  }
  function replay(){if(skipMode||!rally||clock<rally.duration||rally.events.at(-1)?.outcome==='net')return;auto=false;clock=-.18;tick=0;lastPaint='';paused=false;status();frame=requestAnimationFrame(animate);}
  function setAuto(v){if(skipMode)return;auto=v;if(v&&(!rally||clock>=rally.duration)&&!game.done)toggle();}
  function skip(mode){
    if(skipMode||!game||game.done&&clock>=rally.duration)return;
    cancelAnimationFrame(frame);paused=true;auto=false;skipMode=mode;
    // The current point is already computed. Count it once, then batch points.
    const wasPlaying=rally&&clock<rally.duration;
    if(rally)clock=rally.duration;
    const target=()=>game.done||(mode==='game'&&rally?.gameEnd)||(mode==='interval'&&(rally?.interval||rally?.gameEnd));
    // A previously completed interval is not the next interval.
    let advance=true;
    if(rally&&(game.done||(wasPlaying&&target())))advance=false;
    status();
    function batch(){if(!game||!skipMode)return;
      for(let j=0;j<4&&advance&&!game.done;j++){next();clock=rally.duration;if(target()){advance=false;break;}}
      if(!advance||game.done){skipMode=null;status();repaint();return;}
      $('quickLine').textContent=`正在结算 · 已完成 ${game.total} 分`;
      frame=requestAnimationFrame(batch);
    }
    frame=requestAnimationFrame(batch);
  }
  function restart(){if(skipMode)return;if(game?.total&&!game.done&&!confirm('结束当前对局并重新开始？'))return;open();}
  function exitGame(){
    if(skipMode)return;
    if(location.protocol==='file:'){modal('启动组合生涯','<p>请通过 GitHub Pages 部署后的网址打开游戏。完整生涯需要联网。</p>');return;}
    cancelAnimationFrame(frame);game=null;rally=null;skipMode=null;spatialArena.setCamera('low');if(!preview.length){location.reload();return;}render();
  }
  return {open,choose,toggle,replay,repaint,skip,restart,setAuto,camera(v){spatialArena.setCamera(v);repaint();},rate(v){speed=v;},exitGame};
})();
