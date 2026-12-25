"""Group adjacent sales lines and link observations once per event."""
from bisect import bisect_left, bisect_right
from collections import defaultdict
from statistics import median
import re
import unicodedata

import analysis
from ingest import mask

VERSION = 2
SCOPES = ("own", "peer", "demo")
_NEGATIVE = re.compile(r"不.{0,3}(?:买|报|要|付|下单)|别买|别报|买不起|不要|没兴趣|没钱|退款|退费|取消|已(?:经)?(?:付款|买|下单|报名|支付)|买过|买了|买完|报过|报了|下单了")
_INTENT = re.compile(r"(?:想|我要|打算|准备|决定|现在就|马上|给我)(?:要)?(?:买|报|学这|下单|付款|支付|拍|订)|"
                     r"(?:怎么|哪[里儿]?|如何|在哪|怎样).{0,5}(?:买|下单|报名|报课|拍下|支付|付款)|"
                     r"(?:发|求|上|给|找|要).{0,4}链接|链接.{0,5}(?:哪|发|有吗)|(?:购买|报名|付款|下单)入口|能.{0,3}报名吗|"
                     r"报名怎么(?:操作|弄)|有(?:购买|报名|下单)?链接吗|想要这[门个套餐]课")
_ASK = re.compile(r"多少钱|什么价|价格多少|怎么收费|学费多少|能.{0,3}分期|可以分期|支持分期|有优惠|能试听|可以试听|可以试学|还有名额|怎么买课|包含.{0,6}吗")
_PAID = re.compile(r"付费|投流|广告|千川|dou\+|抖加|混合|磁力金牛|腾讯广告|竞价", re.I)


def identity(text):
    return re.sub(r"\s+", " ", unicodedata.normalize("NFKC", text)).strip().rstrip("。!?,，；、").strip() or text


def _stage(row):
    label = row.get("stage")
    short = analysis._LABELS.get(label, label)
    if short in analysis._NAMES:
        return analysis._NAMES[short]
    return next((analysis._NAMES[k] for k, words in analysis._STAGES.items()
                 if analysis._matches(row["text"], words)), "其他话术")


def _intent(text):
    text = re.sub(r"\s+", "", text)
    if _NEGATIVE.search(text):
        return None
    if _INTENT.search(text):
        return "intent"
    if _ASK.search(text):
        return "ask"
    return None


def _activity(rows, metrics, duration, own, markers):
    """A same-width local baseline. Never prorate a source period or replace missing values."""
    spend = analysis._Metrics([r for r in rows if r.get("spend") is not None
                               and not re.search("ocr|画面识别", r.get("source", ""), re.I)], duration)
    signals = defaultdict(list)
    for step in (30, 60):
        history = []
        for t in range(0, int(duration)-step+1, step):
            b = metrics.window(t, t+step)
            def baseline(key):
                values = [p[key] for p in history[-5:]]
                return median(values) if len(values) >= 3 and None not in values else None

            def add(key, base, count, **extra):
                signals[key].append(dict(t=t, end=t+step, count=count, base=base, **extra))

            ref = baseline("enters")
            if own and ref is not None and b["enters"] is not None and b["enters"] >= max(20*step/30, 2*ref):
                start = max(0, t-60)
                amount = spend.total("spend", start, t+step)
                observed = metrics.window(start, t+step)
                conflict = bool(_PAID.search(observed["channel"] or "")) or any(
                    m.get("role") == "投流" and start <= m["t"] < t+step and m.get("label") in ("加投","减投")
                    for m in markers)
                status = ("paid" if observed["spend"] and observed["spend"] > 0 else
                          "conflict" if conflict else
                          "zero" if amount == observed["spend"] == 0 else "unknown")
                add("surge", ref, b["enters"], status=status, spend=amount, since=start)
            ref = baseline("comments")
            if step == 30 and ref and b["comments"] is not None and b["comments"] >= max(5, 2*ref):
                add("talk", ref, b["comments"])
            ref = baseline("rate")
            if own and ref and b["rate"] is not None and b["online"]+b["enters"] >= 30 and b["rate"] <= ref/2:
                add("steady", ref, b["rate"], online=b["online"], enters=b["enters"], leaves=b["leaves"])
            if own and ref is not None and b["rate"] is not None and b["online"]+b["enters"]>=30 and b["rate"]>=max(.15,2*ref):
                add("risk",ref,b["rate"],online=b["online"],enters=b["enters"],leaves=b["leaves"])
            history.append(b)
    return signals


def _objection(text):
    if re.search("退款|退费|售后",text):
        return "退款售后"
    return next((name for name,(words,_) in analysis._TOPICS.items() if analysis._matches(text,words)), "")


def _clips(rows, duration):
    # Split before a new utterance if an audience response already followed the previous one.
    clips, seen = [], set()
    responses=[r['t'] for r in rows if r.get('orders') or _intent(r.get("comment",""))]
    for row in rows:
        t = row["t"]
        if t>=duration:
            continue
        text = mask(row.get("text","").strip())
        if not text or (t,identity(text)) in seen:
            continue
        seen.add((t,identity(text)))
        end = min(row.get("end") or t,duration)
        quote = dict(t=t,end=end,text=text)
        last = clips[-1] if clips else None
        # A response arriving while the next line is still being spoken belongs
        # to the last completed line. Don't hide that endpoint in a longer clip.
        boundary = last and bisect_left(responses,last['end'])<bisect_left(responses,end or t)
        if not last or boundary or t-last["end"]>12 or end-last["t"]>45 or len(last['quotes'])>=6:
            last = dict(t=t,end=end,quotes=[],stages=[])
            clips.append(last)
        last["end"] = max(last["end"],end)
        last["quotes"].append(quote)
        name = _stage(row)
        if name!="其他话术" and (not last['stages'] or last['stages'][-1]!=name):
            last['stages'].append(name)
    for item in clips:
        names = item.pop('stages') or ['其他话术']
        text = ' '.join(q["text"] for q in item['quotes'])
        item.update(text=text,key=identity(text),stage=names[-1],context=' → '.join(names))
    return clips


def _attach_payments(items, metrics, nearest):
    # Reject ambiguous intervals and overlapping point/bucket sources, then anchor each record once.
    records = metrics.series['orders']
    spans = sorted(set((t,end) for t,end,_ in records if t<end))
    points = [t for t,end,_ in records if t==end]
    invalid = set()
    for i,(t,end) in enumerate(spans):
        if i and spans[i-1][1]>t:
            invalid.update([spans[i-1],(t,end)])
        if bisect_left(points,t)<bisect_left(points,end):
            invalid.add((t,end))
    previous = -1
    for i,(t,end,n) in enumerate(records):
        overlap = previous>t or (i+1<len(records) and records[i+1][0]<end)
        previous=max(previous,end)
        if overlap or (t,end) in invalid or n<=0:
            continue
        clip=nearest(t,180)
        if clip is None or end>min(clip['end']+180,metrics.duration):
            continue
        rec=clip.setdefault('pay',dict(t=t,end=end,count=0,events=0,kind='point' if t==end else 'bucket',
                                       stop=min(clip['end']+180,metrics.duration)))
        rec['count']+=n
        rec['events']+=1


def extract(session):
    own = session["mode"] == "own"
    duration = session["duration"]
    rows = analysis._metric_rows(session["rows"], duration, session["mode"])
    items = _clips(rows,duration)
    if not items:
        return []
    metrics = analysis._Metrics(rows,duration)
    # Fill unlabelled fragments only inside an identified stage on the timeline.
    stages,_ = analysis._segments(rows,duration,metrics)
    starts = [s["t"] for s in stages]
    for clip in items:
        if clip["stage"]=="其他话术":
            i=bisect_right(starts,clip["t"])-1
            if i>=0 and clip["t"]<stages[i]["end"]:
                clip["stage"]=clip["context"]=stages[i]["name"]
    events = _activity(rows,metrics,duration,own,session.get("markers",[]))
    # Use completion order even for overlapping subtitle cues.
    ordered=sorted(items,key=lambda item:(item["end"],item["t"]))
    ends=[item["end"] for item in ordered]

    def nearest(t,seconds):
        i=bisect_right(ends,t)-1
        while i>=0 and ends[i]>=t-seconds:
            if ordered[i]["t"]<t:
                return ordered[i]
            i-=1
        return None

    if own:
        _attach_payments(items,metrics,nearest)
    comments=[]
    for r in rows:
        if not r.get("comment"):
            continue
        comment=dict(t=r["t"],text=mask(r["comment"]))
        comments.append(comment)
        clip=nearest(r["t"],60)
        if not clip:
            continue
        objection=_objection(comment["text"])
        if objection:
            clip.setdefault("objection",objection)
        kind=_intent(comment["text"])
        if kind:
            signal=clip.setdefault(kind,dict(count=0,examples=[]))
            signal["count"]+=1
            if len(signal["examples"])<3:
                signal["examples"].append(comment)

    times=[r["t"] for r in comments]
    starts=[c["t"] for c in items]
    for kind,signals in events.items():
        for e in signals:
            # One representative per activity window. Prefer a preceding or overlapping clip.
            i=bisect_left(starts,e['end'])
            candidates=[c for c in items[bisect_left(starts,e['t']-75):i] if c["end"]>=e["t"]-30]
            if not candidates:
                continue
            clip=min(candidates,key=lambda c:(max(c["t"]-e["t"],e["t"]-c["end"],0),abs(c["t"]-e["t"])))
            if kind in clip:
                continue
            clip[kind]=e
            if kind=="talk":
                e["examples"]=comments[bisect_left(times,e['t']):bisect_left(times,e['end'])][:3]
    return items


def brief(items,rows,mode):
    """Select distinct questions for the operator. Facts only refer to assigned observations."""
    comments=[r for r in rows if r.get('comment') and r.get('quality')!='low']
    chosen=[]
    focus={}
    for kind in ('risk','pay','surge','intent','ask','steady','talk','objection'):
        if mode=='peer' and kind in ('risk','pay','surge','steady'):
            continue
        pool=[c for c in items if c.get(kind) and c not in chosen]
        if pool:
            winner=max(pool,key=lambda c:c[kind].get('count',0) if kind!='objection' else 0)
            chosen.append(winner)
            focus[winner['t']]=kind
    if not chosen and items:
        chosen.append(next((c for c in items if c['stage']!='其他话术'),items[0]))
    result=[]
    for c in chosen[:6]:
        primary=focus.get(c['t'])
        facts, evidence=[],[]
        def event(t,label):
            facts.append(label)
            evidence.append(dict(t=t,text=label))
        if c.get('risk') or c.get('steady'):
            s=c.get("risk") or c["steady"]
            event(s['t'],f"离开强度 {s['count']:.1%}，此前中位数 {s['base']:.1%}")
        if c.get('surge'):
            s=c['surge']
            spend={'zero':'窗口及前 60 秒消耗为零','conflict':'来源与投放信号冲突','unknown':'投流待核','paid':'同期有消耗'}[s['status']]
            event(s['t'],f"{s['end']-s['t']} 秒进入 {s['count']} 人次，此前中位数 {s['base']:g}，{spend}")
        if c.get("talk"):
            s=c['talk']
            event(s['t'],f"互动 {s['count']} 条，此前中位数 {s['base']:g} 条")
        for kind,label in [('intent','报名或购买意向'),('ask','课程咨询')]:
            if c.get(kind):
                facts.append(f"随后 60 秒内有 {c[kind]['count']} 条{label}")
                evidence.extend(c[kind]['examples'][:2])
        if c.get('pay'):
            p=c['pay']
            event(p['t'],f"随后 3 分钟内记录到 {p['count']:g} 单支付"+("（区间记录）" if p['kind']=='bucket' else ""))
        if c.get("objection"):
            facts.append("出现「"+c['objection']+"」提问")
            q=next((r for r in comments if c["end"]<=r['t']<=c["end"]+60 and _objection(r['comment'])==c['objection']),None)
            if q and not any(e['t']==q["t"] for e in evidence):
                evidence.append(dict(t=q['t'],text=mask(q['comment'])))
        if primary=='risk':
            title,role='排查流失','主播'
            reason="离开强度比近期同长度窗口至少高出一倍。先核对进场人群和来源，再检查讲解内容。"
            advice="保持投放条件相近，调整该环节的讲解顺序，对比同长度窗口的离开强度。"
        elif primary=='pay':
            title,role='回看支付前的讲解','运营'
            reason="同时核对前一轮讲解、优惠和下单延迟。支付时间不能证明某句话促成了成交。"
            advice="下场保留这段讲解顺序，对照相同环节讲完后 3 分钟的支付单数和进入人数。"
        elif primary=='surge':
            title,role='检查流量承接','投流'
            reason="推荐分发和较早投放都可能影响进人，窗口内的消耗无法单独确认来源。"
            advice="核查渠道和投放记录，下场同一环节对照进场人次与离开强度。"
        elif primary in ('intent','ask','objection'):
            title,role={'intent':'跟进购买意向','ask':'回应课程咨询','objection':'核对用户顾虑'}[primary],'场控'
            reason="评论代表公开表达，同一位观众可能重复提问。"
            advice="在这个环节提前说明报名步骤，再看 60 秒内是否仍有人追问入口。"
        elif primary in ('steady','talk'):
            title,role=('回看低流失片段' if primary=='steady' else '复用互动方式'),'主播'
            reason="互动指令和观众构成都可能改变表现。"
            advice="下场在相同环节使用这段话，对比同长度窗口的留言量和提问内容。"
        else:
            title,role='核对讲解内容','运营'
            reason="该段有话术记录，缺少可关联的行为证据。"
            advice="标记本段的讲解目标，下场记录提问与回应时间。"
        if primary in ('risk','ask','objection') and c.get("objection") in analysis._TOPICS:
            advice=analysis._TOPICS[c['objection']][1]
        result.append(dict(t=c['t'],end=c['end'],context=c['context'],quotes=c['quotes'],title=title,paidAt=c.get('pay',{}).get('t'),
                           role=role,fact='。'.join(facts) or '仅有讲解内容',reason=reason,advice=advice,
                           evidence=sorted(evidence,key=lambda e:e['t'])))
    return result
