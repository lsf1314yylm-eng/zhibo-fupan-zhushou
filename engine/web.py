"""Runs in the browser worker. Keep the desktop engine's public data boundaries."""
import json
from pathlib import Path
import analysis
import ingest
import platform_feed
import topics
import video
import quality
import zipfile

def parse(p):
    rows, messages, seen = [], [], set()
    columns, context = [], {}
    for i, item in enumerate(p["files"]):
        path = Path("data"+str(i)+Path(item["path"]).suffix.lower())
        if path.suffix == ".xlsx":
            with zipfile.ZipFile(path) as xlsx:
                if sum(x.file_size for x in xlsx.infolist()) > 128*1024**2:
                    raise ValueError("表格解压后过大，请另存成 CSV 再导入")
        columns.append({})
        if path.suffix == ".json":
            part, warnings = platform_feed.read(path,item,p.get("platform"),p.get("start",""),p["mode"],seen,context)
        else:
            part, warnings = ingest.read_file(path,item["offset"],p.get("start",""),p["mode"],seen,
                                              mapping=item.get("mapping"),columns=columns[-1])
        for r in part:
            r["source"]=r["source"].replace(path.name,item["path"],1)
        rows.extend(part)
        messages.extend(warnings)
    return dict(rows=rows,warnings=messages[:10],columns=columns)

def finalize(p):
    mode=p["mode"]
    duration=p.get("duration")
    rows,checks=quality.reconcile(p["rows"],p.get("observations",[]),mode,duration)
    if not duration:
        if not rows:
            raise ValueError("没有可用记录，请核对表头和时间，或导入带声音的录像")
        duration=max(max(r["t"]+(r.get("interval") or 0),r.get("end",0)) for r in rows)
        interval_end=any(r.get("interval") and r["t"]+r["interval"]==duration for r in rows)
        extend={"text","orders","revenue"} if interval_end else {"text","orders","revenue","comment"}
        if duration<=0 or any(r["t"]==duration and extend.intersection(r) for r in rows):
            duration+=30
    if not 0<duration<=86400:
        raise ValueError("时长应在 24 小时内，请检查时间格式和偏移")
    warnings=p.get("warnings",[])+checks
    if p.get("preview"):
        return dict(rows=rows,duration=duration,warnings=warnings)
    corrections={(e['t'],e['source'],e['before']):e['after'] for e in p.get('edits',[])}
    for row in rows:
        if row.get('text'):
            fixed=corrections.get((row['t'],row.get('source'),row['text']))
            if fixed:
                row['originalText']=row['text']
                row['text']=fixed
                row.pop('stage',None)
    if any(r["t"]<0 or r["t"]>duration for r in rows):
        warnings.append("已跳过录像时间范围外的记录，请核对偏移。")
    rows=sorted((r for r in rows if 0<=r["t"]<=duration),key=lambda r:r["t"])
    if not any(r.get("text") for r in rows):
        warnings.append("还没有可用话术，可在补传与校准中添加字幕。")
    return rebuild(dict(rows=rows,duration=duration,mode=mode,markers=p.get("markers",[]),
                        warnings=list(dict.fromkeys(warnings))))


def rebuild(p):
    rows,duration,mode=p['rows'],p['duration'],p['mode']
    if mode=="peer":
        for row in rows:
            for key in ("text","comment","originalText"):
                if row.get(key):
                    row[key]=ingest.mask(row[key])
    items=topics.extract(p)
    briefs=topics.brief(items,rows,mode)
    report=analysis.analyze(rows,duration,mode,30)
    report['findings'][:0]=[{k:b[k] for k in ('t','role','fact','reason','advice')} for b in briefs if b['evidence']]
    return dict(rows=rows,duration=duration,report=report,items=items,briefs=briefs,warnings=p.get('warnings',[]))

def run(raw):
    p=json.loads(raw)
    a=p['action']
    if a=='workbook':
        import workbook,base64
        return base64.b64encode(workbook.export(p)).decode('ascii')
    if a=='parse':
        return parse(p)
    if a=='mask':
        return ingest.mask(p['text'])
    if a=='screen':
        return video.screen(p["frames"],p["mode"],p.get("live",False))
    if a=='window':
        state=p['state']
        rows=video.screen([p['frame']],p['mode'],True,state)
        return dict(rows=rows,state=state)
    if a=='prompts':
        return video.prompts(p["rows"],p["report"],p["items"],p["mode"])
    if a=='accept':
        insights=video.accept(p["rows"],p["jobs"],p["answers"])
        return dict(**rebuild(p),insights=insights)
    if a=='rebuild':
        return rebuild(p)
    if a=='preview':
        return finalize(dict(**p,preview=True))
    if a=='finalize':
        return finalize(p)
    if a=='range':
        return analysis.window(p['rows'],p['duration'],p['mode'],p['t'],p['end'])
    if a=='report':
        return analysis.analyze(p['rows'],p['duration'],p['mode'],p['step'])
    if a=='topics':
        return topics.extract(p)
    raise ValueError("未知分析操作")

def dispatch(raw):
    try:
        return json.dumps(dict(result=run(raw)),ensure_ascii=False,allow_nan=False)
    except (ValueError,UnicodeError) as e:
        return json.dumps(dict(error=str(e)),ensure_ascii=False)
    except Exception:
        return '{"error":"无法解析，请检查文件是否损坏、加密或格式不符。"}'
