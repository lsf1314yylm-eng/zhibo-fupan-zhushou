import csv
import html
import io
import math
import re
import unicodedata
from collections import defaultdict
from datetime import datetime, time, timedelta
from decimal import Decimal
from pathlib import Path


_ALIASES = {
    "bitrate": "推流码率 码率 码率(kbps) 码率(kbit/s) 推流码率(kbps) bitratekbps bitrate(kbps)",
    "fps": "帧率 推流帧率 视频帧率 帧率(fps) 推流帧率(fps)",
    "dropPct": "丢帧率 丢帧率(%) 丢帧百分比 droppct droppedframespct",
    "outages": "断流次数 断流事件 断流次数(次) disconnects",
    "t": ("time timestamp datetime seconds elapsed start starttime 时间 时间戳 开始 开始时间 相对时间 直播时间 开播时长 秒数 秒 时间秒 "
          "时间点 统计时间 数据时间 采样时间 采集时间 记录时间 起始时间 统计开始时间 统计起始时间 区间开始 区间开始时间 "
          "时段开始时间 直播相对时间 开播后时长 开播后秒数 评论时间 弹幕时间 发送时间 发言时间"),
    "end": "endtime 结束 结束时间",
    "interval_end": "区间结束 区间结束时间 统计结束时间 时段结束时间",
    "interval": "duration 周期 间隔 区间时长 统计周期 统计间隔 时间间隔 时长 统计时长 区间秒数 统计粒度 采样间隔 时段时长",
    "text": "speech transcript subtitle 口播 口播文本 口播内容 话术 讲解 字幕 文本 转写内容",
    "comment": "chat message 评论 评论内容 弹幕 弹幕内容 留言 消息 评论文本 弹幕文本 发言内容 消息内容 留言内容 直播间评论",
    "nickname": "username 昵称 用户昵称 用户名 评论用户昵称 评论人昵称 观众昵称",
    "user_id": "uid 用户id 用户编号 账号",
    "online": ("concurrent 在线 在线人数 当前在线 当前在线人数 实时在线人数 实时在线 在线观众 在线观众数 实时在线观众数 "
               "当前在线观众数 在线用户数 直播间在线人数 直播间实时在线人数"),
    "enters": ("entries enter 进入 进房 进房数 进入人数 进房人数 进场人数 进入人次 进房人次 进场人次 进房用户数 "
               "进入直播间人数 进入直播间人次 直播间进入人数 直播间进房人数 进直播间人数"),
    "leaves": ("exits leave 离开 离房数 离开人数 离房人数 离场人数 流失人数 离开人次 离场人次 离房人次 "
               "离开直播间人数 离开直播间人次 直播间离开人数 直播间离房人数 退出人数 退出直播间人数"),
    "orders": "ordercount 订单 订单数 成交单数 成交订单数 支付订单数 支付单数 成交笔数 付款订单数 支付订单量 成交订单量 直播成交订单数",
    "revenue": "gmv sales 成交金额 成交额 销售额 支付金额 收入 成交gmv 支付gmv 直播成交金额 直播成交额 直播成交gmv 支付额",
    "spend": "cost adspend 消耗 花费 投放消耗 投流消耗 广告消耗 投放金额 广告花费 投放花费 投流花费 消耗金额 广告消耗金额 千川消耗 投流金额",
    "viewers": "uniqueviewers 观看人数 去重观看人数 观看用户数 直播间观看人数 观看用户数(去重) 观看人数(去重)",
    "channel": "trafficchannel 渠道 流量渠道 流量来源 来源渠道 进房来源 流量来源渠道",
    "quality": "质量 数据质量 置信度",
    "order_id": ("orderno ordernumber 订单号 订单编号 订单id 主订单号 主订单编号 主订单id 平台订单号 商户订单号 "
                 "商家订单号 交易订单号 商品订单号"),
    "sub_id": "子订单号 子订单编号 子订单id",
    "sub_paid_at": "子订单支付时间 子订单付款时间 子订单支付成功时间",
    "sub_payment_status": "子订单支付状态 子订单付款状态 子订单状态",
    "sub_amount": "子订单实付金额 子订单实付 子订单支付金额 子订单付款金额 子订单金额",
    "paid_at": "paymenttime paidtime 支付时间 付款时间 支付成功时间 付款成功时间 支付完成时间 付款完成时间 订单支付时间 订单付款时间 买家付款时间",
    "status": "orderstatus 订单状态 交易状态 状态",
    "payment_status": "支付状态 付款状态 订单支付状态 订单付款状态",
    "paid_flag": "是否支付 是否付款 是否已支付 是否已付款",
    "amount": "paidamount 实付 实付金额 付款金额 实际支付金额 实际付款金额 订单实付金额 买家实付金额 用户实付金额 买家实付 订单实付",
    "order_amount": "订单金额",
}
_FIELDS = {alias: key for key, names in _ALIASES.items()
           for alias in [key.replace("_", ""), *names.split()]}
_BUCKETS = ("enters", "leaves", "orders", "revenue", "spend")
_PAID = {"paid", "已支付", "支付成功", "已付款", "付款成功", "交易成功", "已完成", "已成交",
         "支付完成", "付款完成", "交易完成", "订单完成"}


def mask(text: str) -> str:
    text = re.sub(r"[\w.+-]{1,64}@[\w.-]+\.\w+|[@＠][\w.-]+", "[已隐藏]", text)
    text = re.sub(r"\+?\d(?:[ ()-]*\d){6,}[Xx]?", "[已隐藏]", text)
    text = re.sub(
        r"(?i)(?:用户(?:名|编号|id)|昵称|账号|微信号?|订单号|抖音号|(?<![a-z])(?:uid|user_?id|id|qq|vx))"
        r"(?:[ \t]*[:：=][ \t]*[\w.-]+|[ \t]*[a-z0-9_.-]+)", "[已隐藏]", text)
    return text


def _field(value):
    name = unicodedata.normalize("NFKC", str(value)).lower().strip()
    name = re.sub(r"[\s_-]", "", name)
    if name.endswith("(分钟)") and _FIELDS.get(name[:-4]) == "interval":
        return "interval_minutes"
    name = re.sub(r"\((?:秒|元|人|人次|单|笔|条|s|sec|seconds)\)$", "", name)
    name = re.sub(r"^(t|time|elapsed|start|end|interval|duration)(?:s|sec|seconds)$", r"\1", name)
    base = re.sub(r"^(?:累计|累积|cumulative|cum|total)|(?:累计|cumulative|cum|total)$", "", name)
    key = _FIELDS.get(base)
    return "cum_" + key if base != name and key in _BUCKETS else key


def _seconds(value, start):
    if isinstance(value, timedelta):
        return value.total_seconds()
    if isinstance(value, time):
        return value.hour * 3600 + value.minute * 60 + value.second + value.microsecond / 1e6
    raw = str(value).strip()
    if re.fullmatch(r"\d{4}[-/]\d{1,2}[-/]\d{1,2}[ T].+", raw):
        if start is None:
            raise ValueError
        stamp = datetime.fromisoformat(raw.replace("/", "-"))
        if stamp.tzinfo:
            raise ValueError
        return (stamp - start).total_seconds()
    match = re.fullmatch(r"(?:(\d+):)?([0-5]?\d):([0-5]?\d(?:[.,]\d+)?)", raw)
    if match:
        hours, minutes, seconds = match.groups()
        return int(hours or 0) * 3600 + int(minutes) * 60 + float(seconds.replace(",", "."))
    number = float(raw)
    if not math.isfinite(number):
        raise ValueError
    return number


def _number(value, key, warnings, line):
    raw = str(value).strip().lstrip("¥￥")
    if key == "dropPct":
        raw = raw.removesuffix("%").removesuffix("％").strip()
    if re.fullmatch(r"(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?", raw):
        number = float(raw.replace(",", ""))
        if (math.isfinite(number) and (key != "dropPct" or number <= 100)
                and (key in ("spend", "revenue", "bitrate", "fps", "dropPct") or number.is_integer())):
            return number
    warnings.append(f"第{line}行有无效数值，已忽略该项")


def _subtitles(data, source, offset, warnings):
    blocks = re.split(r"\n[ \t]*\n+", data.replace("\r\n", "\n").replace("\r", "\n").strip())
    for index, block in enumerate(blocks, 1):
        lines = block.splitlines()
        if not lines or re.match(r"^(WEBVTT|NOTE|STYLE|REGION)(?:\s|$)", lines[0]):
            continue
        if "-->" not in lines[0]:
            lines.pop(0)
        try:
            left, right = lines[0].split("-->")
            t = _seconds(left, None) + offset
            end = _seconds(right.split()[0], None) + offset
            text = html.unescape(re.sub(r"<[^>]+>", "", "\n".join(lines[1:]))).strip()
            if end <= t or not text:
                raise ValueError
        except (ValueError, IndexError):
            warnings.append(f"第{index}段字幕无效，已跳过")
            continue
        yield dict(t=t, end=end, text=text, source=source)


def _deltas(counters, source, offset, warnings):
    buckets = defaultdict(dict)
    for (channel, key), values in counters.items():
        samples = sorted((t, n) for t, n in values.items() if n is not None)
        if samples and (len(samples) == 1 or samples[0][0] > offset):
            warnings.append("缺少更早的累计基线，首个采样值不计入增量")
        for (t, before), (end, after) in zip(samples, samples[1:]):
            if after < before:
                warnings.append("累计值下降，已跳过该区间并重新建立基线")
            else:
                buckets[t, end, channel][key] = float(Decimal(str(after)) - Decimal(str(before)))
    for (t, end, channel), metrics in buckets.items():
        if channel:
            metrics["channel"] = channel
        yield dict(t=t, interval=end - t, source=source, **metrics)


def _order(cells, status_field, seen, warnings, line):
    order_id = str(cells.get("order_id", "")).strip()
    if not order_id or status_field not in cells:
        warnings.append(f"第{line}行缺失订单号或支付状态，已忽略订单")
        return {}
    status = str(cells[status_field]).strip().lower()
    paid = status in _PAID or (status_field == "payment_status" and status == "成功")
    if status_field == "paid_flag":
        paid = status in {"1", "true", "是", "已支付", "已付款"}
    if not paid or order_id in seen:
        return {}
    seen.add(order_id)
    data = {"orders": 1}
    amount = cells.get("amount", cells.get("revenue", cells.get("order_amount")))
    if amount is not None:
        revenue = _number(amount, "revenue", warnings, line)
        if revenue is not None:
            data["revenue"] = revenue
    return data


def _observation(cells, t, start, offset, mode, warnings, line):
    data = {}
    if "text" in cells:
        data["text"] = str(cells["text"]).strip()
        if "end" in cells:
            try:
                end = _seconds(cells["end"], start) + offset
                if end <= t:
                    raise ValueError
                data["end"] = end
            except ValueError:
                warnings.append(f"第{line}行结束时间无效，已忽略结束时间")
    if "comment" in cells:
        comment = str(cells["comment"]).strip()
        for key in ("nickname", "user_id"):
            if key in cells:
                comment = comment.replace(str(cells[key]).strip(), "[已隐藏]")
        if not re.match(r"^(?:今天|明天|今晚|明晚|早上|上午|中午|下午|晚上)?\s*(?:[01]?\d|2[0-3])[:：][0-5]\d(?!\d)", comment):
            comment = re.sub(r"^[^:：\n]{1,24}[:：]\s*(?=\S)", "", comment)
        data["comment"] = mask(comment)
    for key in ("online", "viewers", "bitrate", "fps", "dropPct", "outages") if mode == "own" else ("online",):
        if key in cells:
            number = _number(cells[key], key, warnings, line)
            if number is not None:
                data[key] = number
    return data


def _period(cells, t, start, offset):
    end = cells.get("interval_end", cells.get("end") if "text" not in cells else None)
    span = _seconds(end, start) + offset - t if end is not None else None
    raw = cells.get("interval_minutes", cells.get("interval"))
    if raw is None:
        return span if span is not None else 30
    unit = re.fullmatch(r"(\d+(?:\.\d+)?)\s*(秒|分钟)", str(raw).strip())
    if unit:
        interval = float(unit[1]) * (60 if unit[2] == "分钟" else 1)
    else:
        interval = _seconds(raw, None) * (60 if "interval_minutes" in cells else 1)
    if span is not None and not math.isclose(span, interval):
        raise ValueError
    return interval


def _metrics(cells, t, start, offset, warnings, line):
    metrics = {}
    for key in _BUCKETS:
        if key in cells:
            number = _number(cells[key], key, warnings, line)
            if number is not None:
                metrics[key] = number
    if not metrics:
        return {}
    try:
        interval = _period(cells, t, start, offset)
        if not math.isfinite(interval) or interval <= 0:
            raise ValueError
    except ValueError:
        warnings.append(f"第{line}行区间无效，已忽略区间指标")
        return {}
    return dict(interval=interval, **metrics)


def _table(records, source, offset, start, mode, seen, warnings, *, mapping=None, columns=None):
    records = iter(records)
    names = [str(cell).strip() if cell is not None else '' for cell in next(records, ())]
    fields = [_field(name) for name in names]
    if mapping:
        for i, name in enumerate(names):
            if name not in mapping:
                continue
            target = mapping[name]
            if target and target not in _ALIASES and target not in {'cum_'+k for k in _BUCKETS}:
                raise ValueError('无效的列匹配')
            fields[i] = target or None
        if any(k and fields.count(k)>1 for k in mapping.values()):
            raise ValueError('多列匹配了同一指标，请只保留一列')
    if columns is not None:
        columns.update({name:key for name,key in zip(names,fields) if name})
    mixed = "sub_id" in fields and "order_id" in fields
    skip_orders = False
    require_child_amount = mixed and not {"sub_paid_at", "sub_payment_status"}.issubset(fields)
    if "sub_id" in fields:
        if mixed:
            # A repeated parent total must never be charged to every child.
            fields = [None if k in ("amount", "order_amount", "revenue") else k for k in fields]
            skip_orders = (require_child_amount and "sub_amount" not in fields) or fields.count("sub_id") != 1
        for child, target in (("sub_id", "order_id"), ("sub_paid_at", "paid_at"),
                              ("sub_payment_status", "payment_status"), ("sub_amount", "amount")):
            if child in fields:
                fields = [None if k == target else k for k in fields]
                fields[fields.index(child)] = target
    status = next((k for k in ("payment_status", "paid_flag", "status") if k in fields), None)
    if mixed and mode == "own":
        skip_orders = skip_orders or not status or not {"t", "paid_at"}.intersection(fields)
        if skip_orders:
            warnings.append("同时存在主订单号和子订单号，缺少可核对的子订单支付明细，已跳过订单。")
        else:
            warnings.append("同时存在主订单号和子订单号，按已支付的子订单号去重，仅采用子订单金额。")
    if "t" not in fields and "paid_at" not in fields:
        warnings.append("缺少时间列，已跳过此表")
        return
    counters = defaultdict(dict)
    detail = bool(status or "order_id" in fields or "paid_at" in fields)
    if not detail and "orders" in fields and "revenue" not in fields and "amount" in fields:
        fields[fields.index("amount")] = "revenue"
    detail = detail or ("orders" not in fields and ("amount" in fields or "order_amount" in fields))
    payment_time = "paid_at" if "paid_at" in fields else "t"
    cumulative = []
    for key in _BUCKETS:
        if "cum_" + key in fields and mode == "own":
            if key in fields:
                warnings.append("已有区间列，忽略同名累计列")
            else:
                cumulative.append(key)
    for line, values in enumerate(records, 2):
        cells = {k: v for k, v in zip(fields, values) if k and v is not None and str(v).strip()}
        if not cells:
            continue
        channel = str(cells.get("channel", "")).strip()
        low = str(cells.get("quality", "ok")).strip().lower() not in {"ok", "正常", "高"}
        meta = {"source": source}
        if mode == "own" and channel:
            meta["channel"] = channel
        if low:
            meta["quality"] = "low"
        if mode == "own" and detail and not low and not skip_orders:
            try:
                paid = _seconds(cells.get(payment_time), start) + offset
            except ValueError:
                warnings.append(f"第{line}行支付时间无效，请检查时间及开播时间")
            else:
                if require_child_amount and "amount" not in cells:
                    warnings.append(f"第{line}行缺失子订单金额，已跳过该订单。")
                else:
                    order = _order(cells, status, seen, warnings, line)
                    if order:
                        yield dict(t=paid, **meta, **order)
        if detail and not cells.keys() & {"online", "viewers", "text", "comment"}:
            continue
        try:
            t = _seconds(cells.get("t"), start) + offset
        except ValueError:
            warnings.append(f"第{line}行时间无效，绝对时间需提供开播时间，已跳过")
            continue
        data = _observation(cells, t, start, offset, mode, warnings, line)
        if mode == "own" and not detail:
            data.update(_metrics(cells, t, start, offset, warnings, line))
        if data:
            yield dict(t=t, **meta, **data)
        if low or detail:
            continue
        for key in cumulative:
            if "cum_" + key not in cells:
                warnings.append(f"第{line}行累计值缺失，未补零")
                continue
            number = _number(cells["cum_" + key], key, warnings, line)
            if number is None:
                continue
            samples = counters[channel, key]
            if t in samples and samples[t] != number:
                warnings.append(f"第{line}行累计时间重复且数值冲突，已忽略该时刻")
                number = None
            samples[t] = number
    yield from _deltas(counters, source, offset, warnings)


def read_file(path, offset=0, start="", mode="own", seen_orders=None, *, mapping=None, columns=None):
    path = Path(path)
    suffix = path.suffix.lower()
    if mode not in ("own", "peer"):
        raise ValueError("无效的复盘模式")
    try:
        offset = float(offset)
        if start and not re.match(r"\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}", start):
            raise ValueError
        start = datetime.fromisoformat(start) if start else None
        if not math.isfinite(offset) or (start and start.tzinfo):
            raise ValueError
    except ValueError:
        raise ValueError("请检查偏移秒数及本地开播时间") from None
    rows, warnings = [], []
    args = (offset, start, mode, seen_orders if seen_orders is not None else set(), warnings)
    if suffix == ".xlsx":
        from openpyxl import load_workbook

        book = load_workbook(path, read_only=True, data_only=True, keep_links=False)
        try:
            for sheet in book.worksheets:
                rows.extend(_table(sheet.values, f"{path.name}#{sheet.title}", *args, mapping=mapping, columns=columns))
        finally:
            book.close()
    elif suffix in (".csv", ".srt", ".vtt"):
        raw = path.read_bytes()
        try:
            data = raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            data = raw.decode("gb18030")
        if suffix == ".csv":
            rows.extend(_table(csv.reader(io.StringIO(data)), path.name, *args, mapping=mapping, columns=columns))
        else:
            rows.extend(_subtitles(data, path.name, offset, warnings))
    else:
        raise ValueError("仅支持 CSV、XLSX、SRT 和 VTT 文件")
    if not rows:
        warnings.append("没有可用的导入记录")
    return sorted(rows, key=lambda row: row["t"]), warnings
