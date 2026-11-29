"""Opening roster editor. Pure templates; materialize engine-compatible pairs only at launch."""
import copy, math, random, re
from attributes import ability, normalize
from legacy_rally import ATTR
from md_pairs import member_names

VERSION=1
MAX_NEW=400

def base_pool(base):
    pool={}; pairs=[]
    for i,p in enumerate(base,1):
        ids=[]
        for j,m in enumerate(p['members'],1):
            aid=f'a{i}-{j}'; a=copy.deepcopy(m); a.pop('delta',None)
            a.update(athlete_id=aid,origin='original',country=m.get('country',p['country']),ability=ability(m['attributes']),potential_hidden=m.get('initial_potential',m.get('potential_hidden',p['potential_hidden'])))
            pool[aid]=a;ids.append(aid)
        pairs.append(ids)
    return pool,pairs

def default(base):
    return dict(version=VERSION,name='默认数据库',new_athletes=[],pairs=base_pool(base)[1],locked=[])

def number(v,lo,hi,integer=False):
    if type(v) not in (int,float) or not math.isfinite(v) or not lo<=v<=hi or (integer and v%1):raise ValueError('球员数值超出范围')
    return int(v) if integer else float(v)

def athlete(raw,aid,origin='custom'):
    if not isinstance(raw,dict):raise ValueError('球员资料无效')
    name=raw.get('name');country=raw.get('country');hand=raw.get('handedness');attrs=raw.get('attributes')
    if not isinstance(name,str) or not 1<=len(name.strip())<=40 or any(ord(c)<32 for c in name):raise ValueError('姓名须为1–40个字符')
    if not isinstance(country,str) or not re.fullmatch('[A-Z]{3}',country):raise ValueError('国家代码无效')
    if hand not in ('left','right'):raise ValueError('持拍手无效')
    if not isinstance(attrs,dict) or set(attrs)!=set(ATTR):raise ValueError('必须填写全部16项属性')
    attrs={k:number(attrs[k],35,99) for k in ATTR};ca=ability(attrs);pa=number(raw.get('potential_hidden'),35,99)
    if pa<ca:raise ValueError('PA不能低于CA')
    return dict(athlete_id=aid,origin=origin,name=name.strip(),country=country,age=number(raw.get('age'),16,40,True),height_cm=number(raw.get('height_cm'),140,200,True),handedness=hand,attributes=attrs,ability=ca,potential_hidden=pa)

def key(ids):return tuple(sorted(ids))

def validate(base,raw):
    if not isinstance(raw,dict) or raw.get('version')!=VERSION:raise ValueError('不支持的配对数据库格式')
    pool,original=base_pool(base); extras=raw.get('new_athletes');pairs=raw.get('pairs');locks=raw.get('locked',[]);name=raw.get('name','自定义数据库')
    if not isinstance(name,str) or not 1<=len(name.strip())<=60:raise ValueError('数据库名称须为1–60字符')
    if not isinstance(extras,list) or len(extras)>MAX_NEW or not isinstance(pairs,list) or len(pairs)>len(pool)+MAX_NEW or not isinstance(locks,list):raise ValueError('数据库规模或结构无效')
    for a in extras:
        aid=a.get('athlete_id') if isinstance(a,dict) else None
        if not isinstance(aid,str) or not re.fullmatch('[cy][1-9][0-9]{0,5}',aid) or aid in pool:raise ValueError('自建球员ID无效或重复')
        pool[aid]=athlete(a,aid,'youth' if aid.startswith('y') else 'custom')
    seen=set();clean=[]
    for ids in pairs:
        if not isinstance(ids,list) or len(ids)!=2 or any(not isinstance(i,str) or i not in pool for i in ids) or ids[0]==ids[1] or seen.intersection(ids):raise ValueError('配对球员不存在或重复参赛')
        seen.update(ids);clean.append(ids[:])
    valid={key(x) for x in clean};locked=[]
    for ids in locks:
        if not isinstance(ids,list) or len(ids)!=2 or any(not isinstance(i,str) for i in ids) or key(ids) not in valid:raise ValueError('锁定组合不存在')
        if key(ids) not in map(key,locked):locked.append(ids[:])
    return dict(version=VERSION,name=name.strip(),new_athletes=[a for a in pool.values() if a['origin']!='original'],pairs=clean,locked=locked),pool,original

GROUPS={'后场进攻':('杀球进攻','后场技术','爆发力'),'网前组织':('网前技术','接发球','灵活性'),'防守反击':('防守能力','判断与预判','移动速度','体能耐力'),'控制拉吊':('拉吊控球','击球稳定性','战术意识','专注度')}

def scores(a):return {k:sum(a['attributes'][x] for x in g)/len(g)-a['ability'] for k,g in GROUPS.items()}
def individual_style(a):
    s=scores(a);k=max(s,key=s.get);return k if s[k]>=1.5 else '全面均衡'

def fit(a,b):
    sa,sb=scores(a),scores(b); gap=abs(a['ability']-b['ability']);fa=sa['网前组织']-sa['后场进攻'];fb=sb['网前组织']-sb['后场进攻']
    complement=(fa*fb<0 and min(abs(fa),abs(fb))>=1.5) or (individual_style(a)!=individual_style(b) and max(sa.values())>=1.5 and max(sb.values())>=1.5)
    balanced=individual_style(a)=='全面均衡' or individual_style(b)=='全面均衡'
    value=max(0,min(100,round(80-4*gap+(12 if complement else 5 if balanced else -10)+(5 if a['country']==b['country'] else 0)+(3 if a['handedness']!=b['handedness'] else 0))))
    return dict(score=value,gap=round(gap,1),complement=complement,eligible=gap<=8 and value>=60 and (complement or balanced),reason='风格互补' if complement else '均衡型可适配' if balanced else '风格相近')

def projection(a,b,original=False):
    attrs={k:round((a['attributes'][k]+b['attributes'][k])/2,4) for k in ATTR};ca=ability(attrs)
    # Relative to CA: avoids labelling every high-level pair as attacking.
    x=scores(dict(attributes=attrs,ability=ca)); sa,sb=scores(a),scores(b)
    attack,front,defense,control=x.values(); top=max(x,key=x.get)
    if min(attack,defense)>=-.5 and max(x.values())-min(x.values())<=4:style='攻守兼备'
    elif max(sa['后场进攻'],sb['后场进攻'])>=2 and max(sa['网前组织'],sb['网前组织'])>=2 and fit(a,b)['complement'] and attack>=-.5:style='前封后攻'
    elif x[top]>=1.5:style=top+'型'
    else:style='攻守兼备'
    return dict(attributes=attrs,ability=ca,potential_hidden=round((a['potential_hidden']+b['potential_hidden'])/2,4),chemistry=70 if original else 50 if a['country']==b['country'] else 45,style=style,fit=fit(a,b),style_scores={k:round(v+ca,1) for k,v in x.items()},member_styles=[individual_style(a),individual_style(b)])

def add_youth(db,pool,a,r):
    i=1
    while f'y{i}' in pool:i+=1
    aid=f'y{i}'; used={v['name'] for v in pool.values()};name=member_names(a['country'],r.getrandbits(48),used)[0]
    if name in used:name+=f'·青{i}'
    target=max(58,min(87,a['ability']-r.uniform(3,10)))
    front=scores(a)['网前组织']<scores(a)['后场进攻'];boost={'网前技术':7,'接发球':6,'灵活性':4,'杀球进攻':-4,'后场技术':-3} if front else {'杀球进攻':7,'后场技术':6,'爆发力':4,'网前技术':-4,'接发球':-3}
    attrs=normalize({k:target+boost.get(k,0)+r.uniform(-2.5,2.5) for k in ATTR},target);pa=min(99,max(ability(attrs),target+r.uniform(8,16)))
    y=athlete(dict(name=name,country=a['country'],age=r.randint(17,21),height_cm=r.randint(169,189),handedness=r.choice(['right','right','right','left']),attributes=attrs,potential_hidden=pa),aid,'youth')
    pool[aid]=y;db['new_athletes'].append(y);return aid

def free_ids(db,pool):
    paired={i for ids in db['pairs'] for i in ids};return [i for i in pool if i not in paired]

def edit(base,raw,op,data):
    db,pool,original=validate(base,raw); originals={key(x) for x in original};r=random.Random(data.get('seed',42));notes=[]
    if op=='pair':
        ids=data.get('ids');
        if not isinstance(ids,list) or len(ids)!=2 or ids[0]==ids[1] or any(i not in pool for i in ids):raise ValueError('请选择不同的两名球员')
        removed=[x for x in db['pairs'] if set(x)&set(ids)]
        if any(key(x) in map(key,db['locked']) and key(x)!=key(ids) for x in removed):raise ValueError('请先解锁涉及的组合')
        db['pairs']=[x for x in db['pairs'] if x not in removed]+[ids];db['locked']=[x for x in db['locked'] if x not in removed]+[ids];notes.append('已指定并锁定新组合；原搭档进入待配对池')
    elif op=='split':
        ids=data.get('ids',[]);k=key(ids)
        if k in map(key,db['locked']):raise ValueError('请先解锁组合')
        db['pairs']=[x for x in db['pairs'] if key(x)!=k]
    elif op=='lock':
        ids=data.get('ids',[]);k=key(ids)
        if k not in map(key,db['pairs']):raise ValueError('组合不存在')
        if k in map(key,db['locked']):db['locked']=[x for x in db['locked'] if key(x)!=k]
        else:db['locked'].append(ids)
    elif op=='add':
        i=1
        while f'c{i}' in pool:i+=1
        aid=f'c{i}';a=athlete(data.get('athlete'),aid);pool[aid]=a;db['new_athletes'].append(a);notes.append('自建球员已加入待配对池')
    elif op=='remove':
        aid=data.get('id');
        if aid not in free_ids(db,pool) or pool[aid]['origin']=='original':raise ValueError('只能删除未配对的新增球员')
        db['new_athletes']=[a for a in db['new_athletes'] if a['athlete_id']!=aid];del pool[aid]
    elif op=='random':
        locks=set(map(key,db['locked']));scope=data.get('scope');chosen=None if scope is None else set(map(key,scope));picked=[x for x in db['pairs'] if key(x) not in locks and (chosen is None or key(x) in chosen)]
        if len(picked)<2:raise ValueError('至少选择两对未锁定组合')
        old=set(map(key,picked));ids=[i for x in picked for i in x]
        for _ in range(500):
            r.shuffle(ids);new=[ids[i:i+2] for i in range(0,len(ids),2)]
            if not any(key(x) in old or key(x) in originals for x in new):break
        else:
            # Avoid current pair even if all original exclusions cannot be satisfied.
            for _ in range(500):
                r.shuffle(ids);new=[ids[i:i+2] for i in range(0,len(ids),2)]
                if not any(key(x) in old for x in new):break
            else:raise ValueError('无法完成随机重组，请扩大范围')
        db['pairs']=[x for x in db['pairs'] if x not in picked]+new;notes.append(f'随机重组 {len(new)} 对，保留锁定组合')
    elif op=='fill':
        free=free_ids(db,pool);edges=[]
        for i,a in enumerate(free):
            for b in free[i+1:]:
                f=fit(pool[a],pool[b]);
                if f['eligible'] or key([a,b]) in originals:edges.append((100 if key([a,b]) in originals else f['score'],a,b))
        used=set();n=0;y=0
        for _,a,b in sorted(edges,reverse=True):
            if a in used or b in used:continue
            db['pairs'].append([a,b]);used.update([a,b]);n+=1
        for a in free:
            if a not in used:
                if len(db['new_athletes'])>=MAX_NEW:raise ValueError('新增球员达到上限')
                b=add_youth(db,pool,pool[a],r);db['pairs'].append([a,b]);y+=1
        notes.append(f'智能补位：现有球员配成 {n} 对，生成 {y} 名青训搭档')
    elif op=='rename':db['name']=data.get('name')
    elif op not in ('view','preview'):raise ValueError('未知配对操作')
    db,pool,original=validate(base,db);return db,pool,original,notes

def snapshot(base,raw,op='view',data=None):
    db,pool,original,notes=edit(base,raw,op,data or {});orig={key(x):i for i,x in enumerate(original)};locks=set(map(key,db['locked']))
    pairs=[]
    for ids in db['pairs']:
        i=orig.get(key(ids));a,b=map(pool.get,ids);p=projection(a,b,i is not None)
        if i is not None:p['style']=base[i].get('profile_style',p['style'])
        pairs.append(dict(ids=ids,original=i is not None,locked=key(ids) in locks,points=base[i].get('bwf_points',0) if i is not None else 0,**p))
    out=dict(database=db,athletes=[dict(a,style=individual_style(a)) for a in pool.values()],pairs=pairs,free=free_ids(db,pool),notes=notes)
    if op=='preview':
        ids=data.get('ids',[])
        if len(ids)!=2 or ids[0]==ids[1] or any(i not in pool for i in ids):raise ValueError('请选择两名球员')
        a,b=map(pool.get,ids);i=orig.get(key(ids));out['projection']=projection(a,b,i is not None)
        if i is not None:out['projection']['style']=base[i].get('profile_style',out['projection']['style'])
    return out

def compile_roster(base,raw):
    db,pool,original=validate(base,raw)
    if free_ids(db,pool):raise ValueError('请先完成待配对球员的智能补位')
    orig={key(x):i for i,x in enumerate(original)};roster=[]
    for ids in db['pairs']:
        i=orig.get(key(ids))
        if i is not None:
            e=copy.deepcopy(base[i]);ordered=original[i]
            for a,m in zip(ordered,e['members']):m['athlete_id']=a
            e['pair_origin']='original';e['original_pair_id']=i+1
        else:
            a,b=map(pool.get,ids);pr=projection(a,b);members=[]
            # Place stronger relative front player first, without modifying attributes.
            ordered=sorted([a,b],key=lambda x:scores(x)['网前组织']-scores(x)['后场进攻'],reverse=True)
            for j,x in enumerate(ordered):
                m=copy.deepcopy(x);m.update(initial_potential=x['potential_hidden'],role=('前场组织','后场突击')[j],delta={k:round(x['attributes'][k]-pr['attributes'][k],4) for k in ATTR});members.append(m)
            a,b=ordered;name=' / '.join(x['name'] for x in ordered);country='/'.join(sorted(set(x['country'] for x in ordered)));age=round((a['age']+b['age'])/2)
            e=dict(name=name,zh=name,country=country,age=age,age_basis='游戏开局年龄',dob=f'{2027-age}-01-01',height_cm=a['height_cm'],handedness=a['handedness'],gender='male',discipline='MD',members=members,attributes=pr['attributes'],ability=pr['ability'],potential_hidden=pr['potential_hidden'],profile_style=pr['style'],bwf_points=0,real=False,profile_provenance='自由重组',pair_origin='recombined',initial_chemistry=pr['chemistry'])
        roster.append(e)
    return roster,db
