"""Independent partner development; pair IDs and match inputs remain compatible."""
import copy, datetime as dt, random
from season import D, seed
from engine import clip
from attributes import ability, GROUPS
from legacy_rally import ATTR
from growth import growth_week as member_week, training_state, set_training
from md_pairs import make_members, member_names

import md_chemistry as chemistry
VERSION='MD-2.6'

def _birthday(day, age, reference):
    d,b=D(day),D(reference); y=d.year-age-int((b.month,b.day)>(d.month,d.day))
    try:return str(dt.date(y,b.month,b.day))
    except ValueError:return str(dt.date(y,2,28))

def ensure(s,p):
    chemistry.ensure(p,p.get('retired_date',s['date']))
    if 'md_development' in p:
        for m,q in zip(p['members'],p['md_development']):q['name']=m['name']
        return
    if len(p.get('members',[]))!=2:
        names=p['name'].split(' / ')
        if len(names)!=2:names=member_names(p['country'],p['id'])
        p['members']=make_members(names,(s['world_seed'],p['id']))
    day=p.get('retired_date',s['date']);g=p['development']; profiles=[]
    for i,m in enumerate(p['members']):
        r=random.Random(seed(s['world_seed'],'md25_member',p['id'],i)); a={}
        for k,base in p['attributes'].items():
            limit=min(base-35,99-base)
            a[k]=float(clip(m.get('attributes',{}).get(k,base+clip(m.get('delta',{}).get(k,0),-limit,limit)),35,99))
        ca=ability(a); dev=copy.deepcopy(g)
        # Preserve inherited headroom, then individualize growth pace/peak age.
        explicit=m.pop('initial_potential',None)
        cap=round(clip(explicit if explicit is not None else ca+max(0,g['potential_hidden']-p['ability']),ca,99),4)
        dev.update(potential_hidden=cap,growth_factor=clip(g['growth_factor']*r.uniform(.85,1.15),.6,1.75),decline_factor=clip(g['decline_factor']*r.uniform(.85,1.15),.5,1.6),peak_age=int(clip(g['peak_age']+r.choice([-1,0,1]),22,32)))
        dev['v53_potential']={'baseline':cap,'cumulative_gain':0.,'breakthrough_count':0,'last_breakthrough':None,'last_evaluation':None,'weeks_since_upgrade':0,'scout_pending':False}
        # For old saves member ages were opening ages; use the opening age offset.
        opening=m.get('age',g['age_anchor']); age=int(clip(p['age']+opening-g['age_anchor'],16,50))
        # Generate distinct fictional birthdays, while preserving each inferred current age.
        ref=m.get('career_birthdate') or f'2000-{r.randint(1,12):02d}-{r.randint(1,28):02d}'
        birth=_birthday(day,age,ref);dev['age_anchor']=age
        center=round(cap); prof=dict(id=p['id'],growth_seed_id=f"{p['id']}:{i}",name=m['name'],attributes=a,ability=ca,age=age,career_birthdate=birth,development=dev,potential_estimate=[max(35,center-3),min(99,center+3)],debut_date=p.get('debut_date',day),debut_CA=ca,development_start=day,peak_CA=ca)
        profiles.append(prof)
    p['md_development']=profiles
    publish(p,day,aggregate=False)
    p['age']=round(sum(m['age'] for m in p['members'])/2)
    p['potential_estimate']=[round(sum(q['potential_estimate'][i] for q in profiles)/2) for i in (0,1)]

def publish(p,day,aggregate=True):
    from lifecycle import age_at
    profiles=p['md_development'];members=p['members']
    for m,q in zip(members,profiles):
        q['age']=age_at(q,day);q['peak_CA']=max(q['peak_CA'],q['ability']);m.update(age=q['age'],career_birthdate=q['career_birthdate'],ability=q['ability'],potential_estimate=list(q['potential_estimate']),attributes=dict(q['attributes']))
    if not aggregate:return
    before=p['attributes']; p['attributes']={k:round(sum(q['attributes'][k] for q in profiles)/2,4) for k in ATTR};p['ability']=ability(p['attributes'])
    for m,q in zip(members,profiles):m['delta']={k:round(q['attributes'][k]-p['attributes'][k],4) for k in ATTR}
    p['development']['last_update']=profiles[0]['development']['last_update'];p['development']['potential_hidden']=round(sum(q['development']['potential_hidden'] for q in profiles)/2,4)
    p['potential_estimate']=[round(sum(q['potential_estimate'][i] for q in profiles)/2) for i in (0,1)]
    p['age']=round(sum(q['age'] for q in profiles)/2)

def initialize(s):
    for p in s['players']+s.get('retired_players',[]):ensure(s,p)
    s['club']['target_roster']=1
    s.setdefault('growth_history_md25',[]);s['rules']['training']='60% personal / 40% partnership weekly development';s['rules']['potential']='independent bounded potential; shared pair performance evidence';s['rules']['career_mode']='individual retirement; player chooses successor at season boundary';s['rules']['finance']='inactive legacy accounting';s['md_development_version']=VERSION
    from lifecycle import ensure_individuals
    ensure_individuals(s)

def daily_ages(s,p):
    from lifecycle import age_at
    ensure(s,p)
    inj=s['v42']['injuries'].get(str(p['id']),{})
    for i,(m,q) in enumerate(zip(p['members'],p['md_development'])):
        m['age']=q['age']=age_at(q,s['date'])
        active=inj.get('until','')>s['date']
        m['injury_status']='伤病' if active and inj.get('member')==i else '组合伤病（未定位）' if active and inj.get('member') is None else '健康'
        m['injury_until']=inj.get('until') if active and inj.get('member')==i else None
    p['age']=round(sum(m['age'] for m in p['members'])/2)

def growth_week(s,day):
    initialize(s); before={p['id']:(p['attributes'].copy(),p['ability'],list(p['potential_estimate'])) for p in s['players']}
    # The old weekly curve remains, evaluated individually with independent seeded phases.
    weights={p['id']:chemistry.week_weights(p['chemistry'],day) for p in s['players']}
    shadows=[q for p in s['players'] for q in p['md_development']]
    for p in s['players']:
        skills,_,days=weights[p['id']];share=chemistry.availability(s,p,day,days)*days/7
        for q in p['md_development']:q['_pair_training_weights']={k:1+(v-1)*share for k,v in skills.items()}
    view=dict(s,players=shadows,growth_history_v53=[],potential_history_v53=[])
    try:rows=member_week(view,day)
    finally:
        for q in shadows:q.pop('_pair_training_weights',None)
    by={}
    for row in rows:
        pid=row['player_id'];by.setdefault(pid,[]).append(row)
    s.setdefault('growth_history_md25',[]).extend(rows)
    for p in s['players']:
        old,a,pa=before[p['id']];publish(p,day)
        chemistry.advance(s,p,day,weights[p['id']])
        pair_rows=by.get(p['id'],[])
        if not pair_rows:continue
        d={k:round(p['attributes'][k]-old[k],4) for k in ATTR}
        s['growth_history_v53'].append(dict(player_id=p['id'],date=day,ability_before=a,ability_after=p['ability'],group_delta=[round(sum(d[k] for k in keys)/len(keys),6) for keys in GROUPS],attribute_delta=d,pa_before=pa,pa_after=list(p['potential_estimate']),phase=pair_rows[0]['phase'] if len({r['phase'] for r in pair_rows})==1 else 'mixed',matches_84d=pair_rows[0]['matches_84d'],load_factor=pair_rows[0]['load_factor'],injury_factor=pair_rows[0]['injury_factor'],version=VERSION))
    s['potential_history_v53'].extend(view['potential_history_v53'])
    return rows

def plans(p):
    q=p['md_development'];out=training_state(q[0]);out['members']=[training_state(x) for x in q];out['pair']=chemistry.state(p);return out

def plan(p,day,index,focus):
    if type(index) is not int or index not in (0,1):raise ValueError('请选择一位搭档')
    set_training(p['md_development'][index],day,focus)

def retirement(s,p):
    from lifecycle import retirement as old
    ensure(s,p);results=[]
    for i,q in enumerate(p['md_development']):
        # Pair ranking/injury information is shared; age, CA and peak are individual.
        pseudo=dict(p,age=q['age'],ability=q['ability'],development=q['development'],career_stats=dict(p['career_stats'],peak_CA=q['peak_CA']))
        prob,reason=old(pseudo,s)
        if p['id']==s.get('career_player_id') and q['age']<42:
            # Give each controlled partnership a first-season runway, then reduce annual hazard.
            if p['career_stats'].get('seasons',0)<=1:prob=0.;reason='玩家首季保护（42岁上限除外）'
            else:prob=round(prob*.35,6);reason='玩家退役风险保护（正常风险的35%）'
        u=random.Random(seed(s['world_seed'],'md25_retire',s['season_year'],p['id'],i)).random()
        results.append(dict(member=i,name=q['name'],age=q['age'],probability=prob,draw=u,retiring=u<prob,reason=reason))
    p['member_retirement_review']=results
    return 1-(1-results[0]['probability'])*(1-results[1]['probability']),any(x['retiring'] for x in results)
