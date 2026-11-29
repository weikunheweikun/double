"""Partnership-specific development; no direct boost to individual shot ratings."""
import datetime as dt
from season import D
from engine import clip
from legacy_rally import ATTR

KEYS=('seam','rotation','coverage','linkage')
LABELS=dict(seam='接球分工',rotation='攻防轮转',coverage='补位协防',linkage='进攻衔接')
PROJECTS=(
 dict(id='seam',name='结合部与接球分工',desc='中路球归属、沟通与让球',keys=['接发球','判断与预判','战术意识','防守能力'],dims=['seam','coverage']),
 dict(id='rotation',name='攻防转换与轮转',desc='前后站位、左右转换及回位',keys=['战术意识','移动速度','灵活性','判断与预判'],dims=['rotation','coverage']),
 dict(id='coverage',name='协防与补位',desc='接杀互补、保护搭档空当',keys=['防守能力','判断与预判','移动速度','体能耐力'],dims=['coverage','seam']),
 dict(id='linkage',name='发接发与连续进攻',desc='第三拍、前封后攻、连续压制',keys=['接发球','网前技术','杀球进攻','战术意识'],dims=['linkage','rotation']),
)
BY={p['id']:p for p in PROJECTS}
PAIR_SHARE=.40

def ensure(p,day):
    if 'chemistry' not in p:
        # Existing pairs are assigned a neutral established baseline; new user/youth pairs start lower.
        # Existing careers are migrated at 70, without invented historical gains.
        initial=45 if p.get('origin') in ('user_created','fictional_youth') and p.get('debut_date')==day else 70
        if initial==45 and p.get('members') and p.get('country') and '/' not in p['country'] and all(m.get('country',p['country'])==p['country'] for m in p['members']):initial=50
        p['chemistry']=dict(values=dict.fromkeys(KEYS,float(initial)),base_focus=[],changes=[],last_update=day,history=[])
    return p['chemistry']

def growth_multiplier(value):
    """Accelerate early partnership learning; mature dimensions remain unchanged."""
    return 1+1.7*clip((70-value)/15,0,1)

def state(p):
    c=p['chemistry'];return dict(values=dict(c['values']),overall=round(sum(c['values'].values())/4,2),focus=list(c['changes'][-1]['focus'] if c['changes'] else c['base_focus']),labels=LABELS,projects=PROJECTS,history=c['history'][-52:],pair_share=PAIR_SHARE,growth_multipliers={k:round(growth_multiplier(c['values'][k]),4) for k in KEYS},last_update=c['last_update'])

def set_plan(p,day,focus):
    if not isinstance(focus,list) or len(focus)>2 or any(not isinstance(f,str) or f not in BY for f in focus) or len(set(focus))!=len(focus):raise ValueError('搭档训练请选择0至2项')
    c=p['chemistry'];focus=[k for k in BY if k in focus]
    if focus==state(p)['focus']:return
    if c['changes'] and c['changes'][-1]['date']==day:c['changes'].pop()
    c['changes'].append(dict(date=day,focus=focus))

def week_weights(c,day):
    start=max(D(c['last_update']),D(day)-dt.timedelta(days=7));days=(D(day)-start).days
    skills=dict.fromkeys(ATTR,0.);dims=dict.fromkeys(KEYS,0.)
    focus=c['base_focus'];changes=iter(c['changes']);nxt=next(changes,None)
    for i in range(max(0,days)):
        date=str(start+dt.timedelta(days=i))
        while nxt and nxt['date']<=date:focus=nxt['focus'];nxt=next(changes,None)
        for k in ATTR:skills[k]+=(.75+.85*min(1,2*sum(k in BY[f]['keys'] for f in focus)/len(focus))) if focus else 1.
        for k in KEYS:dims[k]+=(.55+1.0*min(1,sum(k in BY[f]['dims'] for f in focus)/len(focus))) if focus else 1.
    return ({k:v/max(1,days) if days else 1. for k,v in skills.items()}, {k:v/max(1,days) if days else 1. for k,v in dims.items()},days)

def availability(s,p,day,days):
    if days<=0:return 0.
    blocked=0
    for i in range(days):
        d=str(D(day)-dt.timedelta(days=days-i))
        if any(str(j.get('player_id',j.get('id')))==str(p['id']) and j.get('start',j.get('date',d))<=d<j.get('until','') for j in s['v42'].get('injury_history',[])):blocked+=1
    return 1-blocked/days

def advance(s,p,day,weights):
    c=p['chemistry'];skills,dims,days=weights
    if days<=0:return
    start=c['last_update'];matches=sum(1 for m in s['matches'] if start<=m['date']<day and p['id'] in (m['a'],m['b']) and m.get('winner') in (m['a'],m['b']) and m.get('outcome','played') not in ('bye','walkover','void') and (m.get('log') or m.get('history')))
    # Pair training is reduced when either member is unavailable; competition practice is capped.
    available=availability(s,p,day,days)
    before=dict(c['values']);awareness=sum(q['attributes']['战术意识']+q['attributes']['判断与预判'] for q in p['md_development'])/4
    aptitude=clip(.8+(awareness-65)*.012,.65,1.25)
    for k in KEYS:
        v=before[k]; practice=(.014*PAIR_SHARE*available*dims[k]+.0025*min(matches,5))*aptitude*days/7
        # Diminishing return and a small maintenance loss; no automatic wins/CA bonus.
        c['values'][k]=round(clip(v+(100-v)*practice*growth_multiplier(v)-.018*(v/100)*(1-available)*days/7,0,100),4)
    c['history'].append(dict(date=day,values=dict(c['values']),matches=matches,availability=round(available,3),focus=list(next((r['focus'] for r in reversed(c['changes']) if r['date']<day),c['base_focus']))))
    c['history']=c['history'][-260:];c['last_update']=day
    for row in c['changes']:
        if row['date']<day:c['base_focus']=row['focus']
    c['changes']=[row for row in c['changes'] if row['date']>=day]
