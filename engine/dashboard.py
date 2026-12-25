"""Local, role-scoped OCR for explicitly shared live dashboards."""
from collections import defaultdict
import re
import unicodedata

SOURCES = {"dashboard": "直播后台", "ads": "投流后台", "stream": "技术推流"}
LABELS = {
    "enters": "进入人数|进入人次|进房人数|进房人次|进场人数|进场人次|进入|进房|进场",
    "leaves": "离开人数|离开人次|离场人数|离场人次|离开|离场",
    "orders": "支付订单数|支付单数|支付订单|成交订单数|成交订单|成交单数",
    "revenue": "支付金额|成交金额|成交额|销售额",
    "spend": "广告消耗|投放消耗|投流消耗|消耗|花费",
}
NUMBER = r"(?:\d{1,3}(?:,\d{3})+|\d{1,10})"
DECIMAL = NUMBER + r"(?:\.\d{1,2})?"
WINDOW = r"(?:(累计|总计|本场累计)|(?:最近|过去|近)(30秒|60秒|1分钟))"
GAUGES = (
    ("bitrate", rf"(?:视频码率|推流码率|码率|比特率|bitrate)?:?({DECIMAL})(kbps|kb/s|kbit/s|mbps|mb/s|mbit/s)", 1000000),
    ("fps", rf"(?:帧率|fps):?({DECIMAL})(?:fps|帧/秒)?", 240),
    ("fps", rf"({DECIMAL})fps", 240),
    ("dropPct", rf"(?:丢帧率|丢帧|掉帧率|droppedframes)(?:\(网络\))?:?(?:{NUMBER}\(({DECIMAL})%\)|({DECIMAL})%)", 100),
    ("outages", rf"断流次数:?({NUMBER})次?", 100000),
)


def _parse(s, role):
    if role == "stream":
        for key, pattern, limit in GAUGES:
            match = re.fullmatch(pattern, s, re.I)
            if not match:
                continue
            value = float((match[1] or match[2]).replace(",", ""))
            if key == "bitrate":
                if "B/" in match[2]:
                    return
                if match[2].lower().startswith("m"):
                    value *= 1000
            if value <= limit:
                return key, value, 0
        return
    if role == "dashboard":
        m = re.fullmatch(rf"(?:当前|实时)?在线(?:人数|观众)?(?:\(人\))?:?({NUMBER})人?", s)
        if m:
            return "online", int(m[1].replace(",", "")), 0
    for key, names in LABELS.items():
        if (role == "ads") != (key == "spend"):
            continue
        money = key in ("spend", "revenue")
        suffix = "单" if key == "orders" else "人次|人"
        number = rf"(?:\(元\))?:?¥?({DECIMAL})元?" if money else rf":?({NUMBER})(?:{suffix})?"
        m = re.fullmatch(WINDOW + rf"(?:{names})" + number, s)
        if m:
            value = (float if money else int)(m[3].replace(",", ""))
            return key, value, -1 if m[1] else (30 if m[2] == "30秒" else 60)


def _read(lines, role):
    # Card layouts can put a number just below its title or on its right.
    items = []
    for line in lines:
        s = unicodedata.normalize("NFKC", line["text"]).strip()
        if line["score"] >= .92 and s and not re.search(r"\d\s+\d", s):
            items.append((re.sub(r"\s+", "", s), line["box"]))
    for s, (x, y, right, bottom) in items:
        metric = _parse(s, role)
        if metric:
            yield metric
            continue
        if not re.match(r"(?:当前|实时|在线|累计|总计|本场|近|最近|过去|帧率|断流|丢帧|FPS|码率|推流码率)", s, re.I):
            continue
        h = bottom - y
        for number, (l, top, r, b) in items:
            if not re.match(r"^¥?\d", number):
                continue
            below = bottom - h*.15 <= top <= bottom + h*1.5 and max(x,l) < min(right,r)
            beside = right <= l <= right + h*3 and max(y,top) < min(bottom,b)
            if below or beside:
                metric = _parse(s + number, role)
                if metric:
                    yield metric


def observe(lines, role, mode, t, state):
    """Keep only unambiguous readings. Never prorate an incomplete 30 s interval."""
    if mode != "own" or role not in SOURCES or t < 0 or t <= state.get("last", -1):
        return []
    if role != "stream" and t % 30:
        return []
    state["last"] = t
    values = defaultdict(set)
    for key, value, span in _read(lines, role):
        values[key].add((value, span))
    previous = state.get("totals", {})
    state["totals"] = {}
    until = state.setdefault("until", {})
    rows = []
    for key, readings in values.items():
        if len(readings) != 1:
            continue
        value, span = readings.pop()
        basis = "画面读数"
        if span == -1:
            state["totals"][key] = [t, value]
            last, base = previous.get(key, (None, None))
            if last is None or last + 30 != t or value < base:
                continue
            value, span, basis = round(value - base, 2), 30, "累计差分"
        start = t - span
        if start < until.get(key, 0):
            continue
        row = {"t": start, key: value, "source": SOURCES[role] + " · OCR " + basis}
        if span:
            row["interval"] = span
            until[key] = t
        rows.append(row)
    return rows
