"""Fetch pinned public browser ASR assets at build time. Never send recordings."""
import concurrent.futures
import hashlib
import json
from pathlib import Path
import requests
from requests.adapters import HTTPAdapter
http=requests.Session()
http.mount("https://", HTTPAdapter(max_retries=3))

model="Xenova/whisper-tiny"
rev="5332fcc35e32a33b86612b9a57a89be7906102b1"
names=['config.json','generation_config.json','preprocessor_config.json','tokenizer.json','tokenizer_config.json','onnx/encoder_model_quantized.onnx','onnx/decoder_model_merged_quantized.onnx']
root=Path('.weights')
def fetch(item):
    name=item['rfilename']
    out=root/name
    out.parent.mkdir(exist_ok=True,parents=True)
    if out.is_file() and out.stat().st_size==item['size']:
        data=out.read_bytes()
    else:
        f=http.get("https://huggingface.co/"+model+"/resolve/"+rev+"/"+name,timeout=160)
        if not f.ok: raise ValueError(name,f.status_code)
        data=f.content
    if len(data)!=item['size'] or ('lfs' in item and hashlib.sha256(data).hexdigest()!=item['lfs']['sha256']):
        raise ValueError(name)
    out.write_bytes(data)
    print(name,len(data),flush=True)
meta=http.get('https://huggingface.co/api/models/'+model+'?blobs=true',timeout=50).json()
assert meta['sha']==rev
files=meta['siblings']
with concurrent.futures.ThreadPoolExecutor(4) as pool:
    list(pool.map(fetch,(x for x in files if x['rfilename'] in names)))
assert all((root/name).is_file() for name in names)
