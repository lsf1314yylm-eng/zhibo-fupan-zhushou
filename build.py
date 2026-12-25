"""Prepare distributable browser assets after Vite has built the UI."""
import importlib.metadata
import json
from pathlib import Path
import shutil
import sys
from zipfile import ZipFile, ZIP_DEFLATED
sys.path.insert(0,'engine')
import analysis, demo, topics
import prepare_ocr
import prepare_qwen
import prepare_sense

dist=Path("dist")
pydist=dist/"py"
pydist.mkdir(exist_ok=True)
for name in ["pyodide.mjs","pyodide.asm.js","pyodide.asm.wasm","python_stdlib.zip","pyodide-lock.json"]:
    shutil.copyfile(Path("node_modules/pyodide")/name,pydist/name)
with ZipFile(pydist/"review.zip","w",ZIP_DEFLATED) as bundle:
    for name in ("web","dashboard","ingest","analysis","topics","video","quality","platform_feed","workbook"):
        bundle.write("engine/"+name+".py",name+".py")
    for name in ("openpyxl","et_xmlfile","defusedxml"):
        dep=importlib.metadata.distribution(name)
        for path in dep.files:
            if path.suffix=='.py' or 'LICENSE' in path.name:
                bundle.write(dep.locate_file(path),str(path))

s=demo.example()
s.update(report=analysis.analyze(s['rows'],s['duration'],s['mode']),items=topics.extract(s),step=30,ai='rules')
s['briefs']=topics.brief(s['items'],s['rows'],s['mode'])
(dist/'demo.json').write_text(json.dumps(s,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
asr=dist/'asr'
asr.mkdir(exist_ok=True)
for name in ("transformers.min.js","ort-wasm-simd-threaded.jsep.mjs","ort-wasm-simd-threaded.jsep.wasm"):
    shutil.copyfile(Path("node_modules/@huggingface/transformers/dist")/name,asr/name)
for file in Path(".weights").rglob("*"):
    if not file.is_file():continue
    out=asr/"Xenova/whisper-tiny"/file.relative_to(".weights")
    out.parent.mkdir(exist_ok=True,parents=True)
    if file.stat().st_size>20000000:
        data=file.read_bytes()
        for i in range(2):
            Path(str(out)+"."+str(i)).write_bytes(data[i*16000000:(i+1)*16000000])
    else:shutil.copyfile(file,out)
assert (asr/"Xenova/whisper-tiny/onnx/decoder_model_merged_quantized.onnx.1").exists()
assert (asr/"Xenova/whisper-tiny/onnx/encoder_model_quantized.onnx").exists()
print('Prepared Python analysis, demo and local speech recognition')
prepare_ocr.build(dist/'ocr')
prepare_sense.build(dist/'sense')
prepare_qwen.build(dist/'qwen')


# Version the opt-in offline shell by the exact static build.
import hashlib
inventory = sorted(p for p in dist.rglob('*') if p.is_file() and p.name!='offline-worker.js')
digest = hashlib.sha256()
for file in inventory:
    digest.update(file.relative_to(dist).as_posix().encode())
    digest.update(hashlib.sha256(file.read_bytes()).digest())
assets = ['/'+p.relative_to(dist).as_posix() for p in inventory]
worker = Path('offline-worker.template.js').read_text('utf8')
(dist/'offline-worker.js').write_text(worker.replace('__BUILD_ID__','zhuke-static-'+digest.hexdigest()[:16])
                                   .replace('__ASSET_URLS__',json.dumps(assets)),encoding='utf8')
