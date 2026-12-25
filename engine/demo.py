import math
import random


def example():
    generator = random.Random(123)
    chapters = [
        ("开场破冰", "欢迎来到摄影公开课，第一次来的同学可以打个一。", "第一次听"),
        ("痛点挖掘", "有没有这样的困扰？照片很清楚，却看不出主角。", "我的照片背景很乱"),
        ("建立信任", "我做了十年商业摄影，也带过很多零基础的同学。", "手机可以学吗"),
        ("干货输出", "第一个构图技巧，先找光线方向，再寻找主体。", "逆光怎么拍"),
        ("学员案例", "看这位学员的前后对比，只移动了半步，整个画面就不同了。", "这个案例好直观"),
        ("课程介绍", "我们的课程分成四个模块，每周一次实拍、一次作业点评。", "课程包括哪些内容"),
        ("价值塑造", "跟着老师一起练习，能省下自己反复试错的时间。", "有作业批改吗"),
        ("公布价格", "这套摄影课的价格是两千九百八十元。", "太贵了，可以分期吗"),
        ("异议处理", "担心没时间上课？可以看回放，作业也可以分批提交。", "晚上没时间学习"),
        ("促单成交", "需要报名的同学点击下方链接，先确认开课日期。", "怎么报名"),
        ("答疑互动", "有人问零基础会不会学不会，第一周会从手机拍摄开始。", "零基础怕学不会")
    ]
    rows = []
    online = 480
    visits = online
    for index in range(360):
        moment = index * 30
        phase = index % 120
        chapter = min(10, phase // 11)
        name, quote, question = chapters[chapter]
        incoming = int(65 + 18 * math.sin(index / 7) + generator.randint(0, 14))
        if index >= 240:
            incoming = int(incoming * 0.6)
        if phase in range(44, 50):
            incoming += 84
        outgoing = min(online, int(online * 0.067 + generator.randint(0, 10)))
        if phase in (78, 79, 80):
            outgoing += 110
        orders = generator.choice([0, 1, 2]) if 88 <= phase < 112 else 0
        organic = 282 <= index < 290
        rows.append(dict(t=moment, interval=30, online=online, enters=incoming, leaves=outgoing,
                         orders=orders, revenue=orders*2980, spend=0 if organic else round(incoming*1.46, 2),
                         viewers=visits, channel="自然推荐" if organic else "混合流量", source="演示数据"))
        if phase % 11 in (0, 4, 8):
            rows.append(dict(t=moment, end=moment+10, text=quote, stage=name, source="演示话术"))
        elif phase in (45, 46, 47):
            prompt = ("先看这张，背景的路牌是不是抢走了注意力？",
                      "两张作业你更喜欢哪张？说说你第一眼看到了什么。",
                      "再看右边这张，学员换了个角度，人物就突出了。")
            rows.append(dict(t=moment, end=moment+10, text=prompt[phase-45], stage=name, source="演示话术"))
        count = generator.randrange(1, 6) + (9 if phase in range(45, 49) or phase == 78 else 0)
        for position in range(count):
            rows.append(dict(t=moment+position*2, comment=generator.choice([question, "老师讲得很细", "明白了", question, "有回放吗"]), source="演示评论"))
        online += incoming - outgoing
        visits += int(incoming*0.82)
    rows.append(dict(t=10800, online=online, viewers=visits, source="演示数据"))
    markers = [dict(t=t, role=role, label=label, detail=detail) for t, role, label, detail in (
        (1320, "投流", "加投", "演示场记 · 测试案例讲解期间的进场变化"),
        (2310, "主播", "报价格", "首次展示摄影课价格"),
        (4920, "主播", "讲案例", "第二轮展示学员构图前后的差异"),
        (5760, "运营", "切课件", "切换到课后答疑与作业点评说明"),
        (5910, "主播", "报价格", "第二次报价"),
        (7200, "投流", "减投", "演示场记 · 第三轮降低预算，需核对渠道明细"),
    )]
    return dict(id="demo", title="摄影实战课 · 正价课专场", platform="抖音", mode="own", markers=markers,
                duration=10800, video="", start="", warnings=[], files=[], rows=rows, insights=[])
