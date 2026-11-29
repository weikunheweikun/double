/* SMASH MD 1.6. A point is resolved from the four movement paths and one shuttle.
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
  function profileFor(team,member){
    const raw={},attrs={};
    for(const k of P.ATTR){
      const base=team.raw?.[k]??team.attrs?.[k]??85;
      const personal=member.attributes?.[k]??member.attrs?.[k]??(base+(member.delta?.[k]||0));
      const common=team.formAdjustment??((team.attrs?.[k]??base)-base);
      raw[k]=cl(personal,35,99);
      attrs[k]=cl(85+.78*(raw[k]-85)+common,35,99);
    }
    // Legacy mobility blends attrs/raw; equal values avoid a second adjustment.
    return {...member,attrs,raw:{...attrs},physicalRaw:raw};
  }
  function stroke(r,p,coach,prev,h,d,quality,n,context={}) {
    if (!n) return r() < (coach.serve==='short'?.04:coach.serve==='flick'?.35:coach.mode==='safe'?.055:coach.mode==='attack'?.14:.10) ? 'long':'short';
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
      weights={block:6.1,lift:h<.82?5.2:2.8,drive:h>1.08?6.0:h>.84?2.5:.25,push:h>1.25?1.4:0};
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
    const attack=coach.mode==='attack'||coach.pace==='fast';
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
      let tactical=1;
      if(context.plan?.intent==='press'&&['smash','half','kill','drive'].includes(k))tactical*=1.15;
      if(context.plan?.intent==='cover'&&h<1.0&&['lift','block'].includes(k))tactical*=1.12;
      if(combo?.stage==='follow'){
        if(combo.type==='rear_press'&&finishing&&d<3.0&&quality>.57&&!context.special&&((canPress&&['kill','half'].includes(k))||(h>1.38&&['drive','push'].includes(k))))tactical*=1.65;
        if(raised.includes(prev)&&canPress&&k==='smash')tactical*=1.45;
        if(combo.type==='take_net'&&finishing&&d<3.0&&['kill','push','net'].includes(k))tactical*=1.40;
      }
      if (attack && [...down,'drive','push'].includes(k)) tactical*=1.7;
      if (coach.mode==='net' && ['net','push','kill','block'].includes(k)) tactical*=1.95;
      if (coach.mode==='counter' && ['block','drive','lift'].includes(k)) tactical*=1.65;
      if (coach.mode==='control' && ['drop','net','push'].includes(k)) tactical*=1.75;
      if (coach.mode==='endurance' && ['lift','clear','block'].includes(k)) tactical*=1.75;
      if ((coach.mode==='safe'||coach.pace==='slow') && ['lift','block','clear'].includes(k)) tactical*=1.5;
      if (coach.risk==='high' && down.includes(k)) tactical*=1.3;
      if (coach.risk==='low' && down.includes(k)) tactical*=.73;
      weights[k]*=cl(tactical,.48,2.35);
    }
    // If a dive has no legal weighted option, select a defensive lift.
    return Object.values(weights).some(w=>w>0)?pick(r,weights):'lift';
  }
  // Aim for a corridor defined by both defenders. The actual hit point, court
  // diagonal, dispersion and speed ceiling are applied before intercepting.
  function target(r,kind,side,from,pos,opponents,coach,serverSign,partner,contact=null,p=null) {
    const os=side^1, x=(d,y)=>pt(local(os,d,0).x,y);
    if (kind==='short') return x(2.16+.24*r(), -serverSign*(r()<.78?.18+.42*r():.85+1.05*r()));
    if (kind==='long') return x(5.40+.34*r(), -serverSign*(.45+1.85*r()));
    const bounds={smash:[3.15,5.55],half:[2.65,5.7],drop:[.72,2.12],clear:[5.6,6.45],
      drive:[4.1,6.35],push:[3.3,5.45],kill:[1.6,4.25],net:[.55,1.65],lift:[5.25,6.38],block:[.90,2.45]};
    const [lo,hi]=bounds[kind];let d=lo+(hi-lo)*r();
    if(kind==='kill')d=cl(d+.48*depth(side,from),2.0,5.6);
    if(coach.target==='rear') d+=.4*(hi-d);
    if(coach.target==='front') d-=.4*(d-lo);
    const [a,b]=opponents.map(i=>pos[i]), seam=(a.y+b.y)*.5, body=r()<.5?a.y:b.y;
    const wide=[-2.60,2.60].sort((y,z)=>Math.min(Math.abs(z-a.y),Math.abs(z-b.y))-Math.min(Math.abs(y-a.y),Math.abs(y-b.y)))[0];
    let lane;
    if (coach.target==='member1'||coach.target==='member2') lane=pos[opponents[coach.target==='member1'?0:1]].y;
    else if (coach.target==='body') lane=body;
    else if (coach.target==='seam') lane=seam;
    else if (coach.target==='backhand') {
      const rival=opponents.find(i=>pos[i].y===body)??opponents[0];
      lane=body-signOf(os)*(pos[rival].hand==='left'?-1:1)*.62;
    } else if (coach.target==='corners') lane=r()<.70?wide:-wide;
    else {
      const lanes=[seam,a.y,b.y,-2.55,2.55,from.y].map(v=>cl(v,-2.70,2.70));
      const aggressive=down.includes(kind)||['drive','push'].includes(kind), control=['drop','net','block'].includes(kind);
      let best=-Infinity;
      for(const y of lanes){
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
        const avoid=split?Math.min(2.7,Math.abs(netY-netMan.y))*.35:0;
        const score=.78*align+open*(aggressive?.46:control?.42:.72)+(aggressive?.70*bodyPressure+.45*seamPressure:.0)+(control?.95:.22)*straight+avoid+r()*1.35;
        if(score>best){best=score;lane=y;}
      }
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
    return legalLanes[0]||P.constrainAim(from,raw,envelope);
  }
  const heights={short:1.605,long:2.55,smash:1.71,half:1.74,drop:1.72,clear:3.75,
    drive:1.65,push:1.66,kill:1.635,net:1.68,lift:2.16,block:1.73};
  const speeds={short:13,long:39,smash:108,half:70,drive:62,push:40,kill:70,drop:36,clear:75,net:17,lift:70,block:30};
  function shotSigma(p,kind,quality,riskMode){
    const skill=tech(p,kind), serve=kind==='short'||kind==='long';
    const risk=riskMode==='high'?1.15:riskMode==='low'?.88:1;
    // One precision budget: stability controls dispersion only; contact quality
    // already includes emergency posture, so do not multiply special.spread again.
    const precision=.60*p.attrs['击球稳定性']+.40*skill;
    return (serve?.13:.19)*cl(1+(85-precision)*.026+(1-quality)*1.45,.50,2.55)*risk;
  }
  function fly(r,kind,from,h,aim,p,quality,coach,fatigue,contact) {
    const skill=tech(p,kind),serve=kind==='short'||kind==='long';
    const sigma=shotSigma(p,kind,quality,coach.risk);
    const rawEnd=pt(aim.x+norm(r)*sigma,aim.y+norm(r)*sigma*.85);
    const env=P.strokeEnvelope(p,baseKind(kind),from,rawEnd,contact);
    const end=P.constrainAim(from,rawEnd,env);
    const d=Math.max(.01,dist(from,end)),ux=(end.x-from.x)/d,uy=(end.y-from.y)/d,netD=(half-from.x)/ux;
    // The same error budget is projected into vertical aim. A full smash
    // requires more precise angular control than a flat drive or safe clear.
    const vertical=serve?.26:kind==='smash'?.46:down.includes(kind)?.37:['drive','push'].includes(kind)?.30:.38;
    const zAim=heights[kind]+(kind==='lift'?.12*(1-quality):0)+norm(r)*sigma*vertical;
    // Power capacity and contact efficiency are distinct. Fatigue affects
    // mobility and power only, not a third direct penalty to accuracy.
    const power=.75*skill+.25*p.attrs['爆发力'];
    const cap=speeds[kind]*(contact?.special?.power||1)*(kind==='smash'&&contact?.geometry?.jump?1.08:1)*cl(.99+(power-85)*.008-fatigue*.0015,.66,1.12);
    const flightClock=cl(P.AIR_LENGTH*Math.expm1(d/P.AIR_LENGTH)/cap,.12,2.35);
    const fast=down.includes(kind)||kind==='drive'||kind==='push';
    const fit=P.fitAir(d,h,netD,zAim,fast?flightClock:cl(d/9,.33,2.1),fast?flightClock:.12,3.3,fast,cap);
    // Labelled downward attacks must have a downward launch. A marginal one may hit the tape;
    // never silently turn the same attempt into an upward feed or reroll error.
    let vz=down.includes(kind)?Math.min(fit.vz,-.025*fit.vx):fit.vz;
    if(env){
      const upper=P.envelope(baseKind(kind),h,kind==='lift'?P.liftMode(quality,h,contact):null).angle*(1-env.verticalLoss);
      const angle=cl(Math.atan2(vz,fit.vx),env.elevationMin,down.includes(kind)?-.025:upper);
      vz=fit.vx*Math.tan(angle);
    }
    const v=Math.hypot(fit.vx,vz), scale=Math.min(1,cap/v);
    const b=airPredict(from,h,ux*fit.vx*scale,uy*fit.vx*scale,vz*scale);
    if(env)b.strokeEnvelope={...env,actualAngle:Math.atan2(uy*env.sign*env.hand,ux*env.sign),actualElevation:Math.atan2(vz,fit.vx)};
    return b;
  }
  // Persist a plan across the opponent's reply; do not peek at that reply.
  function buildCombo(kind,side,id,from,aim,pos,ready,total,quality){
    const d=depth(side,from),mate=id^1;
    if(ready[mate]-total>.45)return null;
    let type,front,rear;
    if(['smash','half','drop'].includes(kind)&&d>3.0){type='rear_press';front=mate;rear=id;}
    else if((['net','push','drive','kill'].includes(kind)&&d<3.05&&quality>.62)||(kind==='block'&&d<3.75&&quality>.58)){
      type='take_net';front=depth(side,pos[mate])+.55<depth(side,pos[id])?mate:id;rear=front^1;
    }
    else return null;
    const lane=cl(.46*aim.y+.24*from.y,-1.45,1.45);
    return {type,stage:'setup',first:id,follow:front,front,rear,lane,
      frontTo:pt(local(side,type==='rear_press'?1.70:1.55,0).x,lane),
      rearTo:pt(local(side,type==='rear_press'?cl(d-.55,4.45,5.75):4.80,0).x,cl(type==='rear_press'?.72*from.y+.28*aim.y:.38*from.y+.62*aim.y,-2.55,2.55))};
  }
  function nextCombo(combo,kind){
    if(!combo||combo.stage!=='setup')return null;
    if(raised.includes(kind))return {...combo,stage:'follow',follow:combo.rear,reply:kind};
    if(['block','net','push','drive','drop'].includes(kind))return {...combo,stage:'follow',follow:combo.front,reply:kind};
    return null;
  }
  // One shared controller per pair: select a receiver AND estimate the partner's next cover.
  function intercept(ball,cross,ids,pos,vel,mob,ps,side,kind,teamPlan,ready,total,lastStroke) {
    let best=null;
    const starts=ids.map(id=>motionStart(pos[id],vel[id],mob[id],
      Math.max(ready[id]-total,cl(mob[id].react*.57+(kind==='short'?-.02:0),.055,.23)),side));
    const mateStarts=Object.fromEntries(ids.map(id=>[id^1,motionStart(pos[id^1],vel[id^1],mob[id^1],Math.max(0,ready[id^1]-total),side)]));
    const stop=ball.T-.012, serve=['short','long'].includes(kind);
    for(let t=Math.max(.095,cross.t+.006);t<stop;t+=.036) {
      const q=ballAt(ball,t),d=depth(side,q);
      if(d<.10||d>half+rearRunoff+.40||Math.abs(q.y)>width+sideRunoff+.45||q.z<.15) continue;
      for(let j=0;j<ids.length;j++) {
        const id=ids[j],m=mob[id],s=starts[j],top=Math.min(m.body.maxZ,m.maxZ+.14);
        if(q.z>top) continue;
        const delta=dist(q,s.origin), arm=cl(m.reach*(1-.34*Math.max(0,q.z-1.65))+.19,.39,1.12);
        const rootAt=reach=>{const ratio=Math.min(1,reach/Math.max(.001,delta));return rootLimit(side,pt(q.x+(s.origin.x-q.x)*ratio,q.y+(s.origin.y-q.y)*ratio));};
        const mate=id^1;
        // Estimate approach from the same root path that will be committed.
        const geometryAt=foot=>{
          const d=dist(s.origin,foot),shape=motionShape(d,m),slack=Math.max(0,t-s.delay-shape.total);
          const v=d>1e-5?Math.min(m.v,d/Math.max(.10,shape.total)*1.35)*cl(1-slack/.22,0,1):0;
          const approach=d>1e-5?pt((foot.x-s.origin.x)/d*v,(foot.y-s.origin.y)/d*v):pt(0,0);
          const memory=lastStroke[id]?{...lastStroke[id],age:total+t-lastStroke[id].time}:null;
          return P.contactGeometry(foot,q,side,m,approach,slack,memory);
        };
        function consider(foot,geometry,special=null){
          if(!geometry?.feasible)return;
          const travel=dist(s.origin,foot),prep=special?.pre??(geometry.jump?geometry.flightTime*.44:0),age=lastStroke[id]?total+t-lastStroke[id].time:Infinity,
            grip=special?0:P.gripChangeDelay(lastStroke[id],geometry.back,kind,q.z>1.9,age),
            eta=s.delay+motionShape(travel,m).total+Math.max(prep,grip),slack=t-eta;
          if(slack<0)return;
          const armSide=(q.y-foot.y)*signOf(side)*m.hand;
          // Travel is already charged in ETA/slack and fatigue. Use actual
          // contact extension rather than charging the same distance again.
          const receiveBonus=serve?(ps[id].attrs['接发球']-85)*.0025:0;
          const stretch=special?0:.09*cl((geometry.extension-.73)/.27,0,1);
          const quality=cl(.69+.24*Math.min(1,slack/.22)+.085*(q.z-1.2)-stretch+receiveBonus+(armSide<-.20?-.045:0),.27,.98)*(special?.quality||1);
          const cover=coverTarget(side,foot,q,teamPlan,kind,special,id);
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
          const initiative=(frontChance?.18:rearChance?.20:0)+(frontChance&&combo?.front===id?.16:0);
          const value=quality+.22*Math.min(q.z,2.85)+overheadAdvantage+initiative-(isRaised?.51:.65)*t-.022*travel-crossing-.16*gap-.14*Math.max(0,1.20-clear)+role+followBonus+(geometry.jump?.045:0)-(special?.type==='dive'?.18:0);
          if(!best||value>best.value)best={id,t,q,foot,quality,value,slack,prep:Math.max(prep,grip),start:s,geometry,special,cover};
        }
        for(const reach of [arm,arm*.68]){const foot=rootAt(reach),g=geometryAt(foot);consider(foot,g);}
        // Defensive racket presentation is not always the straight line from
        // the player's center to the shuttle. Search real lunge/side-step roots
        // on both sides for low or flat contacts without inflating reach.
        if(q.z<1.85){
          const base=rootAt(arm*.82);
          if(s.delay+motionShape(dist(s.origin,base),m).total<t+.08){
            for(const dy of [-.24,.24]){
              const foot=rootLimit(side,pt(base.x-signOf(side)*.12,base.y+dy));
              consider(foot,geometryAt(foot));
            }
          }
        }
        // Move the root under the shuttle on the racket side if time permits.
        // This avoids treating every overhead reached across the body as a
        // backhand, and makes the extra step a real movement cost.
        if(q.z>1.95&&raised.includes(kind)){
          const foot=rootAt(arm*.68);
          const fore=rootLimit(side,pt(foot.x,foot.y-signOf(side)*m.hand*.32));
          consider(fore,geometryAt(fore));
          for(const backStep of [.22,.48,.75]){
            const behind=rootLimit(side,pt(q.x-signOf(side)*backStep,q.y-signOf(side)*m.hand*.28));
            consider(behind,geometryAt(behind));
          }
        }
        // A dive is a last-resort feasible contact, never a cosmetic random animation.
        // Only evaluate low, late, stretched non-service returns when ordinary options are failing.
        if(!serve&&(!best||best.quality<.61)&&q.z<.85*m.body.scale&&t>=.31&&delta>1.05*m.body.scale&&ready[id]<=total+t-.31){
          for(const reach of [1.34,1.19,1.06].map(v=>v*m.body.scale)){
            const foot=rootAt(reach),g=geometryAt(foot);
            if(dist(foot,q)<.86*m.body.scale)continue;
            const rescue=P.rescueGeometry('dive',foot,q,side,m,g);if(!rescue)continue;
            const agility=ps[id].attrs['灵活性'],def=ps[id].attrs['防守能力'];
            consider(foot,rescue,{type:'dive',pre:.26,post:.80,recovery:cl(.88-(agility-85)*.009,.62,1.15),quality:cl(.76+(def-85)*.004,.58,.84),power:.84,spread:1.35,load:1.25});
          }
        }
      }
      if(best&&!best.special&&t>best.t+(raised.includes(kind)?.48:.23))break;
    }
    if(best&&!best.special){
      const {id,t,q,foot,geometry,start}=best,m=mob[id];
      const prep=best.prep;
      const path=motionPlan(pos[id],foot,vel[id],m,start.delay,side,t-prep,0,start);
      const nodes=[];for(let u=0;u<t;u+=.03){const v=pathState(path,u);nodes.push([u,v.pos.x,v.pos.y,v.vel.x,v.vel.y]);}
      const v=pathState(path,t);nodes.push([t,v.pos.x,v.pos.y,v.vel.x,v.vel.y]);
      const revised=P.rearChaseGeometry(geometry,foot,q,side,m,v.vel,nodes,t,pos[id]);
      // Preserve the chosen jump timing; the rear chase may change grip, not time of contact.
      const revisedGrip=P.gripChangeDelay(lastStroke[id],revised.back,kind,q.z>1.9,lastStroke[id]?total+t-lastStroke[id].time:Infinity);
      if(revised.feasible&&revised.jump===geometry.jump&&Math.abs((revised.flightTime||0)-(geometry.flightTime||0))<.001&&revisedGrip<=prep+.001)best.geometry=revised;
    }
    return best;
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
  function shapeTargets(t,form,pos,side,lane,coach,focus,contactFoot,plan,ready,total) {
    const ids=pair(t), state=ids.map(id=>id===focus&&contactFoot?contactFoot:pos[id]);
    const shift=coach.recovery==='front'?-.34:coach.recovery==='rear'?.34:0;
    const forward=coach.mode==='net'?-.26:coach.mode==='counter'?.18:0;
    let best=null,bestCost=Infinity;
    for(const first of ids){
      if(form==='attack'&&coach.rotation==='fixed'&&first!==ids[0]&&ready[ids[0]]-total<.35)continue;
      const result={};
      for(const i of ids){
        if(form==='attack') result[i]=pt(local(side,(i===first?1.55+forward:4.58)+shift,0).x,cl(lane*(i===first?.72:.48),-2.20,2.20));
        else if(form==='defend')result[i]=pt(local(side,3.45+shift+(i===first?-.10:.10),0).x,cl((i===first?-1:1)*1.45+lane*.27,-2.60,2.60));
        else result[i]=pt(local(side,(i===first?2.64:3.52)+shift,0).x,cl((i===first?-1:1)*1.23+lane*.25,-2.60,2.60));
      }
      let cost=ids.reduce((v,i)=>v+dist(state[i-ids[0]],result[i])*(i===focus?.55:1),0);
      if(form==='attack'){
        if(plan?.front!=null&&first!==plan.front)cost+=.75; // avoid role oscillation
        if(ready[first]-total>.35)cost+=2.8;
        if(focus!=null&&contactFoot){const d=depth(side,contactFoot);if(d>3.6&&first===focus)cost+=2.2;if(d<2.4&&first!==focus)cost+=1.6;}
      }else if((state[0].y<state[1].y)!==(first===ids[0]))cost+=.75;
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
  function coordinatePaths(plans,anchors,pos,vel,mob,side,hit,id,T,ready,total) {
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
      let best=old,score=Math.min(pathClearance(fixed,old,T,-1),SAFE_GAP)*100-dist(pathState(old,T).pos,base);
      for(const candidate of candidates) {
        const gap=pathClearance(fixed,candidate,T,-1);
        const value=Math.min(gap,SAFE_GAP)*100-dist(pathState(candidate,T).pos,base);
        if(value>score){best=candidate;score=value;}
      }
      if(pathClearance(fixed,best,T)<SAFE_GAP && (!hit||hit.id!==priority)) {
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
  function initialPoint(x) {
    const r=rng(x.seed), server=x.server, right=x.right||[0,0], {hitter,receiver,court}=service(server,x.score,right);
    const ps=x.players.flatMap(team=>team.members.map(member=>profileFor(team,member)));
    const coaches=x.players.map(t=>({...t.coach}));
    coaches.forEach((c,i)=>{if(!c.mode||c.mode==='auto'){
      const p=x.players[i];
      c.mode=({'进攻':'attack','重炮':'attack','突击':'attack','防反':'counter','网前':'net','拉吊':'control'})[p.style]||'balanced';
    }});
    let pos=positions(server,x.score,x.ends,right),vel=ps.map(()=>pt(0,0)),walk=[0,0,0,0];
    const strain=(x.memberLoad?.strain||ps.map((_,i)=>x.strain[teamOf(i)])).slice();
    const carry=(x.memberLoad?.carry||ps.map((_,i)=>x.carry[teamOf(i)])).slice();
    const fatigue=()=>ps.map((_,i)=>cl((strain[i]+carry[i]+.35*x.chronic[teamOf(i)])*.756,0,75));
    const sums=a=>[a[0]+a[1],a[2]+a[3]], means=a=>sums(a).map(v=>v/2);
    const startFatigue=means(fatigue()),memberFatigueStart=fatigue();
    const side=i=>teamOf(i)^x.ends,serverSign=signOf(side(hitter))*(court?-1:1);
    let id=hitter, from=pt(pos[id].x+signOf(side(id))*.26,pos[id].y), h=1.09, quality=.94, prev=null;
    let total=0,winner=null,reason='',events=[],lastContact=null,peak=[0,0],contact=null;
    const lastStroke=[null,null,null,null], ready=[0,0,0,0], teamPlans=[0,1].map(t=>({front:pair(t).sort((a,b)=>depth(side(a),pos[a])-depth(side(b),pos[b]))[0],intent:'neutral'}));
    for(let n=0;n<128;n++) {
      const team=teamOf(id),opp=team^1,os=opp^x.ends,f=fatigue(),mob=ps.map((p,i)=>({...mobility(p,f[i]),mdRunoff:true}));
      const rivals=pair(opp);
      const kind=stroke(r,ps[id],coaches[team],prev,h,depth(side(id),from),quality,n,{...contact,plan:teamPlans[team],side:side(id),opponents:rivals.map(i=>pos[i]),partnerReady:ready[id^1]<=total,id});
      const aim=target(r,kind,side(id),from,pos.map((p,i)=>({...p,hand:ps[i].handedness})),rivals,coaches[team],serverSign,pos[id^1],contact,ps[id]);
      const completed=teamPlans[team].combo?.stage==='follow'?teamPlans[team].combo:null;
      const newCombo=buildCombo(kind,side(id),id,from,aim,pos,ready,total,quality);
      teamPlans[team].combo=newCombo;
      const ball=fly(r,kind,from,h,aim,ps[id],quality,coaches[team],f[id],contact);
      lastStroke[id]={time:total,back:contact?.geometry?.back??true,yaw:contact?.geometry?.yaw??(side(id)===0?0:Math.PI)};
      const cross=crossAt(ball),netFault=!cross||cross.z<netHeight(cross.y)||Math.abs(cross.y)>width;
      const legal=n?inCourt(ball.to,os):legalServe(ball.to,os,serverSign);
      const clearOut=!legal&&(Math.abs(ball.to.y)>3.27||depth(os,ball.to)>6.95||(!n&&depth(os,ball.to)<1.78));
      teamPlans[opp].combo=nextCombo(teamPlans[opp].combo,kind);
      const hit=netFault||clearOut?null:intercept(ball,cross,n===0?[receiver]:rivals,pos,vel,mob,ps,os,kind,teamPlans[opp],ready,total,lastStroke);
      let duration=hit?.t??(netFault?(cross?.t??ball.T):ball.T),outcome='return',terminal=null;
      if(netFault||(!hit&&!legal)){winner=opp;outcome=netFault?'net':'out';reason=netFault?'下网':n?'出界':'发球出界';terminal=n&&quality<.72?'forced_error':'unforced_error';}
      else if(!hit){winner=team;outcome='winner';reason='落地得分';terminal='winner';}
      else if(n===127){winner=opp;outcome='guard';reason='超长回合保护';terminal='unforced_error';}
      if(contact?.special)ready[id]=total+contact.special.recovery;
      else if(contact?.geometry?.jump)ready[id]=total+contact.geometry.flightTime*.55;
      const form=[null,null];
      if(raised.includes(kind)){form[team]='defend';form[opp]='attack';}
      else if(down.includes(kind)||['short','drop','net'].includes(kind)){form[team]='attack';form[opp]=kind==='short'?'flat':'defend';}
      else {form[team]='flat';form[opp]='flat';}
      if(hit&&['drop','net','block','push','drive'].includes(kind)){
        if(hit.q.z>1.70&&hit.quality>.79){form[team]='defend';form[opp]='attack';}
        else if(hit.q.z<1.15&&['drop','net','block','push'].includes(kind)){form[team]='attack';form[opp]='defend';}
      }
      const anchors=Object.assign({},shapeTargets(team,form[team],pos,side(id),hit?.q.y??ball.to.y,coaches[team],id,pos[id],teamPlans[team],ready,total),
        shapeTargets(opp,form[opp],pos,os,hit?.q.y??ball.to.y,coaches[opp],hit?.id,hit?.foot,teamPlans[opp],ready,total));
      if(newCombo&&form[team]!=='defend'&&(coaches[team].rotation!=='fixed'||newCombo.type==='rear_press')){
        const w=newCombo.type==='rear_press'?.95:form[team]==='attack'?.86:.36;
        for(const [member,to] of [[newCombo.front,newCombo.frontTo],[newCombo.rear,newCombo.rearTo]])
          anchors[member]=pt(anchors[member].x*(1-w)+to.x*w,anchors[member].y*(1-w)+to.y*w);
      }
      if(contact?.special?.type==='dive'){
        // The standing partner temporarily owns the central cover until the fallen player recovers.
        const mate=id^1;anchors[mate]=pt(local(side(id),3.35,0).x,cl(-pos[id].y*.22,-.75,.75));
        anchors[id]=pos[id];
      }
      if(hit) {
        anchors[hit.id]=hit.foot;
        // Cover the complementary zone while the selected player commits to contact.
        const partner=hit.id^1, w=hit.special?.type==='dive'?.95:.55;
        anchors[partner]=pt(anchors[partner].x*(1-w)+hit.cover.x*w,anchors[partner].y*(1-w)+hit.cover.y*w);
        const mate=hit.id^1, sameLane=anchors[mate].y-hit.foot.y;
        if(Math.abs(anchors[mate].x-hit.foot.x)<1.2 && Math.abs(sameLane)<1.05)
          anchors[mate].y=cl(hit.foot.y+(sameLane<0?-1:1)*1.18,-2.75,2.75);
      }
      const plans=ps.map((p,i)=>{
        const receive=hit?.id===i;
        const plan=motionPlan(pos[i],rootLimit(side(i),anchors[i]),vel[i],mob[i],Math.max(i===id?.10:.075,ready[i]-total),side(i),
          receive?duration-hit.prep:null,0,receive?hit.start:null);
        plan.walk=walk[i];return plan;
      });
      const coordination=coordinatePaths(plans,anchors,pos,vel,mob,side,hit,id,duration,ready,total);
      plans.forEach((p,i)=>p.walk=walk[i]);
      const states=plans.map(plan=>pathState(plan,duration));
      const ds=states.map(s=>s.travel), costs=ds.map((d,i)=>P.workload(baseKind(kind),d,id===i,n===1,duration)+(i===id?(contact?.special?.load||0)+(contact?.geometry?.jump?.38:0):0));
      costs.forEach((cost,i)=>{const w=cost*P.loadScale(ps[i]);strain[i]+=.145*w;carry[i]+=.012*w;walk[i]+=ds[i];});
      const acute=means(strain).map(v=>Math.min(100,v*2.8));peak=peak.map((a,i)=>Math.max(a,acute[i]));
      const end=states.map(s=>s.pos);
      const geom=x.detail&&(contact?.geometry?{...contact.geometry}:P.contactGeometry(pos[id],{...from,z:h},side(id),mob[id],vel[id]));
      if(geom && geom.feasible) geom.impact=P.impactPose(geom,{...from,z:h},lastContact||{x:0,y:0,z:0},P.ballVelocity(ball,0),mob[id].body);
      // The compact branch omits paths only. It uses identical decisions and random draws.
      const e={n:n+1,actor:team,hitter:id,receiver:hit?.id??null,kind,duration,time:total,outcome,
        terminal,forcedError:terminal==='forced_error',receiverError:false,distances:sums(ds),costs:means(costs),
        jump:!!contact?.geometry?.jump,jumpSmash:kind==='smash'&&!!contact?.geometry?.jump,specialRescue:contact?.special||null,
        fatigue:means(fatigue()),acuteFatigue:acute,memberDistance:ds,memberFatigue:fatigue(),formation:form,coordination,
        comboSetup:newCombo?{type:newCombo.type,first:newCombo.first,follow:newCombo.follow,lane:newCombo.lane}:null,
        comboFollow:completed?{type:completed.type,expected:completed.follow,reply:completed.reply,executed:id===completed.follow,attack:down.includes(kind)||['push','drive'].includes(kind)}:null};
      if(x.detail) Object.assign(e,{start:pos,end,plans,ball,aim,strokeQuality:quality,quality:hit?.quality??null,
        contactGeometry:geom.feasible?geom:null,landing:outcome==='winner'||outcome==='out'?ball.to:null});
      events.push(e);total+=duration;
      for(const t of [0,1]){
        const [a,b]=pair(t);const front=teamPlans[t].combo?.front??(depth(side(a),anchors[a])<depth(side(b),anchors[b])?a:b);
        teamPlans[t]={combo:teamPlans[t].combo,front,intent:form[t]==='attack'?'press':form[t]==='defend'?'cover':'neutral',chain:form[t]==='attack'?Math.min(6,(teamPlans[t].chain||0)+1):0};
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
    ps.forEach((p,i)=>{const rec=P.recoveryScale(p);strain[i]*=Math.exp(-rest*rec/32);carry[i]*=Math.exp(-rest*rec/5500);});
    const tacticalState=[0,1].map(t=>({lost:t===winner?0:(x.tacticalState?.[t]?.lost||0)+1}));
    return {discipline:'MD',rescueModel:2,number:x.total+1,game:x.history.length+1,ends:x.ends,server,
      serverPlayer:hitter,receiverPlayer:receiver,right,nextRight:afterPoint(right,server,winner,gameEnd),
      scoreBefore:x.score.slice(),scoreAfter,gamesBefore:x.games.slice(),gamesAfter,gameEnd,interval,matchEnd,
      nextScore:gameEnd&&!matchEnd?[0,0]:scoreAfter,winner,reason,events,duration:total,
      fatigueStart:startFatigue,acutePeak:peak,fatigueEnd:means(fatigue()),strain:means(strain),carry:means(carry),
      memberLoad:{strain,carry},memberFatigueStart,memberFatigueEnd:fatigue(),tacticalState,tacticalMemory:[[],[]],
      bodyProfiles:ps.map(p=>({name:p.name,height_cm:p.height_cm,handedness:p.handedness}))};
  }
  const comboLabel=e=>e.comboFollow?.executed&&e.comboFollow.attack?(e.comboFollow.type==='rear_press'?'下压续攻':'抢网续攻'):e.comboSetup?.type==='rear_press'?'前封后攻':e.comboSetup?.type==='take_net'?'抢网组织':'';
  const eventLabel=e=>e.specialRescue?.type==='dive'?'鱼跃 · '+labels[e.kind]:e.jumpSmash?'跳杀':labels[e.kind];
  globalThis.SmashMD={point:initialPoint,service,positions,afterPoint,inCourt,legalServe,labels,forms,eventLabel,comboLabel,profileFor,tech,shotSigma,rootLimit,attackChance};
})(globalThis.SmashParts);

/* Same constructor/next/finish entry points for users of the spatial engine.
   The public inputs are two partnerships, each with two distinct member profiles. */
(function (MD,S) {
  class DoublesMatch {
    constructor(pairs,seed=2027,target=15) {
      if(target!==15)throw RangeError('MD v1.6 uses the career 15-point scoring system');
      if(pairs.length!==2||pairs.some(team=>team.members?.length!==2))throw TypeError('Provide two partnerships of two players');
      this.players=pairs.map(p=>({...p,attrs:p.attrs||p.attributes,raw:p.raw||p.attributes||p.attrs}));
      this.seed=seed>>>0;this.server=this.seed%2;this.ends=(this.seed>>>1)%2;this.target=target;
      this.score=[0,0];this.games=[0,0];this.gameScores=[];this.history=[];this.right=[0,0];
      this.strain=[0,0];this.carry=[0,0];this.chronic=[0,0];this.total=0;
      this.intervalTaken=false;this.done=false;this.winner=null;this.tacticalState=[];
    }
    next(detail=true) {
      if(this.done)return null;
      const game=MD.point({...this,seed:(this.seed+Math.imul(this.total,0x9e3779b1))>>>0,
        history:this.gameScores,interval_done:this.intervalTaken,detail});
      this.total++;this.right=game.nextRight.slice();this.server=game.winner;this.games=game.gamesAfter.slice();this.score=game.nextScore.slice();
      this.strain=game.strain;this.carry=game.carry;this.memberLoad=game.memberLoad;this.tacticalState=game.tacticalState;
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
