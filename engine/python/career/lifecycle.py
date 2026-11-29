"""Fictional youth cohorts and season-boundary retirement. No match probability modifiers."""
import copy, datetime as dt, random
from collections import Counter
from season import D,seed
from engine import clip
from career_setup import create as base_create
from attributes import ability,synthetic_profile
from fitness import initialize as fitness_init


def age_at(p,day):
    d,b=D(day),D(p['career_birthdate']);return d.year-b.year-((d.month,d.day)<(b.month,b.day))

def decimal_age(p,day):
    d,b=D(day),D(p['career_birthdate']);a=age_at(p,day)
    def birthday(y):return dt.date(y,b.month,min(b.day,28) if b.month==2 and b.day==29 and not __import__('calendar').isleap(y) else b.day)
    # use same Feb29 convention as age_at for non-leap years: March 1
    if b.month==2 and b.day==29:
        def birthday(y):return dt.date(y,2,29) if __import__('calendar').isleap(y) else dt.date(y,3,1)
    prev,nxt=birthday(b.year+a),birthday(b.year+a+1)
    return a+(d-prev).days/(nxt-prev).days

def init(s):
    s.update(retired_players=[],career_history=[],lifecycle_history=[],next_player_id=max(p['id'] for p in s['players'])+1)
    for p in s['players']:
        r=random.Random(seed(s['world_seed'],'birth75',p['id']));day=D(s['date'])
        if p.get('dob') and p.get('age_verified'):
            p['career_birthdate']=p['dob'];p['birthdate_source']='verified opening DOB';p['dob_source']=p.get('dob_source','opening roster')
        elif p.get('dob') and p.get('age_basis'):
            p['career_birthdate']=p['dob'];p['birthdate_source']='fictional opening DOB'
        else:
            # Choose a birthday consistent with the supplied opening age, not a claimed real DOB.
            month=r.randint(1,12);date=r.randint(1,28);year=day.year-p['age']-int((month,date)>(day.month,day.day))
            p['career_birthdate']=str(dt.date(year,month,date));p['birthdate_source']='simulated from opening age (unverified)'
        p['age']=age_at(p,s['date']);p['debut_date']=s['date'];p['debut_CA']=p['ability'];p['career_stats']={'wins':0,'losses':0,'titles':0,'seasons':0,'best_rank':p['rank'],'peak_CA':p['ability']};p['origin']='opening_roster';p['retirement_review']=None
    s['rules']['lifecycle']='annual fictional youth intake; seasonal retirement; permanent IDs; calendar-year statistics; exact birthday';return s

def retirement(p,s):
    """Annual retirement hazard, not a forecast for real athletes."""
    age=p['age'];a=p['ability'];g=p['development'];peak=p['career_stats']['peak_CA'];rank=p['rank'];f=p['fitness']
    if age>=42:return 1.,'age ceiling (simulation)'
    if age<29:return 0.,'young'
    base={29:.005,30:.01,31:.02,32:.035,33:.06,34:.10,35:.17,36:.26,37:.38,38:.52,39:.67,40:.80,41:.90}[age]
    recent=[x for x in s['v42']['injury_history'] if x['player_id']==p['id'] and x['date'][:4]==str(s['season_year']) and x['penalty']>=5]
    hazard=clip(base*(1+.035*max(0,peak-a))*(1+.025*max(0,75-a))*(1+.20*len(recent))*(.65 if rank<=20 else 1),0,.98)
    return hazard,'age / decline / injury risk'

def retire(s,p,day,prob,reason):
    pid=p['id'];c=s['club'];o=p.get('contract');p['age']=round(sum(age_at(q,day) for q in p['md_development'])/2) if p.get('md_development') else age_at(p,day)
    if p.get('md_development'):
        for i,(m,q) in enumerate(zip(p['members'],p['md_development'])):
            m['age']=q['age']=age_at(q,day);m['career_status']='退役' if p.get('member_retirement_review',[{},{}])[i].get('retiring') else '组合结束'
    if pid in c['roster']:c['roster'].remove(pid)
    if o:
        s['contract_archive'].append({'player_id':pid,**copy.deepcopy(o),'end':min(day,o['end'])})
        c['annual_salary_commitment']-=o['salary'];c['annual_bonus_cap']-=o['bonus'];c['operating_budget']['annual_salary']-=o['salary'];c['operating_budget']['annual_bonus_max']-=o['bonus']
    p['contract']=None;p['employer']=None;p['npc_contract']=None;s['contract_offers'].pop(str(pid),None);s['v42']['injuries'].pop(str(pid),None)
    p.update(retired_date=day,retired_age=p['age'],retired_rank=p['rank'],retired_points=p['points'],retirement_probability=prob,retirement_reason=reason)
    s['retired_players'].append(p);s['players'].remove(p);s['lifecycle_history'].append({'type':'retirement','date':day,'id':pid,'name':p['name'],'age':p['age'],'CA':p['ability'],'rank':p['rank'],'probability':prob,'reason':reason})

COUNTRIES=('CHN','INA','JPN','DEN','MAS','IND','THA','TPE','KOR','FRA','HKG','SGP','CAN','ENG','ESP','VIE','GER','USA','NED','FIN')
WEIGHTS=(16,14,12,7,8,8,7,7,5,4,3,3,2,2,1,1,1,1,1,1)

from md_pairs import member_names, make_members

def intake(s,day,n):
    """Seeded independently per cohort/player. Newcomers have no fabricated points/results."""
    r=random.Random(seed(s['world_seed'],'youth75',day));entries=[];meta=[];used={m['name'] for p in s['players']+s['retired_players'] for m in p.get('members',[])}
    for j in range(n):
        pid=s['next_player_id']+j;country=r.choices(COUNTRIES,WEIGHTS)[0];age=r.choices([17,18,19,20,21],[8,29,35,23,5])[0]
        tier=r.choices(['regular','prospect','elite','exceptional'],[48,36,14,2])[0]
        ca_range,pa_range={'regular':((64,73),(77,85)),'prospect':((71,79),(85,92)),'elite':((77,85),(92,96)),'exceptional':((83,89),(96,99))}[tier]
        ca=round(r.uniform(*ca_range),4);pa=round(max(ca,r.uniform(*pa_range)),4)
        # IDs are world-unique; names intentionally visibly fictional, not real players.
        names=member_names(country,(s['world_seed'],pid),used);used.update(names)
        name=' / '.join(names);members=make_members(names,(s['world_seed'],pid));members[0]['age']=max(17,age+r.choice([-1,0,1]));members[1]['age']=max(17,age+r.choice([-1,0,1]))
        attrs,style=synthetic_profile((s['world_seed'],'youth75',pid),ca)
        entries.append({'name':name,'members':members,'discipline':'MD','gender':'male','country':country,'age':age,'ability':ability(attrs),'attributes':attrs,'potential_hidden':pa,'growth_factor':r.uniform(1.15,1.65),'decline_factor':r.uniform(.75,1.35),'peak_age':r.randint(24,29),'real':False})
        month,date=r.randint(1,12),r.randint(1,28);birth=str(dt.date(int(day[:4])-age-int((month,date)>(1,1)),month,date));meta.append((pid,birth,tier,style))
    if not entries:return []
    # Reuse the standard player initializer, then give permanent IDs and independent fitness streams.
    batch=base_create(seed(s['world_seed'],'youth_batch75',day),int(day[:4]),count=n,roster_input=entries)['players']
    for p,(pid,birth,tier,style),entry in zip(batch,meta,entries):
        p.update(members=entry['members'],zh=entry['name'],discipline='MD',gender='male')
        p.update(id=pid,career_birthdate=birth,birthdate_source='fictional generated DOB',dob=birth,age_verified=False,origin='fictional_youth',debut_date=day,debut_CA=p['ability'],synthetic_archetype=style,attributes_status='fictional youth profile',employer=None,npc_contract=None,opening_rank_credits=[],career_stats={'wins':0,'losses':0,'titles':0,'seasons':0,'best_rank':None,'peak_CA':p['ability']},retirement_review=None)
        p['rank']=len(s['players'])+1;p['age']=age_at(p,day);fitness_init(p,s['world_seed']);s['players'].append(p)
        s['lifecycle_history'].append({'type':'debut','date':day,'id':pid,'name':p['name'],'country':p['country'],'age':p['age'],'CA':p['ability'],'potential_tier':tier})
    s['next_player_id']+=n;return batch

# v3.6: personal retirement, immutable pair archives and season-boundary succession.
def ensure_individuals(s):
    s.setdefault('retired_athletes',[]);s.setdefault('career_pair_ids',[s['career_player_id']] if s.get('career_player_id') is not None else [])
    for p in s['players']+s.get('retired_players',[]):
        for i,(m,q) in enumerate(zip(p.get('members',[]),p.get('md_development',[]))):
            aid=m.get('athlete_id') or q.get('athlete_id') or f'legacy-{p["id"]}-{i+1}'
            m['athlete_id']=q['athlete_id']=aid
            m.setdefault('country',p['country'].split('/')[0]);q.setdefault('athlete_seed_id',aid);q.setdefault('athlete_random_seed',q.get('growth_seed_id',aid))
    s['next_player_id']=max(s.get('next_player_id',1),1+max((p['id'] for p in s['players']+s.get('retired_players',[])),default=0))


def athlete_snapshot(p,i):
    m=copy.deepcopy(p['members'][i]);q=copy.deepcopy(p['md_development'][i]);m.update(age=q['age'],attributes=copy.deepcopy(q['attributes']),ability=q['ability'],potential_hidden=q['development']['potential_hidden'],career_status='现役')
    return m,q


def season_transition(s,day):
    """Only called after all events are settled. Survivors keep their personal profiles."""
    from md_development import retirement as review, ensure, publish
    ensure_individuals(s)
    ended=[];free=[];retired=[]
    old_own=s.get('career_player_id');follow=[];survivor_injuries={}
    for p in list(s['players']):
        prob,end=review(s,p);p['retirement_review']={'year':s['season_year'],'members':p['member_retirement_review']}
        if not end:continue
        for i,row in enumerate(p['member_retirement_review']):
            m,q=athlete_snapshot(p,i)
            if row['retiring']:
                m['career_status']='退役';q['age']=age_at(q,day);m['age']=q['age'];entry=dict(athlete_id=m['athlete_id'],name=m['name'],country=m['country'],age=q['age'],CA=q['ability'],retired_date=day,pair_id=p['id'],probability=row['probability'],reason=row['reason'],member=m,profile=q)
                s['retired_athletes'].append(entry);retired.append(entry);s['lifecycle_history'].append(dict(type='athlete_retirement',date=day,id=p['id'],name=m['name'],athlete_id=m['athlete_id'],age=q['age'],CA=q['ability']))
            else:
                m['age']=q['age']=age_at(q,day);free.append((m,q,p['id']))
                inj=s['v42']['injuries'].get(str(p['id']),{})
                if inj.get('until','')>day and inj.get('member') in (i,None):survivor_injuries[m['athlete_id']]=copy.deepcopy(inj)
                if p['id']==old_own:follow.append(m['athlete_id'])
        retire(s,p,day,prob,'个人退役导致原组合解散');p['dissolved_date']=day;p['archive_status']='dissolved';s['lifecycle_history'].pop() # replace pair-retirement event with personal events above
        for i,m in enumerate(p['members']):m['career_status']='退役' if p['member_retirement_review'][i]['retiring'] else '继续参赛'
        ended.append(p['id'])
    if old_own in ended:
        # Reserve all available survivors until the user's choice, including both-retired succession.
        candidate_gen=youth_generator(s,day,'draft')
        own=next((x for x in free if x[0]['athlete_id'] in follow),None)
        candidates=[candidate_gen(own[0]['country'],own[0]) if own else candidate_gen() for _ in range(6)]
        s['pending_partnership']=dict(day=day,free=free,follow=follow,candidates=candidates,injuries=survivor_injuries,ended=ended,retired=retired)
        return ended,[],retired,[]
    new,changes=complete_groups(s,day,free,survivor_injuries,[],[])
    return ended,new,retired,changes


def youth_generator(s,day,namespace,extra_names=()):
    from pair_database import add_youth
    r=random.Random(seed(s['world_seed'],'individual-intake37',day,namespace))
    used_names={m['name'] for p in s['players']+s['retired_players'] for m in p['members']}|set(extra_names);serial=0
    def youth(country=None,partner=None):
        nonlocal serial
        serial+=1;aid=f'career-y{day[:4]}-{namespace}-{serial}';country=country or r.choices(COUNTRIES,WEIGHTS)[0]
        if partner:
            pool={str(i):{'name':n} for i,n in enumerate(sorted(used_names))};k=add_youth({'new_athletes':[]},pool,partner,r);a=pool[k];a['athlete_id']=aid
        else:
            tier=r.choices(['regular','prospect','elite','exceptional'],[48,36,14,2])[0];cr,pr={'regular':((64,73),(77,85)),'prospect':((71,79),(85,92)),'elite':((77,85),(92,96)),'exceptional':((83,89),(96,99))}[tier];ca=r.uniform(*cr);attrs,_=synthetic_profile((s['world_seed'],aid),ca);name=member_names(country,aid,used_names)[0]
            a=dict(athlete_id=aid,name=name,country=country,age=r.randint(17,21),height_cm=r.randint(169,189),handedness=r.choice(['left','right','right','right']),attributes=attrs,ability=ability(attrs),potential_hidden=max(ability(attrs),r.uniform(*pr)),origin='youth',potential_tier=tier)
        if a['name'] in used_names:a['name']+=f'·{day[:4]}-{serial}'
        used_names.add(a['name']);return a,None,None
    return youth


def pending_view(s):
    from pair_database import individual_style
    d=s.get('pending_partnership')
    if not d:return None
    def public(x):
        m=x[0];return dict(athlete_id=m['athlete_id'],name=m['name'],country=m['country'],age=m['age'],ability=m['ability'],potential_estimate=x[1]['potential_estimate'] if x[1] else [max(35,round(m['potential_hidden'])-3),min(99,round(m['potential_hidden'])+3)],style=individual_style(m),origin='survivor' if x[1] else 'youth',attributes=m['attributes'])
    return dict(day=d['day'],fixed=d['follow'],candidates=[public(x) for x in d['free']+d['candidates']],retired=[x['name'] for x in d['retired'] if x['pair_id']==s.get('career_player_id')])


def choice_group(s,ids):
    d=s.get('pending_partnership')
    if not d or s['date']!=d['day'] or s['registrations']:raise ValueError('当前不在新赛季选人阶段')
    pool={x[0]['athlete_id']:x for x in d['free']+d['candidates']}
    if not isinstance(ids,list) or len(ids)!=2 or any(not isinstance(i,str) or i not in pool for i in ids) or ids[0]==ids[1] or not set(d['follow'])<=set(ids):raise ValueError('请选择两名不同的候选球员，并保留未退役的生涯球员')
    return [pool[i] for i in ids]


def choice_projection(s,ids):
    from pair_database import projection
    a,b=choice_group(s,ids);return projection(a[0],b[0])


def confirm_partnership(s,ids):
    group=choice_group(s,ids);d=s['pending_partnership'];remaining=[x for x in d['free'] if x[0]['athlete_id'] not in ids]
    new,changes=complete_groups(s,d['day'],remaining,d['injuries'],[group],ids)
    del s['pending_partnership']
    return d['ended'],new,d['retired'],changes


def complete_groups(s,day,free,survivor_injuries,groups,follow):
    from pair_database import fit, projection, scores
    from md_development import ensure, publish
    from md_chemistry import KEYS
    from ranking import restore_pair_credits
    youth=youth_generator(s,day,'auto',extra_names={x[0]['name'] for g in groups for x in g})
    # Existing survivors get first priority, after player choice.
    edges=[]
    for i,a in enumerate(free):
        for j in range(i+1,len(free)):
            f=fit(a[0],free[j][0])
            if f['eligible']:edges.append((f['score'],i,j))
    used=set()
    for _,i,j in sorted(edges,reverse=True):
        if i not in used and j not in used:groups.append([free[i],free[j]]);used.update((i,j))
    for i,a in enumerate(free):
        if i not in used:groups.append([a,youth(a[0]['country'],a[0])])
    new=[];changes=[]
    # Independent annual youth intake, with a soft population target and modest floor.
    n=max(2,min(12,105-len(s['players'])-len(groups)))
    for _ in range(n):
        a=youth();b=youth(a[0]['country']);groups.append([a,b])
    entries=[]
    for group in groups:
        group.sort(key=lambda x:scores(x[0])['网前组织']-scores(x[0])['后场进攻'],reverse=True)
        a,b=[x[0] for x in group];pr=projection(a,b);members=[]
        for i,m in enumerate((a,b)):
            m=copy.deepcopy(m);m.update(role=('前场组织','后场突击')[i],initial_potential=m['potential_hidden'],delta={k:round(m['attributes'][k]-pr['attributes'][k],4) for k in pr['attributes']});members.append(m)
        name=' / '.join(m['name'] for m in members);country='/'.join(sorted({a['country'],b['country']}));age=round((a['age']+b['age'])/2)
        entries.append(dict(name=name,zh=name,country=country,age=age,members=members,attributes=pr['attributes'],ability=pr['ability'],potential_hidden=pr['potential_hidden'],profile_style=pr['style'],gender='male',discipline='MD',real=False,bwf_points=0))
    batch=base_create(seed(s['world_seed'],'individual-batch36',day),int(day[:4]),count=len(entries),roster_input=entries)['players'] if entries else []
    for p,group,e in zip(batch,groups,entries):
        pid=s['next_player_id'];s['next_player_id']+=1;age=e['age'];birth=f'{int(day[:4])-age}-01-01';p.update(id=pid,career_birthdate=birth,birthdate_source='游戏球员资料',debut_date=day,debut_CA=p['ability'],origin='recombined' if any(x[1] for x in group) else 'fictional_youth',employer=None,npc_contract=None,contract=None,opening_rank_credits=[],career_stats={'wins':0,'losses':0,'titles':0,'seasons':0,'best_rank':None,'peak_CA':p['ability']},retirement_review=None,rank=len(s['players'])+1,points=0)
        fitness_init(p,s['world_seed']);ensure(dict(s,date=day),p)
        for i,(m,q,prior) in enumerate(group):
            if q is not None:p['md_development'][i]=q
            q=p['md_development'][i];aid=m['athlete_id'];q.update(id=pid,athlete_id=aid,athlete_seed_id=aid,growth_seed_id=f'{aid}:{i}');p['members'][i]['athlete_id']=aid
            if prior is None:s['lifecycle_history'].append(dict(type='athlete_debut',date=day,id=pid,name=m['name'],athlete_id=aid,age=q['age'],CA=q['ability']))
            else:changes.append(dict(athlete_id=aid,name=m['name'],old_pair_id=prior,new_pair_id=pid,partner=group[1-i][0]['name']))
        injuries=[(i,survivor_injuries[m['athlete_id']]) for i,(m,_,_) in enumerate(group) if m['athlete_id'] in survivor_injuries]
        if injuries:
            i,inj=max(injuries,key=lambda x:x[1]['until']);inj['member']=i if len(injuries)==1 else None;s['v42']['injuries'][str(pid)]=inj;p['fitness'].update(injury_penalty=inj.get('penalty',0),status='injured')
        p['chemistry']['values']=dict.fromkeys(KEYS,float(50 if group[0][0]['country']==group[1][0]['country'] else 45));publish(p,day)
        restore_pair_credits(s,p,day);s['players'].append(p);new.append(pid)
        if follow and set(follow)=={m['athlete_id'] for m in p['members']}:s['career_player_id']=pid;s['career_pair_ids'].append(pid)
    s.setdefault('partnership_history',[]).extend(dict(date=day,**c) for c in changes)
    return new,changes
