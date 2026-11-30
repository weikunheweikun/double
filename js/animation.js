/* math */
globalThis.SmashAnimMath=(()=>{
const cl=(x,a,b)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t,pt=(x,y,z=0)=>({x,y,z});
const blend=(a,b,u)=>pt(mix(a.x,b.x,u),mix(a.y,b.y,u),mix(a.z,b.z,u));
// All lengths are metres. The racket is a rigid extension of the dominant wrist.
const V={add:(a,b)=>pt(a.x+b.x,a.y+b.y,a.z+b.z),sub:(a,b)=>pt(a.x-b.x,a.y-b.y,a.z-b.z),mul:(a,k)=>pt(a.x*k,a.y*k,a.z*k),dot:(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z,len:a=>Math.hypot(a.x,a.y,a.z),unit(a){return this.mul(a,1/(this.len(a)||1))}};
const BODY=globalThis.SmashParts.BODY;
const smooth=u=>{u=cl(u,0,1);return u*u*(3-2*u)};
function armIK(shoulder,wrist,pole,L1=BODY.upperArm,L2=BODY.forearm){let d=V.sub(wrist,shoulder),u=V.unit(d),n=cl(V.len(d),.045,L1+L2-.001),w=V.add(shoulder,V.mul(u,n)),a=(L1*L1-L2*L2+n*n)/(2*n),h=Math.sqrt(Math.max(0,L1*L1-a*a)),perp=V.sub(pole,V.mul(u,V.dot(pole,u)));if(V.len(perp)<1e-5)perp=V.sub(pt(0,1,0),V.mul(u,u.y));if(V.len(perp)<1e-5)perp=pt(0,0,1);return {elbow:V.add(shoulder,V.add(V.mul(u,a),V.mul(V.unit(perp),h))),wrist:w};}
const bezier=(a,b,c,u)=>blend(blend(a,b,u),blend(b,c,u),u);
return {cl,mix,pt,blend,V,smooth,armIK,bezier,BODY};
})();


/* Whole-body motion / rare rescue choreography (presentation only).
   Never consumes the match RNG or expands physical reach. */
globalThis.SmashRescues=(()=>{
 const {cl,pt,V,smooth}=SmashAnimMath, selected=new WeakMap();
 const names={spin:'反手区快速转身救球',between:'胯下救球',dive:'鱼跃救球'};
 function hash(r,e){let a=(Math.imul((r.number||1)+19,0x9e3779b1)^Math.imul(e.n+11,0x85ebca6b)^Math.imul(Math.round(e.ball.from.x*1000),0xc2b2ae35)^Math.round(e.ball.from.y*1000))>>>0;a=Math.imul(a^(a>>>16),0x7feb352d);a=Math.imul(a^(a>>>15),0x846ca68b);return ((a^(a>>>16))>>>0)/4294967296;}
 function alternate(e,previous,B,side,type){
  const g=e.contactGeometry,q=pt(e.ball.from.x,e.ball.from.y,e.ball.h),root=e.start[e.hitter],front=side===0?1:-1,hand=B.hand;
  let hip={...g.hip},center={...g.center},yaw=g.yaw,shoulder,aim,wrist,normal;
  if(type==='dive'){
   const d=V.unit(pt(q.x-root.x,q.y-root.y,0));if(V.len(d)<.5)return null;
   // Lower the whole torso as a unit; the free arm can brace the landing.
   hip=pt(root.x+d.x*.06,root.y+d.y*.06,.42*B.scale);
   center=V.add(hip,V.mul(V.unit(pt(d.x*.89,d.y*.89,.46)),B.torso));
   yaw=Math.atan2(d.y,d.x);
  }else if(type==='between'){
   // Turn away from the shuttle and crouch, creating a real corridor below the hips.
   const dx=(q.x-root.x)*front,shift=cl(dx*.28,-.23*B.scale,.23*B.scale);
   hip=pt(root.x+front*shift,root.y+cl((q.y-root.y)*.24,-.08,.08),.68*B.scale);
   center=V.add(hip,V.mul(V.unit(pt(front*.30,0,1)),B.torso));yaw=(side===0?0:Math.PI)+(dx>0?Math.PI:0);
  }
  const right=pt(-Math.sin(yaw)*hand,Math.cos(yaw)*hand,0);shoulder=V.add(center,V.mul(right,B.shoulderHalf));
  const delta=V.sub(q,shoulder),dist=V.len(delta);if(dist>B.upperArm+B.forearm+B.racketCenter-.012||dist<.12)return null;
  const pose={...g,hip,center,shoulder,yaw};
  const vin=Smash.ballVelocity(previous.ball,previous.duration),vout=Smash.ballVelocity(e.ball,0);
  let impact=SmashParts.impactPose(pose,q,vin,vout,B);
  if(type==='between'){
   // Shaft must enter the space between the legs; reject an impossible trick.
   let best=null;
   for(const x of [-.18,-.09,0,.09,.18])for(const z of [-.14,-.08,-.02,.04]){
    const want=pt(hip.x+front*x*B.scale,hip.y,hip.z+z*B.scale),a=V.unit(V.sub(q,want)),w=V.sub(q,V.mul(a,B.racketCenter)),arm=V.len(V.sub(w,shoulder));
    if(arm>B.upperArm+B.forearm-.008||arm<.07||w.z<.14||w.z>hip.z+.045||Math.abs(w.y-hip.y)>.19*B.scale||Math.abs(w.x-hip.x)>.25*B.scale)continue;
    const shaftMid=V.add(w,V.mul(a,B.racketCenter*.35));if(Math.abs(shaftMid.y-hip.y)>.19*B.scale||shaftMid.z>hip.z-.025)continue;
    const merit=Math.abs(w.x-hip.x)*.6+Math.abs(w.y-hip.y)+Math.abs(w.z-(hip.z-.07*B.scale));if(!best||merit<best.merit)best={a,w,merit};
   }if(!best)return null;aim=best.a;wrist=best.w;
   const n=V.unit(V.sub(vout,vin));normal=V.unit(V.sub(n,V.mul(aim,V.dot(n,aim))));if(V.len(normal)<.1)return null;
   impact={...impact,wrist,aim,normal};
  }
  if(V.len(V.sub(impact.wrist,shoulder))>B.upperArm+B.forearm-.002||impact.wrist.z<.06)return null;
  return {...pose,impact};
 }
 function prepare(r){
  if(r.rescueModel===2){for(const e of r.events){const s=e.specialRescue;if(s&&e.contactGeometry?.feasible)selected.set(e,{type:s.type,geometry:e.contactGeometry,label:names[s.type],pre:s.pre,post:s.post});}return;}
  const key=Math.max(...(r.scoreBefore||[0,0]))>=13||((r.scoreBefore||[]).length===2&&Math.min(...r.scoreBefore)>=11&&Math.abs(r.scoreBefore[0]-r.scoreBefore[1])<=2);
  let used=false;
  for(let j=2;j<r.events.length&&!used;j++){
   const e=r.events[j],prev=r.events[j-1],a=prev.receive,g=e.contactGeometry;if(!g?.feasible||!a||a.failed||prev.outcome!=='return'||g.jump||!['lift','block','drive','clear','drop','net','punch'].includes(e.kind))continue;
   const B=SmashParts.bodyFor(r.bodyProfiles?.[e.hitter]),side=(e.hitter>>1)^r.ends,root=e.start[e.hitter],front=side===0?1:-1,dx=(e.ball.from.x-root.x)*front,dy=(e.ball.from.y-root.y)*front*B.hand,h=e.ball.h,reach=Math.hypot(dx,dy),speed=Math.hypot(e.plans[e.hitter].initial?.x||0,e.plans[e.hitter].initial?.y||0);
   const pressure=a.burden??0,extension=g.extension??0;
   if(pressure<.22&&extension<.84&&!a.rescue&&(a.speed??0)<11&&(a.rapid??0)<.55)continue;
   // Only choose when the incoming ball and recorded movement allow the action.
   const options=[];
   if(dy<-.29*B.scale&&dx<.42&&h>.95&&h<2.42+B.heightDelta&&prev.duration>=.59&&e.duration>=.28&&speed<3.6)options.push('spin');
   if(Math.abs(dy)<.30*B.scale&&dx>-.72*B.scale&&dx<.88*B.scale&&Math.abs(dx)>.17*B.scale&&h>=.20&&h<.66*B.scale&&prev.duration>=.26&&e.duration>=.30)options.push('between');
   if(h<.70*B.scale&&reach>.93*B.scale&&extension>.76&&prev.duration>=.34&&e.duration>=.48&&speed<4.7)options.push('dive');
   if(!options.length)continue;
   const u=hash(r,e);
   for(const type of options.slice().reverse()){const chance=type==='spin'?(key?.11:.035):type==='dive'?(key?.28:.10):(key?.32:.12);if(u>=chance)continue;
    const geometry=type==='spin'?g:alternate(e,prev,B,side,type);if(!geometry)continue;
    selected.set(e,{type,geometry,label:names[type],pre:type==='spin'?Math.min(.70,prev.duration*.94):type==='dive'?.32:.26,post:type==='spin'?.32:type==='dive'?.58:.32});used=true;break;
   }
  }
 }
 return {prepare,get:e=>e&&selected.get(e)};
})();

/* strokes */
globalThis.SmashStrokes=(()=>{
// Court coordinates are expressed in the player's net-facing frame, independent of camera and ends.
// Racket side is supplied by the match body profile; the stroke type is inferred from contact geometry.
function action(e,ends,hand=1,deltaZ=0){
 const front=((e.hitter>>1)^ends)===0?1:-1,p=e.start[e.hitter],dy=(e.ball.from.y-p.y)*front*hand,forward=(e.ball.from.x-p.x)*front,h=e.ball.h,k=e.kind,depth=((e.hitter>>1)^ends)===0?6.7-p.x:p.x-6.7,entry=e.plans?.[e.hitter]?.initial||{x:0,y:0};
 const back=dy<-.12,highBack=dy<-.30&&(dy<-.48||forward<.16||h<2.45+deltaZ||entry.y*front*hand<-.65),jumpAttack=e.contactGeometry?.jump===true||(!e.contactGeometry&&k==='smash'&&h>=2.53+deltaZ&&depth>=2.25&&Math.abs(dy)<.72&&Math.hypot(entry.x,entry.y)<2.65);
 let type=['short','long'].includes(k)?'serveBack':h>1.92?(highBack&&!['smash','half','kill'].includes(k)?'overBack':jumpAttack?'jump':'overFore'):h<1.35||['net','lift','block'].includes(k)?(back?'lowBack':'lowFore'):(back?'back':'fore');
 const shared=e.contactGeometry?.strokeType||e.committedStrokeType;if(shared&&!['short','long'].includes(k)){type=shared==='aroundHead'||shared==='overFore'?(jumpAttack?'jump':'overFore'):shared;if(['net','lift','block'].includes(k)&&!['overBack','overFore','jump'].includes(type))type=shared.toLowerCase().includes('back')?'lowBack':'lowFore';}
 const actualBack=type.toLowerCase().includes('back'),around=shared?shared==='aroundHead':back&&['jump','overFore'].includes(type);
 return {type,back:actualBack,side:dy,aroundHead:around,label:{serveBack:'反手短发球',serveFore:'反手偷后场',jump:['smash','half','kill'].includes(k)?(around?'头顶区杀球':'正手高点杀球'):(around?'头顶区正手高点击球':'正手高点击球'),overBack:'反手过顶击球',overFore:k==='smash'?(around?'头顶区下压杀球':'站姿下压杀球'):around?'头顶区正手':'正手过顶击球',lowBack:'反手低位救球',lowFore:'正手低位救球',back:'反手平抽 / 挡球',fore:'正手平抽 / 挡球'}[type]};
}
// Separate backhand preparation and follow-through; not a mirrored forehand.
// Each vector is [forward, racket-side, relative height] in the rotated torso frame.
const BACKHAND={
 serveBack:{prep:[.30,-.27,-.26],in:[.43,-.22,-.30],follow:[.63,.10,-.12],yaw:[-.30,-.18,.06],elbow:[.26,-.36,-.55]},
 lowBack:{prep:[.25,-.44,-.36],in:[.38,-.64,-.54],follow:[.57,-.06,-.02],yaw:[-.82,-.55,-.12],elbow:[.42,-.75,-.32]},
 back:{prep:[.23,-.48,.12],in:[.35,-.59,.15],follow:[.64,.23,.18],yaw:[-.92,-.61,-.10],elbow:[.48,-.78,.20]},
 overBack:{prep:[.02,-.50,.38],in:[.19,-.51,.79],follow:[.46,.14,.55],yaw:[-1.70,-1.30,-.38],elbow:[.36,-.58,.85]}
};
const MOTION={short:{pre:.22,post:.23,wind:.24,turn:.25,prep:[-.03,-.20,-.25],follow:[.43,.10,-.10],drive:.36},long:{pre:.40,post:.40,wind:.60,turn:.75,prep:[-.37,.36,-.42],follow:[.40,-.35,.45],drive:.48},clear:{pre:.36,post:.39,wind:1.02,turn:.78,prep:[-.47,.41,.63],follow:[.53,-.30,.02],drive:.48},punch:{pre:.30,post:.31,wind:.82,turn:.62,prep:[-.35,.42,.60],follow:[.55,-.21,.07],drive:.40},smash:{pre:.43,post:.43,wind:1.26,turn:.96,prep:[-.50,.48,.47],follow:[.39,-.63,-.61],drive:.48},half:{pre:.31,post:.30,wind:.87,turn:.62,prep:[-.34,.39,.63],follow:[.48,-.28,-.23],drive:.43},drop:{pre:.34,post:.29,wind:.88,turn:.48,prep:[-.35,.39,.65],follow:[.38,-.14,-.02],drive:.29},drive:{pre:.18,post:.23,wind:.43,turn:.47,prep:[-.20,.39,.08],follow:[.42,-.17,.04],drive:.35},net:{pre:.22,post:.24,wind:.22,turn:.23,prep:[.14,.32,-.35],follow:[.43,.05,-.12],drive:.21},kill:{pre:.19,post:.25,wind:.52,turn:.50,prep:[-.13,.36,.43],follow:[.43,-.12,-.29],drive:.37},lift:{pre:.26,post:.32,wind:.42,turn:.42,prep:[-.18,.43,-.57],follow:[.46,-.20,.45],drive:.39},block:{pre:.14,post:.20,wind:.17,turn:.19,prep:[.18,.30,-.27],follow:[.40,.04,-.05],drive:.18}};
// Animation timing calibration retained from the shared motion engine; not a collision solver.
const windows=new WeakMap();
const kinematics=new WeakMap();
function impactMotion(e,prev){
 const g=SmashRescues.get(e)?.geometry||e.contactGeometry;if(!g?.impact)return null;
 const {V,pt,cl}=SmashAnimMath, n=g.impact.normal;
 const vo=Smash.ballVelocity(e.ball,0),vi=prev?Smash.ballVelocity(prev.ball,prev.duration):pt(0,0,0);
 const out=Math.max(0,V.dot(vo,n)),incoming=V.dot(vi,n),rest=.55;
 // Effective restitution approximation for the normal component; defensive blocks may absorb energy.
 const speed=cl((out+rest*incoming)/(1+rest),0, e.kind==='smash'?65:45);
 return {speed,out:V.len(vo),incoming:V.len(vi),normal:n};
}
function impactCurve(e,dt,M,B,R,baseAim,baseWrist){
 const g=SmashRescues.get(e)?.geometry||e.contactGeometry, data=kinematics.get(e);if(!g?.impact||!data||e.miss)return null;
 const {V,pt,cl,smooth,blend}=SmashAnimMath, I=g.impact, a=I.aim,n=I.normal;
 const w=V.sub(I.wrist,g.shoulder), radial=V.unit(w),max=B.upperArm+B.forearm-.003;
 // Wrist translation is bounded separately from racket-head angular acceleration.
 const margin=cl((max-V.len(w))/.12,0,1),wdir=V.unit(V.sub(n,V.mul(radial,V.dot(n,radial)*(1-margin))));
 const projection=Math.max(0,V.dot(wdir,n)),wSpeed=Math.min(e.kind==='smash'?6.5:4.5,data.speed*.20)*projection;
 const omega=Math.max(0,(data.speed-wSpeed*projection)/B.racketCenter);
 const back=['short','long'].includes(e.kind)||g.back, compact=['net','block','short'].includes(e.kind);
 const thetaMax=compact?.38:back?.80:1.02,travel=compact?.065:.14;
 const turn=thetaMax*Math.tanh(dt*omega/thetaMax),shift=travel*Math.tanh(dt*wSpeed/travel);
 const axis=V.unit(V.add(V.mul(a,Math.cos(turn)),V.mul(n,Math.sin(turn))));
 const norm=V.unit(V.add(V.mul(n,Math.cos(turn)),V.mul(a,-Math.sin(turn))));
 const goal=V.add(R,V.add(w,V.mul(wdir,shift)));
 const span=Math.min(dt<0?M.pre:M.post,compact?.105:.145),weight=smooth(1-Math.abs(dt)/Math.max(.001,span));
 if(weight<=0)return null;
 let aim=V.unit(blend(baseAim,axis,weight));if(V.len(aim)<.01)aim=axis;
 return {aim,wrist:blend(baseWrist,goal,weight),normal:norm,weight,speed:data.speed};
}
function prepareWindows(r){for(let j=0;j<r.events.length;j++){let e=r.events[j],m=MOTION[e.kind]||MOTION.drive,s=SmashRescues.get(e),prev=r.events[j-1],prevOwn=r.events.slice(0,j).findLast(x=>x.hitter===e.hitter),next=r.events[j+1],pre=s?.pre??m.pre,post=s?.post??m.post;
 if(prev){const read=s?0:Math.min(prev.plans[e.hitter]?.readDelay??0,prev.duration*.68);pre=Math.min(pre,Math.max(.045,prev.duration-read));if(prevOwn&&!s)pre=Math.min(pre,(prev.duration+prevOwn.duration)*.48);}
 if(next){post=Math.min(post,(e.duration+next.duration)*.48);}
 if(e.contactGeometry?.jump){const half=e.contactGeometry.flightTime*.5;pre=Math.max(pre,half+.09);post=Math.max(post,half+.10);}
 windows.set(e,{...m,pre,post});const k=impactMotion(e,prev);if(k)kinematics.set(e,k);}}
const strokeMotion=e=>{const w=e&&windows.get(e);if(w)return w;const m=MOTION[e?.kind]||MOTION.drive,s=SmashRescues.get(e);return s?{...m,pre:s.pre,post:s.post}:e?.contactGeometry?.jump?{...m,pre:Math.max(m.pre,e.contactGeometry.flightTime*.5+.09),post:Math.max(m.post,e.contactGeometry.flightTime*.5+.10)}:m;};
return {action,MOTION,BACKHAND,strokeMotion,prepareWindows,impactCurve,impactMotion};
})();


/* Motion clips: normalized, hand-authored badminton key poses in player-local space.
   Channels: time, pelvis drop (m), torso yaw weight, lean (m), foot lift multiplier.
   Root motion is always supplied by the simulation; clips never change its timing. */
globalThis.SmashMotionClips=(()=>{
 const {cl,mix,smooth}=SmashAnimMath;
 const clips={
  ready:[[0,.028,0,.035,0],[1,.028,0,.035,0]],
  split:[[0,.025,0,.035,0],[.32,.012,0,.035,.6],[.62,.105,0,.045,.25],[1,.035,0,.045,0]],
  chasse:[[0,.055,.16,.045,0],[.20,.040,.18,.065,.65],[.52,.025,.18,.08,1],[.78,.055,.16,.055,.55],[1,.065,.16,.045,0]],
  forward:[[0,.045,.12,.045,0],[.22,.027,.17,.075,.7],[.58,.02,.18,.095,1],[.82,.055,.15,.06,.45],[1,.07,.12,.035,0]],
  rearBack:[[0,.055,.38,.045,0],[.22,.04,.49,.06,.7],[.55,.027,.55,.07,1],[.82,.065,.47,.04,.45],[1,.072,.37,.025,0]],
  rearForeLong:[[0,.065,.54,.025,0],[.18,.045,.65,.045,.35],[.44,.028,.72,.075,1],[.72,.055,.68,.05,.72],[.90,.115,.59,-.015,.12],[1,.12,.52,-.025,0]],
  rearForePlant:[[0,.07,.60,.02,0],[.28,.035,.72,.065,.55],[.55,.055,.76,.045,1],[.81,.13,.64,-.04,.25],[1,.145,.53,-.03,0]],
  rearFore:[[0,.05,.43,.045,0],[.23,.035,.59,.065,.7],[.56,.02,.67,.07,1],[.83,.06,.56,.04,.45],[1,.065,.43,.025,0]],
  crossover:[[0,.045,.38,.05,0],[.25,.025,.48,.08,.8],[.60,.025,.53,.09,1],[.83,.055,.45,.055,.45],[1,.065,.38,.04,0]],
  brake:[[0,.035,.35,.065,0],[.40,.095,.30,.02,.6],[.72,.10,.24,-.025,.4],[1,.035,.14,.025,0]],
  lunge:[[0,.025,.25,.04,0],[.38,.115,.38,.10,.7],[.61,.22,.42,.15,1],[.80,.14,.32,.09,.35],[1,.04,.18,.04,0]],
  powerSmash:[[0,.02,.60,.02,0],[.22,.115,.92,-.055,0],[.47,.14,1,-.05,0],[.56,.025,.80,.02,0],[.64,0,.24,.14,0],[.75,.07,.60,.24,0],[.87,.105,.35,.13,0],[1,.035,.08,.04,0]],
  scissor:[[0,.055,.55,.05,0],[.27,.085,.68,.07,.6],[.52,.0,.72,.06,1],[.77,.04,.45,.05,.6],[1,.07,.20,.04,0]],
  travelStride:[[0,.052,.24,.075,0],[.18,.04,.28,.11,.48],[.43,.022,.30,.14,1],[.70,.048,.28,.10,.70],[.90,.085,.22,.05,.10],[1,.095,.20,.035,0]],
  plantLunge:[[0,.045,.20,.05,0],[.25,.06,.24,.10,.55],[.55,.10,.28,.14,1],[.82,.17,.24,.15,.24],[1,.20,.20,.12,0]],
  pushOff:[[0,.14,.20,.04,0],[.24,.095,.20,.075,.40],[.56,.035,.19,.12,1],[.85,.035,.15,.06,.30],[1,.06,.12,.035,0]],
  chaseRun:[[0,.028,.80,.055,0],[.22,.045,.95,.10,.68],[.51,.024,1,.13,1],[.79,.048,.90,.08,.52],[1,.028,.72,.035,0]],
  attackStep:[[0,.028,.10,.035,0],[.20,.052,.16,.09,.58],[.48,.025,.20,.13,1],[.80,.053,.14,.08,.48],[1,.028,.10,.035,0]],
  netLunge:[[0,.028,.12,.035,0],[.25,.05,.24,.08,.58],[.55,.085,.36,.13,1],[.82,.14,.30,.14,.30],[1,.028,.20,.035,0]],
  lungeExit:[[0,.028,.20,.035,0],[.20,.075,.25,.06,.34],[.50,.038,.20,.11,1],[.83,.035,.12,.06,.38],[1,.028,.08,.035,0]],
  recovery:[[0,.09,.27,.02,0],[.35,.055,.20,.055,.8],[.65,.025,.16,.07,1],[1,.035,.08,.035,0]],
  rescue:[[0,.025,.28,.03,0],[.33,.09,.40,.09,.65],[.58,.18,.50,.16,1],[.81,.13,.35,.10,.40],[1,.045,.18,.035,0]]
 };
 function sample(name,u){const a=clips[name]||clips.ready;u=cl(u,0,1);let k=1;while(k<a.length-1&&a[k][0]<u)k++;const x=a[k-1],y=a[k],f=smooth((u-x[0])/(y[0]-x[0]||1));return {drop:mix(x[1],y[1],f),yaw:mix(x[2],y[2],f),lean:mix(x[3],y[3],f),lift:mix(x[4],y[4],f)};}
 function direction(df,ds){const rear=smooth((-df-.18)/.64),sign=Math.tanh(ds*4),lateral=smooth((Math.abs(ds)-.38)/.47);return mix(.18*sign*lateral,sign*mix(.34,.78,smooth((ds+.35)/.70)),rear);}
 function gait(df,ds,speed){if(speed<.22)return 'ready';if(df<-.33)return ds<0?'rearBack':'rearFore';if(Math.abs(ds)>.65)return speed>3.15?'crossover':'chasse';return 'forward';}
 return {clips,sample,direction,gait};
})();

/* footwork */
globalThis.SmashFootwork=(()=>{
const {cl,mix,smooth}=SmashAnimMath;
// A gait cycle is driven by actual distance travelled, not wall-clock time.
// Each foot remains at its last step anchor until the swing phase; the final
// anchor matches the stop position, so no walking in place at a stroke boundary.
function stepAnchor(progress,length,j,step){if(length<.10)return {at:progress,lift:0};let stride=2*step,anchors=[0];for(let x=(j===1?step:stride);x<length-.11;x+=stride)anchors.push(x);anchors.push(length);for(let k=1;k<anchors.length;k++){let a=anchors[k-1],b=anchors[k],d=b-a,lo=a+d*.19,hi=a+d*.81;if(progress<=hi){let u=cl((progress-lo)/Math.max(.001,hi-lo),0,1);return {at:mix(a,b,smooth(u)),lift:Math.sin(Math.PI*u)*Math.min(.14,.06+d*.07)};} }return {at:length,lift:0};}
// World-space planted feet sampled from the actual travelled path. The gait
// clock uses cumulative rally distance, not frame time or stroke number.
function gaitFoot(plan,t,side,j,prevPlan,prevDuration,nextPlan,nextDuration,front,eventDuration){
 const S=Smash,state=S.pathState(plan,t),walk=plan.walk||0,cycle=1.06,stance=.62,phase=((walk+state.travel)/cycle+(j===1?0:.5))%1;
 const base=walk+state.travel-phase*cycle,anchor=base+stance*cycle*.5;
 function sample(distance){let p=plan,duration=t;const last=eventDuration??(plan.model===5?plan.nodes.at(-1)[0]:(plan.shape?plan.delay+plan.shape.total*plan.scale:t));duration=last;
   if(distance<walk&&prevPlan){p=prevPlan;duration=prevDuration;}
   else if(nextPlan&&distance>walk+S.pathState(plan,last).travel){p=nextPlan;duration=nextDuration;}
   const local=distance-(p.walk||0),end=S.pathState(p,duration).travel;let lo=0,hi=duration;
   for(let n=0;n<11;n++){const mid=(lo+hi)*.5;if(S.pathState(p,mid).travel<local)lo=mid;else hi=mid;}
   const s=S.pathState(p,local<=0?0:local>=end?duration:(lo+hi)*.5),v=s.vel,speed=Math.hypot(v.x,v.y),dx=mix(front,v.x/Math.max(.001,speed),smooth(speed/.65)),dy=v.y/Math.max(.001,speed)*smooth(speed/.65);
   const lateral=smooth((Math.abs(dy)-.35)/.55),retreat=smooth((-dx*front-.15)/.65)*smooth(speed/.8),wide=.17+.05*lateral+.02*retreat*(1-lateral),turn=(front===1?0:Math.PI)+retreat*Math.tanh(dy*front*4+(side===0?.4:-.4))*1.05;
   // Support anchor orientation is fixed at the moment of planting.
   return {x:s.pos.x-Math.sin(turn)*j*wide+dx*.045,y:s.pos.y+Math.cos(turn)*j*wide+dy*.045};
 }
 const a=sample(anchor);if(phase<stance)return {...a,lift:0};const b=sample(anchor+cycle),u=cl((phase-stance)/(1-stance),0,1),v=smooth(u);
 return {x:mix(a.x,b.x,v),y:mix(a.y,b.y,v),lift:Math.sin(Math.PI*u)*.115};
}
// Build a deterministic footfall schedule over the whole rally. The world-space
// anchors do not reset at a shot boundary, and support feet remain fixed.
const tracks=new WeakMap(),prepared=new WeakSet();
function prepareRally(r){
 if(!r?.events?.length||!r.events.every(e=>e.plans?.length===4)||prepared.has(r))return;prepared.add(r);SmashRescues.prepare(r);SmashStrokes.prepareWindows(r);SmashSkeleton.prepareMemory(r);
 for(let i=0;i<4;i++){
  const front=((i>>1)^r.ends)===0?1:-1,body=SmashParts.bodyFor(r.bodyProfiles?.[i]),hand=body.hand,scale=body.scale,dominant=hand===1?1:0,samples=[],contacts=[],ownShots=[],bouts=[];let distance=0,time=0,last=null;
  for(const e of r.events){let p=e.plans[i];if(e.hitter===i){const c={t:time,x:e.ball.from.x,y:e.ball.from.y,h:e.ball.h,kind:e.kind,geometry:e.contactGeometry};ownShots.push(c);if(e.n>1)contacts.push(c);}for(let k=0,n=Math.max(1,Math.ceil(e.duration/.02));k<=n;k++){if(k===0&&samples.length)continue;let t=e.duration*k/n,q=Smash.pathState(p,t),pos=q.pos;if(last)distance+=Math.hypot(pos.x-last.x,pos.y-last.y);samples.push({t:time+t,d:distance,x:pos.x,y:pos.y,vx:q.vel.x,vy:q.vel.y});last=pos;}time+=e.duration;}
  const first=samples[0],stance=(q,j)=>({x:q.x-.015*front,y:q.y+(j===0?-1:1)*front*.26*scale,yaw:0}),feet=[stance(first,0),stance(first,1)],initial=feet.map(q=>({...q})),steps=[[],[]];let lead=dominant;
  function sample(t){let lo=0,hi=samples.length-1;while(hi-lo>1){let m=(lo+hi)>>1;if(samples[m].t<t)lo=m;else hi=m;}let a=samples[lo],b=samples[hi],u=cl((t-a.t)/Math.max(.00001,b.t-a.t),0,1);return {t:mix(a.t,b.t,u),x:mix(a.x,b.x,u),y:mix(a.y,b.y,u),vx:mix(a.vx,b.vx,u),vy:mix(a.vy,b.vy,u),d:mix(a.d,b.d,u)};}
  function add(j,start,end,to,lift,clip="recovery"){let from=feet[j];const prev=steps[j].at(-1)?.end??0;start=Math.max(start,prev);let d=Math.hypot(to.x-from.x,to.y-from.y);
   // Start a long swing earlier if the same foot has already finished its support phase.
   start=Math.max(prev,0,Math.min(start,end-d/7.8));if(end-start<.065)return;let max=10.2*(end-start)/1.5;if(d>max){let f=max/d;to={...to,x:mix(from.x,to.x,f),y:mix(from.y,to.y,f)};}to={...to,yaw:to.yaw??0};steps[j].push({start,end,from,to,lift,clip});feet[j]=to;}
  function bout(a,b,stop){const A=samples[a],B=samples[b],len=B.d-A.d,dt=B.t-A.t;if(len<.055||dt<.06)return;
   // Timed contacts, not a distance-only gait clock: begin swing promptly,
   // use a short elastic flight, then plant through the next footfall.
   const meanSpeed=len/dt,long=len>1.65&&meanSpeed>1.25,rearFore=(B.x-A.x)*front<-.32&&(B.y-A.y)*front*hand>.25,stride=(rearFore?(long?.76:.62):long?.80:.66)*scale;
   const count=Math.max(1,Math.min(Math.max(1,Math.floor(dt/.115)),Math.max(Math.ceil(len/(stride*.84)),Math.ceil(dt/(long?.26:.27)))));
   let lastEnd=A.t,lat=(B.y-A.y)*front,forward=(B.x-A.x)*front,side=Math.abs(lat)>Math.abs(forward)*.90;
   const hit=contacts.find(c=>c.t>=A.t+.06&&c.t<=B.t+.14&&Math.abs(c.t-B.t)<.24);
   // Turn-and-run only on a long, fast rearward chase; retain normal overhead shuffles.
   const rearDist=-forward,turnSide=Math.abs(lat)>.32?Math.sign(lat):hand;
   const committedRear=!!hit?.geometry?.rearChase,impactLocal=Number.isFinite(hit?.geometry?.yaw)?Math.atan2(Math.sin(hit.geometry.yaw-(front===1?0:Math.PI)),Math.cos(hit.geometry.yaw-(front===1?0:Math.PI))):0;
   // Never advertise a full back-facing sprint if the committed stroke is a
   // prepared forehand or a net-facing backhand. For genuine rear-facing
   // contacts, use the same turn side as the committed shoulder geometry.
   const chase=smooth((rearDist-1.10)/.90)*smooth((meanSpeed-2.05)/1.30)*smooth((rearDist/Math.max(.01,len)-.48)/.35)*(hit?.geometry&&!committedRear&&Math.abs(impactLocal)<Math.PI/2?.55:1);
   const chaseYaw=committedRear||(hit?.geometry?.back&&Math.abs(impactLocal)>Math.PI/2)?impactLocal:turnSide*cl(Math.PI-Math.atan2(Math.abs(lat),Math.max(.01,rearDist)),1.60,2.68);
   const previous=ownShots.filter(c=>c.t<=A.t+.04).at(-1),attack=previous&&['smash','half','kill'].includes(previous.kind)&&A.t-previous.t<.85&&forward>.30;
   const netPlant=!!(hit&&hit.h<1.85&&Math.abs(hit.x-6.7)<2.7&&forward>.30&&len>.45);
   const prevLunge=contacts.filter(c=>c.t<=A.t+.05).at(-1),exit=prevLunge&&prevLunge.h<1.85&&A.t-prevLunge.t<.38&&forward<-.12;
   bouts.push({start:A.t,end:B.t,chase:committedRear?Math.max(.78,chase):chase,chaseYaw,committedRear,netPlant,hit:hit?.t??B.t,attack:!!attack,exit:!!exit,ux:(B.x-A.x)/Math.max(.01,len),uy:(B.y-A.y)/Math.max(.01,len)});
   if(hit&&(hit.h<1.85||rearFore))lead=count%2===0?dominant^1:dominant;else if(rearFore)lead=dominant;else if(side)lead=lat>0?1:0;else if(forward>.18&&count>1)lead=count%2===0?dominant^1:dominant;
   for(let k=0;k<count;k++){
    let end=A.t+dt*(k+1)/count,q=sample(end),before=sample(Math.max(A.t,end-.10)),future=sample(Math.min(B.t,end+.055)),dx=future.x-before.x,dy=future.y-before.y,mag=Math.hypot(dx,dy)||1,ux=dx/mag,uy=dy/mag;
    let forwardLocal=ux*front,sideLocal=uy*front,lateral=Math.abs(sideLocal)>Math.abs(forwardLocal)*.90,j=lead,sign=j===0?-1:1;
    if(lateral&&k===0&&!hit&&!rearFore){j=sideLocal>=0?1:0;sign=j===0?-1:1;}
    let leading=lateral&&sign*sideLocal>0,terminal=k===count-1,pace=Math.hypot(q.vx,q.vy),advance=terminal?.08:lateral?(leading?.30:.06):cl(.20+.025*pace,.20,.30);
    const plant=terminal&&hit&&j===dominant&&hit.h<1.85,rearPlant=terminal&&rearFore&&j===dominant;
    // Chassé: the lead foot opens, the trailing foot closes but never passes.
    // Backward movement rotates both feet only moderately; torso rotates independently.
    let chasePhase=smooth((end-A.t)/.20)*(committedRear?1:1-smooth((end-(hit?.t??B.t)+.32)/.32)),turn=mix(SmashMotionClips.direction(forwardLocal,sideLocal),chaseYaw,(committedRear?Math.max(.78,chase):chase)*chasePhase),rx=-Math.sin(turn)*front,ry=Math.cos(turn)*front,width=(rearFore?.19:lateral?.23:.195)*scale;
    let pred=sample(Math.min(B.t,end+(long?.10:.085)));let to={x:pred.x+ux*advance+rx*sign*width,y:pred.y+uy*advance+ry*sign*width};
    if(rearFore){const stagger=sign*(rearPlant?.15:.09);to.x-=Math.cos(turn)*front*stagger;to.y-=Math.sin(turn)*front*stagger;}
    if(plant){const body=sample(Math.min(time,hit.t)),dx=hit.x-body.x,dy=hit.y-body.y,mag=Math.hypot(dx,dy)||1,reach=netPlant?cl(mag*.60,.33,.58)*scale:cl(mag*.45,.26,.52);to={x:body.x+dx/mag*reach+rx*.09*hand,y:body.y+dy/mag*reach+ry*.09*hand};turn=cl(Math.atan2(dy*front,dx*front),-1.35,1.35);end=Math.min(end,Math.max(A.t+.075,hit.t-.015));}
    {let other=feet[j^1],separation=sign*((to.x-other.x)*rx+(to.y-other.y)*ry);if(separation<.15&&chase*chasePhase<.45){to.x+=rx*sign*(.15-separation);to.y+=ry*sign*(.15-separation);}}
    let start=Math.max(A.t,lastEnd-(long?.13:.075),end-(long?.31:.27)),clip=plant?(netPlant?'netLunge':'plantLunge'):chase*chasePhase>.30?'chaseRun':attack?'attackStep':exit?'lungeExit':rearPlant?'rearForePlant':rearFore?'rearForeLong':long&&!lateral&&forwardLocal>-.25?'travelStride':k===0&&Math.hypot(A.vx,A.vy)<.65?'pushOff':SmashMotionClips.gait(forwardLocal,sideLocal,pace);add(j,start,end,{...to,yaw:turn},plant?.135:chase*chasePhase>.30?.16:rearFore?.125:lateral?.105:long?.16:.125,clip);lead=j^1;lastEnd=end;
   }
   // Re-establish a ready base if time permits; both feet can close in turn.
   if(stop-B.t>.14){let end=Math.min(stop,B.t+.22),j=lead,to=stance(B,j);if(Math.hypot(to.x-feet[j].x,to.y-feet[j].y)>.12){add(j,B.t,end,to,.075);lead^=1;}
    if(stop-end>.13){j=lead;to=stance(B,j);if(Math.hypot(to.x-feet[j].x,to.y-feet[j].y)>.14){add(j,end,Math.min(stop,end+.18),to,.065);lead^=1;}}}
  }
  let begin=0;
  for(let k=1;k<samples.length;k++){
   const q=samples[k],v=Math.hypot(q.vx,q.vy);
   if(v<.22){let j=k;while(j+1<samples.length&&Math.hypot(samples[j+1].vx,samples[j+1].vy)<.22)j++;if(samples[j].t-q.t>.085){bout(begin,k,samples[j].t);begin=j;k=j;continue;}}
   // Treat a substantial change of direction as a plant/push-off boundary,
   // rather than planning a footfall across a reversal.
   if(k>begin+5&&samples[k].t-samples[begin].t>.22){let old=sample(q.t-.11),m=Math.hypot(old.vx,old.vy);if(v>.55&&m>.65&&(q.vx*old.vx+q.vy*old.vy)/(v*m)<-.10){bout(begin,k,q.t);begin=k;}}
  }
  bout(begin,samples.length-1,time);
  let offset=0;for(const e of r.events){tracks.set(e.plans[i],{initial,steps,offset,sample,bouts,duration:time});offset+=e.duration;}
 }
}
function scheduledFoot(plan,t,j){let tr=tracks.get(plan);if(!tr)return null;let i=j===-1?0:1,T=t+tr.offset,steps=tr.steps[i],lo=0,hi=steps.length;while(lo<hi){let m=(lo+hi)>>1;if(steps[m].end<=T)lo=m+1;else hi=m;}let step=steps[lo];if(!step||T<step.start){let q=lo?steps[lo-1].to:tr.initial[i];return {...q,lift:0,phase:0,clip:"ready"};}let u=cl((T-step.start)/(step.end-step.start),0,1),v=u*u*(3-2*u),clip=step.clip||"recovery";return {x:mix(step.from.x,step.to.x,v),y:mix(step.from.y,step.to.y,v),yaw:(step.from.yaw??0)+Math.atan2(Math.sin((step.to.yaw??0)-(step.from.yaw??0)),Math.cos((step.to.yaw??0)-(step.from.yaw??0)))*v,lift:SmashMotionClips.sample(clip,u).lift*step.lift,phase:u,clip};}
function motionFrame(plan,t){const tr=tracks.get(plan);if(!tr)return null;const T=cl(tr.offset+t,0,tr.duration),at=x=>tr.sample(cl(x,0,tr.duration));let vx=0,vy=0;for(const [d,w] of [[-.085,.12],[-.04,.23],[0,.30],[.04,.23],[.085,.12]]){const q=at(T+d);vx+=w*q.vx;vy+=w*q.vy;}const a=at(T-.07),b=at(T+.07),dt=Math.max(.02,b.t-a.t);return {vx,vy,ax:(b.vx-a.vx)/dt,ay:(b.vy-a.vy)/dt};}
// Rally-global time prevents restarting envelopes at each shot.
function technique(plan,t){const tr=tracks.get(plan);if(!tr)return null;const T=cl(tr.offset+t,0,tr.duration);let chase=0,yaw=0,lunge=0,attack=0,exit=0,lx=0,ly=0;
 for(const b of tr.bouts){if(T<b.start-.001||T>b.end+.24)continue;const u=smooth((T-b.start)/.28),v=b.committedRear?1-smooth((T-b.hit-.10)/.25):1-smooth((T-(Math.min(b.end,b.hit)-.40))/.40),w=b.chase*u*v;if(w>chase){chase=w;yaw=b.chaseYaw;}
  if(b.netPlant){const x=smooth((T-Math.max(b.start,b.hit-.31))/.24)*(1-smooth((T-b.hit)/.22));if(x>lunge){lunge=x;lx=b.ux;ly=b.uy;}}
  if(b.attack)attack=Math.max(attack,u*(1-smooth((T-b.end+.06)/.22)));
  if(b.exit)exit=Math.max(exit,u*(1-smooth((T-b.end+.06)/.22)));
 }return {chase,yaw,lunge,attack,exit,lx,ly};}
return {stepAnchor,gaitFoot,prepareRally,scheduledFoot,motionFrame,technique};
})();


/* Upper-body choreography. All channels are deterministic, sampled in rally
   time, and fade out before the exact engine contact. No engine RNG or root edits. */
globalThis.SmashGesture=(()=>{
 const {cl,mix,pt,V,blend,smooth}=SmashAnimMath;
 const poses={
  overhead:{ready:[.22,.23,-.15,.22,.12,1],load:[-.25,.33,.12,-.47,.10,.88],release:[.10,.33,.36,.26,.10,.95],free:[.32,-.27,.38],turn:.40,follow:[.24,-.25,-.26,.45,-.45,-.42]},
  smash:{ready:[.22,.24,-.12,.25,.15,1],load:[-.30,.35,.09,-.62,.12,.78],release:[.09,.36,.40,.32,.14,.90],free:[.37,-.27,.43],turn:.48,follow:[.24,-.39,-.44,.31,-.64,-.65]},
  overBack:{ready:[.23,-.15,-.12,.25,-.25,1],load:[.12,-.34,.16,-.25,-.78,.58],release:[.28,-.28,.30,.20,-.48,.85],free:[-.18,-.31,.03],turn:-.32,follow:[.38,.12,.02,.68,.31,.44]},
  lowFore:{ready:[.30,.17,-.28,.74,.32,.40],load:[.11,.36,-.44,.48,.48,-.35],release:[.33,.30,-.36,.78,.20,.12],free:[-.18,-.36,-.12],turn:.19},
  lowBack:{ready:[.28,-.16,-.28,.78,-.34,.40],load:[.21,-.38,-.42,.55,-.62,-.30],release:[.36,-.25,-.33,.78,-.32,.14],free:[-.22,-.31,-.15],turn:-.20},
  fore:{ready:[.29,.19,-.18,.65,.39,.70],load:[.00,.39,-.06,.33,.82,.28],release:[.27,.29,.02,.82,.24,.35],free:[.05,-.32,-.16],turn:.18},
  back:{ready:[.29,-.14,-.18,.68,-.42,.70],load:[.18,-.39,-.06,.25,-.82,.28],release:[.33,-.26,.02,.82,-.24,.35],free:[-.16,-.29,-.13],turn:-.20},
  block:{ready:[.31,-.03,-.24,.76,.04,.58],load:[.30,-.09,-.29,.83,-.15,.35],release:[.37,-.05,-.24,.89,-.08,.38],free:[.14,-.30,-.22],turn:0,follow:[.36,-.04,-.24,.86,.04,.48]},
  net:{ready:[.32,.12,-.22,.72,.10,.68],load:[.32,.19,-.32,.82,.20,.25],release:[.40,.13,-.27,.90,.08,.24],free:[-.17,-.32,-.15],turn:.09,follow:[.39,.10,-.28,.89,.08,.32]},
  kill:{ready:[.31,.17,-.09,.38,.15,.92],load:[.24,.23,.06,.32,.20,.93],release:[.38,.20,.16,.73,.11,.65],free:[.13,-.30,-.06],turn:.12},
  serveFore:{ready:[.10,.27,-.44,.50,.28,-.72],load:[-.28,.34,-.46,-.24,.45,-.72],release:[.15,.30,-.39,.82,.10,-.38],free:[.36,-.10,-.30],turn:.22},
  serveBack:{ready:[.24,-.17,-.29,.79,-.31,.15],load:[.19,-.28,-.32,.55,-.65,.13],release:[.38,-.15,-.27,.93,-.14,.20],free:[.37,-.06,-.25],turn:-.10}
 };
 function family(e,ac){if(!e||!ac)return null;if(ac.type==='serveFore'||ac.type==='serveBack')return ac.type;if(ac.type==='overBack')return 'overBack';if(ac.type==='jump'||ac.type==='overFore')return e.kind==='smash'?'smash':'overhead';if(ac.back&&['block','net','kill'].includes(e.kind))return ac.type==='lowBack'?'lowBack':'back';if(e.kind==='block')return 'block';if(e.kind==='net')return 'net';if(e.kind==='kill')return 'kill';return poses[ac.type]?ac.type:'fore';}
 function ball(e,t,prev,next){if(!e)return null;if(t<0&&prev)return Smash.ballAt(prev.ball,cl(prev.duration+t,0,prev.duration));if(t>e.duration&&next)return Smash.ballAt(next.ball,cl(t-e.duration,0,next.duration));if(t<0)return pt(e.ball.from.x,e.ball.from.y,e.ball.h);return Smash.ballAt(e.ball,cl(t,0,e.duration));}
 function gaze(e,t,prev,next,head,f,axis,side,opponent,chase=0){
  // A short symmetric time filter follows the recorded shuttle, including across
  // stroke boundaries; a close shuttle cannot cause a 180-degree neck flip.
  let target=opponent;
  if(e){target=pt(0,0,0);for(const [d,w] of [[-.065,.20],[0,.50],[.065,.30]])target=V.add(target,V.mul(ball(e,t+d,prev,next),w));}
  if(!target)return {forward:f,up:axis,side};
  const d=V.sub(target,head),along=V.dot(d,f),lateral=V.dot(d,side),horizontal=Math.hypot(d.x,d.y),weight=smooth(horizontal/.55),yaw=cl(Math.atan2(lateral,Math.max(.24,along)),-1.31,1.31)*weight*(1-chase)+cl(Math.atan2(lateral,Math.max(.035,along)),-1.49,1.49)*weight*chase,pitch=cl(Math.atan2(d.z,Math.max(.38,horizontal)),-.65,.78);
  const planar=V.unit(V.add(V.mul(f,Math.cos(yaw)),V.mul(side,Math.sin(yaw)))),forward=V.unit(V.add(V.mul(planar,Math.cos(pitch)),pt(0,0,Math.sin(pitch)))),right=V.unit(pt(-planar.y,planar.x,0)),up=V.unit(pt(-planar.x*Math.sin(pitch),-planar.y*Math.sin(pitch),Math.cos(pitch)));
  return {forward,up,side:V.dot(right,side)<0?V.mul(right,-1):right};
 }
 function sample(a,b,u){return a.map((x,i)=>mix(x,b[i],smooth(u)));}
 return {poses,family,ball,gaze,sample};
})();

/* skeleton */
globalThis.SmashSkeleton=(()=>{
const S=Smash,{cl,mix,pt,blend,V,smooth,armIK,bezier,BODY}=SmashAnimMath,{action,strokeMotion,BACKHAND}=SmashStrokes,{stepAnchor,gaitFoot,scheduledFoot}=SmashFootwork;
function rawPose(i,p,e,t,ends,nextEvent=null,restMotion=null,prevEvent=null,rest=0,profile={},idle=null){
 const BODY=SmashParts.bodyFor(profile),hand=BODY.hand,scale=BODY.scale,deltaZ=BODY.heightDelta;
 let motionT=e?Math.min(t,e.duration):t,front=((i>>1)^ends)===0?1:-1,plan=e?.plans[i],state=[4,5].includes(plan?.model)?S.pathState(plan,motionT):null,v=plan?S.pathPos(plan,Math.min(e.duration,t+.035)):p,prev=plan?S.pathPos(plan,Math.max(0,t-.035)):p,dx=state?state.vel.x*.07:v.x-prev.x,dy=state?state.vel.y*.07:v.y-prev.y;
 const whole=plan&&SmashFootwork.motionFrame(plan,motionT);if(whole&&t>=0&&t<=e.duration){dx=whole.vx*.07;dy=whole.vy*.07;}
 if(e&&t>e.duration){dx=0;dy=0;if(state)state={...state,vel:pt(0,0)};}if(restMotion){dx=restMotion[i].x;dy=restMotion[i].y}let mag=Math.hypot(dx,dy)||1,run=cl(Math.hypot(dx,dy)/.26,0,1),ux=dx/mag,uy=dy/mag;
 let choices=[];if(e&&i===e.hitter&&t<strokeMotion(e).post)choices.push([e,t]);if(nextEvent&&i===nextEvent.hitter&&e.duration-t<strokeMotion(nextEvent).pre)choices.push([nextEvent,t-e.duration]);if(prevEvent&&i===prevEvent.hitter&&prevEvent.duration+t<strokeMotion(prevEvent).post)choices.push([prevEvent,prevEvent.duration+t]);if(e?.missReach?.id===i){const m=e.missReach,age=t-m.t;if(age>=-.23&&age<.22){const start=e.start.slice();start[i]=m.foot;choices.push([{n:e.n+1,hitter:i,kind:m.kind,miss:true,start,plans:e.plans,ball:{from:{x:m.q.x,y:m.q.y},h:m.q.z,to:{x:m.q.x+front*2,y:m.q.y}}},age]);}}const strength=([s,dt])=>dt<0?smooth(1+dt/strokeMotion(s).pre):1-smooth(dt/strokeMotion(s).post);choices.sort((a,b)=>strength(b)-strength(a));let [hit,dt]=choices[0]||[null,0],ac=hit?action(hit,ends,hand,deltaZ):null,M=strokeMotion(hit),env=hit?strength([hit,dt]):0,low=ac?.type.startsWith('low'),over=ac?.type.startsWith('over')||ac?.type==='jump',jump=hit?.contactGeometry?.jump===true||ac?.type==='jump',contact=hit?pt(hit.ball.from.x,hit.ball.from.y,hit.ball.h):null;const special=SmashRescues.get(hit),specialEnv=special?env:0;
 // Face the net in ready stance. Turn hips into the travelling direction for
 // cross-steps; backpedal in a side-on stance, then rotate into the shot.
 let moveForward=ux*front,moveSide=uy*front,mode=run<.08?'准备':moveForward<-.55?'后撤交叉步':Math.abs(moveSide)>.65?'侧向并步':'上网并步';
 const yawForDir=SmashMotionClips.direction;
 let movingYaw=run*yawForDir(moveForward,moveSide),split=0,braking=0;
 if(state&&t>=0&&plan.model===4){let yawFor=(x,y)=>{let d=Math.hypot(x,y);if(d<.005)return 0;let x0=x*front/d,y0=y*front/d;return yawForDir(x0,y0);};let tx=plan.to.x-plan.origin.x,ty=plan.to.y-plan.origin.y,startYaw=yawFor(plan.initial.x,plan.initial.y),endYaw=yawFor(tx,ty),turnProgress=smooth((t-plan.stop*.35)/Math.max(.08,(plan.readDelay??plan.delay)+.07-plan.stop*.35)),turnDiff=Math.atan2(Math.sin(endYaw-startYaw),Math.cos(endYaw-startYaw));let initialSpeed=Math.hypot(plan.initial.x,plan.initial.y),turning=initialSpeed>.35&&Math.abs(turnDiff)>.6;
 let yawWeight=cl(Math.max(run,Math.min(1,Math.hypot(tx,ty)*.7)*smooth(t/Math.max(.08,plan.readDelay??plan.delay))*.8),0,1);if(t>plan.delay+plan.shape.total*plan.scale&&run<.04)yawWeight*=1-smooth((t-plan.delay-plan.shape.total*plan.scale)/.22);movingYaw=(startYaw+turnDiff*turnProgress)*yawWeight;
 braking=plan.stop>0&&t<plan.stop?cl(initialSpeed/5,0,1)*Math.sin(Math.PI*cl(t/plan.stop,0,1)):0;
 let readWindow=Math.max(.055,Math.min(.16,(plan.readDelay??plan.delay)-plan.stop));if(i!==e.hitter&&t>=plan.stop&&t<plan.stop+readWindow&&initialSpeed<1.8){split=Math.sin(Math.PI*cl((t-plan.stop)/readWindow,0,1));if(split>.25)mode='分腿垫步';}if(turning&&t<(plan.readDelay??plan.delay)&&t>=0)mode='急停 / 蹬转';}
 if(state&&plan.model===5&&t>=0&&t<=e.duration){let speed=Math.hypot(state.vel.x,state.vel.y),old=S.pathState(plan,Math.max(0,motionT-.085)),future=S.pathState(plan,Math.min(e.duration,motionT+.06)),s0=Math.hypot(old.vel.x,old.vel.y),s1=Math.hypot(future.vel.x,future.vel.y);braking=cl((s0-s1)/2.5,0,1);if(braking>.35)mode='制动 / 蹬转';if(t<plan.readDelay&&i!==e.hitter){split=Math.sin(Math.PI*cl(t/Math.max(.05,plan.readDelay),0,1));if(split>.25)mode='分腿垫步';}let dir={x:whole?.vx??(old.vel.x*.22+state.vel.x*.56+future.vel.x*.22),y:whole?.vy??(old.vel.y*.22+state.vel.y*.56+future.vel.y*.22)},mag=Math.hypot(dir.x,dir.y);movingYaw=smooth(mag/1.8)*yawForDir(dir.x*front/Math.max(.01,mag),dir.y*front/Math.max(.01,mag));}


 const technique=plan&&t>=0&&t<=e.duration?SmashFootwork.technique(plan,motionT):null;
 const rearEvent=nextEvent?.hitter===i&&nextEvent.contactGeometry?.rearChase?nextEvent:hit?.contactGeometry?.rearChase?hit:null;
 const rearAge=rearEvent?(rearEvent===nextEvent?t-e.duration:dt):0,rearHold=rearEvent?smooth((rearAge+.46)/.26)*(1-smooth((rearAge-.14)/.26)):0;
 const chase=Math.max((technique?.chase||0)*(1-smooth(env/.84)),rearHold)*(1-specialEnv),lunge=(technique?.lunge||0)*(1-specialEnv),attack=(technique?.attack||0)*(1-smooth(env/.80))*(1-specialEnv),exit=(technique?.exit||0)*(1-specialEnv);
 if(chase>0){const rearYaw=rearEvent?Math.atan2(Math.sin(rearEvent.contactGeometry.yaw-(front===1?0:Math.PI)),Math.cos(rearEvent.contactGeometry.yaw-(front===1?0:Math.PI))):0,target=rearHold>0?rearYaw:(technique?.yaw||0);movingYaw+=Math.atan2(Math.sin(target-movingYaw),Math.cos(target-movingYaw))*chase;if(chase>.32)mode='转身回追';}
 const stepL=plan&&scheduledFoot(plan,motionT,-1),stepR=plan&&scheduledFoot(plan,motionT,1),clipL=SmashMotionClips.sample(stepL?.clip||'ready',stepL?.phase||0),clipR=SmashMotionClips.sample(stepR?.clip||'ready',stepR?.phase||0),clipDrop=(clipL.drop+clipR.drop)*.5,clipLean=(clipL.lean+clipR.lean)*.5,brakeClip=SmashMotionClips.sample('brake',braking);
 const shotClip=SmashMotionClips.sample(hit?.miss?'rescue':jump?'scissor':low?'lunge':'recovery',hit?cl((dt+M.pre)/(M.pre+M.post),0,1):0),splitClip=SmashMotionClips.sample('split',cl(t/Math.max(.05,plan?.readDelay||.10),0,1));
 const power=hit?.kind==='smash'&&!hit.miss&&!ac?.back,powerClip=SmashMotionClips.sample('powerSmash',hit?cl((dt+M.pre)/(M.pre+M.post),0,1):0);
 let swing=hit?(dt<0?mix(-M.wind,.10,smooth((dt+M.pre)/M.pre)):mix(.10,M.turn,smooth(dt/(M.post*.55)))):0;
 if(power){const u=cl((dt+M.pre)/M.pre,0,1);swing=dt<0?(u<.64?-M.wind:mix(-M.wind,.20,Math.pow((u-.64)/.36,1.65))):mix(.20,M.turn,1-Math.pow(1-cl(dt/.18,0,1),2.4));} 
 let backMotion=BACKHAND[ac?.type],base=front===1?0:Math.PI;
 // Backhand leads with the racket shoulder, then opens toward the net.
 const geometry=special?.geometry||hit?.contactGeometry;
 // Read the incoming flight before preparing. The long lead belongs only to
 // the receiver; in rapid exchanges the cue naturally collapses to a compact guard.
 const incoming=nextEvent?.hitter===i?nextEvent:null,incAction=incoming?action(incoming,ends,hand,deltaZ):null,incFamily=SmashGesture.family(incoming,incAction),incPose=SmashGesture.poses[incFamily];
 const read=Math.min(e?.duration||0,plan?.readDelay??plan?.delay??.10),remaining=e?e.duration-t:0,lead=incFamily==='smash'||incFamily==='overhead'||incFamily==='overBack'?.69:.33;
 const cue=incPose&&t>=0?smooth((t-read)/.13)*smooth((lead-remaining)/.23)*(1-smooth(env/.78))*(1-specialEnv):0;
 const prepFamily=SmashGesture.family(hit,ac),gesture=SmashGesture.poses[prepFamily],prepU=hit&&dt<0?cl((dt+M.pre)/M.pre,0,1):0;
 const loadWeight=gesture&&dt<0&&!special&&!hit.miss?smooth(prepU/.29)*(1-smooth((prepU-.54)/.46)):0;
 const idleServe=!e&&idle?.server===i&&!restMotion?1:!e&&idle?.server===i?1-smooth(run/.20):0;

 let shotYaw=backMotion?(dt<0?mix(backMotion.yaw[0],backMotion.yaw[1],smooth((dt+M.pre)/M.pre)):mix(backMotion.yaw[1],backMotion.yaw[2],smooth(dt/(M.post*.65)))):swing+(ac?.aroundHead?-.22:0),hipYaw=base+mix(movingYaw,hand*shotYaw*(backMotion?.55:.62),env),theta=hipYaw+cl(env*(hand*shotYaw-(hipYaw-base)),power?-.48:-.32,power?.48:.32);
 const angleDelta=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
 const align=geometry?smooth(1-Math.abs(dt)/Math.min(special?.type==='between'?.27:.20,dt<0?M.pre:M.post)):0;
 if(geometry&&Number.isFinite(geometry.yaw)){
  // Use the same impact yaw throughout the stroke envelope. Distinct hip and shoulder
  // preparation remain, but both converge smoothly to the committed contact geometry.
  const impactLocal=angleDelta(base,geometry.yaw),u=dt<0?smooth((dt+M.pre)/M.pre):smooth(dt/M.post),outAngle=hit.ball.strokeEnvelope?.actualAngle??Math.atan2((hit.ball.to.y-hit.ball.from.y)*front*hand,Math.max(.1,Math.abs(hit.ball.to.x-hit.ball.from.x))),prepLocal=backMotion?impactLocal+hand*(geometry.strokeType==='overBack'?-.30:-.18):impactLocal-hand*M.wind*(ac?.aroundHead?.82:1),followLocal=backMotion?impactLocal*(geometry.rearChase?.83:.30)+hand*.18*cl(outAngle,-1,1):impactLocal+hand*(M.turn+.23*cl(outAngle,-1,1));
  const local=dt<0?prepLocal+angleDelta(prepLocal,impactLocal)*u:impactLocal+angleDelta(impactLocal,followLocal)*u;
  theta=base+movingYaw+angleDelta(movingYaw,local)*env;hipYaw=base+movingYaw+angleDelta(movingYaw,local)*env*(1-.35*(1-align));
 }
 // Shoulder/hip separation builds during the read and coil, then unwinds.
 const extraTurn=hand*((incPose?.turn||0)*cue*.70+(gesture?.turn||0)*loadWeight*.44);
 theta-=extraTurn;hipYaw-=extraTurn*.42;
 if(special?.type==='spin'&&dt<0){const turn=hand*2*Math.PI*smooth((dt+M.pre)/M.pre);hipYaw+=turn;theta+=turn;}
 // The trunk returns continuously to the locomotion pose after the arm follow-through.
 // Evaluate both adjacent own strokes so a short flight cannot cut recovery at an event boundary.
 let trunk=[];for(const [ev,age] of [[prevEvent,prevEvent?prevEvent.duration+t:0],[e,t],[nextEvent,nextEvent?t-e.duration:0]]){const g=ev?.contactGeometry;if(!ev||ev.hitter!==i||!g?.back||!Number.isFinite(g.yaw)||age<0)continue;const isRear=g.strokeType==='overBack',span=g.rearChase?.70:isRear?.58:.38,weight=(1-smooth(age/span));if(weight>0)trunk.push({g,ev,age,weight,span});}
 trunk.sort((a,b)=>b.weight-a.weight);const tail=trunk[0];
 if(tail){const {g,ev,age,weight,span}=tail,impactLocal=angleDelta(base,g.yaw),out=Smash.ballVelocity(ev.ball,0),outSide=cl(out.y*front*hand/Math.max(1,Math.abs(out.x)),-1,1),release=smooth(age/Math.min(.18,span*.45)),follow=impactLocal*(1-(g.rearChase?.14:g.strokeType==='overBack'?.30:.48)*release)+hand*.14*outSide*release;
  const influence=weight*(hit===ev?1:1-env);theta+=angleDelta(theta,base+mix(movingYaw,follow,weight))*influence;hipYaw+=angleDelta(hipYaw,base+mix(movingYaw,follow,weight*.88))*influence;
 }
 let f=pt(Math.cos(theta),Math.sin(theta),0),right=pt(-f.y*hand,f.x*hand,0),hf=pt(Math.cos(hipYaw),Math.sin(hipYaw),0),hr=pt(-hf.y,hf.x,0),fx=f.x,fy=f.y,rx=right.x,ry=right.y;
 // Only a genuine jump lifts the pelvis and both feet. Grounded overhead
 // reaches extend the hitting shoulder, with a planted split/scissor stance.
 const jumpH=hit?.contactGeometry?.jumpHeight??.18,halfFlight=Math.sqrt(2*jumpH/9.81),jumpU=dt/Math.max(.06,halfFlight),jumpLift=jump?Math.max(0,jumpH*(1-jumpU*jumpU)):0;
 let air=jump?cl(jumpLift/Math.max(.01,jumpH),0,1):0,load=jump&&dt< -halfFlight?.13*Math.sin(Math.PI*cl((dt+M.pre)/Math.max(.03,M.pre-halfFlight),0,1)):jump&&dt>halfFlight?.14*Math.sin(Math.PI*cl((dt-halfFlight)/Math.max(.03,M.post-halfFlight),0,1)):0;
 let reachLift=over&&contact?cl((contact.z-2.36-deltaZ)*.85,0,.40)*env:0,grounded=jumpLift<.012&&reachLift<.055&&split<.25,lift=Math.max(jumpLift,reachLift*(jump?0:1),.035*split*(1-env)),crouch=(low?(geometry?.crouch??(.27*cl((1.60-(contact?.z??.4))/1.20,0,1)))*env:0)+(power?powerClip.drop*env*(jump?.55:1):0)+load+.035*(1-env)*(1-run)+.025*split+brakeClip.drop*braking*.65+clipDrop*run*(1-env)+splitClip.drop*split*.45+shotClip.drop*env*.22;
 const poseFree=(1-smooth(env/.95))*(1-specialEnv);
 crouch+=scale*(.10*lunge+.045*attack+.025*exit)*poseFree;
 let extension=over&&contact&&!jump?cl((contact.z-2.40-deltaZ)*.25,0,.09)*env:0;
 let footDrop=0;if(state&&jumpLift<.012&&plan){for(const j of [-1,1]){let f0=scheduledFoot(plan,motionT,j);if(f0){let d0=Math.hypot(f0.x-p.x-hr.x*j*BODY.hipHalf,f0.y-p.y-hr.y*j*BODY.hipHalf);let limit=BODY.ankle+Math.sqrt(Math.max(.17,(BODY.thigh+BODY.shin-.009)**2-d0*d0));footDrop=Math.max(footDrop,cl(BODY.hip-crouch+extension-.045*run-limit,0,.20)*(1-smooth(f0.lift/.075))*(1-.70*align));}}}let hip=pt(p.x+ux*.045*run,p.y+uy*.045*run,BODY.hip+lift-crouch+extension-.045*run-footDrop),tilt=pt(ux*(clipLean*run-.055*braking)+fx*.045,uy*(clipLean*run-.055*braking)+fy*.045,0);
 // Estimated COM is stabilized relative to the actual support feet, while
 // a shared acceleration-driven trunk/pelvis movement provides anticipation.
 if(technique){const w=poseFree;tilt=V.add(tilt,pt((technique.lx*.13*lunge+ux*(.085*attack+.045*chase-.045*exit))*w,(technique.ly*.13*lunge+uy*(.085*attack+.045*chase-.045*exit))*w,0));}
 if(whole){const ax=cl(whole.ax/16,-1,1),ay=cl(whole.ay/16,-1,1),w=(1-align)*(1-.55*env);tilt=V.add(tilt,pt(ax*.085*w,ay*.085*w,0));hip=V.add(hip,pt(ax*.025*w,ay*.025*w,0));}
 if(grounded&&stepL&&stepR){let wl=1-smooth(stepL.lift/.08),wr=1-smooth(stepR.lift/.08),sum=wl+wr;if(sum>.25){let support=pt((stepL.x*wl+stepR.x*wr)/sum,(stepL.y*wl+stepR.y*wr)/sum,0),com=pt(hip.x+tilt.x*.46,hip.y+tilt.y*.46,0),d=V.sub(support,com),k=.16*(1-align)*(1-.55*env)*(1-.55*run);hip=V.add(hip,pt(cl(d.x*k,-.07,.07),cl(d.y*k,-.07,.07),0));}}
 if(special?.type==='dive'){const d=V.unit(pt(contact.x-hit.start[hit.hitter].x,contact.y-hit.start[hit.hitter].y,0));hip.z=mix(hip.z,.42*scale,specialEnv*.88);tilt=blend(tilt,pt(d.x*.84,d.y*.84,0),specialEnv*.9);}
 if(special?.type==='between'){hip.z=mix(hip.z,.72*scale,specialEnv*.65);}
 if(contact){let horiz=pt(contact.x-p.x,contact.y-p.y,0),reach=V.len(horiz),lean=cl((reach-.47)*.65,0,.30)*env;if(low)lean=Math.min(.36,lean+.08*env);let u=V.unit(horiz);tilt=V.add(tilt,V.mul(u,lean));hip=V.add(hip,V.mul(u,lean*.25));}
 if(power){const lean=dt<0?mix(-.12,.10,Math.pow(cl((dt+M.pre)/M.pre,0,1),3)):.20*(1-smooth(dt/M.post));tilt=V.add(tilt,V.mul(f,lean*env));}
 if(tail){const {g,age,weight}=tail,blendWeight=weight*(hit===tail.ev?1:1-env)*.82;const axis0=V.sub(g.center,g.hip);tilt=blend(tilt,pt(axis0.x,axis0.y,0),blendWeight);}
 let axis=V.unit(pt(tilt.x,tilt.y,BODY.torso)),shoulder=V.add(hip,V.mul(axis,BODY.torso));
  let body=(a,b,z)=>pt(shoulder.x+fx*a*scale+rx*b*scale,shoulder.y+fy*a*scale+ry*b*scale,shoulder.z+(z-shoulder.z)*scale),R=V.add(shoulder,V.mul(right,BODY.shoulderHalf)),L=V.add(shoulder,V.mul(right,-BODY.shoulderHalf));
 // Neutral grip: elbows relaxed and bent, racket upright and slightly forward,
 // hands in front of the chest rather than an extended horizontal racket.
 let readyWrist=body(.28,.16,shoulder.z-.26),readyAim=V.unit(V.add(V.mul(f,.61),V.add(V.mul(right,.13),pt(0,0,.78))));
 const localGrip=v=>({wrist:body(v[0],v[1],shoulder.z+v[2]),aim:V.unit(V.add(V.mul(f,v[3]),V.add(V.mul(right,v[4]),pt(0,0,v[5]))))});
 const safeAim=(a,b,u)=>{let d=V.unit(blend(a,b,u));return V.len(d)>.1?d:a;};
 // Compact, ball-side guard while moving; the free arm counterbalances rather than pumps mechanically.
 const shuttle=SmashGesture.ball(e,t,prevEvent,nextEvent),ballSide=shuttle?cl((shuttle.y-p.y)*front*hand/1.8,-1,1):0,ballHigh=shuttle?smooth((shuttle.z-1.1)/1.6):.45;
 const guard=localGrip([.29,.13+ballSide*.15,-.30+ballHigh*.14,.65,.13+ballSide*.26,.70+ballHigh*.28]);
 const guardWeight=(1-env)*.62; // receiver holds racket forward
 readyWrist=blend(readyWrist,guard.wrist,guardWeight);readyAim=safeAim(readyAim,guard.aim,guardWeight);
 if(incPose&&cue>0){const v=localGrip(incPose.ready);readyWrist=blend(readyWrist,v.wrist,cue*.86);readyAim=safeAim(readyAim,v.aim,cue*.86);}
 if(attack>0){const v=localGrip([.36,.17,-.16,.76,.10,.67]),w=attack*.75;readyWrist=blend(readyWrist,v.wrist,w);readyAim=safeAim(readyAim,v.aim,w);}
 if(chase>0){const v=localGrip([.15,.26,-.39,.10,.15,.96]),w=chase*.70;readyWrist=blend(readyWrist,v.wrist,w);readyAim=safeAim(readyAim,v.aim,w);}
 const serveSetup=hit?.n===1&&dt<0?1-smooth(prepU/.45):0;
 if(idleServe>0||serveSetup>0){const v=localGrip((gesture&&serveSetup>0?gesture:SmashGesture.poses.serveBack).ready),w=Math.max(idleServe,serveSetup);readyWrist=blend(readyWrist,v.wrist,w);readyAim=safeAim(readyAim,v.aim,w);}
 let ready=V.add(readyWrist,V.mul(readyAim,BODY.racketCenter)),target=ready;
 if(hit){let back=ac.back,localPoint=v=>body(v[0],v[1],shoulder.z+v[2]),prep=localPoint(backMotion?.prep||M.prep),followVector=backMotion?.follow||M.follow;
 if(ac.type==='lowBack'&&['net','block'].includes(hit.kind))followVector=[.46,-.23,-.24];
 if(ac.type==='lowBack'&&hit.kind==='lift')followVector=[.56,.04,.45];
 const direction=hit.ball.strokeEnvelope?.actualAngle; if(Number.isFinite(direction)){followVector=[...followVector];followVector[1]+=cl(Math.sin(direction)*.18,-.18,.18);followVector[0]+=cl((Math.cos(direction)-1)*.12,-.12,0);}
 let follow=localPoint(followVector);
 // Compact preparation for defense, full coil for overhead shots. A quadratic
 // swing path prevents the racket from moving in a straight line between key poses.
 let controlIn=backMotion?localPoint(backMotion.in):power?body(-.30,.58,shoulder.z+.67):body(over?-.08:.13,.54,shoulder.z+(over?.66:low?-.45:.02)),outDirection=V.unit(pt(hit.ball.to.x-hit.ball.from.x,hit.ball.to.y-hit.ball.from.y,0)),outZ=['smash','half','kill'].includes(hit.kind)?-.40:['clear','lift','long'].includes(hit.kind)?.28:hit.kind==='drop'?-.10:0,controlOut=V.add(contact,V.add(V.mul(outDirection,M.drive),pt(0,0,power?-.76:outZ)));
 if(dt<0){let u=cl((dt+M.pre)/M.pre,0,1),coil=power?.58:.43;target=u<coil?blend(ready,prep,smooth(u/coil)):bezier(prep,controlIn,contact,power?Math.pow(cl((u-coil)/(1-coil),0,1),1.9):smooth((u-coil)/(1-coil)));}else{let u=cl(dt/M.post,0,1),split=power?.39:over?.58:.48;target=u<split?bezier(contact,controlOut,follow,power?1-Math.pow(1-u/split,2.0):smooth(u/split)):blend(follow,ready,smooth((u-split)/(1-split)));}}

 // At impact use the engine's contact skeleton, rather than teleporting the arm to the shuttle.
 const physical=geometry,impactBlend=physical?smooth(1-Math.abs(dt)/Math.min(.19,dt<0?M.pre:M.post)):0;
 if(impactBlend>0){const contactRoot=hit.start[hit.hitter],localHip=pt(p.x+physical.hip.x-contactRoot.x,p.y+physical.hip.y-contactRoot.y,physical.hip.z);hip=blend(hip,localHip,impactBlend);axis=V.unit(blend(axis,V.unit(V.sub(physical.center,physical.hip)),impactBlend));shoulder=V.add(hip,V.mul(axis,BODY.torso));const pr=V.unit(V.sub(physical.shoulder,physical.center));let sr=V.unit(blend(right,pr,impactBlend));if(V.len(sr)<.1)sr=pr;R=V.add(shoulder,V.mul(sr,BODY.shoulderHalf));L=V.sub(shoulder,V.mul(sr,BODY.shoulderHalf));}

 let reachD=V.len(V.sub(target,R));if(hit&&!hit.miss&&!physical&&reachD>BODY.upperArm+BODY.forearm+BODY.racketCenter-.003){let shift=V.mul(V.unit(V.sub(target,R)),Math.min(.30*env,reachD-(BODY.upperArm+BODY.forearm+BODY.racketCenter-.003)));let hipMax=(grounded?.94:1.30)*scale;shift.z=cl(shift.z,-.13,Math.max(0,hipMax-hip.z));shoulder=V.add(shoulder,shift);R=V.add(R,shift);L=V.add(L,shift);hip=V.add(hip,shift);}
 let aim=V.unit(V.sub(target,R));if(V.len(aim)<.01)aim=f;let dist=cl(V.len(V.sub(target,R)),.001,BODY.upperArm+BODY.forearm+BODY.racketCenter-.003),shaft=BODY.racketCenter,wantedWrist;
 if(dist<.74){let wristLen=Math.max(.22,shaft-dist+.005),cos=cl((dist*dist+shaft*shaft-wristLen*wristLen)/(2*dist*shaft),-1,1),perp=V.sub(right,V.mul(aim,V.dot(right,aim)));if(V.len(perp)<.01)perp=V.sub(pt(0,0,1),V.mul(aim,aim.z));aim=V.add(V.mul(aim,cos),V.mul(V.unit(perp),Math.sqrt(1-cos*cos)*(ac?.back?-1:1)));wantedWrist=V.sub(target,V.mul(aim,shaft));}else wantedWrist=V.add(R,V.mul(aim,dist-shaft));
 if(physical&&impactBlend>.999){const line=V.unit(V.sub(contact,R)),len=V.len(V.sub(contact,R)),shaftLen=BODY.racketCenter,armLen=cl(len-shaftLen,.09,BODY.upperArm+BODY.forearm-.003);if(len<shaftLen+.09){const wristLen=cl(shaftLen-len+.015,.09,BODY.upperArm+BODY.forearm-.003),cos=cl((len*len+shaftLen*shaftLen-wristLen*wristLen)/(2*Math.max(.001,len)*shaftLen),-1,1);let perp=V.sub(right,V.mul(line,V.dot(right,line)));if(V.len(perp)<.01)perp=V.sub(pt(0,0,1),V.mul(line,line.z));aim=V.add(V.mul(line,cos),V.mul(V.unit(perp),Math.sqrt(1-cos*cos)));}else aim=line;wantedWrist=V.sub(contact,V.mul(aim,shaftLen));}
 if(physical?.impact&&impactBlend>0){const w=impactBlend**2;let ia=V.unit(blend(aim,physical.impact.aim,w));if(V.len(ia)>.1)aim=ia;wantedWrist=blend(wantedWrist,V.add(R,V.sub(physical.impact.wrist,physical.shoulder)),w);}
 let blendHit=smooth(env/.48);if(!hit)blendHit=0;aim=V.unit(blend(readyAim,aim,blendHit));if(V.len(aim)<.01)aim=readyAim;wantedWrist=blend(readyWrist,wantedWrist,blendHit);
 // Explicit wrist/shaft key poses (guard -> cock -> acceleration), not a
 // translation of the racket head. Fade ahead of the contact tangent.
 if(gesture&&dt<0&&!special&&!hit.miss){const u=prepU,clip=u<.46?SmashGesture.sample(gesture.ready,gesture.load,u/.46):SmashGesture.sample(gesture.load,gesture.release,(u-.46)/.54),g=localGrip(clip),w=smooth(u/.20)*(1-smooth((u-.58)/.42))*(1-impactBlend)*.92;wantedWrist=blend(wantedWrist,g.wrist,w);aim=safeAim(aim,g.aim,w);}
 // Controlled follow-through returns to guard without adding time to the stroke.
 if(gesture?.follow&&dt>0&&!special&&!hit.miss){const u=cl(dt/M.post,0,1),g=localGrip(gesture.follow),w=smooth((u-.17)/.26)*(1-smooth((u-.52)/.48))*(1-impactBlend)*.65;wantedWrist=blend(wantedWrist,g.wrist,w);aim=safeAim(aim,g.aim,w);}
 // Waist/chest strokes: short preparation in front of the ribs, then an
 // external follow-through. Keep the exact contact tangent dominant at impact.
 const compactMid=!!(hit&&!special&&!over&&!ac.type.startsWith('serve')&&contact.z>=.92*scale&&contact.z<=1.92*scale);
 if(compactMid){
  const z=cl((contact.z-shoulder.z)/scale,-.42,.13),back=ac.back,defense=hit.kind==='block'||hit.kind==='net';
  const load=back?[.32,.07,z-.12,.58,-.72,.35]:[.20,.34,z-.12,.52,.78,.34];
  const release=back?[.37,-.02,z-.08,.82,-.45,.35]:[.34,.25,z-.08,.82,.37,.40];
  const follow=back?[.38,.20,z-.04,.78,.32,.48]:[.38,.07,z-.05,.76,-.28,.53];
  const guard=[.29,.16,-.26,.61,.13,.78];
  const u=dt<0?prepU:cl(dt/M.post,0,1),clip=dt<0?(u<.48?SmashGesture.sample(guard,load,u/.48):SmashGesture.sample(load,release,(u-.48)/.52)):(u<.46?SmashGesture.sample(release,defense?release:follow,u/.46):SmashGesture.sample(defense?release:follow,guard,(u-.46)/.54));
  const g=localGrip(clip),w=smooth(env/.35)*(1-smooth(1-Math.abs(dt)/.075))*.92;
  wantedWrist=blend(wantedWrist,g.wrist,w);aim=safeAim(aim,g.aim,w);
 }
 // Drive the wrist and shaft through contact with a nonzero, shot-dependent tangent.
 const kinetic=hit&&SmashStrokes.impactCurve(hit,dt,M,BODY,R,aim,wantedWrist);
 if(kinetic){aim=kinetic.aim;wantedWrist=kinetic.wrist;}
 let backPole=backMotion?.elbow,pole=backPole?V.add(V.mul(f,backPole[0]*blendHit),V.add(V.mul(right,mix(.48,backPole[1],blendHit)),pt(0,0,mix(-.8,backPole[2],blendHit)))):V.add(V.mul(right,mix(.48,.72,blendHit)),pt(-fx*.18,-fy*.18,over?.12:-.8)),arm=armIK(R,wantedWrist,pole,BODY.upperArm,BODY.forearm),racket=V.add(arm.wrist,V.mul(aim,shaft));
 let freeReady=body(.23,-.17,shoulder.z-.30),freePrep=power?body(.29,-.29,shoulder.z+.48):backMotion?body(-.12,-.40,shoulder.z+(over?.12:-.30)):body(over?.28:low?-.30:.16,over?-.32:-.37,shoulder.z+(over?.37:low?-.22:-.14)),freeFollow=power?body(.17,-.10,shoulder.z-.39):body(-.08,-.33,shoulder.z-.36),nonTarget=hit?blend(freeReady,dt<0?freePrep:blend(freePrep,freeFollow,smooth(dt/(M.post*.65))),env):freeReady,other=armIK(L,nonTarget,V.add(V.mul(right,-1),pt(0,0,-.65)),BODY.upperArm,BODY.forearm);
 // Free hand points toward an overhead shuttle, retracts before the swing,
 // and spreads for low lunges. Preserve the rescue-specific brace below.
 if(!special){let free=other.wrist;
  if(incPose&&cue>0){const a=incPose.free;free=blend(free,body(a[0],a[1],shoulder.z+a[2]),cue*.65);}
  if(gesture&&dt<0){const a=gesture.free;free=blend(free,body(a[0],a[1],shoulder.z+a[2]),loadWeight*.90);}
  if(run>0){const phase=stepL?.lift-stepR?.lift||0,weight=run*(1-env)*(1-cue)*.70;free=blend(free,body(.12-phase*.8,-.32,shoulder.z-.29+Math.abs(phase)*.25),weight);}
  if(chase>0){const phase=cl(((stepL?.lift||0)-(stepR?.lift||0))*4,-.6,.6),v=body(.12+phase,-.25,shoulder.z-.30);free=blend(free,v,chase*.75);}
  if(attack>0)free=blend(free,body(.18,-.30,shoulder.z-.26),attack*.50);
  if(lunge>0)free=blend(free,body(-.30,-.36,shoulder.z-.18),lunge*poseFree*.65);
  if(idleServe>0||serveSetup>0)free=blend(free,body(.36,-.10,shoulder.z-.30),Math.max(idleServe,serveSetup));
  other=armIK(L,free,V.add(V.mul(right,-1),pt(0,0,-.65)),BODY.upperArm,BODY.forearm);
 }
 if(special?.type==='dive'){const d=V.unit(pt(contact.x-hit.start[hit.hitter].x,contact.y-hit.start[hit.hitter].y,0)),brace=pt(L.x+d.x*.23-right.x*.10,L.y+d.y*.23-right.y*.10,.09);other=armIK(L,blend(other.wrist,brace,specialEnv*.90),V.add(V.mul(right,-1),pt(0,0,-.65)),BODY.upperArm,BODY.forearm);}
 // Distance-driven alternating foot placement. Shuffle / crossover / retreat
 // differ by step length, side orientation and stance width.
 let d=plan?Math.hypot(plan.to.x-plan.from.x,plan.to.y-plan.from.y):0,progress=plan?Math.hypot(p.x-plan.from.x,p.y-plan.from.y):0,dir=plan&&d>1e-5?pt((plan.to.x-plan.from.x)/d,(plan.to.y-plan.from.y)/d,0):pt(ux,uy,0),legs=[];
 for(let j of [-1,1]){let width=(.205+(low?.10*env:0))*scale,step=dir.x*front<-.55?.48:Math.abs(dir.y)>.70?(d>1.55?.53:.38):.53,anchor=stepAnchor(progress,d,j*(dir.y*front<0?-1:1),step),edge=e?Math.min(smooth(t/.075),smooth((e.duration-t)/.075)):1,off=cl(anchor.at-progress,-.55,.55)*edge,ankle=pt(p.x+hr.x*j*width+dir.x*off,p.y+hr.y*j*width+dir.y*off,.045+lift+anchor.lift*(1-.65*env)*edge);if(restMotion){let stride=Math.sin(rest*13+i*1.8+j*Math.PI*.5)*.20*run;ankle=V.add(ankle,pt(ux*stride,uy*stride,Math.max(0,stride)*.25));}
 if(state&&t>=0){const speed=Math.hypot(state.vel.x,state.vel.y),amp=smooth(speed/.80),scheduled=scheduledFoot(plan,motionT,j),foot=scheduled||gaitFoot(plan,motionT,i,j,prevEvent?.plans[i],prevEvent?.duration,nextEvent?.plans[i],nextEvent?.duration,front,e.duration),base=pt(p.x+hr.x*j*(.205+.07*split),p.y+hr.y*j*(.205+.07*split),.045+lift+.025*split*(1-env));const planted=pt(foot.x,foot.y,.045+lift+foot.lift*(1-.35*env));ankle=scheduled?planted:blend(base,planted,amp*(1-.65*env));
 const crossWeight=smooth((Math.abs(moveSide)-.48)/.32)*smooth((speed-1.8)/1.1);if(!scheduled&&crossWeight>0){ankle=V.add(ankle,V.mul(hr,-j*.16*amp*crossWeight*Math.sin(Math.PI*cl(foot.lift/.13,0,1))));if(crossWeight>.6)mode='交叉步';}else if(moveForward<-.45&&speed>.7)mode='转身后撤';}

 if(jump&&contact&&air>0){const swap=smooth((dt+.10)/.27),stagger=(j===hand?-1:1)*mix(.24,-.26,swap)*air;ankle=V.add(ankle,V.mul(hf,stagger));ankle.z+=Math.max(0,(j===hand?1-swap:swap)-.5)*.22*air;}
 if(over&&grounded&&contact){let transfer=smooth((dt+M.pre)/Math.max(.01,M.pre+M.post)),stagger=(j===hand?-.23:.20)*(1-2*transfer)*env;ankle=V.add(ankle,V.mul(hf,stagger*(state?.40:1)));ankle.z=mix(ankle.z,.045,env*.65);if(env>.45)mode=dt<0?'侧身架拍':dt<.12?'蹬转击球':'重心回位';}
 // Low split-step flight followed by a planted landing; not a high jump.
 if(grounded&&env>.7){let support=hand*(over?(dt<0?1:-1):1);if(j===support)ankle.z=.045;}
 if(low&&contact&&j===hand){let lunge=V.unit(pt(contact.x-p.x,contact.y-p.y,0)),target=pt(p.x+lunge.x*.48+hr.x*.13*hand,p.y+lunge.y*.48+hr.y*.13*hand,.045+lift),anchor=state&&scheduledFoot(plan,motionT,j);
  // The planned plant owns the support foot. A rescue may still reach, but not drag an already planted ankle.
  if(!anchor)ankle=blend(ankle,target,.80*smooth(env));else if(anchor.lift>.035)ankle=blend(ankle,target,.25*smooth(env)*smooth(anchor.lift/.12));
  mode=env>.55?'跨步救球':mode;}
 if(special?.type==='spin'&&dt<0){const pivot=pt(hip.x+hr.x*j*.20*scale-hf.x*j*.10,hip.y+hr.y*j*.20*scale-hf.y*j*.10,.045+.065*Math.sin(Math.PI*cl((dt+M.pre)/M.pre,0,1))*(j===hand?1:.4));ankle=blend(ankle,pivot,specialEnv*.85);}
 if(special?.type==='between'){const spread=pt(hip.x+hr.x*j*.32*scale,hip.y+hr.y*j*.32*scale,.045);ankle=blend(ankle,spread,specialEnv*.95);}
 if(special?.type==='dive'){const d=V.unit(pt(contact.x-hit.start[hit.hitter].x,contact.y-hit.start[hit.hitter].y,0)),trail=pt(hip.x-d.x*(j===hand?.49:.38)*scale+hr.x*j*.18*scale,hip.y-d.y*(j===hand?.49:.38)*scale+hr.y*j*.18*scale,.045+(j===hand?.10:.035)*specialEnv);ankle=blend(ankle,trail,specialEnv*.94);}
 if(impactBlend>0&&physical.elevation>0){ankle.z=Math.max(ankle.z,.045+physical.elevation*impactBlend*.95);}let h=V.add(hip,V.mul(hr,j*BODY.hipHalf));if(grounded&&!jump){const lateral=V.dot(V.sub(ankle,hip),hr)*j;const rear=smooth((-moveForward-.15)/.55),fix=cl((.075-lateral),0,.30)*Math.max(rear,smooth(Math.abs(moveSide)/.65))*(1-.55*env)*(1-.85*chase);ankle=V.add(ankle,V.mul(hr,j*fix));}if(grounded&&over&&env>.45){ankle.z=Math.max(ankle.z,cl(h.z-(BODY.thigh+BODY.shin-.015),.045,.085));let dz=h.z-ankle.z,maxGround=Math.sqrt(Math.max(.01,(BODY.thigh+BODY.shin-.005)**2-dz*dz)),delta=pt(ankle.x-h.x,ankle.y-h.y,0),len=V.len(delta);if(len>maxGround){ankle.x=h.x+delta.x*maxGround/len;ankle.y=h.y+delta.y*maxGround/len;}}// Enforce a feasible ankle BEFORE IK. If the previous plant is outside the
 // moving pelvis envelope, treat it as a corrective swing, not a stretched leg.
 const floor=BODY.ankle,legLength=BODY.thigh+BODY.shin-.012;
 const minAnkle=Math.max(floor,h.z-legLength+.006);
 ankle.z=Math.max(ankle.z,minAnkle);
 const dzLeg=h.z-ankle.z,groundReach=Math.sqrt(Math.max(.0001,legLength*legLength-dzLeg*dzLeg)),planar=pt(ankle.x-h.x,ankle.y-h.y,0),lenPlanar=V.len(planar);
 const maxStep=Math.min(groundReach,.56*scale);
 const softEdge=Math.max(.001,maxStep*.84);if(lenPlanar>softEdge){const excess=Math.max(0,lenPlanar-maxStep),span=Math.max(.001,maxStep-softEdge),safe=Math.min(maxStep,softEdge+span*Math.tanh((lenPlanar-softEdge)/span));ankle.x=h.x+planar.x*safe/lenPlanar;ankle.y=h.y+planar.y*safe/lenPlanar;if(!jump&&excess>.025){ankle.z+=Math.min(.095,excess*.28)*smooth(excess/.10);if(env<.45)mode='调整步 / 换脚';}}
 let foot=j===-1?stepL:stepR,footYaw=Number.isFinite(foot?.yaw)?base+foot.yaw:hipYaw,footWeight=(1-smooth(env/.85))*(1-specialEnv)*.82,footAngle=hipYaw+cl(angleDelta(hipYaw,footYaw),-1.10,1.10)*footWeight,footForward=pt(Math.cos(footAngle),Math.sin(footAngle),0);
 let kneePole=V.add(V.unit(blend(hf,footForward,.55)),V.mul(hr,j*.12)),leg=armIK(h,ankle,kneePole,BODY.thigh,BODY.shin);legs.push({h,knee:leg.elbow,ankle:leg.wrist,forward:footForward});}
 if(attack>.30&&env<.35)mode='进攻衔接 / 前压';if(exit>.30&&env<.35)mode='跨步蹬地回位';if(lunge>.45&&env<.65)mode='前场制动跨步';if(chase>.32&&env<.35)mode='转身回追';if(jump&&env>.4)mode=jumpLift>.008?(power?'跳杀 · 腾空击球':'剪刀步 · 腾空击球'):(dt<0?'起跳准备':'落地缓冲');else if(power&&env>.42)mode=dt<-.065?'重杀 · 蓄力架拍':dt<.10?'重杀 · 蹬转下压':'重杀 · 随挥回位';if(special&&env>.32)mode=special.label+(dt>.10?' · 恢复重心':'');if(hit?.miss&&env>.25)mode='受压挥空';
 const head=V.add(shoulder,V.mul(axis,BODY.headOffset));const gaze=SmashGesture.gaze(e,t,prevEvent,nextEvent,head,f,axis,pt(-f.y,f.x,0),blend(idle?.opponent||pt(p.x+front*5,p.y,1.35),other.wrist,idleServe),chase);let com=pt(0,0,0);const mass=(q,w)=>{com=V.add(com,V.mul(q,w));};mass(blend(hip,shoulder,.53),.49);mass(head,.08);for(const leg of legs){mass(blend(leg.h,leg.knee,.43),.10);mass(blend(leg.knee,leg.ankle,.43),.045);mass(leg.ankle,.015);}for(const [sh,limb] of [[R,arm],[L,other]]){mass(blend(sh,limb.elbow,.44),.027);mass(blend(limb.elbow,limb.wrist,.43),.022);mass(limb.wrist,.006);} // normalized mass sum = 1
 return {compactMid,geometry,com,technique:{chase,lunge,attack,exit},special:special?.type||null,body:BODY,hand,front,hip,shoulder,R,L,arm,other,racket,aim,legs,f,right,hr,hf,axis,head,gaze,contact,dt,ac,M,env,mode,yaw:theta,airborne:jumpLift>.008||.035*split*(1-env)>.009||lift>.06,impactNormal:kinetic?.normal||physical?.impact?.normal||null,impactBlend:kinetic?.weight??impactBlend,impactSpeed:kinetic?.speed??null,contactGap:contact?V.len(V.sub(contact,racket)):null};}
// V16.7: a deterministic, rally-wide pose timeline. Samples carry the
// actual previous joint state instead of initializing each stroke at ready.
// No frame-clock state: seeking, replay, speed changes and camera switches
// sample the same pose. Caches belong to the rally (weak keys), not saves.
const memoryTracks=new WeakMap(),step=1/60;let activeMemory=null;
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const angleMix=(a,b,u)=>a+wrap(b-a)*u;
const dirMix=(a,b,u)=>{const d=V.unit(blend(a,b,u));return V.len(d)>.5?d:(u<.5?a:b);};
function rollOf(a){return a.ac?(a.ac.back?-1:1)*a.env*(a.dt<0?mix(-.40,.08,smooth(1+a.dt/a.M.pre)):mix(.08,.95,smooth(a.dt/.17))):.16;}
function prepareMemory(r){
 if(!r?.events?.length||memoryTracks.has(r.events[0]))return;
 const starts=[];let time=0;for(const e of r.events){starts.push(time);time+=e.duration;}
 const tr={events:r.events,starts,duration:time,ends:r.ends,profiles:r.bodyProfiles||[],samples:Array.from({length:4},()=>new Map()),states:Array.from({length:4},()=>new Map()),own:Array.from({length:4},()=>[])};
 r.events.forEach((e,j)=>{memoryTracks.set(e,{tr,j});tr.own[e.hitter].push(starts[j]);});
}
function indexAt(tr,T){let lo=0,hi=tr.starts.length;while(hi-lo>1){const mid=(lo+hi)>>1;if(tr.starts[mid]<=T+1e-9)lo=mid;else hi=mid;}return lo;}
function sampleRaw(tr,i,T){
 const j=indexAt(tr,T),e=tr.events[j],t=T-tr.starts[j],root=S.pathPos(e.plans[i],cl(t,0,e.duration));
 const a=rawPose(i,root,e,t,tr.ends,tr.events[j+1],null,tr.events[j-1],0,tr.profiles[i]||{});
 return {a,root};
}
function stateOf(a,root){
 return {hip:V.sub(a.hip,pt(root.x,root.y,0)),axis:a.axis,yaw:Math.atan2(a.f.y,a.f.x),hipYaw:Math.atan2(a.hf.y,a.hf.x),
  right:V.unit(V.sub(a.R,a.L)),wrist:V.sub(a.arm.wrist,a.R),pole:V.sub(a.arm.elbow,a.R),aim:a.aim,
  free:V.sub(a.other.wrist,a.L),freePole:V.sub(a.other.elbow,a.L),gaze:a.gaze.forward,roll:rollOf(a)};
}
function stateMix(a,b,u){const z={};for(const k of ['hip','wrist','pole','free','freePole'])z[k]=blend(a[k],b[k],u);for(const k of ['axis','right','aim','gaze'])z[k]=dirMix(a[k],b[k],u);for(const k of ['yaw','hipYaw','roll'])z[k]=angleMix(a[k],b[k],u);return z;}
function rawState(tr,i,k){const cache=tr.samples[i];if(cache.has(k))return cache.get(k);const T=k*step,{a,root}=sampleRaw(tr,i,T),v=stateOf(a,root);cache.set(k,v);return v;}
function carriedState(tr,i,k){
 const cache=tr.states[i];if(cache.has(k))return cache.get(k);
 // Bounded causal memory (~150 ms). A compact guard or the previous follow-
 // through flows into the next preparation, without a mandatory neutral pose.
 let v=rawState(tr,i,k-9),sum=.07;
 for(const [offset,w] of [[-6,.12],[-3,.20],[-1,.24],[0,.37]]){v=stateMix(v,rawState(tr,i,k+offset),w/(sum+w));sum+=w;}
 cache.set(k,v);return v;
}
function nearestOwn(tr,i,T){const a=tr.own[i];let lo=0,hi=a.length;while(lo<hi){const mid=(lo+hi)>>1;if(a[mid]<T)lo=mid+1;else hi=mid;}return Math.min(Math.abs(T-(a[lo]??Infinity)),Math.abs(T-(a[lo-1]??-Infinity)));}
function poseUncorrected(i,p,e,t,ends,nextEvent=null,restMotion=null,prevEvent=null,rest=0,profile={},idle=null){
 const mem=e&&memoryTracks.get(e);if(!mem||restMotion||!Number.isFinite(t)||t<0)return rawPose(i,p,e,t,ends,nextEvent,restMotion,prevEvent,rest,profile,idle);
 const {tr,j}=mem,T=tr.starts[j]+t,at=indexAt(tr,T);
 if(activeMemory!==tr){if(activeMemory)for(const cache of [...activeMemory.samples,...activeMemory.states])cache.clear();activeMemory=tr;}
 // Bound caches even for exceptionally long rallies; eviction affects cost,
 // never the output, because every sample is a pure function of rally time.
 for(const cache of [...tr.samples,...tr.states])if(cache.size>900)cache.clear();
 // At a shared event boundary, use one canonical pose on both sides, including
 // exact physical contact. Terminal recovery stays on the final event.
 const canonical=tr.events[at],local=T-tr.starts[at];
 const a=rawPose(i,p,canonical,local,ends,tr.events[at+1],null,tr.events[at-1],rest,profile,idle);
 const distance=nearestOwn(tr,i,T),weight=smooth((distance-.035)/.105);
 if(weight<=1e-8)return {...a,racketRoll:rollOf(a),memoryWeight:0};
 const q=T/step,k=Math.floor(q),history=stateMix(carriedState(tr,i,k),carriedState(tr,i,k+1),q-k),current=stateOf(a,p),v=stateMix(current,history,weight);
 const B=a.body;
 // Retain planned foot plants. Allow small pelvis carry only when both legs
 // remain within their physical reach. Re-solve all affected joints by IK.
 const proposed=V.sub(v.hip,current.hip),len=V.len(proposed),move=V.mul(proposed,Math.min(.45,.045/Math.max(.001,len))),hipCandidate=V.add(a.hip,move),hy=angleMix(current.hipYaw,v.hipYaw,.42),candidateHr=pt(-Math.sin(hy),Math.cos(hy),0);
 const legal=a.legs.every((leg,k)=>V.len(V.sub(leg.ankle,V.add(hipCandidate,V.mul(candidateHr,(k===0?-1:1)*B.hipHalf))))<=B.thigh+B.shin-.002);
 const hip=legal?hipCandidate:a.hip,hr=legal?candidateHr:a.hr,hf=legal?pt(Math.cos(hy),Math.sin(hy),0):a.hf;
 const axis=v.axis,shoulder=V.add(hip,V.mul(axis,B.torso)),f=pt(Math.cos(v.yaw),Math.sin(v.yaw),0),right=pt(-f.y*a.hand,f.x*a.hand,0),side=v.right,R=V.add(shoulder,V.mul(side,B.shoulderHalf)),L=V.sub(shoulder,V.mul(side,B.shoulderHalf));
 const arm=armIK(R,V.add(R,v.wrist),v.pole,B.upperArm,B.forearm),other=armIK(L,V.add(L,v.free),v.freePole,B.upperArm,B.forearm),aim=v.aim,racket=V.add(arm.wrist,V.mul(aim,B.racketCenter));
 const legs=legal?a.legs.map((l,k)=>{const h=V.add(hip,V.mul(hr,(k===0?-1:1)*B.hipHalf)),leg=armIK(h,l.ankle,V.sub(l.knee,l.h),B.thigh,B.shin);return {...l,h,knee:leg.elbow,ankle:leg.wrist};}):a.legs;
 const head=V.add(shoulder,V.mul(axis,B.headOffset)),gf=v.gaze,planar=V.unit(pt(gf.x,gf.y,0)),gs=V.len(planar)>.1?pt(-planar.y,planar.x,0):pt(-f.y,f.x,0),gu=V.unit(pt(-gs.y*gf.z,gs.x*gf.z,Math.hypot(gf.x,gf.y)));
 const com=V.add(a.com,V.mul(V.sub(hip,a.hip),.65));
 return {...a,hip,hr,hf,axis,shoulder,R,L,f,right,arm,other,aim,racket,legs,head,gaze:{forward:gf,side:gs,up:gu},com,yaw:v.yaw,racketRoll:v.roll,memoryWeight:weight,impactBlend:a.impactBlend*(1-weight),contactGap:a.contact?V.len(V.sub(a.contact,racket)):null};
}
// Test the rendered torso (same ring dimensions as drawSmashPlayer),
// including arm thickness and the full stringbed envelope. All lengths are m.
function torsoFrame(a){
 const side=V.unit(V.sub(a.R,a.L)),axis=a.axis;let forward=V.unit(pt(side.y*axis.z-side.z*axis.y,side.z*axis.x-side.x*axis.z,side.x*axis.y-side.y*axis.x));
 if(V.dot(forward,a.f)<0)forward=V.mul(forward,-1); // left-handers too
 return {side,axis,forward};
}
function clearance(a,arm=a.arm,aim=a.aim,frame=torsoFrame(a),checkArm=a.compactMid){
 const B=a.body,{side,axis,forward}=frame,levels=[0,.25,.65,1,1+.055*B.scale/B.torso],widths=[.148,.147,.183,.198,.105],depths=[.092,.090,.112,.097,.061];
 let worst=Infinity;
 function point(p,rad){
  const q=V.sub(p,a.hip),skew=V.dot(side,axis),h=(V.dot(q,axis)-skew*V.dot(q,side))/Math.max(.15,1-skew*skew),lateral=(V.dot(q,side)-skew*V.dot(q,axis))/Math.max(.15,1-skew*skew),z=h/B.torso;
  if(h < -rad-.012 || h > levels[4]*B.torso+rad+.012)return;
  let i=0;while(i<3&&z>levels[i+1])i++;const u=cl((z-levels[i])/(levels[i+1]-levels[i]),0,1);
  const w=mix(widths[i],widths[i+1],u)*B.scale+rad+.012,d=mix(depths[i],depths[i+1],u)*B.scale+rad+.012;
  // Conservative expanded elliptical section; distance in metres.
  const c=(Math.hypot(lateral/w,V.dot(q,forward)/d)-1)*Math.min(w,d);worst=Math.min(worst,c);
 }
 // Grip and shaft, plus a conservative roll-independent racket head envelope.
 for(let d=0;d<=.39;d+=.035)point(V.add(arm.wrist,V.mul(aim,d)),d<.11?.028:.015);
 for(let j=-7;j<=7;j++){const d=j*.020,rad=.094*Math.sqrt(Math.max(0,1-(d/.140)**2))+.009;point(V.add(arm.wrist,V.mul(aim,B.racketCenter+d)),rad);}
 if(checkArm){
  // The shoulder joint/sleeve legitimately joins the shirt. Test the arm
  // beyond that attachment, plus the entire forearm and gripping hand.
  for(let u=.75;u<=1.001;u+=.125)point(blend(a.R,arm.elbow,u),.035*B.scale);
  for(let u=0;u<=1.001;u+=.10)point(blend(arm.elbow,arm.wrist,u),.038*B.scale);
  point(arm.wrist,.047*B.scale);
 }
 return worst;
}
function clearRacket(a){
 if(a.special==='between')return a;
 const B=a.body,frame=torsoFrame(a),original=clearance(a,a.arm,a.aim,frame),contact=a.contact,close=contact&&Math.abs(a.dt)<.045&&!a.special,anchor=contact&&Math.abs(a.dt)<1e-6?contact:a.racket;
 if(original>=0)return a;
 const {side,axis,forward}=frame,pole=V.sub(a.arm.elbow,a.R),max=B.upperArm+B.forearm-.001;
 let best=null;
 function candidate(w,dir,exact=false){
  dir=V.unit(dir);if(V.len(dir)<.5)return;
  const len=V.len(V.sub(w,a.R));if(exact&&(len>max||len<.045))return;
  // A forward/outward elbow is particularly important for cross-body backhands.
  const poles=a.compactMid?[pole,V.add(V.mul(forward,.85),V.add(V.mul(side,.55),V.mul(axis,-.60))),V.add(V.mul(forward,1),V.mul(axis,-.35)),V.add(V.mul(side,1),V.mul(axis,-.45)),V.mul(side,1),V.mul(forward,-1),axis,V.mul(axis,-1)]:[pole];
  for(const ep of poles){
   const arm=armIK(a.R,w,ep,B.upperArm,B.forearm),racket=V.add(arm.wrist,V.mul(dir,B.racketCenter)),gap=contact?V.len(V.sub(contact,racket)):0,clear=clearance(a,arm,dir,frame),anchorGap=V.len(V.sub(anchor,racket));
   const change=V.len(V.sub(arm.wrist,a.arm.wrist))+.16*(1-V.dot(dir,a.aim))+.32*V.len(V.sub(arm.elbow,a.arm.elbow));
   const cost=change+(close?10*anchorGap:0)+Math.max(0,-clear)*35;
   if(!best||(clear>=0&&best.clear<0)||((clear>=0)===(best.clear>=0)&&cost<best.cost))best={arm,aim:dir,racket,clear,cost,gap,anchorGap};
  }
 }
 const result=()=>({...a,arm:best.arm,aim:best.aim,racket:best.racket,contactGap:contact?best.gap:null});
 if(close){
  const line=V.unit(V.sub(anchor,a.R));let u=V.unit(V.sub(forward,V.mul(line,V.dot(forward,line))));if(V.len(u)<.1)u=V.unit(V.sub(side,V.mul(line,V.dot(side,line))));const v=V.unit(pt(line.y*u.z-line.z*u.y,line.z*u.x-line.x*u.z,line.x*u.y-line.y*u.x));
  candidate(V.sub(anchor,V.mul(a.aim,B.racketCenter)),a.aim,true);
  // Search the reachable shaft cone with dense angular sampling; all these
  // alternatives preserve the racket centre and the engine's shuttle path.
  const d=V.len(V.sub(anchor,a.R)),minCos=cl((d*d+B.racketCenter**2-max*max)/(2*Math.max(.001,d*B.racketCenter)),-1,1),maxAngle=Math.acos(minCos);
  for(let k=0;k<=8;k++){const angle=maxAngle*k/8;for(let j=0;j<16;j++){const phi=j*Math.PI/8,dir=V.add(V.mul(line,Math.cos(angle)),V.add(V.mul(u,Math.sin(angle)*Math.cos(phi)),V.mul(v,Math.sin(angle)*Math.sin(phi))));candidate(V.sub(anchor,V.mul(dir,B.racketCenter)),dir,true);}}
  if(best?.clear>=0&&best.anchorGap<.008)return result();
 }
 // Recovery and preparation: keep the racket outside the torso instead of
 // flipping it through the chest. Try minimally displaced poses first.
 candidate(a.arm.wrist,a.aim);
 const h=cl(V.dot(V.sub(a.arm.wrist,a.shoulder),axis)/B.scale,-.48,.08),lateral=cl(V.dot(V.sub(a.arm.wrist,a.shoulder),side)/B.scale,-.12,.40);
 const guard=V.add(a.shoulder,V.add(V.mul(forward,.34*B.scale),V.add(V.mul(side,lateral*B.scale),V.mul(axis,h*B.scale))));
 const out=V.unit(V.add(V.mul(forward,.75),V.add(V.mul(side,a.ac?.back?-.35:.40),V.mul(axis,.60))));
 for(const w of [.20,.40,.65,1])for(const u of [0,.25,.55,1])candidate(blend(a.arm.wrist,guard,w),blend(a.aim,out,u));
 if(!best||best.clear<0){
  for(const x of [.27,.38,.48])for(const y of [.02,.20,.38,.52])for(const z of [-.34,-.18,0])for(const dir of [out,forward,V.unit(V.add(forward,side)),V.unit(V.add(forward,axis))])candidate(V.add(a.shoulder,V.add(V.mul(forward,x*B.scale),V.add(V.mul(side,y*B.scale),V.mul(axis,z*B.scale)))),dir);
 }
 return best?result():a;
}
// Very close body shots require the player to make room, not move the shuttle.
// Tilt the chest away from the recorded contact with a smooth time envelope;
// keep the planted pelvis/feet and anatomical segment lengths intact.
function makeRoom(a){
 if(!a.compactMid||!a.geometry||!a.contact||a.special)return a;
 const B=a.body,g=a.geometry,d=V.sub(a.contact,g.center),flat=pt(d.x,d.y,0),r=V.len(flat),height=a.contact.z-g.hip.z;
 if(r>=.31*B.scale||height<.12*B.scale||height>B.torso+.10*B.scale)return a;
 const weight=smooth(1-Math.abs(a.dt)/Math.min(a.dt<0?a.M.pre:a.M.post,.14)),away=r>.025?V.mul(flat,-1/r):V.mul(a.f,-1);
 const shift=cl((.33*B.scale-r)*1.15,0,.25*B.scale)*weight;
 if(shift<1e-6)return a;
 const axis=V.unit(V.add(V.mul(a.axis,B.torso),V.mul(away,shift))),shoulder=V.add(a.hip,V.mul(axis,B.torso)),move=V.sub(shoulder,a.shoulder),side=V.unit(V.sub(a.R,a.L)),R=V.add(shoulder,V.mul(side,B.shoulderHalf)),L=V.sub(shoulder,V.mul(side,B.shoulderHalf));
 const arm=armIK(R,a.arm.wrist,V.sub(a.arm.elbow,a.R),B.upperArm,B.forearm),other=armIK(L,V.add(a.other.wrist,move),V.sub(a.other.elbow,a.L),B.upperArm,B.forearm),racket=V.add(arm.wrist,V.mul(a.aim,B.racketCenter));
 return {...a,axis,shoulder,R,L,arm,other,racket,head:V.add(shoulder,V.mul(axis,B.headOffset)),com:V.add(a.com,V.mul(move,.40)),contactGap:V.len(V.sub(a.contact,racket))};
}
function pose(...args){return clearRacket(makeRoom(poseUncorrected(...args)));}
return {pose,prepareMemory,clearance};
})();


/* venue */
globalThis.createSmashVenue=function(api){
const {W,H,cl,$,camera,perspective,P,poly,line,ellipse,text,ground,yaw}=api;
let c,cv;
// Background cached separately from animation; seeded spectators never change the match RNG.
let bgKey='',bgCanvas=document.createElement('canvas');bgCanvas.width=Math.round(W*1.5);bgCanvas.height=Math.round(H*1.5);
function sr(n){let v=Math.sin(n*127.1+311.7)*43758.5453;return v-Math.floor(v)}
let venue=null;
function venueFor(id){let e=ev(id)||{},key=String(id||'').replace(/^\d{4}-/,''),hash=[...key].reduce((h,x)=>(Math.imul(h,31)+x.charCodeAt(0))>>>0,0),pal=[['#303c40','#485456','#788e92','#527e85','#397858','#428464','#4b5c60','#d3e0d7'],['#3d3944','#514d5a','#8b8997','#697b87','#397557','#468162','#55505e','#e0d9e3'],['#403c38','#59524a','#9c9488','#738a86','#417b59','#4b8866','#5e5951','#e6ded2'],['#323d3b','#46564e','#81928e','#557c79','#347650','#438460','#4b5c54','#dbe3d5'],['#303943','#455461','#8195a1','#507d8d','#367653','#438363','#4c5d69','#dce6eb'],['#40393d','#585055','#9b9094','#758b89','#3c7958','#498565','#60565b','#e5dadb']];let idx=({MASOPEN:0,ALLENGLAND:3,INAOPEN:2,WC:4,FINALS:1})[key]??hash%pal.length;if(e.level==='WC')idx=4;if(e.level==='FINALS')idx=1;let [roof,wall,outer,apron,court,mid,board,accent]=pal[idx];let rows=({WC:9,FINALS:9,'1000':8,'750':7,'500':6,'300':5,'100':4})[e.level]||6;return {key:id,name:e.name||'SMASH WORLD TOUR',city:displayText(e.city),level:e.level||'',roof,wall,outer,apron,court,mid,board,accent,rows,seed:hash,idx};}
// Low courtside LED fascia: all geometry projected in world coordinates. No stretched screen-space lettering.
function board(x0,x1,y0,y1,word,index=0){
 const h=.64,dx=x1-x0,dy=y1-y0,len=Math.hypot(dx,dy);if(len<.01)return;
 const nx=Math.abs(dx)>Math.abs(dy)?0:.14,ny=Math.abs(dx)>Math.abs(dy)?Math.sign(y0||1)*.14:0;
 const A=P(x0,y0,h),B=P(x1,y1,h),C=P(x1,y1,0),D=P(x0,y0,0),E=P(x0+nx,y0+ny,h),F=P(x1+nx,y1+ny,h),G=P(x1+nx,y1+ny,0),J=P(x0+nx,y0+ny,0);
 const point=(u,z)=>P(x0+u*dx,y0+u*dy,z);
 poly([P(x0,y0,0),P(x1,y1,0),P(x1+nx*2,y1+ny*2,0),P(x0+nx*2,y0+ny*2,0)],'#243a3440');
 const faces=[{ps:[A,E,F,B],col:'#697778'},{ps:[B,F,G,C],col:'#343f42'},{ps:[D,J,E,A],col:'#414d4f'},{ps:[E,F,G,J],col:'#344247'},{ps:[A,B,C,D],front:true,col:'#344247'}];
 const depth=ps=>ps.reduce((sum,q)=>sum+1/q.s,0)/ps.length;
 faces.sort((a,b)=>depth(b.ps)-depth(a.ps));
 for(const face of faces){if(!face.front)poly(face.ps,face.col,'#728184',.45);else{
 const grad=c.createLinearGradient(0,Math.min(A.y,B.y),0,Math.max(C.y,D.y)+1);grad.addColorStop(0,'#53676a');grad.addColorStop(1,'#3b4a4e');
 poly([point(.018,.59),point(.982,.59),point(.982,.055),point(.018,.055)],grad);
 // Restrained abstract sponsor graphics, mapped to the board plane, not rotated billboard text.
 const accent=['#afc4bc','#9eafb8','#b7b0a0'][index%3];
 for(let u of [.09,.57]){poly([point(u,.19),point(u+.095,.46),point(u+.13,.46),point(u+.035,.19)],accent);poly([point(u+.14,.19),point(u+.235,.46),point(u+.26,.46),point(u+.165,.19)],'#e0e3d7a6');}
 line(point(.018,.075),point(.982,.075),'#202e31',1);line(A,B,'#899899',.65);
 }}
}
// Adjacent courts use the same metric court geometry and perspective as Court 01.
// They are scenery only: no players, match RNG or simulated collisions.
function floorGradient(x0,x1,y0,y1,farColor,nearColor){
 const a=yaw()*Math.PI/180,dx=Math.cos(a),dy=Math.sin(a),cx=(x0+x1)/2,cy=(y0+y1)/2;
 const r=Math.min((x1-x0)/2/Math.max(1e-8,Math.abs(dx)),(y1-y0)/2/Math.max(1e-8,Math.abs(dy)));
 const far=P(cx+r*dx,cy+r*dy),near=P(cx-r*dx,cy-r*dy);
 const g=c.createLinearGradient(far.x,far.y,near.x,near.y);g.addColorStop(0,farColor);g.addColorStop(1,nearColor);return g;
}
function adjacentCourt(center,index){
 const low=center-3.05,high=center+3.05,ink='#dce4d9',muted='#b9cfc2';
 const g=floorGradient(0,13.4,low,high,'#568470','#4c7766');
 ground(-1.0,14.35,center-3.62,center+3.62,'#66858b');ground(0,13.4,low,high,g);
 for(let x of [0,.76,4.68,8.68,12.6,13.36])ground(x,x+.04,low,high,x===0||x===13.36?ink:muted);
 for(let y of [low,center-2.57,center+2.57,high-.04])ground(0,13.4,y,y+.04,ink);
 ground(0,4.72,center-.02,center+.02,ink);ground(8.68,13.4,center-.02,center+.02,ink);
}
// All vertical objects share the same camera-depth queue. The surrounding
// courts are scenery: fade their vertical clutter as the camera turns side-on.
function addProp(items,points,draw,alpha=1){
 if(alpha<=.001)return;
 const depth=points.reduce((sum,p)=>sum+1/P(...p).s,0)/points.length;
 items.push({depth,draw:()=>{c.save();try{c.globalAlpha*=alpha;draw()}finally{c.restore()}}});
}
function boardProp(items,x0,x1,y0,y1,word,index,alpha=1){
 addProp(items,[[x0,y0,.32],[x1,y1,.32]],()=>board(x0,x1,y0,y1,word,index),alpha);
}
function courtsideGround(){
 for(let sign of [-1,1]){
  const band=(a,b,col)=>ground(-1.9,15.15,Math.min(sign*a,sign*b),Math.max(sign*a,sign*b),col);
  band(3.7,4.08,'#4b6265');band(4.08,5.13,'#647b7e');band(5.13,5.2,venue.accent+'55');
 }
}
function scenery(items){
 if(!perspective())return;
 const angle=Math.abs(yaw()),fade=(lo,hi)=>{const t=cl((angle-lo)/(hi-lo),0,1);return 1-t*t*(3-2*t)};
 // Near-side auxiliary objects are especially distracting at oblique angles.
 const sideAlpha=sign=>sign*yaw()<0?fade(12,65):fade(35,78);
 for(const sign of [-1,1]){
  const center=sign*8.75,alpha=sideAlpha(sign);
  netParts(items,center,false,alpha);
  for(const y of [center-2.95,center+.05])boardProp(items,14.85,14.85,y,y+2.9,'SMASH',2,alpha);
 }
 if(!$('crowd').checked)return;
 for(const sign of [-1,1])for(let x of [0,3.45,6.9,10.35])boardProp(items,x,x+3.29,sign*4.25,sign*4.25,'SMASH',Math.round(x/3.45),sign*yaw()<0?sideAlpha(sign):.82+.18*fade(45,80));
 for(let j=0;j<4;j++){const y=-5.65+j*2.82;boardProp(items,14.85,14.85,y,y+2.73,'SMASH',j,fade(55,85));}
 // The chair is outside the playable area. Fade the near-side silhouette
 // before it aligns with the main net post in the side-on broadcast view.
 const x=6.7,y=-3.7;
 addProp(items,[[x,y,1.1]],()=>{
  for(const k of [-.24,.24])line(P(x+k,y,0),P(x+k,y,1.87),'#a9bcbd',2);
  for(let z=.25;z<1.6;z+=.31)line(P(x-.24,y,z),P(x+.24,y,z),'#a9bcbd',1.4);
  poly([P(x-.32,y-.24,1.65),P(x+.32,y-.24,1.65),P(x+.32,y+.24,1.65),P(x-.32,y+.24,1.65)],'#263843','#718a8c');
  line(P(x+.3,y,1.65),P(x+.3,y,2.04),'#829a9e',3);
  const u=P(x,y,2.26);ellipse(u,u.s*.09,u.s*.11,'#c6a88b');line(P(x,y,1.77),P(x,y,2.08),'#dae0dc',u.s*.25);
 },yaw()>0?fade(12,60):fade(35,75));
}
function arena(){let g=c.createLinearGradient(0,0,0,H);g.addColorStop(0,venue.roof);g.addColorStop(.43,venue.wall);g.addColorStop(1,venue.outer);c.fillStyle=g;c.fillRect(0,0,W,H);if(!perspective()||!$('crowd').checked)return;
const a=yaw()*Math.PI/180,dx=Math.cos(a),dirY=Math.sin(a),reach=Math.min(8.7/Math.max(1e-8,Math.abs(dx)),13.1/Math.max(1e-8,Math.abs(dirY)));
let horizon=P(6.7+reach*dx,reach*dirY,0).y,base=cl(horizon-30,100,H*.70),top=54,rows=Math.max(venue.rows,Math.ceil((base-top)/27)),dy=(base-top)/rows;
// Roof beams, recessed lighting and soft wall falloff.
c.fillStyle='#101c25';c.fillRect(0,0,W,top);c.fillStyle=venue.wall;c.fillRect(0,21,W,31);line({x:0,y:52},{x:W,y:52},'#a8bdc530',1);for(let j=0;j<Math.ceil(W/110);j++){let x=35+j*110;let glow=c.createRadialGradient(x+16,13,1,x+16,13,62);glow.addColorStop(0,'#ecf4e31f');glow.addColorStop(1,'#ffffff00');c.fillStyle=glow;c.fillRect(x-48,0,130,90);c.fillStyle='#dce6df';c.fillRect(x,10,32,3);c.fillStyle='#50646b';c.fillRect(x,15,32,1)}
const aisles=[W*.16,W*.36,W*.64,W*.84],colors=['#526476','#7c8e9b','#a5adb4','#8b6967','#c1b5a1','#475568','#647b76','#8b8295','#394958'];
for(let r=0;r<rows;r++){let y=top+(r+1)*dy,spacing=13+r*.38,sc=cl(dy/20,.54,1.12);let tier=c.createLinearGradient(0,y-dy,0,y);tier.addColorStop(0,venue.roof);tier.addColorStop(.5,venue.wall);tier.addColorStop(1,'#1a2932');c.fillStyle=tier;c.fillRect(0,y-dy,W,dy);for(let k=0;k<Math.ceil(W/spacing);k++){let x=k*spacing+(r%2)*spacing*.5;if(aisles.some(a=>Math.abs(x-a)<16))continue;let n=100+venue.seed%997+r*113+k,j=(sr(n+18)-.5)*2.6;c.fillStyle=venue.board;c.fillRect(x-5,y-7,10,5);if(sr(n)<.23)continue;let col=colors[Math.floor(sr(n+800)*colors.length)],skin=['#a78e7a','#8d7465','#b9a38e','#6c554a'][Math.floor(sr(n+11)*4)];ellipse({x:x+j,y:y-7*sc},4.8*sc,5.5*sc,col);ellipse({x:x+j,y:y-13*sc},2.5*sc,3*sc,skin);ellipse({x:x+j,y:y-14.2*sc},2.4*sc,1.3*sc,'#29343c');}line({x:0,y},{x:W,y},'#101f2a',1.2)}
for(let x of aisles){c.fillStyle='#34434c';c.fillRect(x-11,top,22,base-top);for(let y=top+dy;y<base;y+=dy)line({x:x-11,y},{x:x+11,y},'#64717a',.8);line({x:x-12,y:top},{x:x-12,y:base},'#91a0a955',1);line({x:x+12,y:top},{x:x+12,y:base},'#91a0a955',1)}
// Subdue the upper stands so the white shuttle remains visible against the audience.
let shade=c.createLinearGradient(0,top,0,base);shade.addColorStop(0,'#17242785');shade.addColorStop(.55,'#17242742');shade.addColorStop(1,'#17242718');c.fillStyle=shade;c.fillRect(0,top,W,base-top);
// A middle-tier concourse separates the upper and lower seating sections.
let concourse=top+Math.round(rows*.55)*dy;c.fillStyle='#182b36';c.fillRect(0,concourse-3,W,7);line({x:0,y:concourse-3},{x:W,y:concourse-3},'#82969d66',1);
// Continuous railing and tournament ribbon, not individual repeated labels.
line({x:0,y:base-2},{x:W,y:base-2},'#b9afa4',1.5);for(let x=20;x<W;x+=55)line({x,y:base-9},{x,y:base+5},'#b9afa4',.8);c.fillStyle=venue.board;c.fillRect(0,base+3,W,23);c.fillStyle=venue.accent;c.globalAlpha=.6;c.fillRect(0,base+3,W,1);c.globalAlpha=1;
// Fill the concourse below the stands across the viewport, so rotated floor
// corners cannot expose spectators underneath the playing surface.
c.fillStyle=venue.outer;c.fillRect(0,base+26,W,H-base-26);
}
function field(){let key=camera+'|'+yaw()+'|'+$('crowd').checked+'|'+venue.key;if(bgKey!==key){bgKey=key;arena();ground(-2.3,15.4,-13.1,13.1,venue.outer);if(perspective()){adjacentCourt(-8.75,2);adjacentCourt(8.75,3);if($('crowd').checked)courtsideGround();}for(let sign of [-1,1]){ground(-1.85,14.9,Math.min(sign*4.85,sign*4.91),Math.max(sign*4.85,sign*4.91),'#ffffff16');}ground(-1.25,14.55,-3.65,3.65,venue.apron);let apron=floorGradient(-1.25,14.55,-3.65,3.65,'#ffffff09','#0b20272e');ground(-1.25,14.55,-3.65,3.65,apron);let floor=floorGradient(0,13.4,-3.05,3.05,venue.mid,venue.court);ground(0,13.4,-3.05,3.05,floor);for(let y=-2.94;y<3.0;y+=.49)line(P(0,y),P(13.4,y),'#ffffff08',.55);
const ln='#f2f0e4',aux='#d6e3d8';ground(0,.04,-3.05,3.05,ln);ground(13.36,13.4,-3.05,3.05,ln);ground(0,13.4,-3.05,-3.01,ln);ground(0,13.4,3.01,3.05,ln);ground(.76,.80,-3.05,3.05,ln);ground(12.60,12.64,-3.05,3.05,ln);ground(0,13.4,-2.59,-2.55,aux);ground(0,13.4,2.55,2.59,aux);ground(4.68,4.72,-3.05,3.05,ln);ground(8.68,8.72,-3.05,3.05,ln);ground(0,4.72,-.02,.02,ln);ground(8.68,13.4,-.02,.02,ln);
bgCanvas.getContext('2d').drawImage(cv,0,0);
}else c.drawImage(bgCanvas,0,0,W,H);}
// Net panels are small depth-sortable pieces, rather than one sheet placed
// in front of every player on one arbitrary side of the screen.
function netParts(items,center=0,main=true,alpha=1){
 if(alpha<=.001)return;
 const low=center-3.05,high=center+3.05,top=y=>1.524+.026*Math.abs(y-center)/3.05;
 const face=Math.abs(Math.cos(yaw()*Math.PI/180)),mesh=cl((face-.06)/.20,0,1),n=main?22:16;
 for(let k=0;k<n;k++){
  const a=low+(high-low)*k/n,b=low+(high-low)*(k+1)/n;
  if(mesh>.001)addProp(items,[[6.7,a,.76],[6.7,b,top(b)]],()=>{
   poly([P(6.7,a,top(a)),P(6.7,b,top(b)),P(6.7,b,.76),P(6.7,a,.76)],main?'#243b3550':'#142b3355');
   for(let z=.76;z<1.53;z+=main?.105:.15)line(P(6.7,a,z),P(6.7,b,z),'#dce5dc35',.65);
   for(let j=0;j<(main?2:1);j++){const y=a+(b-a)*j/(main?2:1);line(P(6.7,y,.76),P(6.7,y,top(y)),'#dce5dc30',.65);}
  },alpha*mesh);
  // At exactly edge-on, the tape remains a physical line between the posts,
  // but is thinner so it does not look like an additional upright.
  addProp(items,[[6.7,a,top(a)],[6.7,b,top(b)]],()=>line(P(6.7,a,top(a)),P(6.7,b,top(b)),main?'#f1f2e5':'#c5d5cd',main?1.2+1.8*mesh:1.4),alpha);
 }
 for(const y of [low,high]){
  const q=P(6.7,y),r=P(6.7,y,1.55);
  addProp(items,[[6.7,y,0]],()=>ellipse(q,main?7:4,main?3:2,'#1d312ca0'),alpha);
  addProp(items,[[6.7,y,.775]],()=>{line(q,r,main?'#172e28':'#657d7e',main?6:2.5);line(q,r,main?'#acc1af':'#b3c5c7',main?2:1);if(main)ellipse(r,3,3,'#e0e9d9')},alpha);
 }
}
return {venueFor,field(ctx,canvas,theme){c=ctx;cv=canvas;venue=theme;field()},collect(ctx,items){c=ctx;scenery(items);netParts(items);}};
};


/* player */
globalThis.drawSmashPlayer=function(api,i,p,e,t,ends,nextEvent=null,restMotion=null,prevEvent=null){
const {p3,perspective,ellipse,shirts,text,dark,pose,P,line,poly,eye,sceneItems,labels}=api,{pt,mix,blend,V,smooth}=SmashAnimMath;
let foot=p3(p);if(!perspective()){ellipse(foot,10,10,'#23392b80');ellipse(foot,9,9,shirts[i],'#eff3e5',1.3);return}
let a=pose(i,p,e,t,ends,nextEvent,restMotion,prevEvent),q=v=>P(v.x,v.y,v.z),{hip,shoulder,R,L,arm,other,racket,aim,legs,f,right,head}=a;
const hs=a.body.scale,s=foot.s*hs,items=sceneItems||[],camera=eye(),skin='#cfb196',hair='#303438';
// Sort small projected surfaces and limb sections by true camera depth rather
// than drawing every arm in front of the torso, irrespective of player facing.
const queue=(ps,draw)=>items.push({depth:ps.reduce((d,v)=>d+1/q(v).s,0)/ps.length,draw});
const bone=(u,v,col,w,scaled=true)=>{const n=Math.max(1,Math.ceil(V.len(V.sub(v,u))/.10));for(let j=0;j<n;j++){let b=blend(u,v,j/n),d=blend(u,v,(j+1)/n);queue([b,d],()=>line(q(b),q(d),col,Math.max(.5,q(blend(b,d,.5)).s*w*(scaled?hs:1))))}};
const dot=(v,rx,ry,col)=>queue([v],()=>ellipse(q(v),q(v).s*rx*hs,q(v).s*ry*hs,col));
const surface=(ps,col,stroke=null,width=.45)=>queue(ps,()=>poly(ps.map(q),col,stroke,width));
const cross=(u,v)=>pt(u.y*v.z-u.z*v.y,u.z*v.x-u.x*v.z,u.x*v.y-u.y*v.x);
const average=ps=>V.mul(ps.reduce((sum,v)=>V.add(sum,v),pt(0,0,0)),1/ps.length);
// Use a true torso volume; only camera-facing panels are drawn. This gives
// side-on and rear poses distinct silhouettes instead of a flat front bib.
const axis=a.axis,side=V.unit(V.sub(R,L));let fw=V.unit(cross(side,axis));if(V.dot(fw,f)<0)fw=V.mul(fw,-1);
const ringAt=(center,lateral,depth,n=12)=>Array.from({length:n},(_,j)=>{let theta=j/n*Math.PI*2;return V.add(center,V.add(V.mul(side,lateral*Math.cos(theta)*hs),V.mul(fw,depth*Math.sin(theta)*hs)))});
function shell(rings,centers,paint){for(let k=0;k<rings.length-1;k++)for(let j=0;j<rings[k].length;j++){let n=(j+1)%rings[k].length,ps=[rings[k][j],rings[k][n],rings[k+1][n],rings[k+1][j]],mid=average(ps),center=blend(centers[k],centers[k+1],.5),rad=V.sub(mid,center);let normal=cross(V.sub(ps[1],ps[0]),V.sub(ps[3],ps[0]));if(V.dot(normal,rad)<0)normal=V.mul(normal,-1);if(V.dot(normal,V.sub(camera,mid))<=0)continue;let col=paint(k,j,mid,rad);surface(ps,col,col,.55)}}
const shade=(hex,k)=>{let n=parseInt(hex.slice(1),16);return '#'+[n>>16&255,n>>8&255,n&255].map(v=>Math.round(Math.max(0,Math.min(255,v*k))).toString(16).padStart(2,'0')).join('')};
ellipse(p3(a.com||p),foot.s*.37,foot.s*.12,'#142e2870');
for(let {h,knee,ankle,forward} of legs){let hem=blend(h,knee,.74);bone(h,hem,dark[i],.151);bone(hem,knee,skin,.098);bone(knee,ankle,skin,.086);dot(knee,.048,.048,skin);let sock=blend(knee,ankle,.82);bone(sock,ankle,'#e5e7dc',.10);let toe=V.add(ankle,V.mul(forward||a.hf,.16*hs));bone(ankle,toe,'#edf0e7',.12);bone(V.add(ankle,pt(0,0,-.035*hs)),V.add(toe,pt(0,0,-.035*hs)),'#53625d',.035)}
const torsoCenters=[hip,blend(hip,shoulder,.25),blend(hip,shoulder,.65),shoulder,V.add(shoulder,V.mul(axis,.055*hs))];
const torsoRings=torsoCenters.map((v,k)=>ringAt(v,[.148,.147,.183,.198,.105][k],[.092,.090,.112,.097,.061][k]));
shell(torsoRings,torsoCenters,(k,j,mid,rad)=>{let facing=V.dot(V.unit(rad),fw),edge=Math.abs(V.dot(V.unit(rad),side)),col=k===0?dark[i]:shirts[i];return shade(col,(facing<-.2?.94:1.015)-.065*edge)});
bone(shoulder,V.add(shoulder,V.mul(axis,.13*hs)),skin,.112);
for(let [sh,limb] of [[L,other],[R,arm]]){let sleeve=blend(sh,limb.elbow,.46);bone(sh,sleeve,shirts[i],.116);bone(sleeve,limb.elbow,skin,.083);bone(limb.elbow,limb.wrist,skin,.071);dot(limb.elbow,.040,.040,skin);dot(limb.wrist,.043,.043,skin)}
// Racket shares the existing exact three-dimensional impact geometry.
let gripEnd=V.add(arm.wrist,V.mul(aim,.10)),neck=V.add(racket,V.mul(aim,-.13));bone(arm.wrist,gripEnd,'#253538',.045,false);dot(V.add(arm.wrist,V.mul(aim,.035)),.045,.041,skin);bone(gripEnd,neck,'#e4eae4',.022,false);let perp=V.sub(right,V.mul(aim,V.dot(right,aim)));if(V.len(perp)<.02)perp=V.sub(pt(0,0,1),V.mul(aim,aim.z));perp=V.unit(perp);let normal=V.unit(pt(aim.y*perp.z-aim.z*perp.y,aim.z*perp.x-aim.x*perp.z,aim.x*perp.y-aim.y*perp.x)),roll=a.racketRoll??(a.ac?(a.ac.back?-1:1)*a.env*(a.dt<0?mix(-.40,.08,smooth(1+a.dt/a.M.pre)):mix(.08,.95,smooth(a.dt/.17))):.16);perp=V.add(V.mul(perp,Math.cos(roll)),V.mul(normal,Math.sin(roll)));if(a.impactNormal&&a.impactBlend>0){const n=a.impactNormal,physicalPerp=V.unit(pt(n.y*aim.z-n.z*aim.y,n.z*aim.x-n.x*aim.z,n.x*aim.y-n.y*aim.x));const v=V.dot(physicalPerp,perp)<0?V.mul(physicalPerp,-1):physicalPerp;perp=V.unit(blend(perp,v,a.impactBlend));}let ring=[];for(let j=0;j<28;j++){let w=j/28*Math.PI*2;ring.push(V.add(racket,V.add(V.mul(aim,.139*Math.cos(w)),V.mul(perp,.094*Math.sin(w)))))}surface(ring,'#e6f0e520','#f0f3e8',1.45);for(let k of [-.5,0,.5]){let len=.139*Math.sqrt(1-k*k),d=V.add(racket,V.mul(perp,k*.094));bone(V.add(d,V.mul(aim,-len)),V.add(d,V.mul(aim,len)),'#e2ece580',.010,false)}

// Head and hair use an oriented ellipsoid, with the hair covering the rear
// and upper head. Front facial shading never appears through the back.
const headF=a.gaze?.forward||fw,headUp=a.gaze?.up||axis,headSide=a.gaze?.side||side;
// Male athlete head: short cropped hair, squared jaw and exposed ears/nape.
const N=16,levels=[-1,-.83,-.48,0,.48,.83,1],hc=levels.map(v=>V.add(head,V.mul(headUp,v*.102*hs))),hrings=levels.map((v,k)=>Array.from({length:N},(_,j)=>{const angle=j/N*Math.PI*2,r=Math.sqrt(Math.max(0,1-v*v)),jaw=k===1?1.22:k===2?1.13:1;return V.add(hc[k],V.add(V.mul(headSide,Math.max(.001,.076*r*jaw)*Math.cos(angle)*hs),V.mul(headF,Math.max(.001,.081*r)*Math.sin(angle)*hs)));}));
shell(hrings,hc,(k,j,mid,rad)=>{let facing=V.dot(rad,headF)/(.081*hs),upper=(levels[k]+levels[k+1])*.5;let isHair=upper>.56||(upper>.07&&facing<-.26)||(upper>.27&&facing<.60);return shade(isHair?hair:'#d1b398',.96+.07*Math.max(0,facing))});
for(const sign of [-1,1]){const ear=V.add(head,V.add(V.mul(headSide,sign*.075*hs),V.mul(headUp,-.018*hs)));if(V.dot(V.mul(headSide,sign),V.sub(camera,head))>0)dot(ear,.014,.025,skin);}
// Small nose silhouette, only on the visible face, makes head tracking legible.
const nose=V.add(head,V.add(V.mul(headF,.081*hs),V.mul(headUp,-.008*hs)));if(V.dot(headF,V.sub(camera,head))>0)dot(nose,.017,.022,'#c6a58c');
if(!sceneItems){items.sort((a,b)=>b.depth-a.depth);for(const item of items)item.draw();}if(a.special&&a.env>.55){const label=()=>text(a.mode,foot.x,foot.y+19,'#f6e8b5',10,750);if(labels)labels.push(label);else label();}
};

/* shuttle */
globalThis.drawSmashShuttle=function(api,e,t,terminal,drop=0){
const S=Smash,{W,H,active,pose,p3,ellipse,kmh,color,$,c,line,poly,text}=api,{pt,mix,blend,V,smooth,cl}=SmashAnimMath;
if(t<0){let p=e.plans.map(plan=>S.pathPos(plan,0)),a=pose(e.hitter,p[e.hitter],e,t,active.r.ends),contact=pt(e.ball.from.x,e.ball.from.y,e.ball.h),held=V.add(a.other.wrist,pt(0,0,-.035)),b=blend(held,contact,smooth((t+.13)/.13)),q=p3(b,b.z);ellipse(q,2.8,2.8,'#fff6d9','#d9e4d9',.6);return;}let b=S.ballAt(e.ball,t);if(terminal&&e.outcome==='net')b.z=Math.max(0,b.z-4.9*drop*drop);let q=p3(b,b.z),shadow=p3(b),v=kmh(e.ball,t),col=terminal?'#fdf4d8':color(v),fast=['smash','half','kill','drive'].includes(e.kind);ellipse(shadow,3.2+b.z*.36,1.9+b.z*.13,`rgba(16,39,32,${cl(.47-b.z*.065,.13,.47)})`);if($('trail').checked&&!terminal&&t>0){let start=Math.max(0,t-(fast?.145:.28));for(let j=1;j<=20;j++){let a=mix(start,t,(j-1)/20),z=mix(start,t,j/20),p=S.ballAt(e.ball,a),r=S.ballAt(e.ball,z);c.globalAlpha=.06+.64*(j/20)**1.5;line(p3(p,p.z),p3(r,r.z),color(kmh(e.ball,(a+z)/2)),.9+1.7*j/20+Math.min(.8,v/180))}c.globalAlpha=1}
if(!terminal&&(q.y<14||q.y>H-14||q.x<14||q.x>W-14)){const X=cl(q.x,40,W-40),Y=cl(q.y,22,H-22),d=V.unit(pt(q.x-X,q.y-Y,0)),tip={x:X+d.x*7,y:Y+d.y*7},left={x:X-d.x*5-d.y*5,y:Y-d.y*5+d.x*5},right={x:X-d.x*5+d.y*5,y:Y-d.y*5-d.x*5};line(left,tip,'#fff4d2',1.7);line(tip,right,'#fff4d2',1.7);text(b.z.toFixed(1)+' m',X,cl(Y+18,16,H-6),'#fff4d2',12,750);return;}
let vel=S.ballVelocity(e.ball,t),future=V.add(b,V.mul(vel,.001)),q1=p3(future,future.z),dx=q1.x-q.x,dy=q1.y-q.y;if(terminal&&e.outcome==='net'&&drop>0){dx=0;dy=1;}let angle=Math.atan2(dy,dx),scale=cl(q.s/55,.9,1.65);c.save();c.translate(q.x,q.y);c.rotate(angle);c.scale(scale,scale);poly([{x:-7,y:-3.8},{x:-7,y:3.8},{x:-.8,y:1.55},{x:-.8,y:-1.55}],'#f6f4e9',col,1);for(let j of [-2,0,2])line({x:-6.5,y:j*1.2},{x:-1,y:j*.35},col,.52);ellipse({x:.5,y:0},2.6,2.6,col,'#fff7e1',.65);c.restore();if(terminal){let mark=e.landing||b,m=p3(mark),fault=['out','net'].includes(e.outcome),cc=fault?'#ffb696':'#e2f4b6';ellipse(m,13,8, fault?'#f3926140':'#c5f18340',cc,2);if(fault){line({x:m.x-6,y:m.y-5},{x:m.x+6,y:m.y+5},cc,2);line({x:m.x-6,y:m.y+5},{x:m.x+6,y:m.y-5},cc,2)}else ellipse(m,3,3,cc);text(e.outcome==='net'?'NET':e.outcome==='out'?'OUT':e.outcome==='guard'?'END':'IN',m.x,cl(m.y-15,17,H-20),cc,13,850)}}


/* replay */
globalThis.createSmashReplay=function(api){
const S=Smash,{W,H,cl,mix,$,text,line,ellipse,kmh,color}=api;
let c;
// Review uses only the original event's geometry; it never generates a new outcome.
let reviewState=null;const reviewThreshold=.12;
function reviewInfo(r){let e=r.events.at(-1);if(e.outcome==='net')return null;if(!e.landing||!['winner','out'].includes(e.outcome))return null;let q=e.landing,side=e.actor^r.ends,lines=[{axis:'y',value:-3.05,dist:q.y+3.05,label:'双打边线'},{axis:'y',value:3.05,dist:3.05-q.y,label:'双打边线'},{axis:'x',value:side===0?13.4:0,dist:side===0?13.4-q.x:q.x,label:'底线'}];if(e.n===1){let back=side===0?12.64:.76;lines.push({axis:'x',value:back,dist:side===0?back-q.x:q.x-back,label:'双打后发球线'});let v=side===0?8.68:4.72,sy=(r.scoreBefore[r.server]%2===0?1:-1)*(side===0?1:-1);lines.push({axis:'x',value:v,dist:side===0?q.x-v:v-q.x,label:'短发球线'},{axis:'y',value:0,dist:-sy*q.y,label:'中线'})}else lines.push({axis:'x',value:6.7,dist:side===0?q.x-6.7:6.7-q.x,label:'球网平面'});let line=lines.sort((a,b)=>a.dist-b.dist)[0];return Math.abs(line.dist)<=reviewThreshold?{kind:'line',e,q,line}:null;}
function paintReview(){let {r,info,elapsed}=reviewState,{e,q,kind}=info,windowT=Math.min(e.duration,kind==='net'?.42:.50),begin=e.duration-windowT,move=cl(elapsed/1.75,0,1),t=mix(begin,e.duration,move),b=S.ballAt(e.ball,t),done=move>=1;let g=c.createLinearGradient(0,0,0,H);g.addColorStop(0,'#152b32');g.addColorStop(1,'#253e39');c.fillStyle=g;c.fillRect(0,0,W,H);text('REPLAY  /  '+(kind==='line'?'LINE CAMERA':'NET CAMERA'),W/2,36,'#eaf1e3',20,800);text('慢动作 · 原始比赛轨迹 · 第 '+r.number+' 分 / 第 '+e.n+' 拍',W/2,60,'#aac2bc',12,600);
if(kind==='line'){let l=info.line,center={x:q.x,y:q.y},sc=208,centerScreen={x:420,y:340},pp=(p)=>({x:centerScreen.x+(p.y-center.y)*sc,y:centerScreen.y-(p.x-center.x)*sc});c.save();c.beginPath();c.rect(50,85,740,495);c.clip();c.fillStyle='#4f7770';c.fillRect(50,85,740,495);let a=pp({x:0,y:-3.05}),z=pp({x:13.4,y:3.05});c.fillStyle='#729584';c.fillRect(a.x,z.y,z.x-a.x,a.y-z.y);let white='#f3f2e4';for(let x of [.02,.78,12.62,13.38,4.70,8.70])line(pp({x,y:-3.05}),pp({x,y:3.05}),white,.04*sc);for(let y of [-3.03,3.03])line(pp({x:0,y}),pp({x:13.4,y}),white,.04*sc);for(let [x0,x1] of [[0,4.70],[8.70,13.4]])line(pp({x:x0,y:0}),pp({x:x1,y:0}),white,.04*sc);line(pp({x:6.7,y:-3.05}),pp({x:6.7,y:3.05}),'#dce6d7',3);
for(let j=1;j<=30;j++){let t0=mix(begin,t,(j-1)/30),t1=mix(begin,t,j/30);line(pp(S.ballAt(e.ball,t0)),pp(S.ballAt(e.ball,t1)),color(kmh(e.ball,(t0+t1)/2)),2.5)}let pos=pp(b);if(!done)ellipse(pos,Math.max(4,7+b.z*2),Math.max(4,7+b.z*2),'#f7efc8','#354b3a',1);if(done){let p=pp(q),cc=e.outcome==='out'?'#ffc0a3':'#ecf9b8';ellipse(p,2.3,2.3,'#fff3d6','#172d2a',.7);ellipse(p,16,16,'#ffffff10',cc,2);let edge=pp({...q,[l.axis]:l.value});line(p,edge,cc,2);line({x:edge.x-4,y:edge.y-4},{x:edge.x+4,y:edge.y+4},cc,1.5);text(e.outcome==='out'?'OUT':'IN',p.x,p.y-24,cc,21,900)}c.restore();text((done?(e.outcome==='out'?(e.n===1?'发球违例':'出界'):'界内')+' · 落点中心距'+l.label+'判定边界 '+(Math.abs(l.dist)*100).toFixed(1)+' cm '+(l.dist<0?'外侧':'内侧'):'俯视追踪落点 · 线宽 4 cm'),420,617,'#e6eddd',17,750);text('落点判罚 · 电子回放',420,639,'#a9beb5',11,500);
}else{let scale=142,base=531,side=e.ball.from.x<6.7?1:-1,pp=p=>({x:420+(p.x-6.7)*side*scale,y:base-(p.z||0)*scale});c.fillStyle='#4d7771';c.fillRect(50,base,740,43);line({x:50,y:base},{x:790,y:base},'#e6eddb',1.5);let top=1.524+.026*cl(Math.abs(q.y)/3.05,0,1),netTop=pp({x:6.7,z:top});c.fillStyle='#a7bcb340';c.fillRect(415,netTop.y,10,base-netTop.y);line({x:420,y:netTop.y},{x:420,y:base},'#b3c9bf',3);line({x:411,y:netTop.y},{x:429,y:netTop.y},'#f4f0df',5);text('球网',458,netTop.y-10,'#e5e9dc',13,700);for(let z=0;z<4;z+=.5){let y=base-z*scale;if(y<90)continue;line({x:63,y},{x:75,y},'#7faaa0',1);text(z.toFixed(1)+'m',43,y+4,'#9eb8b0',10,500)}c.save();c.beginPath();c.rect(55,85,730,490);c.clip();for(let j=1;j<=30;j++){let t0=mix(begin,t,(j-1)/30),t1=mix(begin,t,j/30);line(pp(S.ballAt(e.ball,t0)),pp(S.ballAt(e.ball,t1)),color(kmh(e.ball,(t0+t1)/2)),2.8)}let drop=done?cl((elapsed-1.75)/.7,0,1):0,pos=pp({...b,z:Math.max(0,b.z-4.9*(drop*.7)**2)});ellipse(pos,6,6,'#fff0c8','#54665c',1);if(done){let mark=pp(q);ellipse(mark,13,13,'#e99f7540','#ffbd99',2);line(mark,{x:mark.x+50,y:mark.y-22},'#ffc9a8',1.3);text(Math.abs(q.x-6.7)>.01?'未过网':Math.abs(q.y)>3.05?'网外通过':'触网',mark.x+70,mark.y-24,'#ffc9a8',15,800)}c.restore();text(done?'NET · 终止点高度 '+q.z.toFixed(2)+' m / 网高 '+top.toFixed(2)+' m':'侧面慢动作 · 检查过网高度',420,615,'#f0e5d7',17,750);text('触网位置与球网高度',420,638,'#a9beb5',11,500)}
}
return {reviewInfo,paint(ctx,r,info,elapsed){c=ctx;reviewState={r,info,elapsed};paintReview();reviewState=null;}};
};


/* renderer */
const spatialArena=(()=>{const S=Smash,cl=(x,a,b)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t;
const $=id=>document.getElementById(({trail:'arenaTrail',crowd:'arenaCrowd'})[id]||id);
const shirts=['#70d1c1','#a6e6d5','#eda36e','#ffd09a'],dark=['#315e62','#38676e','#654838','#78523a'];let camera='low',yaw=0;const mobileQuery=matchMedia('(max-width:740px)');let cv,c,match,visible,active,rest=0,flip=false,mobile=false,W=1280,H=720;
let scene=null,frame=null;
function configure(target){const portrait=mobileQuery.matches&&innerHeight>innerWidth;if(cv===target&&scene&&portrait===mobile)return;cv=target;mobile=portrait;W=mobile?680:1280;H=mobile?mobileHeight():720;frame=null;cv.width=Math.round(W*1.5);cv.height=Math.round(H*1.5);c=cv.getContext('2d');c.setTransform(cv.width/W,0,0,cv.height/H,0,0);c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';scene=createSmashVenue({W,H,cl,$,camera,perspective,P:venueProject,poly,line,ellipse,text,ground,yaw:()=>yaw});}
// Redraw even when paused or idle, without replacing the canvas or advancing playback.
mobileQuery.addEventListener('change',()=>{if(typeof spatialIdle==='function')spatialIdle()});
window.addEventListener('resize',()=>{if(cv&&mobile!==(mobileQuery.matches&&innerHeight>innerWidth)&&typeof spatialIdle==='function')spatialIdle()});
const speeds=[[0,[134,201,246]],[25,[134,201,246]],[45,[163,229,176]],[75,[255,225,111]],[110,[255,159,91]],[160,[255,84,91]]];
function kmh(b,t){if((b.model===4||b.model===5)&&S.ballVelocity){const v=S.ballVelocity(b,t);return 3.6*Math.hypot(v.x,v.y,v.z);}let l=Math.max(0,t-.012),r=Math.min(b.T,t+.012);if(r<=l)return 0;let a=S.ballAt(b,l),z=S.ballAt(b,r);return 3.6*Math.hypot(z.x-a.x,z.y-a.y,z.z-a.z)/(r-l)}
function color(k){let i=1;while(i<speeds.length-1&&k>speeds[i][0])i++;let [a,b]=speeds[i-1],[d,e]=speeds[i],u=cl((k-a)/(d-a),0,1);return `rgb(${b.map((v,j)=>Math.round(mix(v,e[j],u))).join(',')})`}
const angles={court:8,flat:10,low:15,broadcast:24,medium:35};
function perspective(){return camera in angles}
// All axes use one perspective matrix; fit the playing area at each elevation.
function rawProject(x,y,z,a,b=0){const dx=x-6.7,dz=z-1.25,u=dx*Math.cos(b)+y*Math.sin(b),v=-dx*Math.sin(b)+y*Math.cos(b),depth=(mobile?25:22)+u*Math.cos(a)-dz*Math.sin(a);return {x:v/depth,y:-(u*Math.sin(a)+dz*Math.cos(a))/depth,s:1/depth};}
function cameraBounds(a,b){const pts=[];for(const x of [-.65,14.05])for(const y of [-3.05,3.05])for(const z of [0,2.9])pts.push(rawProject(x,y,z,a,b));for(const x of [1.5,6.7,11.9])for(const y of [-3.05,3.05])pts.push(rawProject(x,y,5.1,a,b));pts.push(rawProject(6.7,0,5.65,a,b));const left=Math.min(...pts.map(p=>p.x)),right=Math.max(...pts.map(p=>p.x)),top=Math.min(...pts.map(p=>p.y)),bottom=Math.max(...pts.map(p=>p.y));const g=[[0,-3.05],[13.4,-3.05],[13.4,3.05],[0,3.05]].map(([x,y])=>rawProject(x,y,0,a,b));const area=Math.abs(g.reduce((sum,q,i)=>{const r=g[(i+1)%4];return sum+q.x*r.y-q.y*r.x},0))/2;return {left,right,top,bottom,width:right-left,height:bottom-top,area};}
function mobileHeight(){if(yaw===0)return 920;const q=cameraBounds(angles[camera]*Math.PI/180,yaw*Math.PI/180);return Math.round(cl(656*q.height/q.width+67,320,920));}
function cameraFrame(){const a=angles[camera]*Math.PI/180,b=yaw*Math.PI/180,q=cameraBounds(a,b),base=cameraBounds(15*Math.PI/180,0),baseH=mobile?920:720,marginX=mobile?24:45,marginY=mobile?67:64,limit=mobile?2200:2000;
 const baseF=Math.min((W-marginX)/base.width,(baseH-marginY)/base.height,limit),target=base.area*baseF*baseF/(W*baseH),fit=Math.min((W-marginX)/q.width,(H-marginY)/q.height,limit),focal=Math.min(fit,Math.sqrt(target*W*H/q.area));
 return {a,b,focal,cx:W/2-(q.left+q.right)*focal/2,cy:H/2-(q.top+q.bottom)*focal/2,courtRatio:q.area*focal*focal/(W*H),targetRatio:target};}
function P(x,y,z=0,applyFlip=flip){if(applyFlip){x=13.4-x;y=-y;}const f=frame||(frame=cameraFrame()),q=rawProject(x,y,z,f.a,f.b);return {x:f.cx+q.x*f.focal,y:f.cy+q.y*f.focal,s:q.s*f.focal};}
function venueProject(x,y,z=0){return P(x,y,z,false);}
function resetCamera(){scene=null;frame=null;if(cv)configure(cv);}
function setCamera(key){if(!(key in angles)||key===camera)return;camera=key;resetCamera();}
const yawOptions=[-90,-60,-45,-30,-20,-10,0,10,20,30,45,60,90];
function setYaw(value){const v=Number(value);if(!yawOptions.includes(v)||v===yaw)return;yaw=v;resetCamera();}

const p3=(p,z=0)=>P(p.x,p.y,z),pt=(x,y,z=0)=>({x,y,z});
function poly(points,fill,stroke,width=1){c.beginPath();points.forEach((q,i)=>i?c.lineTo(q.x,q.y):c.moveTo(q.x,q.y));c.closePath();if(fill){c.fillStyle=fill;c.fill()}if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke()}}
function line(a,b,col,width=1){c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.lineWidth=width;c.strokeStyle=col;c.lineCap='round';c.stroke()}
function ellipse(q,rx,ry,fill,stroke,width=1){c.beginPath();c.ellipse(q.x,q.y,Math.max(.1,rx),Math.max(.1,ry),0,0,Math.PI*2);c.fillStyle=fill;c.fill();if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke()}}
function text(t,x,y,col='#dbe9dc',size=12,weight=500){c.textAlign='center';c.font=`${weight} ${size}px system-ui`;c.fillStyle=col;c.fillText(t,x,y)}
function ground(x0,x1,y0,y1,fill,stroke){poly([P(x0,y0),P(x1,y0),P(x1,y1),P(x0,y1)],fill,stroke)}
const venueFor=id=>{if(!scene){scene=createSmashVenue({W,H,cl,$,camera,perspective,P:venueProject,poly,line,ellipse,text,ground,yaw:()=>yaw});}return scene.venueFor(id)};let venue=null;
function field(){scene.field(c,cv,venue)}

function pose(i,p,e,t,ends,nextEvent=null,restMotion=null,prevEvent=null){return SmashSkeleton.pose(i,p,e,t,ends,nextEvent,restMotion,prevEvent,rest,match.players[i].bodyProfile,!e?{server:SmashMD.service(visible.server,visible.score,visible.right).hitter}:null)}
function cameraEye(){const {a,b}=frame||cameraFrame(),distance=mobile?25:22,x=6.7-distance*Math.cos(a)*Math.cos(b),y=-distance*Math.cos(a)*Math.sin(b);return pt(flip?13.4-x:x,flip?-y:y,1.25+distance*Math.sin(a));}
function player(i,p,e,t,ends,nextEvent=null,restMotion=null,prevEvent=null,sceneItems=null,labels=null){drawSmashPlayer({p3,perspective,ellipse,shirts,text,dark,pose,P,line,poly,flip,eye:cameraEye,sceneItems,labels},i,p,e,t,ends,nextEvent,restMotion,prevEvent)}
function ballVisual(e,t,terminal,drop=0){drawSmashShuttle({W,H,active,pose,p3,ellipse,kmh,color,$,c,line,poly,text},e,t,terminal,drop)}
const replay=createSmashReplay({W:840,H:660,cl,mix,$,text,line,ellipse,kmh,color});const reviewInfo=replay.reviewInfo;
function draw(e=null,t=0,ends=visible.ends,terminal=false,positions=null,drop=0,restMotion=null){
 flip=false;field();const near=arenaNear(visible.ids,ends);flip=near!==ends;
 const p=positions||(e?e.plans.map(plan=>S.pathPos(plan,Math.max(0,t))):SmashMD.positions(visible.server,visible.score,ends,visible.right));
 const nxt=!terminal&&e&&active?active.r.events[e.n]:null,prv=!terminal&&e&&active?active.r.events[e.n-2]:null;
 const poseTime=terminal&&e?t+Math.min(.38,Math.max(0,drop)):t;
 const serving=SmashMD.service(visible.server,visible.score,visible.right).hitter;
 const items=[],labels=[];
 const paint=i=>{
   player(i,p[i],e,poseTime,ends,nxt,restMotion,prv,items,labels);
   const foot=p3(p[i]),tag= (i<2?'A':'B')+String(i%2+1);
   labels.push(()=>text(tag,foot.x,foot.y+15,e?.hitter===i?'#fff0a5':'#f3f7ed',13,800));
   if(!e&&serving===i){const held=pose(i,p[i],null,0,ends).other.wrist,q=p3(held,held.z-.035);items.push({depth:1/q.s,draw:()=>ellipse(q,3,3,'#fff2c8')});}
 };
 // Ground shadows are painted before the shared queue. Static venue geometry
 // is in the unflipped world frame; player geometry follows the current ends.
 [0,1,2,3].forEach(paint);scene.collect(c,items);
 items.sort((a,b)=>b.depth-a.depth);for(const item of items)item.draw();
 for(const label of labels)label();if(e)ballVisual(e,t,terminal,drop);
}
function bind(m,r){
 const target=$('spatialCourt');if(!target)return false;configure(target);
 if(!venue||venue.key!==m.event_id)venue=venueFor(m.event_id);
 const anatomy=r?.bodyProfiles || (m.body_profiles||[]).flatMap(x=>x?.members||[]);
 match={players:[0,1,2,3].map(i=>({bodyProfile:anatomy[i]||{}}))};
 visible={ends:m.ends??0,server:m.server??0,score:m.score,right:m.service_right||[0,0],ids:[m.a,m.b]};
 active=r?{r}:null;if(r)SmashFootwork.prepareRally(r);return true;
}
return {setCamera,setYaw,yawOptions,yaw(){return yaw},angle(){return angles[camera]},frameInfo(){return {...(frame||cameraFrame()),W,H}},draw(m,r,e,t,ends,terminal,positions,drop,restMotion=null,restTime=0){if(bind(m,r)){rest=restTime;draw(e,t,ends,terminal,positions,drop,restMotion)}},pose,venueFor,reviewInfo,review(m,r,info,elapsed){if(!bind(m,r))return;
// Fit the full replay frame; never stretch or crop a line/net judgment.
let scale=Math.min(W/840,H/660),x=(W-840*scale)/2,y=(H-660*scale)/2;c.save();c.fillStyle='#152b32';c.fillRect(0,0,W,H);c.translate(x,y);c.scale(scale,scale);try{replay.paint(c,r,info,elapsed)}finally{c.restore()}},kmh,color,project(x,y,z=0){return P(x,y,z)},isFlipped(){return flip}};})();
function spatialDraw(m,e=null,t=0,ends=0,terminal=false,positions=null,netDrop=0,restMotion=null,restTime=0){spatialArena.draw(m,spatialVisual?.r||(e?m.log?.at(-1)?.spatial:null)||null,e,t,ends,terminal,positions,netDrop,restMotion,restTime);}
function spatialKmh(b,t){return spatialArena.kmh(b,t)}function spatialSpeedColor(k){return spatialArena.color(k)}
const spatialClamp=(x,a,b)=>Math.max(a,Math.min(b,x));

