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
    'INA': ('普拉达纳 萨普特拉 维博沃 普特拉 库苏马 哈里扬托 桑托萨', '迪马斯 拉卡 阿迪蒂亚 巴尤 阿里夫 南达 菲克里 比马'),
    'MAS': ('陈 林 郑 黄 吴 叶 钟 邓', '俊凯 志洋 凯铭 永康 伟诚 宇健 卓文 明谦'),
    'DEN': ('伦德 霍尔斯特 尼森 马德森 达尔 贝格 法尔克', '埃米尔 约纳斯 安德斯 米克尔 拉斯穆斯 托比亚斯 西蒙 奥斯卡'),
    'IND': ('拉纳 奈尔 阿南德 梅赫拉 塞蒂 德赛 沙阿', '阿琼 罗汉 德夫 尼尔 卡比尔 尼基尔 瓦伦 伊尚'),
    'FRA': ('莫雷尔 洛朗 佩兰 勒纳尔 珀蒂 吉拉尔 布朗', '雨果 路易 阿德里安 保罗 朱尔 吕克 马兰 泰奥'),
    'THA': ('西里昆 詹西里 塔纳辛 蓬西里 吉迪蓬 瓦塔纳昆', '纳林 吉里特 塔纳 阿南 卡温 帕功 阿农 查扬'),
    'SGP': ('陈 林 吴 郭 许 王 郑 张', '维诚 凯翔 敬文 子骏 明康 靖宇 绍杰 安达'),
    'VIE': ('阮 陈 黎 范 武 黄', '明 辉 英 军 山 康 宝 荣'),
    'GER': ('布兰特 福格特 温特 凯勒 富克斯 克恩 沃尔夫', '费利克斯 约纳斯 卢卡斯 芬恩 埃米尔 诺亚 莱奥 安东'),
}
FALLBACK = ('布鲁克斯 里德 诺兰 埃利斯 黑尔 沃德 科尔', '欧文 埃文 莱奥 诺亚 费利克斯 裘德 利亚姆 马克斯')
def member_names(country, identity, used=()):
    r = random.Random(seed('md-names', country, identity))
    surnames, given = NAMES.get(country, FALLBACK)
    joined = country in ('CHN','TPE','HKG','MAS','SGP','JPN','KOR','VIE')
    names = [(a+b if joined else b+'·'+a)
             for a in surnames.split() for b in given.split()]
    r.shuffle(names)
    fresh = [name for name in names if name not in used]
    return (fresh+[f'{names[0]}·甲',f'{names[-1]}·乙'])[:2]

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
