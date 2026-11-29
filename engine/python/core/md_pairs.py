"""Fixed men's doubles partnerships; career attributes are the pair's common baseline."""
import random
from season import seed
from legacy_rally import ATTR

NAMES = {
    'CHN': ('林 邵 温 许 周 顾 江 叶', '景行 承宇 昱辰 修远 嘉岳 泽川 逸帆 启航 安和 朗清'),
    'TPE': ('邱 卓 苏 廖 蔡 魏 赖 詹', '仲恺 庭安 允哲 宇翔 品睿 柏廷 信澄 奕航'),
    'HKG': ('梁 罗 何 邓 潘 谢 冯 黄', '朗峰 正谦 皓阳 博轩 嘉衡 浩铭 子朗 晋熙'),
    'JPN': ('浅野 森川 秋山 藤野 宫泽 水野 岩井 久保', '悠人 海斗 健太 翔平 拓海 隼人 直树 大和'),
    'KOR': ('尹 姜 徐 裴 文 韩 柳 崔', '志勋 俊奎 道贤 宇灿 在元 泰勋 允浩 珉宰'),
    'INA': ('Pradana Saputra Wibowo Putra Kusuma Haryanto Santosa', 'Dimas Raka Aditya Bayu Arif Nanda Fikri Bima'),
    'MAS': ('陈 林 郑 黄 吴 叶 钟 邓', '俊凯 志洋 凯铭 永康 伟诚 宇健 卓文 明谦'),
    'DEN': ('Lund Holst Nissen Madsen Dahl Berg Falk', 'Emil Jonas Anders Mikkel Rasmus Tobias Simon Oscar'),
    'IND': ('Rana Nair Anand Mehra Sethi Desai Shah', 'Arjun Rohan Dev Neel Kabir Nikhil Varun Ishan'),
    'FRA': ('Morel Laurent Perrin Renard Petit Girard Blanc', 'Hugo Louis Adrien Paul Jules Luc Marin Theo'),
    'THA': ('Sirikul Chansiri Thanasin Pongsiri Kittipong Wattanakul', 'Narin Krit Thana Anan Kavin Pakorn Anon Chayan'),
    'SGP': ('陈 林 吴 郭 许 王 郑 张', '维诚 凯翔 敬文 子骏 明康 靖宇 绍杰 安达'),
    'VIE': ('Nguyen Tran Le Pham Vo Hoang', 'Minh Huy Anh Quan Son Khang Bao Vinh'),
    'GER': ('Brandt Vogt Winter Keller Fuchs Kern Wolf', 'Felix Jonas Lukas Finn Emil Noah Leo Anton'),
}
FALLBACK = ('Brooks Reed Nolan Ellis Hale Ward Cole', 'Owen Evan Leo Noah Felix Jude Liam Max')
def member_names(country, identity, used=()):
    r = random.Random(seed('md-names', country, identity))
    surnames, given = NAMES.get(country, FALLBACK)
    joined = country in ('CHN','TPE','HKG','MAS','SGP','JPN','KOR')
    names = [(a+b if joined else a+' '+b if country=='VIE' else b+' '+a)
             for a in surnames.split() for b in given.split()]
    r.shuffle(names)
    fresh = [name for name in names if name not in used]
    return (fresh+[f'{names[0]} {identity}',f'{names[-1]} {identity}'])[:2]

def make_members(names, identity, physiques=None):
    r = random.Random(seed('md-members',identity))
    front = {'网前技术':5,'接发球':4,'灵活性':3,'判断与预判':2,'后场技术':-4,'杀球进攻':-5,'爆发力':-2}
    delta = {k:round(front.get(k,0)*r.uniform(.65,1.30)+r.uniform(-1.6,1.6),2) for k in ATTR}
    members=[]
    for i,name in enumerate(names):
        height,hand=physiques[i] if physiques else (max(165,min(198,round(r.gauss(177+i*5,4.7)))), 'left' if r.random()<.19 else 'right')
        members.append(dict(name=name,height_cm=height,handedness=hand,
                            role=('前场组织','后场突击')[i],delta={k:v if i==0 else -v for k,v in delta.items()}))
    return members
