import json, sys, secrets, copy, math, re
from pathlib import Path
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'engine'))
import career as m, career_events as old, registration as reg
from match_engine import match_statistics, restore_match
from analytics import player_report
from md_pairs import make_members
import qualification as qual
import pair_database as pd
import md_development as mddev
import md_chemistry as chemistry
import career_news as news
from career_setup import complete_body
from career_helpers import dateadd
from attributes import ability
from legacy_rally import ATTR
from md_development import initialize as md_init, plans as training_state, plan as set_training, daily_ages
S=None
ROSTER=json.loads((ROOT/'players.json').read_text())
BASE=json.loads((ROOT/'players.json').read_text())

# Each saved career belongs to a specific discipline and roster.
ROSTER_ID='md-2.3-ranked-20261124'  # Stable IDs, compatible v2.3 careers
def roster_preview():
    s=m.create(42,roster_input=ROSTER)
    return [person(p) for p in s['players']]
def person(p):
    keys='id name zh country members discipline rank points race_points ability age age_verified age_basis height_cm handedness external_rating profile_confidence profile_sources profile_version style_evidence bwf_rank bwf_points history_sample_count profile_basis dob_source birthdate_source career_birthdate origin profile_style synthetic_archetype attributes_status attributes potential_estimate fitness season_stats career_stats retired_date dissolved_date archive_status retired_rank debut_date debut_CA member_retirement_review'.split()
    out={k:p[k] for k in keys if k in p}
    if p.get("chemistry"):out["chemistry"]=chemistry.state(p)
    return out

def public_match(item,active=None,record=None):
    x=record or active or {}; snap=record.get('final_snapshot',{}) if record else x
    log=x.get('log',[]); a,b=item['a'],item['b']
    return dict(**{k:item.get(k) for k in ('event_id','a','b','serial','date','stage')},simulation_mode=x.get('simulation_mode','abstract' if snap.get('spatial') is False else 'spatial'),spatial=snap.get('spatial',active is None and record is None),body_profiles=snap.get('body_profiles',[]),service_right=snap.get('service_right',[0,0]),finished=record is not None,winner=record.get('winner') if record else None,outcome=record.get('outcome') if record else None,score=snap.get('score',[0,0]),games=snap.get('games',[0,0]),history=snap.get('history',record.get('history',[]) if record else []),server=snap.get('server',None),ends=snap.get('ends',None),fatigue=snap.get('fatigue',[None,None]),form=snap.get('form',[None,None]),day_form=snap.get('day_form',[None,None]),log=[{k:l[k] for k in ('game','score','winner','event','shots','terminal','server','duration','server_player','receiver_player','hitters','formations','member_distance','member_fatigue','coordination','md_heat','service_court','next_server','service_over','changed_ends','fatigue','stroke_trace','spatial','shot_types','distance','coach_plans','tactical_state') if k in l} for l in log],statistics=record.get('statistics') if record else match_statistics(log))

def group_info(v,item):
    if not str(item.get('stage','')).startswith('G'):return {}
    for j,g in enumerate(v.get('groups',[])):
        if item.get('a') in g and item.get('b') in g:
            return {'group':chr(65+j),'group_round':int(item['stage'][1:]) if item['stage'][1:].isdigit() else None}
    return {}

def sporting_status(v):
    statuses={}
    for m in v.get('results',[]):
        st=m['stage'];w=m.get('winner')
        if st in ('Q1','Q2','Q3') or st.startswith('G'):continue
        for i in (m['a'],m['b']):
            if i is not None and i!=w:statuses[str(i)]={'stage':st,'state':'eliminated'}
        if w is not None:statuses[str(w)]={'stage':st,'state':'champion' if st=='F' else 'advanced'}
    for i,z in v.get('placements',{}).items():
        statuses[i]={'state':'placement','placement':z}
    for m in v.get('queue',[])[v.get('cursor',0):]:
        if m['stage'] in ('Q1','Q2','Q3'):continue
        for i in (m['a'],m['b']):
            if i is not None and str(i) not in v.get('placements',{}) and statuses.get(str(i),{}).get('state')!='eliminated':statuses[str(i)]={'stage':m['stage'],'state':'pending'}
    # Group stage results are not knockout eliminations. A three-player group
    # contains three scheduled rounds but each player plays only two matches.
    for j,g in enumerate(v.get('groups',[])):
        label=chr(65+j);final=v.get('group_order')
        for i in g:
            k=str(i);done=sum(1 for m in v.get('results',[]) if m['stage'].startswith('G') and i in (m['a'],m['b']))
            if final is not None:
                if i not in final[j][:v.get('advance_per_group',1)]:
                    statuses[k]={'state':'group_eliminated','group':label,'played':done,'required':len(g)-1}
                elif k not in statuses:
                    statuses[k]={'state':'group_qualified','group':label,'played':done,'required':len(g)-1}
            else:
                statuses[k]={'state':'group_wait' if done>=len(g)-1 else 'group_pending','group':label,'played':done,'required':len(g)-1}
    return statuses

def events_view(s):
    rows=[];ready=reg.ready(s)
    for e in sorted(s['calendar'],key=lambda e:e['start']):
        eid=e['id'];r=s['registrations'].get(eid,{});v=s['v42']['events'].get(eid,{})
        phase=r.get('phase','not_open');d=reg.dates(s,e)
        if phase=='open' and s['date']<d['open']:phase='not_open'
        if phase=='not_open' and d['open']<=s['date']<=d['close']:phase='open'
        blocked=reg.team_conflicts(s,e)
        if phase=='open' and eid!=ready:phase='not_open'
        controlled=[i for i in s['club']['roster'] if reg.controlled(s,e,i)]
        direct,qualifiers=qual.split(e,r.get('entries',[])) if not v else (v.get('qualification',{}).get('direct',v.get('entries',[])),v.get('qualification',{}).get('entrants',[]))
        q=v.get('qualification',{})
        rows.append(dict(**e,team_conflicts=blocked,conflicts={str(i):[o['name'] for o in s['calendar'] if o['id']!=eid and o['status']!='cancelled' and e['start']<=o['end'] and o['start']<=e['end'] and i in s['registrations'].get(o['id'],{}).get('entries',[]) and str(i) not in s['registrations'].get(o['id'],{}).get('withdrawn',{})] for i in s['club']['roster']},overlaps=[o['name'] for o in s['calendar'] if o['id']!=eid and e['start']<=o['end'] and o['start']<=e['end']],qualification=dict(direct=direct,entrants=qualifiers,merit=r.get('merit_qualifiers',[]),rounds=q.get('rounds',2),winners=q.get('winners',[]),eliminated=q.get('eliminated',{}),finished=q.get('finished',False),main_entries=q.get('main_entries',[])),sporting_status=sporting_status(v),deadlines=d,phase=phase,intents=r.get('intents',{}),accepted=r.get('entries',[]),reserves=r.get('reserves',[]),withdrawn=r.get('withdrawn',{}),controlled=controlled,decisions=r.get('decisions',{}),played=v.get('cursor',0),total=len(v.get('queue',[])),champion=next((int(i) for i,z in v.get('placements',{}).items() if z==0),None)))
    return rows

def prematch_history(s, a, b):
    """Only recorded, completed simulated matches; exclude walkovers and byes."""
    ids=(a,b); recent=[[],[]]; meetings=[]; wins=[0,0]
    for r in reversed(s['matches']):
        if r.get('outcome')!='played' or r.get('winner') is None:continue
        pair=(r.get('a'),r.get('b'))
        for i,pid in enumerate(ids):
            if pid in pair and len(recent[i])<10:recent[i].append(int(r['winner']==pid))
        if set(pair)==set(ids):
            wins[ids.index(r['winner'])]+=1
            if len(meetings)<5:
                games=r.get('history',[])
                meetings.append(dict(date=r['date'],event_id=r['event_id'],winner=ids.index(r['winner']),history=games if pair==ids else [g[::-1] for g in games]))
    return dict(wins=wins,recent=recent,meetings=meetings,analytics=[player_report(s,i,10) for i in ids])

from md_tactics import COACH_OPTIONS, COACH_DEFAULT, clean_plan

def previous_coach(s,pid):
    for r in reversed(s['matches']):
        if pid not in (r['a'],r['b']) or r.get('outcome')!='played':continue
        key=str(pid)
        if key in r.get('final_coach_by_player',{}):return clean_plan(r['final_coach_by_player'][key])
        # Old saves: only reconstruct from an actual spatial final rally.
        if r.get('simulation_mode')=='spatial' and r.get('log'):
            return clean_plan(r['log'][-1].get('coach_plans',{}).get(str([r['a'],r['b']].index(pid)),COACH_DEFAULT))
        return None
    return None

def match_pending(s):
    for eid,v in sorted(s['v42']['events'].items()):
        if not v['settled'] and v['cursor']<len(v['queue']):
            it=v['queue'][v['cursor']]
            if it['date']==s['date'] and (set((it['a'],it['b']))&set(s['club']['roster']) or v['active']) and (v['active'] or qual.playable(s,eid,it)):
                out={**public_match({**it,'event_id':eid},v['active']),**group_info(v,it)}
                if not out['log']:
                    out['prematch']=prematch_history(s,it['a'],it['b'])
                    out['previous_coach_plans']={str(i):plan for i,pid in enumerate((it['a'],it['b'])) if pid in s['club']['roster'] and (plan:=previous_coach(s,pid)) is not None}
                if not v['active']:
                    players={p['id']:p for p in s['players']}
                    match=old.start_match_v71(s,eid,it['a'],it['b'],it['stage'],it['serial'])
                    out['server'],out['ends']=match.server,match.ends
                    out['body_profiles']=match.body_profiles
                coach=s.get('coach_current',{})
                out['coach_plans']={k:clean_plan(v) for k,v in coach.get('plans',{}).items()} if coach.get('key')==[eid,it['serial'],it['a'],it['b']] else {}
                return out
    return None

def result_summary(r):
    return {k:r.get(k) for k in ('event_id','date','stage','a','b','winner','history','outcome','serial')}

def athlete_identity(s):
    return s.get('career_player_id')

def migrate_athlete(s):
    # Existing world/results remain intact. Prefer the active match participant,
    # otherwise the first previously controlled player. Never switch a fixed identity.
    if 'career_player_id' not in s:
        roster=list(s['club']['roster'])
        pending=match_pending(s)
        active_own=[i for i in roster if pending and pending['log'] and i in (pending['a'],pending['b'])]
        historical=[i for y in reversed(s['career_history']) for i in y.get('roster',[])]
        s['career_player_id']=(active_own or roster or historical or [None])[0]
        s['career_migration']={'previous_roster':roster,'player_id':s['career_player_id']}
    pid=athlete_identity(s)
    active_ids={p['id'] for p in s['players']}
    keep=[pid] if pid in active_ids else []
    s['club']['roster']=keep
    for p in s['players']:
        if p['id']!=pid and p.get('employer')=='USER':
            p['employer']=None;p['contract']=None
    s['rules']['career_mode']='individual retirement; user chooses successor at season boundary'
    s['rules']['registration']='3.7 rank-based AI entry; fatigue/injury adjustments; frozen rank admission'
    s['ui_revision']='MD-3.7'
    if pid is not None and pid not in s.setdefault('career_pair_ids',[]):s['career_pair_ids'].append(pid)

MD_NAME_TRANSLATIONS={'Pradana': '普拉达纳', 'Saputra': '萨普特拉', 'Wibowo': '维博沃', 'Putra': '普特拉', 'Kusuma': '库苏马', 'Haryanto': '哈里扬托', 'Santosa': '桑托萨', 'Dimas': '迪马斯', 'Raka': '拉卡', 'Aditya': '阿迪蒂亚', 'Bayu': '巴尤', 'Arif': '阿里夫', 'Nanda': '南达', 'Fikri': '菲克里', 'Bima': '比马', 'Lund': '伦德', 'Holst': '霍尔斯特', 'Nissen': '尼森', 'Madsen': '马德森', 'Dahl': '达尔', 'Berg': '贝格', 'Falk': '法尔克', 'Emil': '埃米尔', 'Jonas': '约纳斯', 'Anders': '安德斯', 'Mikkel': '米克尔', 'Rasmus': '拉斯穆斯', 'Tobias': '托比亚斯', 'Simon': '西蒙', 'Oscar': '奥斯卡', 'Rana': '拉纳', 'Nair': '奈尔', 'Anand': '阿南德', 'Mehra': '梅赫拉', 'Sethi': '塞蒂', 'Desai': '德赛', 'Shah': '沙阿', 'Arjun': '阿琼', 'Rohan': '罗汉', 'Dev': '德夫', 'Neel': '尼尔', 'Kabir': '卡比尔', 'Nikhil': '尼基尔', 'Varun': '瓦伦', 'Ishan': '伊尚', 'Morel': '莫雷尔', 'Laurent': '洛朗', 'Perrin': '佩兰', 'Renard': '勒纳尔', 'Petit': '珀蒂', 'Girard': '吉拉尔', 'Blanc': '布朗', 'Hugo': '雨果', 'Louis': '路易', 'Adrien': '阿德里安', 'Paul': '保罗', 'Jules': '朱尔', 'Luc': '吕克', 'Marin': '马兰', 'Theo': '泰奥', 'Sirikul': '西里昆', 'Chansiri': '詹西里', 'Thanasin': '塔纳辛', 'Pongsiri': '蓬西里', 'Kittipong': '吉迪蓬', 'Wattanakul': '瓦塔纳昆', 'Narin': '纳林', 'Krit': '吉里特', 'Thana': '塔纳', 'Anan': '阿南', 'Kavin': '卡温', 'Pakorn': '帕功', 'Anon': '阿农', 'Chayan': '查扬', 'Nguyen': '阮', 'Tran': '陈', 'Le': '黎', 'Pham': '范', 'Vo': '武', 'Hoang': '黄', 'Minh': '明', 'Huy': '辉', 'Anh': '英', 'Quan': '军', 'Son': '山', 'Khang': '康', 'Bao': '宝', 'Vinh': '荣', 'Brandt': '布兰特', 'Vogt': '福格特', 'Winter': '温特', 'Keller': '凯勒', 'Fuchs': '富克斯', 'Kern': '克恩', 'Wolf': '沃尔夫', 'Felix': '费利克斯', 'Lukas': '卢卡斯', 'Finn': '芬恩', 'Noah': '诺亚', 'Leo': '莱奥', 'Anton': '安东', 'Brooks': '布鲁克斯', 'Reed': '里德', 'Nolan': '诺兰', 'Ellis': '埃利斯', 'Hale': '黑尔', 'Ward': '沃德', 'Cole': '科尔', 'Owen': '欧文', 'Evan': '埃文', 'Jude': '裘德', 'Liam': '利亚姆', 'Max': '马克斯', 'Fajar Alvian': '法贾尔·阿尔维安', 'Muhamad Shohibul Fikry': '穆哈马德·绍希布尔·菲克里', 'Nur Izuddin': '努尔·伊祖丁', 'Satviksairaj Rankiredy': '萨特维克赛拉杰·兰基雷迪', 'Chirak Shetti': '奇拉克·谢蒂', 'Sabar Karyaman Gautama': '萨巴尔·卡里亚曼·高塔马', 'Moh Reza Pahlefi Isfahani': '穆·雷扎·帕赫莱菲·伊斯法哈尼', 'Ben Layne': '本·莱恩', 'Sean Vendi': '肖恩·文迪', 'Daniel Lundgard': '丹尼尔·伦德加德', 'Mads Vestergaardt': '马兹·韦斯特高特', 'Raymond Indrah': '雷蒙德·因德拉赫', 'Nikolaus Joakin': '尼古劳斯·约阿金', 'Leo Rolly Karnando': '利奥·罗利·卡尔南多', 'Daniel Marten': '丹尼尔·马滕', 'Christian Faust Kjaerre': '克里斯蒂安·福斯特·凯尔雷', 'Rasmus Kjaerre': '拉斯穆斯·凯尔雷', 'Christophe Popoff': '克里斯托夫·波波夫', 'Toma Junior Popoff': '托马·朱尼奥尔·波波夫', 'Kim Astrupsen': '金·阿斯特鲁普森', 'Anders Skaarup Rasmusen': '安德斯·斯考鲁普·拉斯穆森', 'Peerachai Sukpun': '皮拉猜·素蓬', 'Pakkapon Teeraratsakun': '帕卡蓬·提拉拉萨昆', 'Junaidi Ariff': '朱奈迪·阿里夫', 'Nur Mohd Azrin Ayob': '努尔·莫德·阿兹林·阿尤布', 'Chen Zhi Yee': '陈志毅', 'Presley Smyth': '普雷斯利·史密斯', 'Hariharan Amsakaran': '哈里哈兰·阿姆萨卡兰', 'M. R. Arjun Rao': '姆·尔·阿琼·拉奥', 'Julien Maillot': '朱利安·马约', 'William Vileger': '威廉·维莱热', 'Christopher Grimlee': '克里斯托弗·格里姆利', 'Matthew Grimlee': '马修·格里姆利', 'Ali Faathir Raihan': '阿里·法蒂尔·莱汉', 'Devin Artha Wahyudhi': '德文·阿尔塔·瓦尤迪', 'Kevin Leigh': '凯文·利', 'Ty Alexander Lindemann': '泰·亚历山大·林德曼', 'Muhammad Rian Ardiyanto': '穆罕默德·里安·阿迪扬托', 'Rahmat Hidayath': '拉赫马特·希达亚特', 'Chaloempon Charoenkitamornn': '查勒姆蓬·乍伦基塔蒙', 'Worrapon Thongsanga': '沃拉蓬·通桑加', 'Jiri Kralik': '伊日·克拉利克', 'Ondrej Kralik': '翁德热·克拉利克', 'Alex Greene': '亚历克斯·格林', 'Zach Russe': '扎克·拉斯', 'Eloi Adan': '埃卢瓦·阿当', 'Leo Rosset': '莱奥·罗塞', 'Fabricio Faris': '法布里西奥·法里斯', 'Davi Silveira': '达维·西尔韦拉', 'Oliver Buttler': '奥利弗·巴特勒', 'Samuel Joness': '塞缪尔·琼斯', 'Krishna Prasad Garagha': '克里希纳·普拉萨德·加拉加', 'Pruthvi Krishnamurthy Rai': '普里特维·克里希纳穆尔蒂·拉伊', 'Robert Neebel': '罗伯特·内贝尔', 'Jeppe Soebye': '耶佩·瑟比厄', 'Bjarne Geissler': '比亚内·盖斯勒', 'Jones Ralfy Janssen': '约内斯·拉尔菲·扬森', 'Leo Rolly Karnan': '利奥·罗利·卡尔南', 'Bagas Maulanna': '巴加斯·毛兰纳', 'Donovan Willard Weee': '多诺万·威拉德·威', 'Malik Bourakadi': '马利克·布拉卡迪', 'Kenneth Neuman': '肯尼斯·诺伊曼', 'Dev Ayyapan': '德夫·艾亚潘', 'Dhiren Ayyapan': '迪伦·艾亚潘', 'Bryan Jeremy Gonting': '布赖恩·杰里米·贡廷', 'Muhamad Haikall': '穆哈马德·海卡尔', 'Rodion Alimoff': '罗季翁·阿利莫夫', 'Maksim Oglobline': '马克西姆·奥格洛布林', 'Mael Catton': '马埃尔·卡通', 'Lucas Renoire': '卢卡斯·雷努瓦尔', 'Bhargav Ram Arigella': '巴尔加夫·拉姆·阿里格拉', 'Viswa Tej Goburu': '维斯瓦·泰杰·戈布鲁', 'Muhamad Faique': '穆哈马德·法伊克', 'Alexander Dunne': '亚历山大·邓恩', 'Adam Pringel': '亚当·普林格尔', 'Yeremia Erich Yoche Yacob Rambittan': '耶雷米亚·埃里克·约切·雅各布·兰比坦', 'Patra Harapan Rindorindho': '帕特拉·哈拉潘·林多林多', 'Arden Quan Leigh': '阿登·关·利', 'Stanley Xeng': '斯坦利·曾', 'Natan Begue': '纳坦·贝格', 'Gregoire Deschamps': '格雷瓜尔·德尚', 'Sai Pratheekay': '赛·普拉蒂凯', 'Ruban Kumar Rethinasabapathi': '鲁班·库马尔·雷蒂纳萨巴帕蒂', 'Jacobo Fernandaz': '哈科沃·费尔南达斯', 'Alberto Perales': '阿尔韦托·佩拉莱斯', 'Jonathan Drespp': '约纳坦·德雷斯普', 'Simon Kraxx': '西蒙·克拉克斯', 'Robin Harpur': '罗宾·哈珀', 'Harry Wakefeld': '哈里·韦克费尔德', 'Kristoffer Koldin': '克里斯托弗·科尔丁', 'Calvin Lundsgard': '卡尔文·伦斯加德', 'Nguyen Dinh Hoangh': '阮廷煌', 'Tran Dinh Minh': '陈廷明', 'Yann Orteaux': '扬·奥尔托', 'Minh Quang Pham Anh': '范明光英', 'Solomon Jr. Padis': '所罗门·朱尼尔·帕迪斯', 'Julius Vilabrille': '朱利叶斯·维拉布里列', 'Pruthvi Krishnamurthy Royan': '普里特维·克里希纳穆尔蒂·罗扬', 'Sai Prathik': '赛·普拉蒂克', 'Scott Guildey': '斯科特·吉尔迪', 'Paul Reynold': '保罗·雷诺尔德', 'Taufik Aderiya': '陶菲克·阿德里亚', 'Alexius Ongkytama Subagyo': '亚历克修斯·翁基塔马·苏巴吉奥', 'Vojtek Havlicek': '沃伊捷克·哈夫利切克', 'Tomas Svejdak': '托马什·斯韦伊达'}

def chinese_member_name(name):
    if name in MD_NAME_TRANSLATIONS:return MD_NAME_TRANSLATIONS[name]
    words=name.split()
    if words and all(w in MD_NAME_TRANSLATIONS for w in words):return "·".join(MD_NAME_TRANSLATIONS[w] for w in words)
    return name

def fictionalize(s):
    # The opening roster uses permanent IDs; user-created and youth names are preserved.
    for p in s['players']+s['retired_players']:
        pid=p['id']
        if p.get('origin')=='opening_roster' and 1<=p.get('original_pair_id',pid)<=len(ROSTER):
            base=ROSTER[p.get('original_pair_id',pid)-1];p['name']=base['name']
            for member, original in zip(p.get('members',[]),base['members']):
                member['name']=original['name']
            if 'zh' in base:p['zh']=base['zh']
            else:p.pop('zh',None)
            for k in ('height_cm','handedness'):
                if not p.get(k):p[k]=base[k]
            p.update(real=False,profile_provenance='排名参考的虚构组合',profile_version='md-2.5',profile_confidence='fictional',style_evidence='游戏技术风格',dob_source='游戏球员资料',birthdate_source='游戏球员资料',age_verified=False,age_basis='fictional_opening_age',attributes_status='虚构球员档案')
            p.pop('profile_sources',None);p.pop('external_rating',None)
        if p.get("origin") not in ("opening_roster","user_created","recombined") and p.get("members"):
            for member in p["members"]:member["name"]=chinese_member_name(member["name"])
            p["name"]=" / ".join(member["name"] for member in p["members"])
            if "zh" in p:p["zh"]=p["name"]
        complete_body(p,(s['world_seed'],pid))
    names={p['id']:p['name'] for p in s['players']+s['retired_players']}
    for year in s['career_history']:
        for row in year['players']:
            if row['id'] in names and not row.get('athlete_id'):row['name']=names[row['id']]
    for row in s['lifecycle_history']:
        if row['id'] in names and not row.get('athlete_id'):row['name']=names[row['id']]
    s['rules']['profile_dataset']='排名参考的虚构男双组合'

def view(s):
    for pair in s['players']:daily_ages(s,pair)
    roster=s.get('career_pair_ids') or ([athlete_identity(s)] if athlete_identity(s) is not None else []); hist=[r for r in s['matches'] if set((r['a'],r['b']))&set(roster)]
    # Non-played outcomes are stored in event results rather than match archive.
    for eid,v in s['v42']['events'].items():
        hist.extend({**r,'event_id':eid} for r in v['results'] if r.get('outcome') in ('bye','walkover','void') and set((r['a'],r['b']))&set(roster))
    hist.sort(key=lambda r:(r['date'],r['event_id'],r['serial']))
    years=[]
    for y in s['career_history']:
        years.append(dict(year=y['year'],personal=next((q for q in y['players'] if q['id'] in y.get('roster',[]) and q['id'] in roster),None),players=sorted(y['players'],key=lambda p:p['rank'])[:10],roster=y['roster'],champions=[dict(id=e['id'],name=e['name'],level=e['level'],champion=next((int(i) for i,z in y['events'].get(e['id'],{}).get('placements',{}).items() if z==0),None)) for e in y['calendar']]))
    def decorated(r):
        return {**result_summary(r),**group_info(s['v42']['events'].get(r['event_id'],{}),r)}
    own=next((p for p in s['players'] if p['id']==athlete_identity(s)),None)
    return dict(training=training_state(own) if own else None,career_player_id=athlete_identity(s),career_pair_ids=roster,retired_athletes=[{k:v for k,v in x.items() if k not in ('member','profile')} for x in s.get('retired_athletes',[])],partnership_history=s.get('partnership_history',[]),pending_partnership=__import__('lifecycle').pending_view(s),career_ended=not s['club']['roster'] and not s.get('pending_partnership'),career_migration=s.get('career_migration'),calendar_policy=s.get('calendar_policy','legacy'),inbox=[x for x in reversed(s.get('registration_inbox',[])) if x.get('player_id') in roster],inbox_read=s.get('registration_inbox_read',[]),date=s['date'],year=s['season_year'],roster=s['club']['roster'],players=[person(p) for p in s['players']],retired=[person(p) for p in s['retired_players']],calendar=events_view(s),match=match_pending(s),last={**public_match(hist[-1],record=hist[-1]),**group_info(s['v42']['events'].get(hist[-1]['event_id'],{}),hist[-1])} if hist else None,recent=[decorated(r) for r in hist[-30:]][::-1],world_recent=[decorated(r) for r in s['matches'][-12:]][::-1],years=years,news=s['lifecycle_history'][-40:][::-1],match_count=len(s['matches']),selection_open=False,closed=s['date'][:4] in s['v42']['year_closed'])

def group_standings(s,e,v,r,current):
    # Read-only mirror of the tournament tie-breaker; never changes injury or withdrawal state.
    frozen=v.get('group_order'); output=[]
    if e.get('ruleset')=='bwf84':
        from draw import standings84
        from season import seed
        for j,g in enumerate(v.get('groups',[])):
            _,rows=standings84(g,v.get('results',[]),v.get('group_withdrawn84',r.get('withdrawn',{})),lambda i:seed(s['world_seed'],'group_lot84',e['id'],i))
            if frozen is not None:
                order=frozen[j];by={x['id']:x for x in rows};rows=[by[i] for i in order+[i for i in g if i not in order]]
                for k,row in enumerate(rows):row['rank']=k+1 if row['id'] in order else None
            output.append(rows)
        return output
    for index,g in enumerate(v.get('groups',[])):
        if frozen is not None:eligible=list(frozen[index])
        else:
            available={p['id'] for p in s['players'] if p['fitness']['injury_penalty']<5} if current else set(g)
            eligible=[i for i in g if i in available and str(i) not in r.get('withdrawn',{})]
        stats={i:dict(id=i,played=0,wins=0,losses=0,gd=0,pd=0,rank=None) for i in g};head={}
        for match in v.get('results',[]):
            a,b,w=match['a'],match['b'],match.get('winner')
            if not match['stage'].startswith('G') or a not in eligible or b not in eligible or w not in (a,b) or match.get('outcome') in ('bye','void'):continue
            h=match.get('history',[]);gd=sum((x>y)-(x<y) for x,y in h);pd=sum(x-y for x,y in h)
            for i,sign in ((a,1),(b,-1)):
                z=stats[i];z['played']+=1;z['wins']+=int(i==w);z['losses']+=int(i!=w);z['gd']+=sign*gd;z['pd']+=sign*pd
            head[frozenset((a,b))]=w
        order=[]
        if frozen is not None:order=list(frozen[index])
        else:
            for wins in sorted({stats[i]['wins'] for i in eligible},reverse=True):
                tied=[i for i in eligible if stats[i]['wins']==wins]
                if len(tied)==2 and frozenset(tied) in head:
                    hw=head[frozenset(tied)];tied.sort(key=lambda i:i!=hw)
                else:tied.sort(key=lambda i:(-stats[i]['gd'],-stats[i]['pd'],g.index(i)))
                order+=tied
        for j,i in enumerate(order,1):stats[i]['rank']=j
        output.append([stats[i] for i in order+[i for i in g if i not in order]])
    return output

def detail(s,eid):
    if any(e['id']==eid for e in s['calendar']):
        e=m.event(s,eid);r=s['registrations'].get(eid,{});v=s['v42']['events'].get(eid,{})
    else:
        y=next(y for y in s['career_history'] if str(y['year'])==eid[:4]);e=next(e for e in y['calendar'] if e['id']==eid);r=y['registrations'].get(eid,{});v=y['events'].get(eid,{})
    q=v.get('qualification')
    if not q and not v and e['level'] in qual.RULES:
        direct,entrants=qual.split(e,r.get('entries',[]));q=dict(direct=direct,entrants=entrants,groups=[],winners=[],eliminated={},finished=False,main_entries=[]) if entrants else None
    return dict(event=e,draw_policy=v.get('draw_policy','legacy'),seeds=v.get('seeds',{}),qual_seeds=v.get('qual_seeds',{}),main_slots=v.get('main_slots',[]),qualification=q,entries=v.get('entries',r.get('entries',[])),reserves=r.get('reserves',[]),groups=v.get('groups',[]),results=v.get('results',[]),queue=v.get('queue',[])[v.get('cursor',0):],placements=v.get('placements',{}),withdrawn=r.get('withdrawn',{}),schedule=v.get('queue',[]),days=v.get('days',{}),standings=group_standings(s,e,v,r,any(x['id']==eid for x in s['calendar'])),group_complete='group_order' in v,advance_per_group=v.get('advance_per_group',1))

def growth_detail(s,pid,member=None):
    p=next((p for p in s['players']+s['retired_players'] if p['id']==pid),None)
    if p is None:raise ValueError('球员不存在')
    rows=sorted((r for r in s.get('growth_history_v53',[]) if r['player_id']==pid),key=lambda r:r['date'])
    if member is not None:
        if type(member) is not int or member not in (0,1):raise ValueError('无效搭档')
        q=p['md_development'][member]; aid=q.get('athlete_id');seeds={x['growth_seed_id'] for pair in s['players']+s['retired_players'] for x in pair['md_development'] if aid and x.get('athlete_id')==aid};seeds.add(q['growth_seed_id']);end=p.get('retired_date',s['date']);rows=sorted((r for r in s.get('growth_history_md25',[]) if r.get('member') in seeds and r['date']<=end),key=lambda r:r['date'])
        return dict(player_id=pid,member=member,date=p.get('retired_date',s['date']),debut_date=q['development_start'],debut_CA=q['debut_CA'],current_CA=q['ability'],current_PA=q['potential_estimate'],rows=rows,annual=[])
    # Existing records include exact weekly CA/group deltas. Do not invent older individual attributes or PA.
    return dict(player_id=pid, date=p.get('retired_date',s['date']), debut_date=p.get('debut_date',s['date']), debut_CA=p.get('debut_CA',p['ability']), current_CA=p['ability'], current_PA=p.get('potential_estimate'), rows=[{k:r[k] for k in ('date','ability_before','ability_after','group_delta','attribute_delta','pa_before','pa_after','phase','matches_84d','load_factor','injury_factor','training_allocation','training_focus_days','training_legacy_days') if k in r} for r in rows], annual=[dict(year=y['year'],CA=q['ability'],rank=q['rank']) for y in s['career_history'] for q in y['players'] if q['id']==pid])

def custom_entry(raw):
    if not isinstance(raw,dict):raise ValueError('自建球员资料无效')
    def number(k,lo,hi,integer=False):
        v=raw.get(k)
        if type(v) not in (int,float) or not math.isfinite(v) or not lo<=v<=hi or (integer and v%1):raise ValueError(f'{k} 超出有效范围')
        return int(v) if integer else float(v)
    name=raw.get('name','');country=raw.get('country','')
    if not isinstance(name,str) or not 1<=len(name.strip())<=40 or any(ord(c)<32 for c in name):raise ValueError('姓名须为1–40个字符')
    if not isinstance(country,str) or not re.fullmatch('[A-Z]{3}',country):raise ValueError('国家/地区代码须为3个大写字母')
    age=number('age',16,40,True);height=number('height_cm',140,200,True)
    hand=raw.get('handedness')
    if hand not in ('left','right'):raise ValueError('请选择持拍手')
    attrs=raw.get('attributes')
    if not isinstance(attrs,dict) or set(attrs)!=set(ATTR) or any(type(v) not in (int,float) or not math.isfinite(v) or not 35<=v<=99 for v in attrs.values()):raise ValueError('16项属性须在35–99之间，无总点数限制')
    attrs={k:float(attrs[k]) for k in ATTR};ca=ability(attrs)
    pa=number('potential_hidden',35,99)
    if pa<ca:raise ValueError('潜力不能低于当前CA')
    partner=raw.get('partner','').strip()
    if not 1<=len(partner)<=40 or partner==name.strip() or any(ord(c)<32 for c in partner):
        raise ValueError('请为搭档填写不同的姓名（1–40字符）')
    partner_height=number('partner_height',140,200,True)
    partner_hand=raw.get('partner_hand')
    if partner_hand not in ('left','right'):raise ValueError('请选择搭档持拍手')
    partner_age=number('partner_age',16,40,True) if 'partner_age' in raw else age
    partner_pa=number('partner_potential',35,99) if 'partner_potential' in raw else pa
    partner_attrs=raw.get('partner_attributes',attrs)
    if not isinstance(partner_attrs,dict) or set(partner_attrs)!=set(ATTR) or any(type(v) not in (int,float) or not math.isfinite(v) or not 35<=v<=99 for v in partner_attrs.values()):raise ValueError('搭档16项属性须在35–99之间')
    if partner_pa<ability(partner_attrs):raise ValueError('搭档潜力不能低于当前CA')
    names=[name.strip(),partner];pair_name=' / '.join(names)
    members=make_members(names,tuple(names),[(height,hand),(partner_height,partner_hand)])
    for mem, aa, pp, ag in zip(members,(attrs,partner_attrs),(pa,partner_pa),(age,partner_age)):
        mem.update(attributes=dict(aa),initial_potential=pp,age=ag,country=country)
    attrs={k:(attrs[k]+partner_attrs[k])/2 for k in ATTR};ca=ability(attrs);pa=(pa+partner_pa)/2;age=round((age+partner_age)/2)
    return dict(name=pair_name,zh=pair_name,members=members,discipline='MD',gender='male',country=country,age=age,age_verified=False,age_basis='custom fictional age',dob=f'{2027-age}-01-01',height_cm=height,handedness=hand,ability=ca,attributes=attrs,potential_hidden=pa,real=False,profile_style='自建组合',profile_provenance='玩家自定义属性',profile_basis='user_created',profile_version='14.1-custom',bwf_points=0)

def handle(action,data):
    global S
    compact_point=False
    if action=='preview':return {'preview':roster_preview()}
    if action=='pair_projection':
        db,pool,original=pd.validate(ROSTER,data.get('database') if data.get('database') is not None else pd.default(ROSTER));ids=data.get('ids',[])
        if not isinstance(ids,list) or len(ids)!=2 or ids[0]==ids[1] or any(i not in pool for i in ids):raise ValueError('请选择两名球员')
        idx=next((i for i,x in enumerate(original) if pd.key(x)==pd.key(ids)),None)
        pr=pd.projection(pool[ids[0]],pool[ids[1]],idx is not None)
        if idx is not None:pr['style']=ROSTER[idx].get('profile_style',pr['style'])
        return {'projection':pr}
    if action=='pair_database':
        return pd.snapshot(ROSTER,data.get('database') if data.get('database') is not None else pd.default(ROSTER),data.get('op','view'),data)
    if action=='new':
        roster=ROSTER if data.get('profile','scouting')=='scouting' else BASE
        if 'database' in data:
            roster,template=pd.compile_roster(ROSTER,data['database']);ids=data.get('ids',[])
            if not isinstance(ids,list) or len(ids)!=1 or type(ids[0]) is not int or not 1<=ids[0]<=len(roster):raise ValueError('请选择一对搭档开启组合生涯')
        elif 'custom' in data:
            entry=custom_entry(data['custom']);roster=[*roster,entry];ids=[len(roster)]
        else:
            ids=data.get('ids',[])
            if not isinstance(ids,list) or len(ids)!=1 or type(ids[0]) is not int or not 1<=ids[0]<=len(roster):raise ValueError('请选择一对搭档开启组合生涯')
        S=m.create(int(data.get('seed',secrets.randbits(32))),roster_input=roster,selected=ids)
        if 'database' in data:
            # Preserve original personal growth profiles from the same world seed.
            baseline=m.create(S['world_seed'],roster_input=ROSTER)
            original_profiles={f'a{p["id"]}-{i+1}':q for p in baseline['players'] for i,q in enumerate(p['md_development'])}
            for p,e in zip(S['players'],roster):
                p['origin']='opening_roster' if e['pair_origin']=='original' else 'recombined'
                if e['pair_origin']=='original':p['original_pair_id']=e['original_pair_id']
                else:p['chemistry']['values']=dict.fromkeys(chemistry.KEYS,float(e['initial_chemistry']))
                for i,(member,q) in enumerate(zip(p['members'],p['md_development'])):
                    aid=member['athlete_id']
                    if aid in original_profiles:
                        q=copy.deepcopy(original_profiles[aid]);p['md_development'][i]=q
                    q.update(id=p['id'],athlete_id=aid,growth_seed_id=f'{aid}:{i}',athlete_random_seed=f'{aid}:{i}')
                mddev.publish(p,S['date'],aggregate=e['pair_origin']!='original')
            S['pair_database_template']=template
            S['rules']['opening_pair_database']='MD-3.5 independent athletes; fixed during season; personal retirement succession'
        elif 'custom' in data:
            own=next(p for p in S['players'] if p['id']==ids[0]);own['origin']='user_created';own.pop('chemistry',None);chemistry.ensure(own,S['date']);own['birthdate_source']='玩家自建生日';S['rules']['custom_player']=True
        # The quick/default entry points also expose stable personal IDs.
        if 'database' not in data:
            for p in S['players']:
                for i,(mem,q) in enumerate(zip(p['members'],p['md_development'])):
                    aid=f'a{p["id"]}-{i+1}' if p['id']<=len(ROSTER) else f'c{i+1}'
                    mem['athlete_id']=q['athlete_id']=aid;q['athlete_random_seed']=q['growth_seed_id']
        S['rules']['profile_choice']='pair_database' if 'database' in data else 'custom' if 'custom' in data else data.get('profile','scouting');S['ui_registration_v76']=True;S['ui_qualification_v78']=True;S['ui_revision']='MD-3.7';S['ui_sequential_v93']=True;S['ui_roster_id']=ROSTER_ID;S['rules']['discipline']='MD';S['rules']['profile_dataset']='排名参考的虚构男双组合';S['career_player_id']=ids[0];migrate_athlete(S);fictionalize(S);md_init(S);news.initialize(S);result={'new':True}
    elif action=='restore':
        s=json.loads(data['save']);
        if s.get('ui_roster_id')!=ROSTER_ID:raise ValueError('此存档使用不兼容的旧版名单。请开启新生涯或导入 v2.3/v2.4 存档。')
        if s.get('version')!=m.VERSION:raise ValueError('此存档格式不受支持，请使用兼容的男双生涯存档')
        # Preserve old closed/frozen deadlines, migrate only open or future events.
        if not s.get('ui_registration_v76'):
            for e in s['calendar']:
                r=s['registrations'].get(e['id'],{})
                if r.get('phase') not in ('accepted','drawn','completed','cancelled'):continue
                offsets=(7,5,1) if e['level']=='FINALS' else (28,21,1)
                s.setdefault('ui_legacy_deadlines',{})[e['id']]={k:max(f"{s['season_year']}-01-01",dateadd(e['start'],-n)) for k,n in zip(('open','close','draw'),offsets)}
            s['ui_registration_v76']=True
        if not s.get('ui_qualification_v78'):
            for r in s['registrations'].values():
                if r.get('phase')=='accepted':r['legacy_no_qual']=True
            s['ui_qualification_v78']=True
        # Preserve active season dates and any frozen deadlines in existing careers. Next season uses new calendar.
        if not s.get('calendar_policy') and not s['registrations'] and s['date'].endswith('-01-01'):
            import calendar_rules
            calendar_rules.install(s)
        reg.migrate_sequential(s)
        patch=data.get('checkpoint_patch')
        if patch:
            v=s['v42']['events'][patch['event']];it=v['queue'][v['cursor']]
            if s['date']!=patch['date'] or it['serial']!=patch['serial'] or not v['active']:raise ValueError('增量存档与生涯存档不匹配')
            v['active']=patch['active']
        migrate_athlete(s)
        fictionalize(s);md_init(s);news.initialize(s)
        valid={x['id'] for x in s.get('registration_inbox',[])}
        s['registration_inbox_read']=sorted(set(s.get('registration_inbox_read',[])) | (set(data.get('inbox_read_patch') or []) & valid))
        old.prune_match_archive(s,migrate=True);view(s);S=s;result={'restored':True}
    elif action=='reset':S=None;return {'reset':True}
    else:
        if S is None:raise ValueError('请先创建生涯')
        if action=='prefetch':
            v=S['v42']['events'].get(data.get('event'),{});active=v.get('active')
            if not active or not active.get('spatial') or v['queue'][v['cursor']]['serial']!=data.get('serial'):return {'prefetched':False}
            if len(active['log'])!=data.get('points') or active['log'][-1]['event']!='point':return {'prefetched':False}
            it=v['queue'][v['cursor']];clone=restore_match(copy.deepcopy(active));coach=S.get('coach_current',{})
            if coach.get('key')==[data['event'],it['serial'],it['a'],it['b']]:clone.coach_plans=coach.get('plans',{})
            clone.point() # only populates bridge cache; career and RNG remain untouched
            return {'prefetched':True}
        if action=='checkpoint':return {'save':json.dumps(S,ensure_ascii=False,separators=(',',':'))}
        if action=='player_report':return {'report':player_report(S,int(data['id']))}
        if action=='growth':return {'growth':growth_detail(S,int(data['id']),data.get('member'))}
        if action=='event':return {'detail':detail(S,data['event'])}
        if action in ('entry','withdraw','coach','play') and not S['club']['roster']:raise ValueError('组合生涯已结束')
        if action=='successor_preview':
            pr=__import__('lifecycle').choice_projection(S,data.get('ids'));pr.pop('potential_hidden',None);return {'projection':pr}
        if action=='successor_confirm':result=m.confirm_partnership(S,data.get('ids'))
        elif action=='select':raise ValueError('组合生涯身份固定，不能更换搭档')
        elif action in ('training','pair_training'):
            own=next((p for p in S['players'] if p['id']==athlete_identity(S)),None)
            if not own or not S['club']['roster'] or data.get('id')!=own['id']:raise ValueError('仅可调整现役生涯组合的训练计划')
            if action=='pair_training':chemistry.set_plan(own,S['date'],data.get('focus'))
            else:set_training(own,S['date'],data.get('member',0),data.get('focus'))
            result={'training':True}
        elif action=='entry':reg.submit(S,data['event'],[int(i) for i in data['ids']]);result={'submitted':True,'event':data['event']}
        elif action=='withdraw':old.withdraw(S,data['event'],int(data['id']),data.get('reason','voluntary'));result={'withdrawn':True}
        elif action=='run':
            if S.get('pending_partnership'):result={'pause':'partnership_selection','date':S['date']}
            elif not S['club']['roster']:raise ValueError('组合生涯已结束，请查看生涯历史')
            else:
                skip_plan=clean_plan(data['skip_plan'],strict=True) if 'skip_plan' in data else None
                stop_event=data.get('stop_event')
                if stop_event is not None:
                    v=S['v42']['events'].get(stop_event); e=next((e for e in S['calendar'] if e['id']==stop_event),None)
                    if not v or not e or S['career_player_id'] not in v.get('entries',[]):raise ValueError('只能模拟已入围的当前赛事')
                    # Registration decisions for other stations remain manual.
                    result=m.run(S,max(S['date'],e['end']),False,stop_event=stop_event,skip_plan=skip_plan)
                else:result=m.run(S,data['target'],bool(data.get('auto',False)),fast_auto=bool(data.get('fast_auto',False)),skip_plan=skip_plan)
        elif action=='coach':
            pending=match_pending(S)
            if not pending or pending['event_id']!=data.get('event') or pending['serial']!=data.get('serial') or not pending['spatial']:raise ValueError('当前比赛不支持战术调整')
            log=pending['log']
            if data.get('points') is not None and data['points']!=len(log):raise ValueError('比分已变化，请重新打开战术面板')
            plans=data.get('plans',{})
            if not isinstance(plans,dict):raise ValueError('无效战术')
            clean={}
            for i,v in plans.items():
                if i not in ('0','1') or pending[('a','b')[int(i)]] not in S['club']['roster'] or not isinstance(v,dict):raise ValueError('只能调整自己的比赛战术')
                plan=clean_plan(v,strict=True)
                if plan!=COACH_DEFAULT:clean[i]=plan
            S['coach_current']={'key':[pending['event_id'],pending['serial'],pending['a'],pending['b']],'plans':clean}
            result={'coach':True}
        elif action=='play':
            pending=match_pending(S)
            if not pending or pending['event_id']!=data['event'] or pending['serial']!=data['serial']:raise ValueError('当前比赛已变化，请刷新')
            skip_plan=clean_plan(data['skip_plan'],strict=True) if 'skip_plan' in data else None
            if skip_plan is not None and (data.get('until') not in ('interval','game','match') or not pending['spatial']):raise ValueError('当前比赛不支持跳过战术')
            was_active=bool(S['v42']['events'][data['event']]['active'])
            result=m.play(S,data['event'],data.get('until','point'),retire_id=data.get('retire_id'),skip_plan=skip_plan)
            compact_point=bool(data.get('compact') and was_active and data.get('until')=='point' and result.get('pause')=='in_match' and data.get('retire_id') is None)
        else:raise ValueError('未知操作')
    S['rules']['engine']='SMASH MD 1.1 four-player spatial kernel; compact background events'
    S['rules']['registration']='station-day entry and draw; one overlapping event per managed team; existing frozen entries preserved'
    S['ui_revision']='MD-3.7'
    if compact_point:
        pending=match_pending(S);active=S['v42']['events'][data['event']]['active']
        # Only transmit the new display row; persist the active match independently of the world archive.
        pending['log']=pending['log'][-1:]
        return {'state_patch':{'match':pending},'append_log':True,'result':result,'checkpoint_patch':{'event':data['event'],'serial':data['serial'],'date':S['date'],'active':active}}
    save=json.dumps(S,ensure_ascii=False,separators=(',',':'))
    return {'state':view(S),'result':result,'save':save}

# Quick matches own their match object, entirely separate from the career world S.
QUICK=None
QUICK_SERIAL=0

def quick_match_view(q):
    match=q['match']; active=vars(match); item=q['item']; finished=max(match.games)==2
    record=dict(final_snapshot=active,log=match.log,winner=[item['a'],item['b']][match.games.index(2)],outcome='played',statistics=match_statistics(match.log)) if finished else None
    out=public_match(item,active,record)
    out['coach_plans']=getattr(match,'coach_plans',{})
    return out

def quick_handle(action,data):
    global QUICK, QUICK_SERIAL
    from match_engine import AttributeMatch,style_for
    if action=='quick_close':
        QUICK=None
        return {'closed':True}
    if action=='quick_start':
        source=data.get('source','default')
        if source not in ('default','career') or source=='career' and S is None:raise ValueError('阵容来源无效')
        roster=roster_preview() if source=='default' else S['players']
        byid={p['id']:p for p in roster}; pool={}; original={}
        for pair in roster:
            keys=[]
            for i,member in enumerate(pair['members']):
                key=f"{pair['id']}:{i}"; keys.append(key)
                a=copy.deepcopy(member);a['country']=a.get('country') or pair['country'];a['ability']=ability(a['attributes']);a['potential_hidden']=a.get('potential_hidden',a.get('initial_potential',pair.get('potential_hidden',99)));pool[key]=a
            original[frozenset(keys)]=pair
        sides=data.get('sides');side=data.get('coach')
        if side not in (None,0,1) or isinstance(side,bool) or not isinstance(sides,list) or len(sides)!=2:raise ValueError('请选择双方及执教方式')
        used=set(); teams=[]
        for i,choice in enumerate(sides):
            if not isinstance(choice,dict):raise ValueError('组合选择无效')
            if choice.get('mode')=='existing':
                pid=choice.get('pair')
                if type(pid) is not int or pid not in byid:raise ValueError('请选择现有组合')
                keys=[f'{pid}:0',f'{pid}:1']
            elif choice.get('mode')=='custom':keys=choice.get('members')
            else:raise ValueError('组合类型无效')
            if not isinstance(keys,list) or len(keys)!=2 or any(not isinstance(k,str) or k not in pool for k in keys) or len(set(keys))!=2 or used.intersection(keys):raise ValueError('双方必须由四名不同球员组成')
            used.update(keys)
            old=original.get(frozenset(keys))
            if old is not None:
                team=copy.deepcopy(old); chemistry.ensure(team,'2027-01-01')
            else:
                a,b=(copy.deepcopy(pool[k]) for k in keys);pr=pd.projection(a,b)
                members=sorted([a,b],key=lambda x:pd.scores(x)['网前组织']-pd.scores(x)['后场进攻'],reverse=True)
                for j,member in enumerate(members):
                    member['role']=('前场组织','后场突击')[j];member['delta']={k:round(member['attributes'][k]-pr['attributes'][k],4) for k in ATTR}
                name=' / '.join(x['name'] for x in members)
                team=dict(name=name,zh=name,country='/'.join(sorted({a['country'],b['country']})),members=members,attributes=pr['attributes'],ability=pr['ability'],profile_style=pr['style'],height_cm=members[0]['height_cm'],handedness=members[0]['handedness'],discipline='MD',rank=None,chemistry={'values':dict.fromkeys(chemistry.KEYS,pr['chemistry'])})
            team['id']=i+1;team['season_stats']={};team['career_stats']={};teams.append(team)
        QUICK_SERIAL+=1
        match=AttributeMatch(0,0,secrets.randbits(32),spatial=True,spatial_detail=True,profiles=[x['attributes'] for x in teams],styles=[style_for(x) for x in teams],body_profiles=[{**{k:x.get(k) for k in ('height_cm','handedness','members')},'chemistry':dict(x['chemistry']['values'])} for x in teams])
        match.coach_plans={}
        q=dict(match=match,coach=side,item=dict(event_id='MD-QUICK',serial=QUICK_SERIAL,a=1,b=2,stage='QUICK',date='2027-01-01'))
        result={'players':[{k:x.get(k) for k in ('id','name','zh','country','members','attributes','ability','profile_style','synthetic_archetype','rank')} for x in teams],'match':quick_match_view(q),'coach':side}
        QUICK=q
        return result
    if QUICK is None or data.get('serial')!=QUICK['item']['serial']:raise ValueError('快速对战已结束或失效')
    # Commit only on success; neither reads nor writes the career state.
    q={**QUICK,'match':copy.deepcopy(QUICK['match'])};match=q['match'];side=q['coach']
    if max(match.games)==2:raise ValueError('比赛已结束')
    if action=='quick_coach':
        if side is None:raise ValueError('纯观战不能调整战术')
        plans=data.get('plans',{})
        if not isinstance(plans,dict) or set(plans)!={str(side)}:raise ValueError('只能调整所选一方的战术')
        match.coach_plans={str(side):clean_plan(plans[str(side)])}
    elif action=='quick_play':
        until=data.get('until')
        if until not in ('point','interval','game','match'):raise ValueError('模拟进度无效')
        if 'skip_plan' in data:
            if side is None:raise ValueError('纯观战不能调整战术')
            match.coach_plans={str(side):clean_plan(data['skip_plan'])}
        match.run(until)
    else:raise ValueError('未知快速对战操作')
    result={'match':quick_match_view(q)};QUICK=q
    return result

def rpc(action,data_json):
    global S
    # State-changing operations are transactional; UI cannot leave partial mutations on errors.
    data=json.loads(data_json);backup=None;local=None
    if action.startswith('quick_'):
        try:return json.dumps(quick_handle(action,data),ensure_ascii=False,separators=(',',':'))
        except Exception as e:return json.dumps({'error':str(e) or type(e).__name__},ensure_ascii=False)
    # Tiny idempotent operation: no transaction snapshot, world projection or full save.
    if action=='read_inbox':
        if S is None:return json.dumps({'error':'请先创建生涯'},ensure_ascii=False)
        valid={x['id'] for x in S.get('registration_inbox',[]) if x.get('player_id') in (S.get('career_pair_ids') or [athlete_identity(S)])}
        ids=data.get('ids',[])
        if not isinstance(ids,list) or any(not isinstance(i,str) or i not in valid for i in ids):return json.dumps({'error':'消息不存在'},ensure_ascii=False)
        read=set(S.get('registration_inbox_read',[]));read.update(ids);S['registration_inbox_read']=sorted(read)
        return json.dumps({'read':True,'ids':ids},ensure_ascii=False)
    if S is not None and action not in ('preview','pair_database','pair_projection','event','growth','checkpoint','prefetch','player_report'):
        # A non-final point can only mutate its own active match; finish/retire/new matches still get a full transaction.
        if action=='play' and data.get('until')=='point' and data.get('retire_id') is None:
            v=S['v42']['events'].get(data.get('event'),{});active=v.get('active')
            if active and v['queue'][v['cursor']]['serial']==data.get('serial'):
                score=active['score'];games=active['games']
                can_finish=any(games[i]==1 and (score[i]+1==active['cap'] or (score[i]+1>=active['target'] and score[i]+1-score[1-i]>=2)) for i in (0,1))
                if not can_finish:local=(v,copy.deepcopy(active))
        if local is None:backup=json.dumps(S,ensure_ascii=False,separators=(',',':'))
    try:return json.dumps(handle(action,data),ensure_ascii=False,separators=(',',':'))
    except Exception as e:
        if local is not None:local[0]['active']=local[1]
        elif backup is not None:S=json.loads(backup)
        return json.dumps({'error':str(e) or type(e).__name__},ensure_ascii=False)
