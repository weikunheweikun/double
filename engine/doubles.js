/* SMASH MD 3.3. A point is resolved from the four movement paths and one shuttle.
   Team IDs 0/1 are used by the career. Court IDs are A1,A2,B1,B2 (0..3). */
(function (P) {
  'use strict';
  const {cl, pt, dist, depth, local, norm, rng, ballAt, crossAt, airPredict,
    motionStart, motionShape, motionPlan, pathState, mobility} = P;
  const width = 3.05, half = 6.70, serviceDepth = 5.94;
  // Landing lines do not restrict footwork: use the rendered run-off.
  const rearRunoff=1.15, sideRunoff=.55;
  const rootLimit=(side,q)=>pt(cl(q.x,side===0?-rearRunoff:half+.09,side===0?half-.09:2*half+rearRunoff),cl(q.y,-width-sideRunoff,width+sideRunoff));
  const teamOf = id => id >> 1;
  const pair = team => [2 * team, 2 * team + 1];
  const signOf = side => side === 0 ? 1 : -1;
  const netHeight = y => 1.524 + .026 * Math.min(1, Math.abs(y) / width);
  const down = ['smash', 'half', 'kill'];
  // MD-specific parameters. Speed is an instantaneous physical ceiling, not
  // the average speed across a match; these are gameplay calibration values.
  const MD_PHYS=Object.freeze({speed:1.045,acceleration:1.08,braking:1.06,smash:108,half:77,kill:77,drive:66,push:44,lift:76});
  function mdMobility(p,f){
    const m=mobility(p,f);
    return {...m,mdRunoff:true,mdAthlete:true,v:Math.min(7.1,m.v*MD_PHYS.speed),acc:m.acc*MD_PHYS.acceleration,
      brakeScale:m.brakeScale*MD_PHYS.braking,jumpCeiling:cl(.54+(p.attrs['爆发力']-85)*.006-f*.0018,.38,.68),maxZ:2.94+m.body.heightDelta+cl((p.attrs['爆发力']-85)*.005-f*.0018,-.12,.09)};
  }
  // Incoming velocity at the racket, not the opponent's launch speed.
  // Fast returns are harder to cushion when late or stretched. This modifies
  // contact quality once and the set of preferred shots, not player attributes.
  function receiveDemand(speed,h,slack,geometry,defense){
    const pace=cl((speed-8)/18,0,1),late=cl(1-slack/.24,0,1),stretch=cl(((geometry?.extension??.8)-.72)/.28,0,1);
    const control=cl(.48*(1-late)+.24*(1-stretch)+.28*cl(.682+(defense-85)/38,0,1),0,1);
    const pressure=pace*(1-.66*control)*cl(1.10-(h-.5)*.13,.72,1.12);
    return {speed,pace,control,pressure};
  }
  const raised = ['lift', 'clear', 'long'];
  const labels = {short:'反手短发',long:'反手偷后场',drive:'平抽',push:'推中场',lift:'挑后场',
    net:'搓放网前',kill:'封网扑球',smash:'后场重杀',half:'点杀',drop:'吊球',block:'接杀挡网',clear:'高远球'};
  const forms = {attack:'前后进攻',defend:'并排防守',flat:'中场平抽',serve:'发接发'};
  const baseKind = k => k === 'push' ? 'drive' : k;
  function attackChance(h,d,geometry,frontOfBody,special){
    if(special)return null;
    if(d<2.85&&h>=1.77+.075*d&&frontOfBody>-.25)return 'kill';
    if(d>=2.55&&h>=2.08&&!geometry?.back&&frontOfBody>-.23)return 'smash';
    return null;
  }
  function inCourt(p, side) {
    const d = depth(side,p);
    return d >= -1e-7 && d <= half+1e-7 && Math.abs(p.y) <= width+1e-7;
  }
  function legalServe(p, side, serverYSign) {
    const d = depth(side,p);
    return inCourt(p,side) && d >= 1.98-1e-7 && d <= serviceDepth+1e-7 && p.y*serverYSign <= 1e-7;
  }
  function service(server, score, right=[0,0]) {
    const court = score[server] % 2;
    return {hitter:2*server+(right[server]^court), receiver:2*(server^1)+(right[server^1]^court), court};
  }
  function positions(server, score, ends, right=[0,0]) {
    const {hitter,receiver,court}=service(server,score,right), lane=court ? -1 : 1, pos=[];
    for (let id=0;id<4;id++) {
      const side=teamOf(id)^ends;
      if (id===hitter) pos[id]=local(side,2.18,lane*.53);
      else if (id===receiver) pos[id]=local(side,2.22,lane*.79);
      else pos[id]=local(side,teamOf(id)===server?4.35:4.42,-lane*.86);
    }
    return pos;
  }
  function afterPoint(right,server,winner,gameEnd) {
    if (gameEnd) return [0,0];
    const next=right.slice();
    if (server===winner) next[server]^=1;
    return next;
  }
  function pick(r, options) {
    const a=Object.entries(options);
    let toss=r()*a.reduce((s,x)=>s+x[1],0);
    for (const [kind,w] of a) if ((toss-=w)<=0) return kind;
    return a.at(-1)[0];
  }
  // All MD attributes are normalized once on entry; technical proficiency and
  // precision have separate roles. Do not reuse the singles execution blend.
  const TECH={short:[['网前技术',.75],['拉吊控球',.25]],long:[['后场技术',.65],['拉吊控球',.35]],
    smash:[['杀球进攻',.65],['后场技术',.35]],half:[['杀球进攻',.55],['拉吊控球',.45]],
    drop:[['拉吊控球',.65],['后场技术',.35]],clear:[['后场技术',.70],['拉吊控球',.30]],
    drive:[['拉吊控球',.55],['防守能力',.45]],push:[['网前技术',.55],['拉吊控球',.45]],
    kill:[['网前技术',.65],['杀球进攻',.35]],net:[['网前技术',.85],['拉吊控球',.15]],
    lift:[['防守能力',.65],['后场技术',.35]],block:[['防守能力',.70],['网前技术',.30]]};
  const tech=(p,k)=>TECH[k].reduce((v,[a,w])=>v+p.attrs[a]*w,0);
  // Role aptitude is a relative specialty, not another CA bonus. The same
  // attributes are used by actual strokes; a role is a preference, not a lock.
  function roleAptitude(p){
    const a=p.ratingRaw||p.attributes||p.attrs;
    const front=.48*a['网前技术']+.20*a['接发球']+.13*a['灵活性']+.10*a['判断与预判']+.09*a['击球稳定性'];
    const rear=.44*a['杀球进攻']+.28*a['后场技术']+.12*a['爆发力']+.10*a['拉吊控球']+.06*a['体能耐力'];
    return {front,rear,bias:front-rear};
  }
  function rolePreference(ps,id){if(Number.isFinite(ps[id].rolePreference))return ps[id].rolePreference;return cl((roleAptitude(ps[id]).bias-roleAptitude(ps[id^1]).bias)/28,-1,1);}
  const roleWeight=c=>c?.roles==='flexible'?0:c?.roles==='specialist'?1.3:1;
  const disruptWeight=c=>c?.disrupt==='space'?0:c?.disrupt==='rotate'?1.40:1;
  // Estimate who is likely to cover a prospective short/deep corridor from
  // current positions. This never accesses the subsequent intercept result.
  function roleDisruption(kind,side,from,q,opponents,pos,ps,p,coach){
    if(!ps||!p||opponents.length!==2||!disruptWeight(coach))return 0;
    const short=['drop','net','block'].includes(kind),deep=['lift','clear','push','drive'].includes(kind);
    if(!short&&!deep)return 0;
    const os=side^1,d=depth(os,q),[a,b]=opponents;
    const preference=rolePreference(ps,a);
    if(Math.abs(preference)<.12)return 0;
    const front=preference>0?a:b,rear=front^1;
    // Flat balls are intercepted before their landing point; high lifts are
    // usually taken in the rear court, rather than at their net crossing.
    const interceptDepth=short?cl(d+.20,.70,2.40):raised.includes(kind)?cl(d-.85,4.1,5.9):cl(d-1.5,2.55,4.95);
    const frac=cl((depth(side,from)+interceptDepth)/(depth(side,from)+d),.28,1);
    const q0=pt(local(os,interceptDepth,0).x,from.y+(q.y-from.y)*frac);
    const eta=id=>dist(pos[id],q0)/(cl(4.3+(ps[id].attrs['移动速度']-85)*.035,3,5.4))+.005*(85-ps[id].attrs['判断与预判']);
    const wrong=short?rear:front,right=wrong^1;
    const likely=1/(1+Math.exp(cl((eta(wrong)-eta(right))*8,-12,12)));
    const travel=dist(pos[wrong],q0);
    const awareness=cl((p.attrs['战术意识']-55)/30,.15,1.20);
    // Do not feed a comfortable overhead to a strong rear attacker merely
    // to move the other player. High clears/lifts get a much smaller bonus.
    const risk=raised.includes(kind)?.38:short?1:.72;
    return disruptWeight(coach)*awareness*risk*Math.abs(preference)*(1.65*(likely-.5)+.16*likely*cl(travel-1,0,3));
  }
  // Personal CA summarizes the same weighted attributes as the career. Compress
  // baseline sensitivity while preserving independent specialty contrasts; no outcome odds.
  const SPECIALTY_SCALE=.75;
  // Monotone, diminishing returns at the elite end; unlike the previous
  // quadratic this retains a strictly positive slope all the way to CA 99.
  const overallRating=ca=>.230*(ca-85);
  const personalCA=raw=>P.ATTR.reduce((v,k,i)=>v+raw[k]*(i<7?.45/7:i<12?.35/5:.20/4),0);
  const formSkills=new Set(P.ATTR.slice(0,9).concat(['灵活性']));
  function memberRatings(team,member){
    const source=team.raw??team.attributes??team.attrs??{};
    return Object.fromEntries(P.ATTR.map(k=>{
      const base=cl(source[k]??85,35,99), limit=Math.min(base-35,99-base);
      return [k,cl(member.attributes?.[k]??member.attrs?.[k]??(base+cl(member.delta?.[k]||0,-limit,limit)),35,99)];
    }));
  }
  function profileFor(team,member,form=0){
    const raw=memberRatings(team,member),attrs={},ca=personalCA(raw);
    const source=team.raw??team.attributes??team.attrs??{};
    for(const k of P.ATTR){
      const base=cl(source[k]??85,35,99);
      const common=team.formAdjustment??((team.raw&&team.attrs?.[k]!=null?team.attrs[k]:base)-base);
      attrs[k]=cl(85+overallRating(ca)+SPECIALTY_SCALE*(raw[k]-ca)+form+(formSkills.has(k)?cl(common,-15,10):0),35,99);
    }
    return {...member,attrs,raw:{...attrs},physicalRaw:{...attrs},ratingRaw:raw,personalRating:ca,matchForm:form};
  }
  // Coordination is separate from shot execution. 70 is the migration/quick-play baseline.
  const CHEM_KEYS=['seam','rotation','coverage','linkage'];
  function coordinationProfile(team,players){
    const c=team.chemistry?.values??team.chemistry??{};
    const values=Object.fromEntries(CHEM_KEYS.map(k=>[k,cl(Number.isFinite(c[k])?c[k]:70,0,100)]));
    const avg=k=>players.reduce((sum,p)=>sum+p.physicalRaw[k],0)/2;
    const skills={seam:.55*avg('判断与预判')+.45*avg('战术意识'),rotation:.65*avg('战术意识')+.35*avg('判断与预判'),coverage:.55*avg('判断与预判')+.45*avg('战术意识'),linkage:.70*avg('战术意识')+.30*avg('判断与预判')};
    const factors=Object.fromEntries(CHEM_KEYS.map(k=>[k,cl(1+(values[k]-70)*.010+(skills[k]-85)*.006,.35,1.50)]));
    return {values,factors};
  }
  function coverDelay(p,c){
    // Individual visual reaction remains in mobility; this is communication/assignment latency only.
    return cl(.11*(1-c.coverage)+.08*(1-c.rotation)+.0015*(85-p.physicalRaw['战术意识']),-.055,.23);
  }
  function receptionSkill(p,kind,h,d){
    if(kind==='short'||kind==='long')return .65*p.attrs['接发球']+.35*p.attrs['判断与预判'];
    if(down.includes(kind))return .65*p.attrs['防守能力']+.35*p.attrs['判断与预判'];
    if(raised.includes(kind)&&h>1.9)return .6*p.attrs['后场技术']+.4*p.attrs['杀球进攻'];
    return .55*p.attrs[d<2.5?'网前技术':'拉吊控球']+.45*p.attrs['击球稳定性'];
  }
  function decisionSpread(p){return cl(1.35*Math.exp((85-p.attrs['战术意识'])*.040),.72,2.7);}
  function pointPressure(p){return p.keyPoint?cl(Math.exp((85-p.attrs['抗压能力'])*.014),.82,1.22):1;}
  const tacticFields=[["serve","发球布置",{"auto":["混合发球","以短发为主，偶尔偷后场"],"short_t":["短发内角","压缩接发角度，准备第三拍"],"short_wide":["短发外角","拉开接发球员，搭档保护中路"],"flick":["偷后场变化","增加后场偷发，仍以短发为主"]}],["receive","接发抢攻",{"auto":["见高就扑","可下压必下压，其余按来球处理"],"push":["推压中后场","非扑杀机会优先低平推抽"],"net":["抢网逼挑","低位优先搓放逼对手起球"]}],["third","第三拍衔接",{"auto":["自主续攻","根据第二拍高度继续抢主动"],"press":["第三拍平压","不能直接扑杀时优先推抽压迫"],"net":["第三拍抢网","低位优先网前组织，搭档守后场"]}],["attack","连续下压落点",{"auto":["自主寻弱点","结合部、追身及空当综合选择"],"weak":["重点压制弱防守","优先重杀防守较弱的球员，兼顾可行线路与空当"],"seam":["压两人结合部","连续下压中间责任区"],"body":["追身压迫","针对接杀球员身体及持拍侧"],"straight":["直线下压","优先直线，缩短球路并方便封网"],"member1":["集中压制对方1号","可行时集中打对方1号防区"],"member2":["集中压制对方2号","可行时集中打对方2号防区"]}],["defense","接杀分球",{"auto":["自主分球","避开封网，不能反击则挑球"],"split":["斜线挡网","优先避开对手网前封锁侧"],"drive":["平抽反击","有低平出球条件时优先反抽推压"],"deep":["高深挑球解围","低位被动时优先挑深，争取双人恢复"]}],["cover","前场封锁",{"auto":["随球封网","根据己方下压线路与搭档站位覆盖"],"straight":["重点封直线","前场向预期直线回球侧适度移动"],"middle":["重点封中路","优先保护结合部和平抽通道"],"tight":["前压封扑","更靠近球网，但身后空当增加"]}],["transition","平抽攻防转换",{"auto":["动态分工","根据触球点自动保持前后或并排"],"press":["抢前半步","平抽相持时前位球员提前压迫，搭档保护后方"],"hold":["并排保护","平抽时保持更均衡的左右覆盖，不放弃下压机会"]}]];
  tacticFields.push(["roles","己方前后场轮转",{"auto":["专长与站位兼顾","有机会时让重杀型球员守后场、网前型球员守前场"],"specialist":["优先发挥专长","安全可达时更积极组织前后场轮转"],"flexible":["就近灵活轮转","优先当前站位和接球条件，不额外偏好专项分工"]}], ["disrupt","破坏对方阵型",{"auto":["自主寻找错位","结合空当与对手专长选择前后场球路"],"rotate":["主动制造错位","利用挡网、吊球、推后场迫使对方换位"],"space":["常规空当优先","不额外追求对手前后场错位"]}]);
  // Bounded, match-local observations. The four cells per family are indexed
  // by opponent member (0/1), plus aggregate evidence. No scores or future ball.
  const AI_STRENGTH=.65;
  const aiFamily=k=>down.includes(k)?'press':['net','drop','block'].includes(k)?'short':['drive','push'].includes(k)?'flat':raised.includes(k)?'reset':null;
  const AI_FAMILIES=['press','short','flat','reset'];
  function aiMemory(old){
    const clean=v=>({n:cl(Number(v?.n)||0,0,32),sum:cl(Number(v?.sum)||0,-(cl(Number(v?.n)||0,0,32)),cl(Number(v?.n)||0,0,32))});
    return Object.fromEntries(AI_FAMILIES.map(k=>[k,{all:clean(old?.[k]?.all),members:[0,1].map(i=>clean(old?.[k]?.members?.[i]))}]));
  }
  function aiObserve(memory,kind,receiver,reward){
    const family=aiFamily(kind);if(!family)return;
    const add=v=>{if(v.n>=32){v.n*=.94;v.sum*=.94;}v.n++;v.sum+=cl(reward,-1,1);};
    add(memory[family].all);if(receiver!=null)add(memory[family].members[receiver%2]);
  }
  const aiValue=v=>v?v.sum/(10+v.n):0; // shrink noisy early observations
  const aiAwareness=p=>cl((p.attrs['战术意识']-55)/35,.20,1.2);
  // Plans describe an intended follow-up, not a predetermined shot sequence.
  // A plan can live for at most three own contacts and cannot cross a rally.
  function aiStart(kind,quality,contact,side,from,aim,id,ps){
    if(quality<.65||contact?.special)return null;
    const family=aiFamily(kind);if(!family||family==='reset')return null;
    const mode=family==='press'?'press':family==='short'?'short':'flat';
    return {mode,stage:1,lane:aim.y,actor:id,remaining:2};
  }
  function aiNext(plan,reply,quality,contact){
    if(!plan||plan.remaining<1||quality<.57||contact?.special)return null;
    if(down.includes(reply)&&quality<.79)return null;
    return {...plan,reply};
  }
  function aiPlanWeight(plan,k,prev,h,d,quality){
    if(!plan||quality<.62)return 0;
    if(raised.includes(prev))return down.includes(k)&&h>1.9?.25:0;
    if(plan.mode==='press')return (['kill','push','drive'].includes(k)&&d<3.3&&h>1.32)?.25:k==='net'&&d<2.4?.16:0;
    if(plan.mode==='short')return ['push','drive','kill'].includes(k)&&h>1.25?.23:k==='net'&&d<2.5?.12:0;
    return ['drive','push','half'].includes(k)&&h>1.25?.18:k==='block'&&down.includes(prev)?.10:0;
  }
  function aiTargetBonus(memory,plan,kind,side,from,q,opponents,pos,profiles,p,coach,quality){
    if(coach.ai==='off'||quality<.58||!p||!profiles)return 0;
    const f=aiFamily(kind);if(!f||f==='reset')return 0;
    if(down.includes(kind)&&!['auto','weak'].includes(coach.attack))return 0;
    const os=side^1,d=depth(os,q);
    const eta=opponents.map(id=>{const z=pos[id],v=profiles[id].attrs['移动速度'];
      const dep=f==='short'?cl(d+.2,.6,2.5):cl(depth(os,z),1.5,d);
      const frac=cl((depth(side,from)+dep)/Math.max(.1,depth(side,from)+d),.25,1);
      return Math.hypot(depth(os,z)-dep,z.y-(from.y+(q.y-from.y)*frac))/cl(4.3+(v-85)*.035,3,5.4);});
    const prob=1/(1+Math.exp(cl((eta[0]-eta[1])*7,-10,10)));
    let learn=0;
    if(coach.ai==='auto'&&memory){const cells=memory[f].members;learn=.55*(prob-.5)*(aiValue(cells[0])-aiValue(cells[1]));}
    // After a successful pressure/short setup, favour a feasible continuation
    // into a different open corridor; avoid an automatic repeated body shot.
    const change=plan&&plan.stage>=2&&plan.reply&&!raised.includes(plan.reply)? .10*cl(Math.abs(q.y-plan.lane)/2,0,1):0;
    return AI_STRENGTH*aiAwareness(p)*(learn+change);
  }
  const tacticDefault=()=>({...Object.fromEntries(tacticFields.map(([k])=>[k,'auto'])),ai:'auto'});
  function normalizeTactics(input={}) {
    const v=input||{}, out=tacticDefault();
    // Migrate meaningful legacy instructions only. Retired tempo/risk/recovery never stack.
    if(v.mode==='net'){out.receive='net';out.third='net';out.cover='tight';}
    if(v.mode==='attack'||v.pace==='fast'){out.receive='push';out.third='press';out.transition='press';}
    if(v.mode==='counter')out.defense='drive';
    if(['seam','body','member1','member2','weak'].includes(v.target))out.attack=v.target;
    if(v.serve==='short')out.serve='short_t';
    for(const [k,,opts] of tacticFields)if(Object.hasOwn(opts,v[k]))out[k]=v[k];
    return out;
  }
  const frontDepth=c=>c.cover==='tight'?1.30:1.70;
  const frontLane=(c,aim,from)=>cl(c.cover==='middle'?.38*aim.y+.19*from.y:c.cover==='straight'?.40*aim.y+.55*from.y:.46*aim.y+.24*from.y,-1.70,1.70);
  // One stage-specific multiplier; tactical instructions do not alter precision or attributes.
  function phaseWeight(c,k,n,prev,h,d,quality,special){
    if(special)return 1;
    if(n===1){
      if(c.receive==='push'&&['drive','push'].includes(k)&&h>1.08)return 1.95;
      if(c.receive==='net'&&k==='net'&&d<2.8)return 2.05;
    }else if(n===2){
      if(c.third==='press'&&['drive','push','half','smash'].includes(k)&&h>1.18)return 1.9;
      if(c.third==='net'&&['net','block'].includes(k)&&d<3.1)return 1.95;
    }else if(down.includes(prev)){
      if(c.defense==='split'&&k==='block')return 2.05;
      if(c.defense==='drive'&&['drive','push'].includes(k)&&h>.88)return 1.95;
      if(c.defense==='deep'&&k==='lift'&&(h<1.3||quality<.75))return 2.05;
    }
    return 1;
  }
  function stroke(r,p,coach,prev,h,d,quality,n,context={}) {
    if (!n) return r() < (['short_t','short_wide'].includes(coach.serve)?.035:coach.serve==='flick'?.26:.10) ? 'long':'short';
    let weights;
    const g=context.geometry, overhead=h>1.90 && d>2.15, rear=d>3.25;
    const frontOfBody=context.foot?(context.q.x-context.foot.x)*signOf(context.side):0;
    // Take a real high contact immediately, independent of tactical mode.
    // Threshold is a geometric envelope, NOT another accuracy or power penalty.
    const chance=attackChance(h,d,g,frontOfBody,context.special);
    if(chance)return chance;
    if (prev==='short') {
      weights={net:4.2,push:h>1.35?5.1:2.3,drive:h>1.40?2.4:.7,lift:1.45};
    } else if (overhead) {
      // Marginal or late overheads only: high, balanced contacts already
      // passed through the mandatory downward attack gate.
      weights={smash:!g?.back&&h>2.04&&d>2.55?32:0,half:!g?.back&&h>2.02?19:0,drop:14,clear:rear?12:5,drive:h<2.24?3:0};
    } else if (down.includes(prev)) {
      const demand=context.demand||{pressure:0,pace:0,control:1};
      // A hard low smash is normally lifted or returned under pressure;
      // a soft/slow or well-read smash can still be split or counter-driven.
      const stress=cl(demand.pressure,0,1),hard=demand.pace;
      weights={block:6.1*(1-.80*stress)*(1-.38*hard),lift:(h<.82?5.2:2.8)*(1+3.1*stress+1.0*hard),drive:(h>1.08?6.0:h>.84?2.5:.25)*(1-.72*stress),push:(h>1.25?1.4:0)*(1-.78*stress)};
    } else if (h>1.52 && d<2.8) {
      weights={drive:3.5,push:3.0,net:1.65,lift:.30};
    } else if (h<1.02 || (d<1.95 && h<1.40)) {
      weights={lift:4.2,net:d<2.30?3.3:.15,push:h>.85?.9:0,drive:h>.95?1.1:0};
    } else {
      weights={drive:3.7,push:2.5,lift:1.65,block:down.includes(prev)?1.2:0,net:d<2.4?2.0:0,half:h>2.03&&!g?.back?3.2:0};
    }
    const opponents=context.opponents||[], side=context.side, meanDepth=opponents.length?opponents.reduce((v,q)=>v+depth(side^1,q),0)/opponents.length:3.4;
    const rearCover=opponents.length?Math.max(...opponents.map(q=>depth(side^1,q))):4.0;
    const frontCover=opponents.length?Math.min(...opponents.map(q=>depth(side^1,q))):2.4;
    const chain=context.plan?.chain||0, combo=context.plan?.combo;
    const finishing=combo?.stage==='follow'&&combo.follow===context.id;
    const canPress=h>1.62&&!context.special;
    for (const k of Object.keys(weights)) {
      const skill=tech(p,k);
      if(n===2){
        if(raised.includes(prev)&&down.includes(k)&&h>1.85)weights[k]*=1.3;
        if(['net','block'].includes(prev)&&d<2.6&&['kill','net'].includes(k))weights[k]*=1.4;
        if(['drive','push'].includes(prev)&&['drive','push'].includes(k)&&h>1.05)weights[k]*=1.3;
      }
      weights[k]*=Math.exp((skill-82)*.033);
      if (down.includes(k)) weights[k]*=cl(.62+quality*.72,.62,1.33);
      if(k==='smash'&&g?.back) weights[k]*=.12;
      if(k==='half'&&g?.back) weights[k]*=.35;
      if(k==='drop') weights[k]*=cl(1+(meanDepth-3.15)*.32+chain*.11,.7,1.9);
      if(k==='clear') weights[k]*=cl(1+(4.35-rearCover)*.42+(1-quality)*1.3+(g?.back?.55:0),.42,2.4);
      if(k==='smash'&&context.partnerReady===false)weights[k]*=.90;
      if(k==='net'&&frontCover<1.85)weights[k]*=.75;
      if(k==='kill'&&h<1.78)weights[k]*=.15;
      if(g?.jump && k==='smash') weights[k]*=1.38;
      if(context.special) weights[k]*=({lift:d>2.6?3.1:1.6,block:3.4,net:1.8,drive:.45,push:.25}[k]||0);
      // Intrinsic combination continuation and one phase instruction are alternatives,
      // not repeated multiplicative bonuses for the same action.
      let chainWeight=1;
      if(combo?.stage==='follow'){
        if(combo.type==='rear_press'&&finishing&&d<3.0&&quality>.57&&!context.special&&((canPress&&['kill','half'].includes(k))||(h>1.38&&['drive','push'].includes(k))))chainWeight=1.65;
        if(raised.includes(prev)&&canPress&&k==='smash')chainWeight=1.45;
        if(combo.type==='take_net'&&finishing&&d<3.0&&['kill','push','net'].includes(k))chainWeight=1.40;
      }
      weights[k]*=Math.max(1+(chainWeight-1)*(context.plan?.coord?.linkage??1),phaseWeight(coach,k,n,prev,h,d,quality,context.special));
      if(coach.ai!=='off'&&!context.special&&n>1&&quality>.60){
        const family=aiFamily(k), mem=context.aiMemory;
        const learned=coach.ai==='auto'&&family&&family!=='reset'?.28*aiValue(mem?.[family]?.all):0;
        const planBonus=aiPlanWeight(context.aiPlan,k,prev,h,d,quality);
        const explicit=(n===2&&coach.third!=='auto')||(down.includes(prev)&&coach.defense!=='auto');
        if(!explicit)weights[k]*=1+AI_STRENGTH*aiAwareness(p)*cl(learned+planBonus,-.20,.30);
      }
      if(!context.special&&context.profiles&&context.rivals?.length===2&&quality>.55&&n>1&&['drop','net','block','push','drive','lift','clear'].includes(k)){
        const depthAim=['drop','net','block'].includes(k)?1.35:['lift','clear'].includes(k)?6.05:5.1;
        const start=context.q||local(side,d,0);
        const opportunity=Math.max(...[-2.35,0,2.35].map(y=>roleDisruption(k,side,start,pt(local(side^1,depthAim,0).x,y),context.rivals,context.positions,context.profiles,p,coach)));
        weights[k]*=1+.48*Math.max(0,opportunity);
      }
    }
    // If a dive has no legal weighted option, select a defensive lift.
    return Object.values(weights).some(w=>w>0)?pick(r,weights):'lift';
  }
  // Aim for a corridor defined by both defenders. The actual hit point, court
  // diagonal, dispersion and speed ceiling are applied before intercepting.
  function target(r,kind,side,from,pos,opponents,coach,serverSign,partner,contact=null,p=null,prev=null,n=0,profiles=null,adaptive=null) {
    const os=side^1, x=(d,y)=>pt(local(os,d,0).x,y);
    if (kind==='short') {const d=2.16+.24*r(),u=r(),v=r();return x(d,-serverSign*(coach.serve==='short_t'?.20+.38*v:coach.serve==='short_wide'?2.15+.45*v:u<.78?.18+.42*v:.85+1.05*v));}
    if (kind==='long') return x(5.53+.27*r(), -serverSign*(.45+1.85*r()));
    const bounds={smash:[3.15,5.55],half:[2.65,5.7],drop:[.72,2.12],clear:[5.6,6.45],
      drive:[4.1,6.35],push:[3.3,5.45],kill:[1.6,4.25],net:[.55,1.65],lift:[5.25,6.38],block:[.90,2.45]};
    const [lo,hi]=bounds[kind];let d=lo+(hi-lo)*r();
    if(kind==='kill')d=cl(d+.48*depth(side,from),2.0,5.6);
    // Deep rear-court smashes need a longer target corridor to cross the tape
    // at full pace. Mid-court high contacts can still hit steep, short winners.
    if(kind==='smash')d=cl(d+cl((depth(side,from)-3.4)*.42,0,1.15),3.15,6.30);
    if(kind==='lift'&&down.includes(prev))d=Math.max(d,5.55+.65*(contact?.demand?.pace||0));
    if(kind==='lift'&&down.includes(prev)&&coach.defense==='deep')d=5.95+.40*r();
    const [a,b]=opponents.map(i=>pos[i]), seam=(a.y+b.y)*.5, body=r()<.5?a.y:b.y;
    const wide=[-2.60,2.60].sort((y,z)=>Math.min(Math.abs(z-a.y),Math.abs(z-b.y))-Math.min(Math.abs(y-a.y),Math.abs(y-b.y)))[0];
    let lane;
    const attacking=down.includes(kind), defense=down.includes(prev)&&!attacking;
    const preferred=attacking?({'member1':a.y,'member2':b.y,'body':body,'seam':seam,'straight':from.y}[coach.attack]):undefined;
    {
      const aggressive=down.includes(kind)||['drive','push'].includes(kind), control=['drop','net','block'].includes(kind);
      const defenders=aggressive&&profiles?opponents.map((id,i)=>{
        const raw=profiles[id].ratingRaw||profiles[id].attrs, q0=i===0?a:b;
        // The weak defender is not necessarily the player with the lower CA.
        const response=down.includes(kind)?(.70*raw['防守能力']+.13*raw['判断与预判']+.10*raw['移动速度']+.07*raw['击球稳定性']):(.35*raw['防守能力']+.27*raw['接发球']+.23*raw['灵活性']+.15*raw['判断与预判']);
        const frac=cl((depth(side,from)+depth(os,q0))/(depth(side,from)+d),.30,1);
        return {id,q0,response,frac};
      }):null;
      const gap=defenders?Math.abs(defenders[0].response-defenders[1].response):0;
      const weak=defenders?(defenders[0].response<=defenders[1].response?0:1):0;
      // Invert the projected flight line, rather than aim at the defender's
      // current lateral coordinate on the landing plane. Include a modest
      // backhand/hip corridor, only if the geometry permits that direction.
      const extra=[];
      if(defenders&&gap>3){const q=defenders[weak], hand=profiles[q.id].handedness==='left'?-1:1;
        for(const offset of [-signOf(os)*hand*.90,signOf(os)*hand*.85])extra.push(cl(from.y+(q.q0.y+offset-from.y)/q.frac,-2.70,2.70));}
      const lanes=[seam,a.y,b.y,-2.55,2.55,from.y,...extra].map(v=>cl(v,-2.70,2.70));
      let best=-Infinity, bestDepth=d;
      const roleActive=profiles&&p&&Math.abs(rolePreference(profiles,opponents[0]))>=.12&&disruptWeight(coach)>0;
      const roleDepths=roleActive&&['drop','net','block','lift','clear','push','drive'].includes(kind)?[d,lo+.18*(hi-lo),hi-.15*(hi-lo)]:[d];
      const originalDepth=d;
      for(const candidateDepth of roleDepths)for(const y of lanes){
        d=candidateDepth;
        if(kind==='lift'&&down.includes(prev)&&d<originalDepth)continue;
        // Estimate pressure at the target zone, rewarding open lanes and seams.
        // A body shot is useful against side-by-side defence, not always the corner.
        const q=x(d,y),env=p&&P.strokeEnvelope(p,baseKind(kind),from,q,contact);
        if(env?.limited)continue;
        const da=dist(a,q),db=dist(b,q);
        const open=Math.min(da,db), bodyPressure=1-Math.min(1,Math.min(Math.abs(y-a.y),Math.abs(y-b.y))/.85);
        const seamPressure=1-Math.min(1,Math.abs(y-seam)/1.1);
        const straight=1-Math.min(1,Math.abs(y-from.y)/4);
        const align=partner&&['smash','half','drop','push','net','block'].includes(kind)?1-Math.min(1,Math.abs(partner.y-(.65*y+.35*from.y))/3.5):0;
        // Defensive distribution: avoid the opposing net player, especially when
        // blocking a smash or driving past an established front/rear pair.
        const netMan=depth(os,a)<depth(os,b)?a:b;
        const rearMan=netMan===a?b:a;
        const split=['block','drive','push','net'].includes(kind)&&depth(os,rearMan)-depth(os,netMan)>1.5;
        const netY=from.y+(y-from.y)*(depth(side,from)+Math.min(d,depth(os,netMan)))/Math.max(.1,depth(side,from)+d);
        const avoid=split?Math.min(2.7,Math.abs(netY-netMan.y))*(defense&&coach.defense==='split'&&kind==='block'?1.65:defense&&coach.defense==='drive'?.95:.35):0;
        const diagonal=defense&&coach.defense==='split'&&kind==='block'?Math.min(4,Math.abs(y-from.y))*.25:0;
        let exploit=0;
        if(defenders&&gap>3){
          const exposure=defenders.map(({q0,frac})=>{
            const laneY=from.y+(y-from.y)*frac;
            const lateral=Math.abs(laneY-q0.y);
            return Math.exp(-Math.abs(lateral-.72)*1.30-.48*Math.max(0,depth(os,q0)-d));
          });
          const awareness=cl((p.attrs['战术意识']-50)/35,.20,1.25);
          // Smooth saturation: a modest gap is a preference, not an order.
          // A fast smash is more useful against weak defence than a flat push.
          const emphasis=(kind==='smash'?1.0:down.includes(kind)?.80:.62)*(coach.attack==='weak'?1.30:1);
          exploit=1.15*(1-Math.exp(-Math.max(0,gap-3)/11))*awareness*emphasis*(exposure[weak]-.60*exposure[weak^1]);
        }
        const disruption=roleDisruption(kind,side,from,q,opponents,pos,profiles,p,coach);
        const learned=adaptive?aiTargetBonus(adaptive.memory,adaptive.plan,kind,side,from,q,opponents,pos,profiles,p,coach,adaptive.quality):0;
        // An instruction is a preference, not a forced landing point. Poor angles
        // and readily covered lanes can still lose to better options.
        const tactical=preferred===undefined?0:1.40*Math.exp(-Math.abs(y-preferred)/.82);
        const score=tactical+learned+disruption-.22*Math.abs(d-originalDepth)+exploit+.78*align+open*(aggressive?.46:control?.42:.72)+(aggressive?(kind==='smash'?.95:.70)*bodyPressure+(kind==='smash'?.70:.45)*seamPressure:.0)+(control?.95:.22)*straight+avoid+diagonal+r()*(p?decisionSpread(p):1.35);
        if(score>best){best=score;lane=y;bestDepth=d;}
      }
      d=bestDepth;
    }
    const raw=x(d,cl((lane??from.y)+(r()-.5)*.72,-2.86,2.86));
    if(!p)return raw;
    const envelope=P.strokeEnvelope(p,baseKind(kind),from,raw,contact);
    if(!envelope?.limited)return raw;
    // Prefer another legal lane at the intended depth before constraining an
    // impossible direction. The actual dispersed shot can still miss the court.
    const legalLanes=[raw.y,from.y,seam,a.y,b.y,-2.7,-1.35,0,1.35,2.7]
      .map(y=>x(d,cl(y,-2.86,2.86))).filter(q=>!P.strokeEnvelope(p,baseKind(kind),from,q,contact)?.limited)
      .sort((a,b)=>dist(a,raw)-dist(b,raw));
    if(legalLanes.length)return legalLanes[0];
    const alternate=[lo,hi,(lo+hi)*.5].flatMap(z=>[raw.y,from.y,seam,a.y,b.y,-2.7,-1.35,0,1.35,2.7].map(y=>x(z,cl(y,-2.86,2.86))))
      .filter(q=>!P.strokeEnvelope(p,baseKind(kind),from,q,contact)?.limited)
      .sort((a,b)=>dist(a,raw)-dist(b,raw));
    return alternate[0]||P.constrainAim(from,raw,envelope);
  }
  const heights={short:1.605,long:2.34,smash:1.71,half:1.74,drop:1.72,clear:3.40,
    drive:1.65,push:1.66,kill:1.635,net:1.68,lift:2.46,block:1.73};
  const speeds={short:13,long:43,smash:MD_PHYS.smash,half:MD_PHYS.half,drive:MD_PHYS.drive,push:MD_PHYS.push,kill:MD_PHYS.kill,drop:36,clear:75,net:17,lift:MD_PHYS.lift,block:30};
  // Solve the landing distance at a prescribed racket-exit speed, instead of
  // letting a fixed net height silently turn a full smash into a half smash.
  function fullSmash(from,h,ux,uy,d,speed,env){
    let lo=Math.max(-1.30,env?.elevationMin??-1.30),hi=-.025,best=null,error=Infinity;
    for(let j=0;j<13;j++){
      const angle=(lo+hi)*.5,v=speed*Math.cos(angle),vz=speed*Math.sin(angle);
      const b=airPredict(from,h,ux*v,uy*v,vz),e=dist(from,b.to)-d;
      if(Math.abs(e)<error){best=b;error=Math.abs(e);}
      if(e>0)hi=angle;else lo=angle;
    }
    return best;
  }
  function shotSigma(p,kind,quality){
    const skill=tech(p,kind), serve=kind==='short'||kind==='long';
    // One precision budget: stability controls dispersion only; contact quality
    // already includes emergency posture, so do not multiply special.spread again.
    const precision=.60*p.attrs['击球稳定性']+.40*skill;
    return (serve?.13:.19)*cl((1+(1-quality)*1.45)*Math.exp((85-precision)*.030)*pointPressure(p),.50,3.1);
  }
  function fly(r,kind,from,h,aim,p,quality,coach,fatigue,contact) {
    const skill=tech(p,kind),serve=kind==='short'||kind==='long';
    const sigma=shotSigma(p,kind,quality);
    const rawEnd=pt(aim.x+norm(r)*sigma,aim.y+norm(r)*sigma*.85);
    const env=P.strokeEnvelope(p,baseKind(kind),from,rawEnd,contact);
    const end=P.constrainAim(from,rawEnd,env);
    const d=Math.max(.01,dist(from,end)),ux=(end.x-from.x)/d,uy=(end.y-from.y)/d,netD=(half-from.x)/ux;
    // The same error budget is projected into vertical aim. A full smash
    // requires more precise angular control than a flat drive or safe clear.
    const vertical=serve?.26:kind==='smash'?.46:down.includes(kind)?.37:['drive','push'].includes(kind)?.30:.38;
    // A deliberate technical safety margin, not a second random error.
    const safeMargin=['short','net','block','drive','push','drop'].includes(kind)?cl((85-skill)*.0015,-.025,.05):0;
    const zAim=heights[kind]+safeMargin+(kind==='lift'?.10*(1-quality)+.32*(contact?.demand?.pressure||0):0)+norm(r)*sigma*vertical;
    // Power capacity and contact efficiency are distinct. Fatigue affects
    // mobility and power only, not a third direct penalty to accuracy.
    const power=.75*skill+.25*p.attrs['爆发力'];
    const cap=speeds[kind]*(contact?.special?.power||1)*(kind==='smash'&&contact?.geometry?.jump?1.05:1)*cl(.99+(power-85)*.008-fatigue*.0015,.66,1.12);
    if(kind==='smash'){
      let speed=cap*cl(.80+.17*quality,.80,.97);
      // Solve at the chosen launch speed. If the angle for the noisy landing
      // would hit the net, a deeper attack is allowed only as an intended
      // tactical aim before error, never as a reroll or a success guarantee.
      const nominal=P.constrainAim(from,aim,P.strokeEnvelope(p,kind,from,aim,contact));
      const idealD=dist(from,nominal),idealUx=(nominal.x-from.x)/idealD,idealUy=(nominal.y-from.y)/idealD;
      const baseClear=netHeight(from.y+(nominal.y-from.y)*Math.abs((half-from.x)/(nominal.x-from.x)))+.105;
      const maxD=Math.max(idealD,(depth(from.x<half?0:1,from)+6.24)/Math.max(.1,Math.abs(idealUx)));
      const clears=(d,v)=>(crossAt(fullSmash(from,h,idealUx,idealUy,d,v,env))?.z??0)>=baseClear;
      // When low or late, full power is physically incompatible with a legal
      // downward trajectory. Reduce intended power, not the random error.
      if(!clears(maxD,speed)){
        let lo=36,hi=speed;
        if(clears(maxD,lo)){for(let j=0;j<7;j++){const mid=(lo+hi)*.5;if(clears(maxD,mid))lo=mid;else hi=mid;}speed=lo;}
        else speed=Math.min(speed,Math.max(36,speed*.75));
      }
      let targetD=d;
      if(!clears(idealD,speed)){
        let l=idealD,u=maxD;
        for(let j=0;j<7;j++){const mid=(l+u)*.5;if(clears(mid,speed))u=mid;else l=mid;}
        targetD+=u-idealD;
      }
      const b=fullSmash(from,h,ux,uy,targetD,speed,env);
      const av=P.ballVelocity(b,0),angle=Math.atan2(av.z,Math.hypot(av.x,av.y));
      // One vertical aim error drawn above, expressed as an angular deviation.
      const adjusted=cl(angle+(zAim-heights[kind])*.045,env?.elevationMin??-1.30,-.025);
      const result=airPredict(from,h,ux*speed*Math.cos(adjusted),uy*speed*Math.cos(adjusted),speed*Math.sin(adjusted));
      if(env)result.strokeEnvelope={...env,actualAngle:Math.atan2(uy*env.sign*env.hand,ux*env.sign),actualElevation:adjusted};
      return result;
    }
    const flightClock=cl(P.AIR_LENGTH*Math.expm1(d/P.AIR_LENGTH)/cap,.12,2.35);
    const fast=down.includes(kind)||kind==='drive'||kind==='push';
    // Absolute apex limits in metres; a pressured defensive lift is deliberately higher.
    const liftMode=kind==='lift'?P.liftMode(quality,h,contact):null;
    const bounds={short:[1.90,1.25,72],long:[3.65,1.85,70],clear:[5.65,2.45,62],
      lift:liftMode==='defensive'?[6.60,2.65,75]:liftMode==='attacking'?[4.25,1.95,57]:[5.25,2.35,66],
      net:[2.25,1.35,82],block:[2.40,1.55,76],drop:[3.50,1.85,25],drive:[2.65,1.35,23],push:[2.55,1.40,23],half:[h,1.45,0],kill:[h,.95,0]};
    const [peak,maxT,maxAngle]=bounds[kind],limit={peak:Math.max(h,peak),angle:maxAngle*Math.PI/180};
    const minT=fast?Math.min(flightClock,maxT):.12;
    let fit=P.fitAir(d,h,netD,zAim,fast?flightClock:cl(d/9,.33,2.1),minT,maxT,fast,cap);
    if(!fast)fit=P.limitFit(fit,d,h,netD,minT,limit);
    // Labelled downward attacks must have a downward launch. A marginal one may hit the tape;
    // never silently turn the same attempt into an upward feed or reroll error.
    let vz=down.includes(kind)?Math.min(fit.vz,-.025*fit.vx):fit.vz;
    if(env){
      const upper=Math.min(limit.angle,P.envelope(baseKind(kind),h,liftMode).angle)*(1-env.verticalLoss);
      const angle=cl(Math.atan2(vz,fit.vx),env.elevationMin,down.includes(kind)?-.025:upper);
      vz=fit.vx*Math.tan(angle);
    }
    const v=Math.hypot(fit.vx,vz);
    // A stretched block cannot absorb all incident momentum. The residual
    // rebound changes exit speed, not a second dispersion or miss roll.
    const reboundFloor=kind==='block'&&contact?.demand?contact.demand.speed*(.26+.74*contact.demand.pressure):0;
    const scale=cl(Math.max(v,reboundFloor)/Math.max(.001,v),0,cap/Math.max(.001,v));
    const b=airPredict(from,h,ux*fit.vx*scale,uy*fit.vx*scale,vz*scale);
    if(env)b.strokeEnvelope={...env,actualAngle:Math.atan2(uy*env.sign*env.hand,ux*env.sign),actualElevation:Math.atan2(vz,fit.vx)};
    return b;
  }
  // Persist a plan across the opponent's reply; do not peek at that reply.
  function buildCombo(kind,side,id,from,aim,pos,ready,total,quality,coach,ps,coord){
    const d=depth(side,from),mate=id^1;
    if(ready[mate]-total>.45)return null;
    let type,front,rear;
    if(['smash','half','drop'].includes(kind)&&d>3.0){type='rear_press';front=mate;rear=id;}
    else if((['net','push','drive','kill'].includes(kind)&&d<3.05&&quality>.62)||(kind==='block'&&d<3.75&&quality>.58)){
      type='take_net';front=depth(side,pos[mate])+.55<depth(side,pos[id])?mate:id;
      const preferred=rolePreference(ps,id)>0?id:mate,other=preferred^1;
      const pref=rolePreference(ps,preferred)*roleWeight(coach)*(coord?.rotation??1);
      if(pref>.15&&ready[preferred]-total<.22&&depth(side,pos[preferred])<3.55&&depth(side,pos[preferred])-depth(side,pos[other])<1.25*pref&&Math.abs(pos[preferred].y-pos[other].y)>.95)front=preferred;
      rear=front^1;
    }
    else return null;
    const lane=frontLane(coach,aim,from);
    return {type,stage:'setup',first:id,follow:front,front,rear,lane,
      frontTo:pt(local(side,type==='rear_press'?frontDepth(coach):Math.min(1.55,frontDepth(coach)),0).x,lane),
      rearTo:pt(local(side,type==='rear_press'?cl(d-.55,4.45,5.75):4.80,0).x,cl(type==='rear_press'?.72*from.y+.28*aim.y:.38*from.y+.62*aim.y,-2.55,2.55))};
  }
  function nextCombo(combo,kind){
    if(!combo||combo.stage!=='setup')return null;
    if(raised.includes(kind))return {...combo,stage:'follow',follow:combo.rear,reply:kind};
    if(['block','net','push','drive','drop'].includes(kind))return {...combo,stage:'follow',follow:combo.front,reply:kind};
    return null;
  }
  // A common serve preparation is driven only by previously observed serves.
  // During recognition the receiver takes a small short-serve step; a flick
  // requires reading the launch and braking/reversing that actual momentum.
  function serveRead(pos,m,side,kind,history={},seed=0){
    const freq=(1+(history.flicks||0))/(10+(history.serves||0));
    // A receiver sometimes stays balanced or anticipates a flick. This choice
    // is made from prior observations and an independent seeded draw, not
    // from the actual service kind. Standing balanced also costs short-serve time.
    const balanced=rng((seed^0xb5297a4d)>>>0)()<cl(.10+freq*1.05+(.145-m.react)*1.2,.09,.68);
    const commit=balanced?.16:cl(1.10-1.75*freq,.35,.94), step=cl(m.react*.78,.075,.13);
    const read=kind==='long'?(balanced?cl(m.react+.025,.12,.23):cl(m.react+.115+.11*commit,.22,.37)):(balanced?step+.035:step);
    const acc=m.acc*.72*commit, direction=signOf(side), v=acc*step;
    // Coast until recognition, with the same initial step for short and flick.
    const advance=.5*acc*step*step+v*(read-step), end=rootLimit(side,pt(pos.x+direction*advance,pos.y));
    return {step,read,acc,direction,v,end,vel:pt(direction*v,0),from:pos,advance:dist(pos,end)};
  }
  function receivingPath(pos,foot,vel,m,side,t,start,prep=0,exit=0,prefix=null){
    const offset=prefix?.read||0;
    const plan=motionPlan(prefix?.end||pos,foot,prefix?.vel||vel,m,start.delay,side,t==null?null:Math.max(0,t-offset-prep),exit,start);
    if(!prefix)return plan;
    const end=t??(offset+plan.delay+plan.shape.total*plan.scale), nodes=[];
    const add=(u,x,y,vx,vy,d)=>{if(nodes.length&&u<=nodes.at(-1)[0]+1e-8)return;nodes.push([u,x,y,vx,vy,d]);};
    for(let u=0;u<Math.min(end,offset);u+=.015){const a=Math.min(u,prefix.step),d=.5*prefix.acc*a*a+prefix.v*Math.max(0,u-prefix.step);add(u,prefix.from.x+prefix.direction*d,prefix.from.y,prefix.direction*prefix.acc*a,0,d);}
    const sample=u=>{if(u<offset){const a=Math.min(u,prefix.step),d=.5*prefix.acc*a*a+prefix.v*Math.max(0,u-prefix.step);add(u,prefix.from.x+prefix.direction*d,prefix.from.y,prefix.direction*prefix.acc*a,0,d);}else{const q=pathState(plan,u-offset);add(u,q.pos.x,q.pos.y,q.vel.x,q.vel.y,prefix.advance+q.travel);}};
    for(let u=offset;u<end;u+=.015)sample(u);sample(end);
    return {model:5,smooth:true,nodes,from:{...pos},to:{...foot},origin:{...pos},initial:{...vel},mob:m,delay:offset+start.delay,readDelay:offset,serveRead:prefix.read};
  }
  // The controller selects one receiver from reachable contacts, not two
  // independent agents. Failed contacts retain a best-effort chase assignment.
  function intercept(ball,cross,ids,pos,vel,mob,ps,side,kind,teamPlan,ready,total,lastStroke,history,seed,focusLoad=[0,0,0,0]) {
    let best=null, movingBest=null, attempt=null;
    const serve=['short','long'].includes(kind);
    const prefixes=Object.fromEntries(ids.map(id=>[id,serve?serveRead(pos[id],mob[id],side,kind,history,seed):null]));
    const coord=teamPlan?.coord||{seam:1,rotation:1,coverage:1,linkage:1};
    // Predict the shared receiving zone from the shuttle path. Only contested balls
    // incur coordination latency; a clearly owned ball uses personal reaction alone.
    const preview=ballAt(ball,Math.min(ball.T-.007,cross.t+.20));
    const ambiguity=ids.length===2?cl(1-Math.abs(dist(preview,pos[ids[0]])-dist(preview,pos[ids[1]]))/1.65,0,1):0;
    const assignmentDelay=cl(.24*(1-coord.seam)*ambiguity+.08*(1-coord.rotation)*ambiguity,-.07,.18);
    const starts=ids.map(id=>{const p=prefixes[id];return motionStart(p?.end||pos[id],p?.vel||vel[id],mob[id],
      Math.max(0,ready[id]-total-(p?.read||0),p?0:cl(mob[id].react*(down.includes(kind)?1.03:raised.includes(kind)?.62:.87)+assignmentDelay,.045,.42)),side);});
    const mateStarts=Object.fromEntries(ids.map(id=>[id^1,motionStart(pos[id^1],vel[id^1],mob[id^1],Math.max(0,ready[id^1]-total,cl(mob[id^1].react*.64+coverDelay(ps[id^1],coord),.025,.36)),side)]));
    const stop=ball.T-.006;
    for(let t=Math.max(.075,cross.t+.004);t<stop;t+=.027) {
      const q=ballAt(ball,t),d=depth(side,q),incoming=P.ballVelocity(ball,t),incomingSpeed=Math.hypot(incoming.x,incoming.y,incoming.z);
      if(d<.07||d>half+rearRunoff+.40||Math.abs(q.y)>width+sideRunoff+.45||q.z<.105) continue;
      for(let j=0;j<ids.length;j++) {
        const id=ids[j],m=mob[id],s=starts[j],prefix=prefixes[id],offset=prefix?.read||0,top=m.maxZ;
        if(q.z>top) continue;
        const delta=dist(q,s.origin), arm=cl(m.reach*(1-.34*Math.max(0,q.z-1.65))+.19,.39,1.12);
        const rootAt=reach=>{const ratio=Math.min(1,reach/Math.max(.001,delta));return rootLimit(side,pt(q.x+(s.origin.x-q.x)*ratio,q.y+(s.origin.y-q.y)*ratio));};
        const mate=id^1, memory=lastStroke[id]?{...lastStroke[id],age:total+t-lastStroke[id].time}:null;
        const geometryAt=(foot,exit=0,jumpIntent=false)=>{
          const d=dist(s.origin,foot),shape=motionShape(d,m,exit),slack=Math.max(0,t-offset-s.delay-shape.total);
          const v=d>1e-5?Math.min(m.v,d/Math.max(.10,shape.total)*1.35)*cl(1-slack/.22,0,1):0;
          const approach=d>1e-5?pt((foot.x-s.origin.x)/d*v,(foot.y-s.origin.y)/d*v):pt(0,0);
          return P.contactGeometry(foot,q,side,jumpIntent?{...m,jumpIntent:true,jumpCeiling:cl(4.905*slack*slack,.25,m.jumpCeiling)}:m,approach,slack,memory);
        };
        function consider(foot,geometry,special=null,exit=0){
          if(!geometry?.feasible)return;
          const travel=dist(s.origin,foot),age=lastStroke[id]?total+t-lastStroke[id].time:Infinity,
            grip=special?0:P.gripChangeDelay(lastStroke[id],geometry.back,kind,q.z>1.9,age),
            // Ground lunges may finish in motion; grip preparation overlaps the
            // visual reading interval rather than adding a second stop.
            racketPrep=down.includes(kind)?cl((incomingSpeed-10)/20,0,1)*(.025+.035*cl((geometry.extension-.66)/.34,0,1)):0,
            prep=exit?Math.max(0,grip-s.delay,racketPrep*.70,special?special.pre*.45-s.delay:0):Math.max(special?.pre??(geometry.jump?geometry.flightTime*.50:0),grip,racketPrep),
            shape=motionShape(travel,m,exit),eta=offset+s.delay+shape.total+prep,slack=t-eta;
          const cover=coverTarget(side,foot,q,teamPlan,kind,special,id);
          const miss=Math.max(0,-slack)+.035*travel+.05*Math.max(0,.40-q.z);
          if(!special&&(!attempt||miss<attempt.miss))attempt={id,foot,q,t,start:s,prefix,cover,miss,exit};
          if(slack<0||exit&&(geometry.jump||t-offset-s.delay>shape.total*1.85+.001))return;
          // Re-evaluate the actual moving contact at the committed clock.
          if(exit){
            const path=motionPlan(prefix?.end||pos[id],foot,prefix?.vel||vel[id],m,s.delay,side,t-offset,exit,s);
            const at=pathState(path,t-offset),g=P.contactGeometry(at.pos,q,side,m,at.vel,Math.max(0,slack),memory);
            geometry=special?P.rescueGeometry(special.type,at.pos,q,side,m,g):g;
            if(!geometry?.feasible||geometry.jump)return;
          }
          const armSide=(q.y-foot.y)*signOf(side)*m.hand;
          const receiveBonus=serve?(ps[id].attrs['接发球']-85)*.0025:0;
          const personalRead=(receptionSkill(ps[id],kind,q.z,d)-85)*.002;
          const stretch=special?0:.09*cl((geometry.extension-.73)/.27,0,1);
          const demand=receiveDemand(incomingSpeed,q.z,slack,geometry,ps[id].attrs['防守能力']);
          const pressure=down.includes(kind)?demand.pressure:0;
          const repeated=down.includes(kind)||kind==='drive'||kind==='push'?focusLoad[id]:0;
          const defenceGap=ps[id^1].ratingRaw['防守能力']-ps[id].ratingRaw['防守能力'];
          const resilience=cl(1+defenceGap*.025,.70,1.65);
          const sustainedWeakness=(down.includes(kind)||kind==='drive'||kind==='push')?cl(defenceGap/26,0,1)*demand.pace*(.035+.09*cl(repeated/3,0,1)):0;
          const focusedStress=cl(repeated*.060*resilience,0,.26)+sustainedWeakness;
          // At fast defensive contacts, specific racket control under pace matters
          // beyond all-round CA. Zero for all-rounders; no team or score bias.
          const defendSpecialty=down.includes(kind)?cl((ps[id].ratingRaw['防守能力']-ps[id].personalRating)*.012,-.23,.16)*demand.pace:0;
          const quality=cl(.69+.24*Math.min(1,slack/.22)+.085*(q.z-1.2)-stretch+receiveBonus+personalRead+(armSide<-.20?-.045:0)-.39*pressure-focusedStress+defendSpecialty,.27,.98)*(special?.quality||1);
          const mateStart=mateStarts[mate];
          const coverTime=mateStart.delay+motionShape(dist(mateStart.origin,cover),mob[mate]).total;
          const gap=Math.max(0,coverTime-t);
          const clear=dist(foot,cover), crossing=dist(foot,pos[mate])<.95?.15:0;
          const role=teamPlan?.front===id?(d<2.65?.07:-.045):(d>3.4?.055:0);
          const isRaised=raised.includes(kind), frontOfBody=(q.x-foot.x)*signOf(side);
          const overheadAdvantage=isRaised&&q.z>1.90?(geometry.back?-.20:.21)+.30*(q.z-1.90)+.17*cl(frontOfBody/.45,0,1):0;
          const combo=teamPlan?.combo;
          const followBonus=combo?.stage==='follow'&&combo.follow===id&&((isRaised&&q.z>1.9&&!geometry.back)||(!isRaised&&d<3.0&&q.z>1.35))?.18:0;
          const chance=attackChance(q.z,d,geometry,frontOfBody,special);
          const frontChance=chance==='kill',rearChance=chance==='smash';
          const middle=ids.length===2&&Math.abs(pos[id].y-pos[mate].y)>1.2&&Math.abs(depth(side,pos[id])-depth(side,pos[mate]))<1.5&&Math.abs(q.y-(pos[id].y+pos[mate].y)*.5)<.60;
          // Tie-break only: central balls favor a feasible forehand without
          // changing its actual precision or ignoring a better backhand reach.
          const seamPriority=middle?((!geometry.back?.055:0)+.004*(receptionSkill(ps[id],kind,q.z,d)-85))*coord.seam:0;
          const initiative=(frontChance?.18:rearChance?.20:0)+(frontChance&&combo?.front===id?.16:0);
          const aptitude=rolePreference(ps,id),preferredRole=teamPlan?.roleWeight??1;
          const roleChoice=preferredRole*coord.rotation*aptitude*(frontChance?.32:rearChance?-.38:0);
          const value=roleChoice+quality+.22*Math.min(q.z,2.85)+overheadAdvantage+initiative-(isRaised?.51:.65)*t-.022*travel-crossing*(2-coord.seam)-.16*gap*(2-coord.coverage)-.14*Math.max(0,1.20-clear)*(2-coord.seam)+role*coord.rotation+followBonus*coord.linkage+seamPriority+(geometry.jump?(isRaised&&rearChance&&geometry.jumpHeight>=.25?1.20:.025):0)-(special?.type==='dive'?.10:0)-(exit?.012:0);
          const candidate={id,t,q,foot,quality,value,slack,prep:exit?0:prep,start:s,geometry,special,cover,prefix,exit,demand:down.includes(kind)?demand:null,speed:incomingSpeed};
          const slot=exit&&!special?movingBest:best;
          if(slot&&value<=slot.value)return;
          // The receiving root must remain reachable without crossing a partner
          // who is already carrying momentum from the previous stroke. Only
          // test candidates that could improve the current best score.
          const path=receivingPath(pos[id],foot,vel[id],m,side,t,s,candidate.prep,exit,prefix),mateMob=mob[mate],mateDelay=Math.max(.075,ready[mate]-total);
          const hold=motionPlan(pos[mate],mateStart.origin,vel[mate],mateMob,mateDelay,side);
          if(pathClearance(path,hold,t,.70)<.70){
            const alternatives=[cover,...[-1,1].flatMap(a=>[pt(mateStart.origin.x+a*1.5,mateStart.origin.y),pt(mateStart.origin.x,mateStart.origin.y+a*1.5)])];
            if(!alternatives.some(to=>pathClearance(path,motionPlan(pos[mate],rootLimit(side,to),vel[mate],mateMob,mateDelay,side),t,.70)>=.70))return;
          }
          if(exit&&!special)movingBest=candidate;else best=candidate;
        }
        const roots=[rootAt(arm),rootAt(arm*.68)];
        if(raised.includes(kind)&&q.z>=2.08&&d>=2.55){roots.push(rootAt(arm*1.23),rootAt(arm*1.42)); if(delta<1.40)roots.push(rootLimit(side,s.origin));}
        // A close shuttle may require moving away from it, or lunging through
        // rather than running to a complete halt. Search both racket sides.
        if(q.z<1.85){
          const base=rootAt(arm*.88);
          if(offset+s.delay+motionShape(dist(s.origin,base),m,.65).total<t+.15){
            roots.push(rootAt(arm*.42),rootAt(arm*1.23),rootLimit(side,pt(q.x-signOf(side)*.32,q.y-signOf(side)*m.hand*.40)));
            for(const dy of [-.32,.32])roots.push(rootLimit(side,pt(base.x-signOf(side)*.12,base.y+dy)));
          }
        }
        for(const foot of roots){
          const g=geometryAt(foot);consider(foot,g);
          if(raised.includes(kind)&&q.z>=2.08&&d>=2.55&&incoming.z<4.0)consider(foot,geometryAt(foot,0,true));
          if(q.z<1.50&&dist(s.origin,foot)>.32&&offset+s.delay+motionShape(dist(s.origin,foot),m,.60).total<=t)consider(foot,geometryAt(foot,.60),null,.60);
        }
        if(q.z>1.95&&raised.includes(kind)){
          const foot=rootAt(arm*.68),fore=rootLimit(side,pt(foot.x,foot.y-signOf(side)*m.hand*.32));
          consider(fore,geometryAt(fore));
          const jumpReady=q.z>=2.08&&d>=2.55&&incoming.z<3.0;
          if(jumpReady)consider(fore,geometryAt(fore,0,true));
          for(const backStep of [.22,.48,.75]){
            const behind=rootLimit(side,pt(q.x-signOf(side)*backStep,q.y-signOf(side)*m.hand*.28));
            consider(behind,geometryAt(behind));
            if(jumpReady)consider(behind,geometryAt(behind,0,true));
          }
        }
        if(!serve&&(!best||best.special||best.quality<.68)&&q.z<.91*m.body.scale&&t>=.26&&delta>.94*m.body.scale&&ready[id]<=total+t-.26){
          for(const reach of [1.50,1.38,1.24,1.10].map(v=>v*m.body.scale)){
            const foot=rootAt(reach),g=geometryAt(foot);
            if(dist(foot,q)<.86*m.body.scale)continue;
            const rescue=P.rescueGeometry('dive',foot,q,side,m,g);if(!rescue)continue;
            const agility=ps[id].attrs['灵活性'],def=ps[id].attrs['防守能力'];
            const special={type:'dive',pre:.20,post:.86,recovery:cl(.92-(agility-85)*.009,.64,1.18),quality:cl(.82+(def-85)*.003,.64,.88),power:.84,load:1.45};
            consider(foot,rescue,special);
            consider(foot,rescue,special,.55);
          }
        }
      }
      if(best&&!best.special&&t>best.t+(raised.includes(kind)?.90:.23))break;
    }
    if(movingBest&&(!best||(best.special&&movingBest.value>=best.value-.025)||(!best.special&&best.quality<.71&&movingBest.value>best.value+.055)))best=movingBest;
    if(best&&!best.special){
      const {id,t,q,foot,geometry,start,prefix,exit}=best,m=mob[id],prep=best.prep;
      const path=receivingPath(pos[id],foot,vel[id],m,side,t,start,prep,exit,prefix);
      const nodes=[];for(let u=0;u<t;u+=.03){const v=pathState(path,u);nodes.push([u,v.pos.x,v.pos.y,v.vel.x,v.vel.y]);}
      const v=pathState(path,t);nodes.push([t,v.pos.x,v.pos.y,v.vel.x,v.vel.y]);
      const revised=P.rearChaseGeometry(geometry,foot,q,side,m,v.vel,nodes,t,pos[id]);
      const revisedGrip=P.gripChangeDelay(lastStroke[id],revised.back,kind,q.z>1.9,lastStroke[id]?total+t-lastStroke[id].time:Infinity);
      if(revised.feasible&&revised.jump===geometry.jump&&Math.abs((revised.flightTime||0)-(geometry.flightTime||0))<.001&&revisedGrip<=prep+.001)best.geometry=revised;
    }
    // If no geometric candidate exists, still commit the nearest eligible player
    // to a real reachable chase, even though the shuttle will land first.
    if(!best&&!attempt){
      const t=Math.max(cross.t,ball.T-.08),q=ballAt(ball,t);
      for(let j=0;j<ids.length;j++){const id=ids[j],start=starts[j],prefix=prefixes[id],foot=rootLimit(side,pt(q.x,q.y));const miss=(prefix?.read||0)+start.delay+motionShape(dist(start.origin,foot),mob[id]).total-t;
        if(!attempt||miss<attempt.miss)attempt={id,foot,q,t,start,prefix,cover:coverTarget(side,foot,q,teamPlan,kind,null,id),miss,exit:0};}
    }
    return {hit:best,attempt:best?null:attempt};
  }
  function coverTarget(side,foot,q,plan,kind,special,id){
    const d=depth(side,foot), y=foot.y;
    if(special)return pt(local(side,cl(d+.45,2.4,4.35),0).x,cl(-y*.42,-1.55,1.55));
    if(raised.includes(kind)){
      // A rear attacker has a front partner; if the lift is cut off from
      // midcourt the non-hitter stays behind rather than crowding the net.
      return d>3.0?pt(local(side,1.65,0).x,cl(q.y*.58,-1.95,1.95)):
        pt(local(side,4.45,0).x,cl(q.y*.35,-1.65,1.65));
    }
    if(plan?.combo?.stage==='follow'&&plan.combo.front===id&&d<3.1&&q.z>1.30&&!down.includes(kind)){
      // Front partner can attack a loose return: retain rear coverage instead
      // of dragging both players into the same flat exchange.
      const rear=plan.combo.rearTo;
      return pt(local(side,cl(depth(side,rear),4.65,6.1),0).x,cl(.80*rear.y+.20*q.y,-2.3,2.3));
    }
    if(down.includes(kind)||kind==='drive'){
      // Parallel defence covers opposite lanes; a low short interception
      // leaves the partner responsible for the diagonal mid/rear channel.
      const other=y>=0?-1:1;
      return pt(local(side,cl(3.35+(d<2.0?.60:0),2.9,4.2),0).x,cl(other*1.40+q.y*.17,-2.3,2.3));
    }
    if(d<2.45)return pt(local(side,4.15,0).x,cl(y*.25,-1.65,1.65));
    if(d>4.25&&q.z>1.85)return pt(local(side,1.62,0).x,cl(q.y*.63,-1.95,1.95));
    return pt(local(side,3.2,0).x,y>0?-1.48:1.48);
  }
  function shapeTargets(t,form,pos,side,lane,coach,focus,contactFoot,plan,ready,total,kind,ps) {
    const coord=plan?.coord||{rotation:1,coverage:1};
    const ids=pair(t), state=ids.map(id=>id===focus&&contactFoot?contactFoot:pos[id]);
    const transition=['drive','push','block'].includes(kind)?coach.transition:'auto';
    const flatFront=transition==='press'?2.25:transition==='hold'?3.13:2.64;
    const flatRear=transition==='press'?3.82:transition==='hold'?3.24:3.52;
    let best=null,bestCost=Infinity;
    for(const first of ids){
      const result={};
      for(const i of ids){
        if(form==='attack') result[i]=pt(local(side,(i===first?frontDepth(coach):4.58),0).x,cl(lane*(i===first?(coach.cover==='middle'?.58:coach.cover==='straight'?.93:.72):.48),-2.20,2.20));
        else if(form==='defend')result[i]=pt(local(side,3.45+(i===first?-.10:.10),0).x,cl((i===first?-1:1)*1.45+lane*.27,-2.60,2.60));
        else result[i]=pt(local(side,(i===first?flatFront:flatRear),0).x,cl((i===first?-1:1)*1.23+lane*.25,-2.60,2.60));
      }
      let cost=ids.reduce((v,i)=>v+dist(state[i-ids[0]],result[i])*(i===focus?.55:1),0);
      if(form==='attack'){
        if(plan?.front!=null&&first!==plan.front)cost+=.75/coord.rotation; // lower chemistry is slower to exchange roles
        if(ready[first]-total>.35)cost+=2.8;
        // Choose the front role by actual position and individual front/rear aptitude.
        const front=ps[first].attrs,rear=ps[first^1].attrs;
        cost-=.018*coord.rotation*(front['网前技术']-front['后场技术']+rear['后场技术']-rear['网前技术']);
        // Travel and recovery costs remain decisive. Only when there is room
        // for an exchange does the role preference overcome the old assignment.
        const separation=Math.abs(state[0].y-state[1].y);
        const room=cl((separation-.65)/1.15,.18,1);
        const tactical=cl((ps[first].attrs['战术意识']+ps[first^1].attrs['战术意识']-110)/60,.25,1.2);
        cost-=1.65*rolePreference(ps,first)*roleWeight(coach)*coord.rotation*room*tactical;
        if(focus!=null&&contactFoot){const d=depth(side,contactFoot);if(d>3.6&&first===focus)cost+=2.2;if(d<2.4&&first!==focus)cost+=1.6;}
      }else {
        if((state[0].y<state[1].y)!==(first===ids[0]))cost+=.75/coord.rotation;
        if(form==='flat'&&transition!=='hold')cost-=.45*rolePreference(ps,first)*roleWeight(coach)*coord.rotation;
      }
      if(cost<bestCost){bestCost=cost;best=result;}
    }
    const result=best;
    return result;
  }
  // Check entire paths while preserving feasible contact and continuous motion.
  const SAFE_GAP=.85;
  function pathClearance(a,b,T,cutoff=SAFE_GAP,lookAhead=true) {
    const steps=Math.max(1,Math.ceil(T/.025));let min=Infinity;
    for(let k=0;k<=steps;k++) {
      const t=T*k/steps;min=Math.min(min,dist(pathState(a,t).pos,pathState(b,t).pos));
      if(min<cutoff)return min;
    }
    // Avoid entering the next stroke with converging momentum that cannot be braked safely.
    if(lookAhead){
      const ends=[pathState(a,T),pathState(b,T)], motions=[a,b].map((p,i)=>motionStart(ends[i].pos,ends[i].vel,p.mob,0,ends[i].pos.x<half?0:1));
      const coast=(i,t)=>{const v=ends[i].vel,z=motions[i].stop,u=Math.min(t,z),d=z?u-u*u/(2*z):0;return pt(ends[i].pos.x+v.x*d,ends[i].pos.y+v.y*d);};
      for(let k=1;k<=12;k++){min=Math.min(min,dist(coast(0,k*.04),coast(1,k*.04)));if(min<cutoff)return min;}
    }
    return min;
  }
  function coordinatePaths(plans,anchors,pos,vel,mob,side,hit,id,T,ready,total,actualHit=true) {
    let adjustments=0,unresolved=0;
    for(const team of [0,1]) {
      const ids=pair(team), priority=hit&&teamOf(hit.id)===team?hit.id:teamOf(id)===team?id:ids[0];
      const mate=priority^1, fixed=plans[priority], old=plans[mate];
      if(pathClearance(fixed,old,T)>=SAFE_GAP)continue;
      const s=side(mate),base=anchors[mate],origin=old.origin;
      const candidates=[];
      const add=(to,delay)=>candidates.push(motionPlan(pos[mate],rootLimit(s,to),vel[mate],mob[mate],Math.max(delay,ready[mate]-total),s));
      for(const delay of [.17,.29,.48,.72,1.15])add(base,delay);
      for(const dy of [-1.1,1.1,-2.0,2.0])add(pt(base.x,base.y+dy),.075);
      for(const dx of [-1.2,1.2])add(pt(base.x+dx,base.y),.075);
      add(origin,.075);
      for(const dy of [-1,1,-2,2])add(pt(origin.x,origin.y+dy),.075);
      for(const dx of [-1.4,1.4])for(const dy of [-1.4,0,1.4])add(pt(origin.x+dx,origin.y+dy),.075);
      for(const dx of [-2.2,0,2.2])for(const dy of [-2.2,0,2.2])add(pt(origin.x+dx,origin.y+dy),.0);
      let best=old,score=Math.min(pathClearance(fixed,old,T,-1),SAFE_GAP)*100-dist(pathState(old,T).pos,base);
      for(const candidate of candidates) {
        const gap=pathClearance(fixed,candidate,T,-1);
        const value=Math.min(gap,SAFE_GAP)*100-dist(pathState(candidate,T).pos,base);
        if(value>score){best=candidate;score=value;}
      }
      if(pathClearance(fixed,best,T)<SAFE_GAP && (!actualHit||!hit||hit.id!==priority)) {
        const hold=motionPlan(pos[priority],fixed.origin,vel[priority],mob[priority],Math.max(.075,ready[priority]-total),side(priority));
        for(const candidate of [best,...candidates]){
          const gap=pathClearance(hold,candidate,T,-1);
          const value=Math.min(gap,SAFE_GAP)*100-dist(pathState(candidate,T).pos,base)-.5;
          if(value>score){best=candidate;score=value;plans[priority]=hold;}
        }
      }
      plans[mate]=best;adjustments++;
      if(pathClearance(plans[priority],best,T,-1,false)<.50)unresolved++;
    }
    return {adjustments,unresolved};
  }
  // Stable individual match-day variation. Higher challenge increases volatility,
  // not mean ability. Neither the score nor a preselected winner enters this draw.
  function matchForm(seed,id,difficulty=0){
    const r=rng((seed^Math.imul(id+1,0x85ebca6b))>>>0);
    const sd=1.45+cl((difficulty-5)*.36,0,5.5);
    return cl(norm(r)*sd,-12,12);
  }
  function initialPoint(x) {
    const r=rng(x.seed), server=x.server, right=x.right||[0,0], {hitter,receiver,court}=service(server,x.score,right);
    const keyPoint=Math.max(...x.score)>=12&&(Math.abs(x.score[0]-x.score[1])<=3||Math.max(...x.score)>=14);
    const ratings=x.players.map(team=>team.members.map(member=>personalCA(memberRatings(team,member))));
    const ps=x.players.flatMap((team,t)=>team.members.map((member,i)=>({...profileFor(team,member,matchForm(x.matchSeed??x.seed,t*2+i,(ratings[t^1][0]+ratings[t^1][1])/2-ratings[t][i])),keyPoint})));
    for(const id of [0,2]){const pref=rolePreference(ps,id);ps[id].rolePreference=pref;ps[id^1].rolePreference=-pref;}
    const chemistry=x.players.map((team,i)=>coordinationProfile(team,ps.slice(i*2,i*2+2)));
    const coaches=x.players.map(t=>normalizeTactics(t.coach));
    const memories=[0,1].map(t=>aiMemory(x.tacticalMemory?.[t]));
    const adaptivePlans=[null,null];let pending=null;
    let pos=positions(server,x.score,x.ends,right),vel=ps.map(()=>pt(0,0)),walk=[0,0,0,0];
    const strain=(x.memberLoad?.strain||ps.map((_,i)=>x.strain[teamOf(i)])).slice();
    const carry=(x.memberLoad?.carry||ps.map((_,i)=>x.carry[teamOf(i)])).slice();
    const fatigue=()=>ps.map((_,i)=>cl((strain[i]+carry[i]+.35*x.chronic[teamOf(i)])*.756,0,75));
    const sums=a=>[a[0]+a[1],a[2]+a[3]], means=a=>sums(a).map(v=>v/2);
    const startFatigue=means(fatigue()),memberFatigueStart=fatigue();
    const side=i=>teamOf(i)^x.ends,serverSign=signOf(side(hitter))*(court?-1:1);
    let id=hitter, from=pt(pos[id].x+signOf(side(id))*.26,pos[id].y), h=1.09, quality=.94, prev=null;
    let total=0,winner=null,reason='',events=[],lastContact=null,peak=[0,0],contact=null;
    const focusLoad=(x.memberLoad?.focus||[0,0,0,0]).slice();
    const lastStroke=[null,null,null,null], ready=[0,0,0,0], teamPlans=[0,1].map(t=>({front:pair(t).sort((a,b)=>depth(side(a),pos[a])-depth(side(b),pos[b]))[0],intent:'neutral',coord:chemistry[t].factors,roleWeight:roleWeight(coaches[t])}));
    for(let n=0;n<128;n++) {
      const team=teamOf(id),opp=team^1,os=opp^x.ends,f=fatigue(),mob=ps.map((p,i)=>mdMobility(p,f[i]));
      const rivals=pair(opp);
      const activePlan=coaches[team].ai==='off'?null:aiNext(adaptivePlans[team],prev,quality,contact);
      const kind=stroke(r,ps[id],coaches[team],prev,h,depth(side(id),from),quality,n,{...contact,plan:teamPlans[team],side:side(id),opponents:rivals.map(i=>pos[i]),partnerReady:ready[id^1]<=total,id,profiles:ps,rivals,positions:pos,aiPlan:activePlan,aiMemory:memories[team]});
      const aim=target(r,kind,side(id),from,pos.map((p,i)=>({...p,hand:ps[i].handedness})),rivals,coaches[team],serverSign,pos[id^1],contact,ps[id],prev,n,ps,{plan:activePlan,memory:memories[team],quality});
      const completed=teamPlans[team].combo?.stage==='follow'?teamPlans[team].combo:null;
      const newCombo=buildCombo(kind,side(id),id,from,aim,pos,ready,total,quality,coaches[team],ps,chemistry[team].factors);
      teamPlans[team].combo=newCombo;
      const ball=fly(r,kind,from,h,aim,ps[id],quality,coaches[team],f[id],contact);
      lastStroke[id]={time:total,back:contact?.geometry?.back??true,yaw:contact?.geometry?.yaw??(side(id)===0?0:Math.PI)};
      const cross=crossAt(ball),netFault=!cross||cross.z<netHeight(cross.y)||Math.abs(cross.y)>width;
      const legal=n?inCourt(ball.to,os):legalServe(ball.to,os,serverSign);
      const clearOut=!legal&&(Math.abs(ball.to.y)>3.27||depth(os,ball.to)>6.95||(!n&&depth(os,ball.to)<1.78));
      teamPlans[opp].combo=nextCombo(teamPlans[opp].combo,kind);
      const search=netFault||clearOut?{hit:null,attempt:null}:intercept(ball,cross,n===0?[receiver]:rivals,pos,vel,mob,ps,os,kind,teamPlans[opp],ready,total,lastStroke,x.tacticalState?.[team],x.seed,focusLoad);
      const hit=search.hit;
      const isPressure=['smash','half','kill','drive','push'].includes(kind);
      for(const rival of rivals)focusLoad[rival]=hit?.id===rival&&isPressure?Math.min(5,focusLoad[rival]+1.25):Math.max(0,focusLoad[rival]-1.25);
      const chase=hit||((legal&&!netFault)?search.attempt:null);
      let duration=hit?.t??(netFault?(cross?.t??ball.T):ball.T),outcome='return',terminal=null;
      if(netFault||(!hit&&!legal)){winner=opp;outcome=netFault?'net':'out';reason=netFault?'下网':n?'出界':'发球出界';terminal=n&&quality<.72?'forced_error':'unforced_error';}
      else if(!hit){winner=team;outcome='winner';reason='落地得分';terminal='winner';}
      else if(n===127){winner=opp;outcome='guard';reason='超长回合保护';terminal='unforced_error';}
      // Assess the previous shot only after seeing the actual reply. An error
      // or a weak/raised return is evidence; a clean counterattack is negative.
      if(pending&&coaches[pending.team].ai==='auto'){
        const reward=(outcome==='net'||outcome==='out')?.90:outcome==='winner'?-.90:
          cl((raised.includes(kind)?.48:down.includes(kind)?-.52:0)+(.76-quality)*.9,-1,1);
        aiObserve(memories[pending.team],pending.kind,id,reward);
      }
      if(coaches[team].ai==='auto'&&winner!==null){
        if(outcome==='winner')aiObserve(memories[team],kind,chase?.id??null,1);
        else if(outcome==='net'||outcome==='out')aiObserve(memories[team],kind,null,-.85);
      }
      pending=winner===null?{team,kind}:null;
      let nextPlan=null;
      if(coaches[team].ai!=='off'&&winner===null){
        const continued=activePlan&&aiPlanWeight(activePlan,kind,prev,h,depth(side(id),from),quality)>0;
        if(continued&&activePlan.remaining>1)nextPlan={...activePlan,stage:activePlan.stage+1,remaining:activePlan.remaining-1,lane:aim.y};
        else if(!continued)nextPlan=aiStart(kind,quality,contact,side(id),from,aim,id,ps);
      }
      adaptivePlans[team]=nextPlan;
      if(contact?.special)ready[id]=total+contact.special.recovery;
      else if(contact?.geometry?.jump)ready[id]=total+contact.geometry.flightTime*.55;
      const form=[null,null];
      if(raised.includes(kind)){form[team]='defend';form[opp]='attack';}
      else if(down.includes(kind)||['short','drop','net'].includes(kind)){form[team]='attack';form[opp]=kind==='short'?'flat':'defend';}
      else {form[team]='flat';form[opp]='flat';}
      // Do not let the striking pair see the future interception height or
      // selected receiver. Read the emitted ball, not the next shot outcome.
      if(['net','drop','block'].includes(kind)){
        form[team]=cross?.z>1.85?'flat':'attack';form[opp]='flat';
      }else if(['push','drive'].includes(kind)&&cross?.z>1.90){form[team]='defend';form[opp]='attack';}
      const anchors=Object.assign({},shapeTargets(team,form[team],pos,side(id),aim.y,coaches[team],id,pos[id],teamPlans[team],ready,total,kind,ps),
        shapeTargets(opp,form[opp],pos,os,chase?.q.y??ball.to.y,coaches[opp],chase?.id,chase?.foot,teamPlans[opp],ready,total,kind,ps));
      if(kind==='short'&&coaches[team].serve==='short_wide'){
        // The wide short serve opens a straight return corridor. Server owns front, partner protects central rear.
        anchors[id^1]=pt(local(side(id),4.58,0).x,cl(-.15*aim.y,-.55,.55));
      }
      if(newCombo&&form[team]!=='defend'){
        const w=cl((newCombo.type==='rear_press'?.95:form[team]==='attack'?.86:.36)*chemistry[team].factors.linkage,0,1);
        for(const [member,to] of [[newCombo.front,newCombo.frontTo],[newCombo.rear,newCombo.rearTo]])
          anchors[member]=pt(anchors[member].x*(1-w)+to.x*w,anchors[member].y*(1-w)+to.y*w);
      }
      if(contact?.special?.type==='dive'){
        // The standing partner temporarily owns the central cover until the fallen player recovers.
        const mate=id^1;anchors[mate]=pt(local(side(id),3.35,0).x,cl(-pos[id].y*.22,-.75,.75));
        anchors[id]=pos[id];
      }
      if(chase) {
        anchors[chase.id]=chase.foot;
        // Cover the complementary zone while the selected player commits to contact.
        const partner=chase.id^1, w=cl((chase.special?.type==='dive'?.95:.55)*chemistry[opp].factors.coverage,0,1);
        anchors[partner]=pt(anchors[partner].x*(1-w)+chase.cover.x*w,anchors[partner].y*(1-w)+chase.cover.y*w);
        const mate=chase.id^1, sameLane=anchors[mate].y-chase.foot.y;
        if(Math.abs(anchors[mate].x-chase.foot.x)<1.2 && Math.abs(sameLane)<1.05)
          anchors[mate].y=cl(chase.foot.y+(sameLane<0?-1:1)*1.18,-2.75,2.75);
      }
      const plans=ps.map((p,i)=>{
        const receive=chase?.id===i;
        const plan=receive?receivingPath(pos[i],chase.foot,vel[i],mob[i],side(i),hit?duration:null,chase.start,hit?hit.prep:0,hit?hit.exit:0,chase.prefix):
          motionPlan(pos[i],rootLimit(side(i),anchors[i]),vel[i],mob[i],Math.max(i===id?.10:cl(mob[i].react*.64+coverDelay(p,chemistry[teamOf(i)].factors),.025,.36),ready[i]-total),side(i));
        plan.walk=walk[i];return plan;
      });
      const coordination=coordinatePaths(plans,anchors,pos,vel,mob,side,chase,id,duration,ready,total,!!hit);
      plans.forEach((p,i)=>p.walk=walk[i]);
      const states=plans.map(plan=>pathState(plan,duration));
      const ds=states.map(s=>s.travel), costs=ds.map((d,i)=>P.workload(baseKind(kind),d,id===i,n===1,duration)+(i===id?(contact?.special?.load||0)+(contact?.geometry?.jump?.48:0)+(contact?.exit?.32:0):0));
      costs.forEach((cost,i)=>{const w=cost*P.loadScale(ps[i]);strain[i]+=.145*w;carry[i]+=.012*w;walk[i]+=ds[i];});
      const acute=means(strain).map(v=>Math.min(100,v*2.8));peak=peak.map((a,i)=>Math.max(a,acute[i]));
      const end=states.map(s=>s.pos);
      let missReach=null;
      if(x.detail&&outcome==='winner'&&chase){
        const i=chase.id,m=mob[i];let bestGap=Infinity;
        for(let t=Math.max(0,duration-.27);t<duration-.015;t+=.015){
          const q=ballAt(ball,t),state=pathState(plans[i],t);
          if(q.z<.13||q.z>1.65)continue;
          const g=P.contactGeometry(state.pos,q,os,m,state.vel,0);
          // A physically out-of-reach shuttle near the player warrants a
          // visible full-extension attempt, without creating a legal touch.
          const gap=-g.margin;
          if(gap>.035&&gap<.70&&gap<bestGap){bestGap=gap;missReach={id:i,t,q,foot:state.pos,kind:q.z<1.25?'lift':'drive'};}
        }
      }
      const geom=x.detail&&(contact?.geometry?{...contact.geometry}:P.contactGeometry(pos[id],{...from,z:h},side(id),mob[id],vel[id]));
      if(geom && geom.feasible) geom.impact=P.impactPose(geom,{...from,z:h},lastContact||{x:0,y:0,z:0},P.ballVelocity(ball,0),mob[id].body);
      // The compact branch omits paths only. It uses identical decisions and random draws.
      const e={launchSpeed:Math.hypot(...Object.values(P.ballVelocity(ball,0))),incomingSpeed:contact?.speed??null,receivePressure:contact?.demand?.pressure??null,effort:!!(contact?.exit||contact?.special||contact?.geometry?.jump),n:n+1,actor:team,hitter:id,receiver:hit?.id??null,attemptedReceiver:!hit?chase?.id??null:null,serveRead:chase?.prefix?.read??null,movingContact:!!hit?.exit,kind,duration,time:total,outcome,
        terminal,forcedError:terminal==='forced_error',receiverError:false,distances:sums(ds),costs:means(costs),
        jump:!!contact?.geometry?.jump,jumpSmash:kind==='smash'&&!!contact?.geometry?.jump,specialRescue:contact?.special||null,
        fatigue:means(fatigue()),acuteFatigue:acute,memberDistance:ds,memberFatigue:fatigue(),formation:form,coordination,
        rolePosition:[0,1].map(t=>{const [a,b]=pair(t),front=depth(side(a),end[a])<depth(side(b),end[b])?a:b;return {front,preferred:rolePreference(ps,a)>=0?a:b,depthGap:Math.abs(depth(side(a),end[a])-depth(side(b),end[b])),preference:Math.abs(rolePreference(ps,a))};}),
        aiPlan:activePlan?{mode:activePlan.mode,stage:activePlan.stage,reply:activePlan.reply,continued:aiPlanWeight(activePlan,kind,prev,h,depth(side(id),from),quality)>0}:nextPlan?{mode:nextPlan.mode,stage:0,continued:false}:null,
        comboSetup:newCombo?{type:newCombo.type,first:newCombo.first,follow:newCombo.follow,lane:newCombo.lane}:null,
        comboFollow:completed?{type:completed.type,expected:completed.follow,reply:completed.reply,executed:id===completed.follow,attack:down.includes(kind)||['push','drive'].includes(kind)}:null};
      if(x.detail) Object.assign(e,{start:pos,end,plans,ball,aim,strokeQuality:quality,quality:hit?.quality??null,
        contactGeometry:geom.feasible?geom:null,missReach,landing:outcome==='winner'||outcome==='out'?ball.to:null});
      events.push(e);total+=duration;
      for(const t of [0,1]){
        const [a,b]=pair(t);const front=teamPlans[t].combo?.front??(depth(side(a),anchors[a])<depth(side(b),anchors[b])?a:b);
        teamPlans[t]={coord:chemistry[t].factors,roleWeight:roleWeight(coaches[t]),combo:teamPlans[t].combo,front,intent:form[t]==='attack'?'press':form[t]==='defend'?'cover':'neutral',chain:form[t]==='attack'?Math.min(6,(teamPlans[t].chain||0)+1):0};
      }
      if(winner!==null)break;
      lastContact=P.ballVelocity(ball,hit.t);pos=end;vel=states.map(s=>s.vel);
      id=hit.id;from=pt(hit.q.x,hit.q.y);h=hit.q.z;quality=hit.quality;prev=kind;contact=hit;
    }
    const scoreAfter=x.score.slice(),gamesAfter=x.games.slice();scoreAfter[winner]++;
    const gameEnd=scoreAfter[winner]>=15&&(scoreAfter[winner]-scoreAfter[winner^1]>=2||scoreAfter[winner]===21);
    if(gameEnd)gamesAfter[winner]++;
    const matchEnd=gamesAfter[winner]===2,interval=!gameEnd&&!x.interval_done&&Math.max(...scoreAfter)===8;
    const rest=matchEnd?0:gameEnd?120:interval?60:23.6;
    ps.forEach((p,i)=>{const rec=P.recoveryScale(p);strain[i]*=Math.exp(-rest*rec/32);carry[i]*=Math.exp(-rest*rec/5500);focusLoad[i]*=Math.exp(-rest*rec/26);});
    const tacticalState=[0,1].map(t=>({lost:t===winner?0:(x.tacticalState?.[t]?.lost||0)+1,serves:(x.tacticalState?.[t]?.serves||0)+(t===server?1:0),flicks:(x.tacticalState?.[t]?.flicks||0)+(t===server&&events[0]?.kind==='long'?1:0)}));
    return {discipline:'MD',rescueModel:2,number:x.total+1,game:x.history.length+1,ends:x.ends,server,
      serverPlayer:hitter,receiverPlayer:receiver,right,nextRight:afterPoint(right,server,winner,gameEnd),
      scoreBefore:x.score.slice(),scoreAfter,gamesBefore:x.games.slice(),gamesAfter,gameEnd,interval,matchEnd,
      nextScore:gameEnd&&!matchEnd?[0,0]:scoreAfter,winner,reason,events,duration:total,
      chemistry, memberForm:ps.map(p=>p.matchForm), fatigueStart:startFatigue,acutePeak:peak,fatigueEnd:means(fatigue()),strain:means(strain),carry:means(carry),
      memberLoad:{strain,carry,focus:focusLoad},memberFatigueStart,memberFatigueEnd:fatigue(),tacticalState,tacticalMemory:memories,
      bodyProfiles:ps.map(p=>({name:p.name,height_cm:p.height_cm,handedness:p.handedness}))};
  }
  const aiLabel=e=>e.aiPlan?.continued?({'press':'连续压迫','short':'网前诱导续攻','flat':'平抽抢攻衔接'}[e.aiPlan.mode]||'多拍衔接'):'';
  const comboLabel=e=>{const legacy=e.comboFollow?.executed&&e.comboFollow.attack?(e.comboFollow.type==='rear_press'?'下压续攻':'抢网续攻'):e.comboSetup?.type==='rear_press'?'前封后攻':e.comboSetup?.type==='take_net'?'抢网组织':'';return [legacy,aiLabel(e)].filter(Boolean).join(' · ');};
  const eventLabel=e=>e.specialRescue?.type==='dive'?'鱼跃 · '+labels[e.kind]:e.jumpSmash?'跳杀':labels[e.kind];
  globalThis.SmashMD={point:initialPoint,service,positions,afterPoint,inCourt,legalServe,labels,forms,eventLabel,comboLabel,profileFor,coordinationProfile,coverDelay,receptionSkill,tech,shotSigma,decisionSpread,pointPressure,mdMobility,receiveDemand,MD_PHYS,rootLimit,attackChance,tacticFields,tacticDefault,normalizeTactics,phaseWeight,roleAptitude,rolePreference,roleDisruption,shapeTargets,aiMemory,aiObserve,aiValue,aiNext,aiPlanWeight,aiTargetBonus};
})(globalThis.SmashParts);

/* Same constructor/next/finish entry points for users of the spatial engine.
   The public inputs are two partnerships, each with two distinct member profiles. */
(function (MD,S) {
  class DoublesMatch {
    constructor(pairs,seed=2027,target=15) {
      if(target!==15)throw RangeError('男双生涯采用15分制');
      if(pairs.length!==2||pairs.some(team=>team.members?.length!==2))throw TypeError('Provide two partnerships of two players');
      this.players=pairs.map(p=>({...p,attrs:p.attrs||p.attributes,raw:p.raw||p.attributes||p.attrs}));
      this.seed=seed>>>0;this.server=this.seed%2;this.ends=(this.seed>>>1)%2;this.target=target;
      this.score=[0,0];this.games=[0,0];this.gameScores=[];this.history=[];this.right=[0,0];
      this.strain=[0,0];this.carry=[0,0];this.chronic=[0,0];this.total=0;
      this.intervalTaken=false;this.done=false;this.winner=null;this.tacticalState=[];this.tacticalMemory=[[],[]];
    }
    next(detail=true) {
      if(this.done)return null;
      const game=MD.point({...this,seed:(this.seed+Math.imul(this.total,0x9e3779b1))>>>0,
        matchSeed:this.seed,history:this.gameScores,interval_done:this.intervalTaken,detail});
      this.total++;this.right=game.nextRight.slice();this.server=game.winner;this.games=game.gamesAfter.slice();this.score=game.nextScore.slice();
      this.strain=game.strain;this.carry=game.carry;this.memberLoad=game.memberLoad;this.tacticalState=game.tacticalState;this.tacticalMemory=game.tacticalMemory;
      this.done=game.matchEnd;if(this.done)this.winner=game.winner;
      if(game.gameEnd){this.gameScores.push(game.scoreAfter.slice());this.intervalTaken=false;if(!this.done)this.ends^=1;}
      else if(game.interval){this.intervalTaken=true;if(game.game===3)this.ends^=1;}
      this.history.push(game);
      return game;
    }
    finish(detail=false){while(!this.done)this.next(detail);return this;}
  }
  MD.Match=DoublesMatch;S.Match=DoublesMatch;S.servePositions=MD.positions;S.serviceLegal=MD.legalServe;
  S.SHOTS.push=['推中场',.56,.6,.27,'拉吊控球'];S.SHOTS.long[0]='反手偷后场';
})(globalThis.SmashMD,globalThis.Smash);
