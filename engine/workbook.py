"""Per-session XLSX. Cells contain observations, never user-supplied formulas."""
from io import BytesIO
from math import ceil
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
import analysis


def export(session):
    book = Workbook()
    book.remove(book.active)
    book.properties.creator = "逐刻"
    header = PatternFill("solid", fgColor="15576A")
    light = PatternFill("solid", fgColor="EFF7F6")
    bold = Font(name="微软雅黑", size=10, bold=True, color="FFFFFF")
    body = Font(name="微软雅黑", size=10, color="19354B")
    def sheet(title, labels, widths, lines):
        page = book.create_sheet(title)
        page.sheet_view.showGridLines = False
        page.freeze_panes = "A2"
        for i, width in enumerate(widths,1):
            page.column_dimensions[get_column_letter(i)].width = width
        page.append(labels)
        for line in lines:
            page.append([ILLEGAL_CHARACTERS_RE.sub("",v)[:32767] if isinstance(v,str) else v for v in line])
        for i, cells in enumerate(page.iter_rows(),1):
            page.row_dimensions[i].height = 27 if i==1 else 34
            for c,label in zip(cells,labels):
                if isinstance(c.value,str):
                    c.data_type = "s"
                if i==1 or i%2==0:
                    c.fill = header if i==1 else light
                c.font = bold if i==1 else body
                c.alignment = Alignment(vertical="center",wrap_text=True)
                if i>1 and isinstance(c.value,(float,int)):
                    if label in ("开始","结束","时间"):
                        c.number_format = "[hh]:mm:ss"
                    elif "强度" in label:
                        c.number_format = "0.00%"
                    elif "元" in label or "/" in label:
                        c.number_format = "#,##0.00"
        page.auto_filter.ref = page.dimensions

    own = session["mode"]=="own"
    report = session["report"]
    s = report["summary"]
    d = session["duration"]
    mode = "自家直播" if own else "同行公开"
    overview = [("场次",session["title"]),("平台",session["platform"]),("模式",mode),
                ("开播时间",session.get("start")),("时长（秒）",d),("峰值在线",s.get("peak"))]
    if own:
        overview += [("累计观看",s.get("viewers")),("支付订单",s.get("orders")),("支付金额（元）",s.get("revenue")),
                     ("投流消耗（元）",s.get("spend")),("支付 / 消耗",s.get("roi")),
                     ("计算口径","支付金额除以同期消耗，未扣成本。每单消耗为同期消耗除以订单数，不能证明广告归因。"),
                     ("离开强度","离开人次除以期初在线与进入人次之和。只有起点和终点均有读数时计算净变化。")]
    overview += [("空白值","未采集、无法拆分或口径不足。不同时间跨度的工作表不可相加。"),
                 ("时间","从开播起算。区间左闭右开，最后一段含终点事件。表内不包含低可信记录和私人笔记。")]
    sheet("经营概览",["指标","本场结果与口径"],[24,82],overview)
    rows = analysis._metric_rows(session["rows"], d, session["mode"])
    metrics = analysis._Metrics(rows,d)
    def windows(step):
        for t in range(0,ceil(d),step):
            end = min(t+step,d)
            yield t/86400,end/86400,metrics.window(t,end)
    def ratio(a,b):
        return a/b if a is not None and b else None
    if own:
        sheet("投流明细",["开始","结束","进入人次","离开人次","净变化","消耗（元）","订单数","支付（元）","支付 / 消耗","每单消耗（元）","每次进场消耗（元）","离开强度","流量来源"],
              [13,13,13,13,12,15,11,15,16,19,22,15,28],
              ((a,b,m["enters"],m["leaves"],m["net"],m["spend"],m["orders"],m["revenue"],ratio(m["revenue"],m["spend"]),
                ratio(m["spend"],m["orders"]),ratio(m["spend"],m["enters"]),m["rate"],m["channel"]) for a,b,m in windows(60)))
    def operations(step):
        pos = 0
        for a,b,m in windows(step):
            t=m["t"]
            stop=min(t+step,d)
            content=[]
            while pos<len(rows) and (rows[pos]["t"]<stop or stop==d):
                if rows[pos].get("text"):
                    content.append(rows[pos]["text"])
                pos+=1
            stages="、".join(dict.fromkeys(r["name"] for r in report["stages"] if r["t"]<stop and r["end"]>t))
            line=[a,b,m["online"],m["net"],m["comments"],stages," ".join(content)]
            if own:
                line.extend(m[k] for k in ("enters","leaves","orders","revenue","spend","rate","channel"))
            yield line
    for title,step in [("运营明细",60),("30秒明细",30)]:
        extra = ["进入人次","离开人次","订单数","支付（元）","消耗（元）","离开强度","流量来源"] if own else []
        sheet(title,["开始","结束","在线人数","净变化","评论条数","销售环节","主播原话"]+extra,
              [13,13,13,12,12,23,62]+([13,13,11,15,15,15,26] if own else []),operations(step))
    sheet("原话与评论",["时间","类型","内容","来源"],[14,12,88,20],
          ((r["t"]/86400,label,r[key],r.get("source","公开记录")) for r in rows for key,label in [("text","主播"),("comment","评论")] if r.get(key)))
    if own:
        sheet("投放与支付记录",["时间","周期（秒）","来源渠道","消耗（元）","订单数","支付（元）","数据来源"],[14,16,24,15,13,15,30],
              ((r["t"]/86400,r.get("interval"),r.get("channel"),r.get("spend"),r.get("orders"),r.get("revenue"),r.get("source"))
               for r in rows if any(r.get(k) is not None for k in ("spend","revenue","orders"))))
    sheet("复盘行动",["时间","跟进角色","观察事实","待核判断","下场建议"],[14,14,42,44,55],
          ((r["t"]/86400,r["role"],r["fact"],r["reason"],r["advice"]) for r in report["findings"]))
    buf=BytesIO()
    book.save(buf)
    return buf.getvalue()
