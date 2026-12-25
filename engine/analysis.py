from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict
from itertools import accumulate
from math import ceil


_COUNTS = ("enters", "leaves", "orders", "revenue", "spend", "comments")
_PUBLIC = ("t", "end", "online", "text", "stage", "comment")


def _ratio(a, b):
    return a / b if a is not None and b else None


class _Metrics:
    def __init__(self, rows, duration):
        self.duration = duration
        self.online = {}
        self.channels = defaultdict(set)
        self.series = {key: [] for key in _COUNTS}
        for r in rows:
            t = r["t"]
            if r.get("online") is not None:
                self.online[t] = r["online"]
            if r.get("channel"):
                self.channels[t].add(r["channel"])
            if r.get("comment", "").strip():
                self.series["comments"].append((t, t, 1))
            interval = r.get("interval")
            if interval is None and any(r.get(k) is not None for k in ("enters", "leaves", "spend")):
                interval = 30
            for key in _COUNTS[:-1]:
                if r.get(key) is not None:
                    self.series[key].append((t, t + (interval or 0), r[key]))
        self.ends = {k: list(accumulate((stop for _, stop, _ in series), max))
                     for k, series in self.series.items()}
        orders = Counter(t for t, stop, n in self.series["orders"] if t == stop and n)
        amounts = Counter(t for t, stop, _ in self.series["revenue"] if t == stop)
        self.missing_amounts = sorted(orders - amounts)
        self.channel_times = sorted(self.channels)
        self.online_times = sorted(self.online)

    def total(self, key, start, end):
        series = self.series[key]
        i = bisect_left(series, (start,))
        j = bisect_left(series, (end,))
        # 仅整场终点接纳恰好落在右边界的点事件，不接纳下一统计区间。
        if end == self.duration:
            while j < len(series) and series[j][:2] == (end, end):
                j += 1
        if i == j or (i and self.ends[key][i-1] > start):
            return None
        samples = series[i:j]
        if all(t == stop for t, stop, _ in samples):
            missing = self.missing_amounts
            bound = bisect_right if end == self.duration else bisect_left
            if key == "revenue" and bisect_left(missing, start) < bound(missing, end):
                return None
        else:
            cursor = start
            for t, stop, _ in samples:
                if t != cursor or stop <= t or stop > end:
                    return None
                cursor = stop
            if cursor != end:
                return None
        return sum(value for _, _, value in samples)

    def window(self, start, end):
        b = {key: self.total(key, start, end) for key in _COUNTS}
        a, z = self.online.get(start), self.online.get(end)
        base = a + b["enters"] if a is not None and b["enters"] is not None else None
        i = bisect_left(self.channel_times, start)
        j = bisect_left(self.channel_times, end)
        channels = {c for t in self.channel_times[i:j] for c in self.channels[t]}
        pos = bisect_left(self.online_times, start)
        sample = None
        if pos < len(self.online_times) and self.online_times[pos] < end:
            sample = self.online[self.online_times[pos]]
        return dict(b, t=start, online=sample, net=z-a if None not in (a, z) else None,
                    rate=_ratio(b["leaves"], base), channel="、".join(sorted(channels)) or None)


_NAMES = {
    "破冰": "开场破冰", "痛点": "痛点挖掘", "信任": "建立信任", "干货": "干货输出",
    "学员案例": "学员案例", "课程介绍": "课程介绍", "价值": "价值塑造", "报价": "公布价格",
    "异议": "异议处理", "促单": "促单成交", "答疑": "答疑互动",
}
_LABELS = {full: short for short, full in _NAMES.items()}
_LABELS.update({"宣布价格": "报价", "挖掘痛点": "痛点", "塑造价值": "价值", "互动答疑": "答疑"})
_STAGES = {
    "答疑": "答疑 回答问题 回答一下 有人问 大家提问",
    "异议": "异议 担心 顾虑 太贵 学不会 没时间 值不值",
    "学员案例": "学员案例 学员故事 我的学员 这位学员 学员反馈 学员作品",
    "促单": "促单 下单 拍下 点链接 点击链接 小黄车 抢购 赶紧报名 倒计时",
    "报价": "报价 价格 只要 现价 到手价 学费 今天只需 优惠价",
    "价值": "价值 赠送 赠品 福利 权益 原价 额外送",
    "课程介绍": "课程介绍 课程大纲 这门课 这套课 课程内容 课程安排 第一节课 点评作业 作业点评 交付清单",
    "破冰": "破冰 欢迎 刚进来 新朋友 晚上好 大家好 扣个1",
    "痛点": "痛点 困扰 烦恼 有没有遇到 是不是也 遇到过 难题",
    "信任": "信任 从业 经历 资质 证书 我是谁 自我介绍 实战经验",
    "干货": "干货 方法 步骤 技巧 教你 第一步 演示 实操",
}


def _matches(text, words):
    return bool(text) and any(word in text for word in words.split())


def _segments(rows, duration, metrics):
    marks = {}
    for r in rows:
        if r["t"] >= duration:
            break
        label = r.get("stage")
        if not label and not r.get("text"):
            continue
        name = _LABELS.get(label, label)
        if name not in _STAGES:
            name = next((k for k, words in _STAGES.items() if _matches(r.get("text", ""), words)), None)
        if name:
            marks[r["t"]] = name, r.get("end", duration)
    times = list(marks) + [duration]
    stages, starts = [], []
    selling = False
    for t, following in zip(times, times[1:]):
        name, stop = marks[t]
        end = min(stop, following)
        if stages and stages[-1]["name"] == _NAMES[name]:
            stages[-1]["end"] = end
            continue
        if not starts or name == "破冰" or (selling and name in ("痛点", "课程介绍")):
            starts.append(t)
            selling = False
        if name in ("报价", "促单", "答疑"):
            selling = True
        stages.append(dict(t=t, end=end, name=_NAMES[name]))
    rounds = [dict(t=t, end=end, orders=metrics.total("orders", t, end),
                   comments=metrics.total("comments", t, end))
              for t, end in zip(starts, starts[1:] + [duration])]
    return stages, rounds


_TOPICS = {
    "价格顾虑": ("贵 价格 多少钱 便宜 优惠 值不值 学费 预算 分期", "用30秒说明总价与包含项目，记录后续同类提问数。"),
    "时间安排": ("没时间 没有时间 没空 上班 时间安排 什么时候 上课时间 回放", "用1张时间表讲清上课和回看安排，统计追问数。"),
    "学习难度": ("学不会 学不懂 听不懂 零基础 0基础 小白 太难 跟不上 基础差", "用60秒演示第1步，请观众反馈能否跟上。"),
    "学习效果": ("效果 有用 没用 有效 能学到 能学会 回本 见效", "展示1份可核验的前后对比，说明适用条件并记录追问数。"),
    "退款售后": ("退款 退费 能退 可退 怎么退 售后 保障", "用30秒讲清实际售后条件和申请入口，核对遗漏的提问数。"),
    "可信度": ("靠谱 骗人 骗子 可信 真假 割韭菜 是真的吗 不信任 不相信", "展示1项可核验的资质或案例来源，观察后续质疑数。"),
    "适用人群": ("适合 适用 能不能学 可以学吗", "列出2个适用条件和1个不适用情形，统计追问数。"),
    "报名方式": ("怎么买 怎么拍下 怎么下单 怎么报名 链接在哪 如何报名 点击下方链接", "用15秒演示报名路径，核对接下来1分钟的操作提问数。"),
    "课程内容": ("学什么 教什么 什么内容 课程内容 包含哪些 包括哪些 课程大纲 有哪些课", "展示课程目录与交付清单，观察后续2分钟是否重复提问。"),
}


def _issues(rows):
    issues = []
    for name, (words, advice) in _TOPICS.items():
        asked, replies = [], []
        for r in rows:
            if _matches(r.get("comment", ""), words):
                asked.append(r["t"])
            if _matches(r.get("text", ""), words):
                replies.append(r["t"])
        if asked:
            answered = sum(bisect_right(replies, t) < bisect_right(replies, t + 120) for t in asked)
            issues.append(dict(name=name, t=asked[0], count=len(asked), answered=answered, advice=advice))
    return sorted(issues, key=lambda x: -x["count"])


_RANKS = {
    "enters": ("进场人数", "运营", "对照流量渠道和当时的开场话术，确认进场来源。",
               "下场轮换2版开场，比较同渠道每分钟进场人数。"),
    "leaves": ("离场人数", "主播", "离场人数受在场规模影响，需结合离场率核对。",
               "将本段压缩30秒，比较同阶段每分钟离场人数。"),
    "rate": ("离场率", "主播", "分母为段首在线加本段进场人数。",
             "把核心演示前移30秒，下场复测同阶段离场率。"),
    "comments": ("评论数", "场控", "评论集中可能来自提问或互动指令，需回看评论内容。",
                 "选前3个高频问题现场回应，记录2分钟内的追问数。"),
    "orders": ("成交单数", "主播", "成交时间可能滞后于介绍，需回看下单前的讲解。",
               "下一轮只改1处购买提示，比较报价后3分钟订单数。"),
    "retention": ("留存参考值", "主播", "按1减离场率计算，无法追踪同一批观众。",
                  "复用本段前30秒的讲法，比较下一轮同阶段离场率。"),
    "ads": ("投放消耗", "投手", "同期成交可能包含自然流量，无法直接归因于投放。",
            "对照投放前后各3分钟的消耗和进场人数，核对渠道归因。"),
    "net": ("在线净变化", "运营", "两次在线采样的差值无法单独解释进出变化。",
            "回看变化前60秒的内容，比较下场同阶段的在线净变化。"),
}


def _describe(key, b, width, value, stages):
    label, _, reason, advice = _RANKS[key]
    start, end = b["t"], b["t"] + width
    overlap = [(min(end, s["end"]) - max(start, s["t"]), s["name"])
               for s in stages if s["t"] < end and s["end"] > start]
    stage = max(overlap, key=lambda x: x[0])[1] if overlap else "未识别"
    shown = f"{value:.1%}" if key in ("rate", "retention") else f"{value:g}"
    fact = f"{width}秒内{label}为{shown}。"
    if key in ("rate", "retention"):
        fact += f"段首在线{b['online']:g}，进场{b['enters']:g}，离场{b['leaves']:g}。"
    if key == "ads" and b["revenue"] is not None:
        fact += f"同期成交额与消耗之比为{b['revenue']/value:.2f}。"
    if key == "ads" and b["enters"] is not None:
        fact += f"同期进入{b['enters']:g}人。"
        if b["rate"] is not None:
            fact += f"窗口流失强度{b['rate']:.1%}。"
        reason = "全场进出含自然流量，不能把留人表现只归于本次投放。"
    if key == "enters" and b["channel"]:
        fact += f"同期渠道有{b['channel']}。"
    return dict(t=start, end=end, value=value, stage=stage, fact=fact, reason=reason, advice=advice)


def _peaks(options, step):
    for i, (score, width, b) in enumerate(options):
        if i:
            prev, span, left = options[i-1]
            if span == width and left["t"] + step == b["t"] and prev >= score:
                continue
        if i + 1 < len(options):
            following, span, right = options[i+1]
            if span == width and b["t"] + step == right["t"] and following > score:
                continue
        yield score, width, b


def _rankings(metrics, stages, starts, duration):
    candidates = {k: [] for k in _RANKS}
    for width in (60, 180):
        for t, online in metrics.online.items():
            if t + width in metrics.online:
                net = metrics.online[t + width] - online
                if net:
                    candidates["net"].append((abs(net) / width, width, dict(t=t, net=net)))
        for t in starts:
            if t + width > duration:
                break
            b = metrics.window(t, t + width)
            b["ads"] = b["spend"]
            b["retention"] = 1 - b["rate"] if b["rate"] is not None else None
            for key, options in candidates.items():
                value = b[key]
                if key == "net" or value is None or value <= 0:
                    continue
                score = value if key in ("rate", "retention") else value / width
                options.append((score, width, b))

    ranks = {k: [] for k in _RANKS}
    for key, options in candidates.items():
        chosen = ranks[key]
        for _, width, b in sorted(_peaks(options, starts.step), key=lambda x: x[:2], reverse=True):
            t = b["t"]
            if any(t <= p["end"] and t + width >= p["t"] for p in chosen):
                continue
            item = _describe(key, b, width, b[key], stages)
            item["metrics"] = metrics.window(t, t + width)
            chosen.append(item)
            if len(chosen) == 5:
                break
    return ranks


def _flow_change(before, after):
    if abs(after - before) * 10 <= before:
        return "基本稳定"
    return "增加" if after > before else "减少"


def _signals(pairs, width):
    minutes, seconds = divmod(width, 60)
    span = (f"{minutes:g}分钟" if minutes else "") + (f"{seconds:g}秒" if seconds else "")
    signals = []

    def add(role, fact, reason, advice, small):
        caution = "样本较少，仅供核对。" if small else ""
        signals.append(dict(role=role, fact=f"前后各{span}，{fact}。", reason=caution + reason, advice=advice))

    if "enters" in pairs and "leaves" in pairs:
        entered, left = pairs["enters"], pairs["leaves"]
        enter_drop, leave_drop = entered[0] - entered[1], left[0] - left[1]
        incoming, outgoing = _flow_change(*entered), _flow_change(*left)
        stable = "基本稳定" in (incoming, outgoing)
        fact = (f"进场由{entered[0]:.0f}人变为{entered[1]:.0f}人，"
                f"离场由{left[0]:.0f}人变为{left[1]:.0f}人")
        change = f"进场{incoming}，离场{outgoing}。"
        role = "运营"
        if enter_drop > leave_drop > 0:
            reason = (f"进场减少{enter_drop:.0f}人，离场减少{leave_drop:.0f}人。"
                      "进场减少得更多，新增流量不足可能是影响因素。")
            if stable:
                reason += "按比例看，" + change
            advice = "优先核对新增流量，按渠道比较这2段的进场人数和引流内容。"
        elif incoming == "减少" and outgoing == "基本稳定":
            reason = change + "可能与进场来源变化有关。"
            advice = "按渠道核对这2段的进场人数和引流内容。"
        elif incoming == "基本稳定" and outgoing == "增加":
            role = "主播"
            reason = change + "离场人数也可能受在场规模影响。"
            advice = "核对这2段的段首在线、离场率及讲解内容。"
        elif incoming == outgoing == "增加":
            reason = "进场和离场同时增加，观众更替可能加快。"
            advice = "按分钟核对这2段的进场、离场和在场规模。"
        else:
            reason = change + "两段的观众规模和来源可能不同。"
            advice = "核对这2段的进出记录、流量来源与在线采样时间。"
        if stable:
            reason += "基本稳定指变化不超过前段的10%。"
        add(role, fact, reason, advice, min(*entered, *left) < 10)
    elif "enters" in pairs or "leaves" in pairs:
        key, label, missing = ("enters", "进场", "离场") if "enters" in pairs else ("leaves", "离场", "进场")
        a, b = pairs[key]
        add("运营", f"{label}由{a:.0f}人变为{b:.0f}人", f"缺少可比的{missing}记录，无法判断进出各自的影响。",
            f"核对这2段的{missing}记录和采样时间。", min(a, b) < 10)

    if "orders" not in pairs:
        return signals
    first, last = pairs["orders"]
    small = min(first, last) < 5
    orders = f"成交由{first:.0f}单变为{last:.0f}单"
    if last > first:
        add("主播", f"在线下降，{orders}", "成交增加可能与前段讲解后的延迟下单有关。",
            "核对这2段的下单时间和下单前的讲解。", small)
        return signals
    if "comments" in pairs:
        a, b = pairs["comments"]
        if b > a:
            add("场控", f"评论由{a}条增至{b}条，{orders}", "互动增加但成交未增，可能有集中提问或互动指令。",
                "核对新增评论中前3类问题是否得到回应。", small or a < 5)
    if "spend" in pairs:
        a, b = pairs["spend"]
        if round(b, 2) > round(a, 2):
            add("投手", f"消耗由{a:.2f}元增至{b:.2f}元，{orders}",
                "消耗增加但成交未增。同期订单可能包含自然流量，无法据此归因于投放。",
                "核对这2段的渠道明细、支付时间和归因窗口。", small)
    return signals


def _decline(metrics, duration, mode):
    online = metrics.online
    if not online:
        return [], None
    end = max(online)
    late = [t for t in online if duration / 2 <= t < end and online[t] > online[end]]
    if not late:
        return [], None
    t = max(late, key=online.get)
    width = end - t
    # The peak is in the second half, so its mirrored window starts at or after zero.
    pairs = {}
    if width >= 30:
        before, after = metrics.window(t - width, t), metrics.window(t, end)
        pairs = {k: (before[k], after[k]) for k in _COUNTS if None not in (before[k], after[k])}
    if not pairs:
        before = after = None
        width = 0

    fact = f"后段在线从{online[t]:.0f}人降至{online[end]:.0f}人，净减少{online[t]-online[end]:.0f}人。"
    signals = _signals(pairs, width) if mode == "own" else []
    if signals:
        reason = signals[0]["fact"] + signals[0]["reason"]
    else:
        reason = "仅凭在线净变化无法推算实际进出人数。"
        if mode == "peer":
            reason = "同行仅有公开采样。" + reason
        elif not width:
            reason = ("两次采样间隔不足30秒。" if end - t < 30 else "缺少可对照的区间数据。") + reason
        advice = "核对这2个时点的在线读数和对应回放。"
        signals.append(dict(fact=fact, reason=reason, advice=advice, role="运营"))
    findings = [dict(t=t, **signal) for signal in signals]
    findings[0].update(fact=fact, reason=reason)
    diagnosis = dict(t=t, end=end, startOnline=online[t], endOnline=online[end],
                     before=before, after=after, width=width, signals=signals)
    return findings, diagnosis


def _findings(metrics, duration, mode, ranks, issues, rows):
    findings, diagnosis = _decline(metrics, duration, mode)
    for key, peaks in ranks.items():
        if peaks:
            p = peaks[0]
            findings.append(dict(t=p["t"], role=_RANKS[key][1], fact=p["fact"],
                                 reason=p["reason"], advice=p["advice"]))
    for issue in issues:
        name = issue["name"]
        t = next(r["t"] for r in rows if _matches(r.get("comment", ""), _TOPICS[name][0]))
        findings.append(dict(t=t, role="场控", advice=issue["advice"],
                             fact=f"涉及{name}的评论有{issue['count']}条，其中{issue['answered']}条可能已回应。",
                             reason="按评论后120秒内的同类口播估计，需回听确认。"))
    return findings, diagnosis


def _metric_rows(rows, duration, mode):
    rows = sorted((r for r in rows if 0 <= r["t"] <= duration and r.get("quality") != "low"),
                  key=lambda r: r["t"])
    if mode == "peer":
        rows = [{k: r[k] for k in _PUBLIC if k in r} for r in rows]
    return rows


def window(rows, duration, mode, start, end):
    return _Metrics(_metric_rows(rows, duration, mode), duration).window(start, end)


def analyze(rows, duration, mode, step=30):
    if mode not in ("own", "peer") or step not in (30, 60):
        raise ValueError("模式须为自播或同行，分桶长度须为30或60秒")
    rows = _metric_rows(rows, duration, mode)
    metrics = _Metrics(rows, duration)
    summary = {k: metrics.total(k, 0, duration) for k in ("orders", "revenue", "spend")}
    summary.update(viewers=max((r["viewers"] for r in rows if r.get("viewers") is not None), default=None),
                   peak=max(metrics.online.values(), default=None),
                   roi=_ratio(summary["revenue"], summary["spend"]),
                   price=_ratio(summary["revenue"], summary["orders"]))
    starts = range(0, ceil(duration), step)
    bins = [metrics.window(t, min(t + step, duration)) for t in starts]
    stages, rounds = _segments(rows, duration, metrics)
    issues = _issues(rows)
    ranks = _rankings(metrics, stages, range(0, ceil(duration), 30), duration)
    comments = [row for row in rows if row.get("comment")]
    for key in ("leaves", "rate", "comments"):
        for peak in ranks[key]:
            texts = [row["comment"] for row in comments if peak["t"] <= row["t"] < peak["end"]
                     or row["t"] == peak["end"] == duration]
            counts = {name: sum(_matches(text, words) for text in texts)
                      for name, (words, _) in _TOPICS.items()}
            topic = max(counts, key=counts.get)
            if counts[topic]:
                peak["reason"] = (f"同期有{counts[topic]}条评论涉及「{topic}」，建议回看{peak['stage']}环节。"
                                  "仅为同期信号，无法确认评论者就是离场者。")
                peak["advice"] = _TOPICS[topic][1]
    findings, diagnosis = _findings(metrics, duration, mode, ranks, issues, rows)
    report = dict(summary=summary, bins=bins, ranks=ranks, stages=stages, rounds=rounds,
                  issues=issues, findings=findings)
    if rows:
        report["diagnosis"] = diagnosis
    return report
