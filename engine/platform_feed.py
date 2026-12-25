"""Local file adapters. No account tokens, login requests or network access."""
import json
from decimal import Decimal
from datetime import datetime
import math
from pathlib import Path

import ingest

PLATFORMS = ('抖音', '快手', '哔哩哔哩', '小红书', '视频号', '小鹅通')
PUBLIC = ('t', 'end', 'text', 'comment', 'online')
TOTALS = ('enters', 'leaves', 'spend', 'orders', 'revenue')
POINT = PUBLIC + TOTALS + ('interval', 'channel', 'quality')
PAYMENT = ('order_id', 'paid_at', 'payment_status', 'amount')


def _read_object(pairs):
    data = {}
    for k, v in pairs:
        if k in data or k.lower() in ('access_token','refresh_token','secret_key','cookie','authorization','app_secret'):
            raise ValueError('JSON 包含重复字段或授权信息。请只提供脱敏业务数据。')
        data[k] = v
    return data


def _validate(rows, keys, required):
    if not isinstance(rows, list):
        raise ValueError('平台数据需要记录列表')
    for row in rows:
        if not isinstance(row, dict) or row.keys() - set(keys) or not required.issubset(row):
            raise ValueError('平台记录有未知字段或缺少必填项，请核对接入样例')
        for name, value in row.items():
            if value is None and name not in required:
                continue
            if name in TOTALS + ('online', 'interval', 'amount', 't', 'end', 'paid_at'):
                if type(value) not in (float, int) or not 0 <= value <= 1e15:
                    raise ValueError('时间和指标须为有效的非负数，金额单位为元')
                if name in ('online','enters','leaves','orders') and int(value) != value:
                    raise ValueError('人数和订单数必须为整数')
            elif not isinstance(value, str) or not value.strip():
                raise ValueError('平台文本和编号请使用非空字符串')
        if row.keys() & set(TOTALS) and not row.get('interval'):
            raise ValueError('区间指标必须提供 interval 秒数')


def read(path, item, platform, start, mode, seen, context):
    if platform not in PLATFORMS:
        raise ValueError('导入平台 JSON 前请选择对应的直播平台')
    try:
        packet = json.loads(Path(path).read_bytes().decode('utf-8-sig'), object_pairs_hook=_read_object)
    except (UnicodeError, json.JSONDecodeError, RecursionError):
        raise ValueError('请提供 UTF-8 编码的完整平台 JSON 文件') from None
    if not isinstance(packet, dict):
        raise ValueError('请核对平台 JSON 文件结构')
    warnings, records = [], []
    origin = platform
    stamp = datetime.fromisoformat(start) if start else None
    if stamp and stamp.tzinfo:
        raise ValueError('请使用本地开播时间')
    offset = float(item.get('offset',0))
    if not math.isfinite(offset) or mode not in ('own','peer'):
        raise ValueError('请检查偏移和复盘模式')

    def append(keys, rows):
        if rows:
            table = [keys] + [[r.get(k) for k in keys] for r in rows]
            records.extend(ingest._table(table, f'{path.name} · {origin}', offset, stamp, mode, seen, warnings))

    if packet.get('format') == 'zhuke.live.v1':
        if packet.get('simulation'):
            raise ValueError('模拟数据请在「平台接入」内运行联调，不能导入为真实场次。')
        if packet.keys() - {'format','platform','session_id','timeline','payments'}:
            raise ValueError('平台 JSON 含未知字段，请按逐刻格式导入。')
        if packet.get('platform') != platform:
            raise ValueError('文件与所选平台不一致，请核对直播平台')
        room = packet.get('session_id')
        if not isinstance(room, str) or not room.strip() or context.setdefault('room',room) != room:
            raise ValueError('请提供同一直播场次的 session_id')
        points, payments = packet.get('timeline',[]), packet.get('payments',[])
        _validate(points, POINT, {'t'})
        _validate(payments, PAYMENT, set(PAYMENT))
        if payments and any('orders' in r or 'revenue' in r for r in points):
            raise ValueError('请勿同时导入订单明细和汇总金额')
        unique = context.setdefault('points',set())
        fresh = []
        for point in points:
            key = (offset, *(point.get(name) for name in POINT))
            if key not in unique:
                fresh.append(point)
                unique.add(key)
        append(POINT, fresh)
        if mode == 'own':
            append(PAYMENT, payments)
    else:
        data = packet.get('data')
        rows = data.get('list') if isinstance(data,dict) else None
        if packet.get('code') != 0 or not isinstance(rows,list) or not rows or not all(isinstance(x,dict) for x in rows):
            raise ValueError('缺少有效的接口返回数据，请核对文件格式和返回码')
        if not stamp:
            raise ValueError('接口记录使用绝对时间，请填写开播时间')
        if platform == '小鹅通' and all('time_stamp' in r and 'is_fill' in r for r in rows):
            origin = '小鹅通 · 直播趋势'
            period = item.get('period')
            accepted = [r for r in rows if r['is_fill'] is False]
            if len(accepted) != len(rows):
                warnings.append('小鹅通趋势中的补点或未知标记已忽略，缺失值未补零。')
            if mode == 'own' and period not in (30,60):
                warnings.append('暂只读取在线人数。请确认进离场统计周期及区间起点。')
            points = []
            for row in accepted:
                point = dict(t=row['time_stamp'],online=row.get('online_user_num'))
                if period in (30,60):
                    point.update(interval=period,enters=row.get('enter_user_num'),leaves=row.get('out_user_num'))
                points.append(point)
            append(POINT, points)
        elif platform == '抖音' and all('doudian_order_id' in r for r in rows):
            if mode != 'own' or item.get('scoped') is not True:
                raise ValueError('仅限自家直播，请先筛选并确认文件只含本场订单')
            origin = '抖音 · 小鹅通公域抖店订单'
            payments = []
            for row in rows:
                if row.get('order_status') not in (105,2,101,3,5):
                    continue
                amount = row.get('pay_amount')
                if type(amount) is not int or amount < 0 or not row.get('doudian_pay_time'):
                    warnings.append('部分抖店订单缺少支付时间或有效分币金额，已忽略。')
                    continue
                payments.append(dict(order_id=row['doudian_order_id'],payment_status='已支付',
                                     paid_at=row['doudian_pay_time'],amount=Decimal(amount)/100))
            append(PAYMENT, payments)
        else:
            raise ValueError('文件与所选平台不一致，或尚未支持该接口格式。请使用逐刻 JSON 或 CSV。')
    return records, warnings
