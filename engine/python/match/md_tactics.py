"""MD stage-specific tactics, shared semantics with doubles.js."""
COACH_OPTIONS={'serve': ['auto', 'short_t', 'short_wide', 'flick'], 'receive': ['auto', 'push', 'net'], 'third': ['auto', 'press', 'net'], 'attack': ['auto', 'weak', 'seam', 'body', 'straight', 'member1', 'member2'], 'defense': ['auto', 'split', 'drive', 'deep'], 'cover': ['auto', 'straight', 'middle', 'tight'], 'transition': ['auto', 'press', 'hold'], 'roles': ['auto', 'specialist', 'flexible'], 'disrupt': ['auto', 'rotate', 'space']}
COACH_DEFAULT={'serve': 'auto', 'receive': 'auto', 'third': 'auto', 'attack': 'auto', 'defense': 'auto', 'cover': 'auto', 'transition': 'auto', 'roles': 'auto', 'disrupt': 'auto', 'ai': 'auto'}
def clean_plan(v, strict=False):
    if not isinstance(v,dict):
        if strict: raise ValueError('无效战术')
        v={}
    out=dict(COACH_DEFAULT)
    if v.get('mode')=='net':out.update(receive='net',third='net',cover='tight')
    if v.get('mode')=='attack' or v.get('pace')=='fast':out.update(receive='push',third='press',transition='press')
    if v.get('mode')=='counter':out['defense']='drive'
    if v.get('target') in ('seam','body','member1','member2','weak'):out['attack']=v['target']
    if v.get('serve')=='short':out['serve']='short_t'
    for k,values in COACH_OPTIONS.items():
        if k not in v:continue
        if v[k] in values:out[k]=v[k]
        elif strict and not (k=='serve' and v[k]=='short'):raise ValueError('无效战术选项: '+k)
    if strict and set(v)-set(COACH_OPTIONS)-{'ai','mode','target','risk','pace','recovery','rotation'}:raise ValueError('未知战术字段')
    return out
