"""Four-player spatial match adapter for the original career and scoring system."""
import math, json
from dataclasses import dataclass, field
from engine import Match, clip
from legacy_rally import ATTR
from attributes import ability
from season import seed
VERSION='MD-1.0'
# Calibratable coefficients, not measured physical constants.
SENS=.0075
ACTIONS=('attack','net','control','defense')
# stroke execution, opponent response (convex weighted attributes)
EXEC={
 'attack':(('杀球进攻',.55),('爆发力',.23),('后场技术',.22)),
 'net':(('网前技术',.60),('灵活性',.25),('判断与预判',.15)),
 'control':(('拉吊控球',.54),('后场技术',.25),('击球稳定性',.13),('判断与预判',.08)),
 'defense':(('防守能力',.48),('移动速度',.25),('判断与预判',.27)),
 'serve':(('网前技术',.35),('击球稳定性',.45),('专注度',.20)),
 'receive':(('接发球',.55),('判断与预判',.25),('网前技术',.20))}
RESP={
 'attack':(('防守能力',.48),('移动速度',.32),('判断与预判',.20)),
 'net':(('网前技术',.36),('灵活性',.37),('判断与预判',.27)),
 'control':(('拉吊控球',.28),('移动速度',.30),('后场技术',.22),('判断与预判',.20)),
 'defense':(('后场技术',.35),('移动速度',.30),('判断与预判',.35)),
 'serve':(('接发球',.60),('网前技术',.25),('判断与预判',.15)),
 'receive':(('网前技术',.30),('防守能力',.40),('移动速度',.30))}
BASE_DIRECT={'attack':.115,'net':.069,'control':.032,'defense':.025,'serve':.001,'receive':.026}
BASE_ERROR={'attack':.055,'net':.038,'control':.014,'defense':.019,'serve':.008,'receive':.023}
COST={'attack':1.75,'net':1.05,'control':.90,'defense':1.45,'serve':.25,'receive':.75}
PRESS={'attack':.66,'net':.46,'control':.33,'defense':-.08,'serve':-.22,'receive':.16}
def weighted(p,spec):return sum(p[k]*v for k,v in spec)
def logistic(x):return 1/(1+math.exp(-clip(x,-40,40)))
def odds(p):return math.log(p/(1-p))
DIRECT_LOG={k:odds(v) for k,v in BASE_DIRECT.items()}
ERROR_LOG={k:odds(v) for k,v in BASE_ERROR.items()}

def pick(r,weights):
    u=r.random()*sum(weights)
    for k,w in zip(ACTIONS,weights):
        u-=w
        if u<0:return k
    return ACTIONS[-1]


STYLE_MAP={'attack':'进攻','power':'重炮','speed':'突击','control':'拉吊','defense':'耐力','counter':'防反','net':'网前','allround':'均衡'}
def style_for(p):
    tag=p.get('synthetic_archetype')
    if tag in STYLE_MAP:return STYLE_MAP[tag]
    attrs=p.get('attributes',p)
    group={k:weighted(attrs,EXEC[k]) for k in ACTIONS}
    best=max(group,key=group.get)
    if group[best]-sum(group.values())/4<3:return '均衡'
    return {'attack':'进攻','net':'网前','control':'拉吊','defense':'防反'}[best]

@dataclass
class AttributeMatch(Match):
    target:int=15
    cap:int=21
    interval:int=8
    engine_version:str=VERSION
    profiles:list=field(default_factory=list)
    carry:list=field(default_factory=list)
    strain:list=field(default_factory=lambda:[0.,0.])
    server:int=-1
    ends:int=-1
    chronic:list=field(default_factory=lambda:[0.,0.])
    day_form:list=field(default_factory=lambda:[0.,0.])
    work:list=field(default_factory=lambda:[0.,0.])
    # Compatibility labels only; no effect on any probability.
    tactics_names:list=field(default_factory=lambda:['attribute','attribute'])
    spatial:bool=False
    spatial_detail:bool=False
    styles:list=field(default_factory=list)
    tactical_memory:list=field(default_factory=lambda:[[],[]])
    tactical_state:list=field(default_factory=lambda:[{},{}])
    body_profiles:list=field(default_factory=list)
    service_right:list=field(default_factory=lambda:[0,0])
    member_load:dict=field(default_factory=dict)
    def __post_init__(self):
        if self.engine_version!=VERSION or len(self.profiles)!=2 or any(set(p)!=set(ATTR) or any(type(v) not in (int,float) or not 35<=v<=99 for v in p.values()) for p in self.profiles):raise ValueError('invalid attribute profiles')
        if (self.target,self.cap,self.interval)!=(15,21,8):raise ValueError('all V7.1 matches must use 3x15, cap 21, interval 8')
        self.a,self.b=map(ability,self.profiles)  # display/record only
        self.endurance=[p['体能耐力'] for p in self.profiles] # metadata only
        initial=not self.form
        super().__post_init__()
        if initial:
            for i,p in enumerate(self.profiles):
                self.form[i]=clip(self.rng.gauss(0,2.0),-5,5)
        if not self.carry:self.carry=self.fatigue.copy()
        if self.ends==-1:self.ends=self.rng.randrange(2)
        self._sync_fatigue()
        if self.server==-1:self.server=self.rng.randrange(2)
    def set_tactic(self,*args):raise ValueError('manual tactics disabled in attribute engine')
    def _sync_fatigue(self):
        self.fatigue=[self.strain[i]+self.carry[i]+.35*self.chronic[i] for i in range(2)]
    def _recover(self,seconds):
        for i,p in enumerate(self.profiles):
            rec=clip(1+.010*(p['身体素质']-85)+.011*(p['体能耐力']-85),.55,1.4)
            self.strain[i]*=math.exp(-seconds*rec/32)
            self.carry[i]*=math.exp(-seconds*rec/5500)
        self._sync_fatigue()
    def _load(self,i,cost):
        p=self.profiles[i];scale=clip((85/p['体能耐力'])**.95,.72,1.65)*clip(1-(p['身体素质']-85)*.008,.78,1.35)
        self.strain[i]+=cost*.145*scale
        self.carry[i]+=cost*.012*scale
        self.work[i]+=cost
    def _critical(self):
        # Close late points, game points, or match points; no automatic comeback bonus.
        a,b=self.score
        return max(a,b)>=12 and (abs(a-b)<=3 or max(a,b)>=14)
    def point(self):
        if max(self.games)>=2:raise ValueError('match finished')
        return self.spatial_point()

    def spatial_point(self):
        from js import spatialPoint
        key=self._critical(); server=self.server; ends_before=self.ends; base_f=self.fatigue.copy(); peak=base_f.copy()
        players=[]
        for i,p in enumerate(self.profiles):
            self.short[i]=.88*self.short[i]+self.rng.gauss(0,.18)
            common=self.day_form[i]+clip(self.short[i],-3,3)-self.injury[i]
            # Key-point composure is applied once to shot precision by the shared MD kernel.
            # MD normalizes personal ratings once in JS; pass only the signed form adjustment.
            attrs=dict(p)
            players.append({'name':str(i),'style':self.styles[i] if len(self.styles)==2 else style_for(p),'attrs':attrs,'raw':p,'formAdjustment':common*0.65,**(self.body_profiles[i] if len(self.body_profiles)==2 else {})})
            plan=getattr(self,'coach_plans',{}).get(str(i))
            if plan:
                from md_tactics import clean_plan
                players[-1]['coach']=clean_plan(plan)
        x=dict(right=self.service_right,memberLoad=self.member_load,players=players,matchSeed=self.seed,seed=self.rng.getrandbits(32),score=self.score,games=self.games,history=self.history,ends=self.ends,server=self.server,interval_done=self.interval_done,fatigue=[clip(f*1.8*0.42,0,70) for f in base_f],strain=self.strain,carry=self.carry,chronic=self.chronic,total=len(self.log),detail=self.spatial_detail,key_point=key,tacticalMemory=self.tactical_memory,tacticalState=self.tactical_state)
        rally=json.loads(spatialPoint(json.dumps(x,ensure_ascii=False)))
        mapping={'short':'serve','long':'serve','clear':'control','punch':'control','push':'control','drop':'control','smash':'attack','half':'attack','drive':'attack','net':'net','kill':'net','lift':'defense','block':'defense'}
        trace=[];counts=[0,0]; w=rally['winner']; last=rally['events'][-1]
        terminal=last.get('terminal') or ('winner' if last['outcome']=='winner' else 'forced_error' if last['forcedError'] else 'unforced_error')
        receiver_error=bool(last.get('receiverError'))
        for n,e in enumerate(rally['events']):
            i=e['actor']; k=mapping[e['kind']]; k='receive' if n==1 else k
            trace.append([i,k,terminal if n==len(rally['events'])-1 and not receiver_error else 'return'])
            if k in ('attack','net'):counts[i]+=1
            for j,cost in enumerate(e['costs']):self.work[j]+=cost
            peak=[max(peak[j],e['fatigue'][j]/.756) for j in range(2)]
        self.service_right=rally['nextRight'];self.member_load=rally['memberLoad']
        self.strain=rally['strain'];self.carry=rally['carry'];self._sync_fatigue()
        self.server=w; self.score[w]+=1; score=self.score.copy(); event='point';changed_ends=False
        if max(score)==self.cap or (max(score)>=self.target and abs(score[0]-score[1])>=2):
            self.games[w]+=1;self.history.append(score);self.score=[0,0];self.interval_done=False
            event='match' if max(self.games)==2 else 'game'
            if event=='game':self.ends=1-self.ends;changed_ends=True
        elif max(score)==self.interval and not self.interval_done:
            self.interval_done=True;event='interval'
            if len(self.history)==2:self.ends=1-self.ends;changed_ends=True
        last_actor,last_action,_=trace[-1];winning_action=last_action if terminal=='winner' or receiver_error else (trace[-2][1] if len(trace)>1 else 'serve')
        kind={'attack':'attack','net':'net','defense':'counter'}.get(winning_action,'control')
        if kind!='control':kind+='_'+('a' if w==0 else 'b')
        row=dict(game=rally['game'],score=score,winner=w,event=event,shots=len(trace),rally_type=kind,terminal=terminal,error_side=None if terminal=='winner' else 1-w,server=server,service_court='right' if rally['scoreBefore'][server]%2==0 else 'left',next_server=w,service_over=w!=server,ends_before=ends_before,ends_after=self.ends,changed_ends=changed_ends,rally_peak=peak,acute=self.strain.copy(),residual=self.carry.copy(),day_form=self.day_form.copy(),match_form=self.form.copy(),initiative=counts,stroke_trace=trace,terminal_actor=last_actor,terminal_action=last_action,fatigue=self.fatigue.copy(),tactics=self.tactics_names.copy(),key_point=key,shot_types=[e['kind'] for e in rally['events']],duration=rally['duration'],distance=[sum(e['distances'][j] for e in rally['events']) for j in range(2)])
        if getattr(self,'coach_plans',None):row['coach_plans']=self.coach_plans.copy()
        self.tactical_memory=rally.pop('tacticalMemory',[[],[]])
        self.tactical_state=rally.pop('tacticalState',[{},{}])
        row['tactical_state']=self.tactical_state
        row['server_player']=rally['serverPlayer'];row['receiver_player']=rally['receiverPlayer']
        row['hitters']=[e['hitter'] for e in rally['events']]
        row['member_distance']=[sum(e['memberDistance'][j] for e in rally['events']) for j in range(4)]
        row['member_fatigue']=rally.get('memberFatigueEnd',[])
        row['member_match_form']=rally.get('memberForm',[])
        if len(row['member_match_form'])==4:
            row['match_form']=[sum(row['member_match_form'][2*i:2*i+2])/2 for i in range(2)]
        row['coordination']={key:sum(e.get('coordination',{}).get(key,0) for e in rally['events']) for key in ('adjustments','unresolved')}
        row['formations']=[e['formation'] for e in rally['events']]
        if self.spatial_detail:
            from analytics import summarize
            row['spatial']=rally
            row['md_heat']=[{'move':v['move'],'land':v['land']} for v in summarize([row])]
            if len(self.log)>=3:self.log[-3].pop('spatial',None)
        self.log.append(row);return event

def start_match_v71(s,event_id,a,b,stage,serial,fast=False):
    p,q=[next(x for x in s['players'] if x['id']==i) for i in (a,b)]
    return AttributeMatch(0,0,seed(s['world_seed'],event_id,stage,serial,a,b),spatial=not fast,body_profiles=[{**{k:x.get(k) for k in ('height_cm','handedness','members')},'chemistry':dict(x.get('chemistry',{}).get('values',{}))} for x in (p,q)],styles=[style_for(x) for x in (p,q)],spatial_detail=not fast and bool({a,b}&set(s['club']['roster'])),profiles=[dict(x['attributes']) for x in (p,q)],fatigue=[x['fitness']['residual'] for x in (p,q)],carry=[x['fitness']['residual'] for x in (p,q)],chronic=[x['fitness']['chronic'] for x in (p,q)],day_form=[x['fitness']['form'] for x in (p,q)],injury=[x['fitness']['injury_penalty'] for x in (p,q)])
def restore_match(snapshot):
    if snapshot.get('engine_version')!=VERSION:raise ValueError('finish legacy active match in original engine; new career required')
    return AttributeMatch(**snapshot)

def match_statistics(log):
    from legacy_match import match_statistics as base
    stats=base(log)
    if stats is None:return None
    for i,s in enumerate(stats['sides']):
        actions={k:dict(attempts=0,winners=0,forced_errors=0,unforced_errors=0) for k in EXEC}
        for row in log:
            for actor,k,outcome in row['stroke_trace']:
                if actor==i:
                    actions[k]['attempts']+=1
                    if outcome in ('winner','forced_error','unforced_error','length_guard_error'):
                        actions[k][{'winner':'winners','forced_error':'forced_errors','unforced_error':'unforced_errors','length_guard_error':'unforced_errors'}[outcome]]+=1
        s['actions']=actions
    return stats
