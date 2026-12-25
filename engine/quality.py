"""Reconcile imported records with on-screen observations in the browser worker."""
import re
from dashboard import SOURCES
from bisect import bisect_left, insort
from collections import defaultdict

from ingest import mask


_BUSINESS = {"enters": "进场人数", "leaves": "离场人数", "orders": "成交订单",
             "revenue": "成交额", "spend": "投放消耗"}
_LABELS = {**_BUSINESS, "bitrate": "推流码率", "fps": "帧率", "dropPct": "丢帧率", "outages": "断流次数",
            "online": "在线人数", "viewers": "观看人数", "text": "字幕"}


def _overlap(samples, t, end):
    # Intervals are half-open. A payment at the right edge belongs to the next window.
    i = bisect_left(samples, (t,))
    if i and samples[i-1][1] > t:
        return samples[i-1]
    if i < len(samples) and (samples[i][0] == t or samples[i][0] < end):
        return samples[i]


def _gaps(samples, duration):
    cursor = 0
    for t, end, _ in samples:
        if t > cursor:
            yield cursor, t
        cursor = end
    if duration and cursor < duration:
        yield cursor, duration


def _clock(t):
    return f"{int(t)//3600:02}:{int(t)//60%60:02}:{int(t)%60:02}"


def _period(row):
    # Match analysis._Metrics for legacy traffic rows without an explicit period.
    if "interval" not in row and any(row.get(k) is not None for k in ("enters", "leaves", "spend")):
        return 30
    return row.get("interval") or 0


def _disputed(rows, keys, duration):
    """Find every disputed export span before choosing any values from it."""
    windows = defaultdict(list)
    for row in rows:
        t = row["t"]
        if (t < 0 or (duration and t > duration) or row.get("quality") == "low"
                or row.get("source") == "画面识别"):
            continue
        if any(row.get(k) is not None for k in keys):
            windows[t, t + _period(row)].append(row)

    invalid = set()
    longest = None
    # At equal starts visit the bucket before any point. The right edge is exclusive.
    for span in sorted(windows, key=lambda s: (s[0], -s[1])):
        t, end = span
        if longest and t < longest[1]:
            invalid.update((longest, span))
        if not longest or end > longest[1]:
            longest = span
        group = windows[span]
        if len(group) < 2:
            continue
        if t == end and "orders" in keys:
            # Order IDs were deduplicated at import. Never join a detached amount by time alone.
            if any(r.get("orders") is None for r in group):
                invalid.add(span)
        elif any(len({r[k] for r in group if r.get(k) is not None}) > 1 for k in keys):
            invalid.add(span)
    return invalid


def _subtitle(spans, t, end, screen):
    # Exported captions can overlap. Store their union for the subsequent OCR pass.
    i = bisect_left(spans, (t,))
    if i and spans[i-1][1] > t:
        i -= 1
    j = i
    while j < len(spans) and spans[j][0] < end:
        if screen:
            return False
        t, end = min(t, spans[j][0]), max(end, spans[j][1])
        j += 1
    spans[i:j] = [(t, end)]
    return True


def reconcile(primary, observations, mode, duration):
    """Prefer exports per field. Only explicit live dashboards may supply timed OCR metrics."""
    if mode not in ("own", "peer"):
        raise ValueError("无效的复盘模式")
    rows, warnings = [], []
    samples, words, points = defaultdict(list), defaultdict(list), {}
    conflicts, references = defaultdict(list), {}
    outside = False
    disputed = {}
    if mode == "own":
        for keys, label in ((("orders", "revenue"), "成交订单与金额"), (("spend",), "投放消耗")):
            spans = _disputed(primary, keys, duration)
            if spans:
                warnings.append(f"{label}有冲突（如 {_clock(min(spans)[0])}），"
                                "已排除所有涉及冲突的记录，不计入统计或归因。")
            for key in keys:
                disputed[key] = spans

    for observed, batch in ((False, primary), (True, observations)):
        for row in batch:
            t = row["t"]
            if t < 0 or (duration and t > duration):
                outside = True
                continue
            source = row.get("source") or ("画面识别" if observed else "导入")
            screen = observed or source == "画面识别"
            monitor = observed and mode == "own" and source.startswith(tuple(s+" · OCR " for s in SOURCES.values()))
            low = row.get("quality") == "low"
            data, ref = {}, {}
            for key in ("online", "viewers", "bitrate", "fps", "dropPct", "outages") if mode == "own" and (not screen or monitor) else ("online",):
                value = row.get(key)
                if value is None:
                    continue
                if (key, t) in points and not low:
                    if points[key, t] != value:
                        conflicts[key].append(_clock(t))
                    continue
                data[key] = value
                if not low:
                    points[key, t] = value

            for key in ("text", "comment"):
                value = (row.get(key) or "").strip()
                if not value:
                    continue
                if screen or mode == "peer":
                    value = mask(value)
                end = row.get("end") or t + 1
                if not low:
                    # OCR scans every two seconds. Do not collapse later repetitions or distinct chats.
                    times = words[key, re.sub(r"[\W_]", "", value).casefold() or value]
                    tolerance = 2 if screen else 0
                    i = bisect_left(times, t - tolerance)
                    if i < len(times) and times[i] <= t + tolerance:
                        continue
                    if key == "text" and not _subtitle(samples[key], t, end, screen):
                        conflicts[key].append(_clock(t))
                        continue
                    insort(times, t)
                data[key] = value
                if key == "text":
                    data.update({k: row[k] for k in ("end", "stage", "asr") if k in row})

            if mode == "own":
                interval = (row.get("interval") or 0) if screen else _period(row)
                end = t + interval
                for key in _BUSINESS:
                    if row.get(key) is None or (not (screen or low) and (t, end) in disputed.get(key, ())):
                        continue
                    value = row[key]
                    previous = _overlap(samples[key], t, end)
                    # Different order IDs can legally share a payment timestamp and amount.
                    payment = not interval and key in ("orders", "revenue") and not (screen or low)
                    if previous and not (payment and previous[0] == previous[1]):
                        if previous != (t, end, value):
                            same = previous[:2] == (t, end)
                            reason = f"已采用 {previous[2]:g}" if same else "区间重叠"
                            reason += f"，画面识别 {value:g} 仅供参考" if screen else f"，跳过 {value:g}"
                            conflicts[key].append(f"{_clock(t)}，{reason}")
                        continue
                    reference = (screen and not monitor) or low
                    if reference:
                        token = key, t, end
                        if token in references:
                            if references[token] != value:
                                conflicts[key].append(_clock(t))
                            continue
                        references[token] = value
                        ref[key] = value
                    else:
                        insort(samples[key], (t, end, value))
                        data[key] = value
                    if interval:
                        (ref if reference else data)["interval"] = interval
                if row.get("channel") and not screen:
                    data["channel"] = row["channel"]
            if data:
                if low:
                    data["quality"] = "low"
                rows.append(dict(t=t, source=source, **data))
            if ref:
                rows.append(dict(t=t, source=source, quality="low", **ref))

    if outside:
        warnings.append("已跳过录像时间范围外的记录，请核对偏移。")
    for key, times in conflicts.items():
        warnings.append(f"{_LABELS[key]}有 {len(times)} 处冲突（如 {times[0]}），"
                        "优先采用导入记录，重叠部分不重复统计。")
    # Without a recording, compare against the last known timestamp, never an assumed extra bucket.
    horizon = duration or max((max(r["t"] + r.get("interval", 0), r.get("end") or 0) for r in rows), default=0)
    for key, label in _BUSINESS.items():
        spans = [s for s in samples[key] if s[1] > s[0]]
        if spans:
            if duration and spans[-1][1] > duration:
                warnings.append(f"{label}有区间超出录像时长，未按比例拆分，请核对时间偏移。")
            gaps = list(_gaps(spans, horizon))
            if gaps:
                a, b = gaps[0]
                warnings.append(f"{label}有 {len(gaps)} 处区间缺口（如 {_clock(a)}–{_clock(b)}），未补零。")
    if references:
        names = "、".join(dict.fromkeys(_LABELS[k] for k, _, _ in references))
        warnings.append(f"{names}含低置信度读数，仅供核对，不计入统计。")
    return sorted(rows, key=lambda row: row["t"]), warnings
