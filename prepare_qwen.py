"""Pin browser download ranges to the verified desktop model."""
from pathlib import Path
import hashlib
import json
import shutil
import requests

SHA256='6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e'
NAME='qwen2.5-1.5b-instruct-q4_k_m.gguf'

def build(out):
    out.mkdir(exist_ok=True)
    src=Path('.models')/NAME
    desktop=Path('../../live-review/.offline/models')/NAME
    if not src.exists() and desktop.exists():
        src=desktop
    elif not src.exists():
        src.parent.mkdir(exist_ok=True)
        rev='91cad51170dc346986eccefdc2dd33a9da36ead9'
        url=f'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/{rev}/{NAME}'
        with requests.get(url,stream=True,timeout=120) as response,src.with_suffix('.partial').open('wb') as f:
            response.raise_for_status()
            for data in response.iter_content(1024**2):
                f.write(data)
        with src.with_suffix('.partial').open('rb') as f:
            if hashlib.file_digest(f,'sha256').hexdigest()!=SHA256:
                raise ValueError('Downloaded model checksum mismatch')
        src.with_suffix('.partial').replace(src)
    manifest=[]
    sha=hashlib.sha256()
    with src.open('rb') as f:
        while chunk:=f.read(16*1024**2):
            sha.update(chunk)
            digest=hashlib.sha256(chunk).hexdigest()
            manifest.append(dict(hash=digest,size=len(chunk),start=f.tell()-len(chunk)))
    if sha.hexdigest()!=SHA256:
        raise ValueError('Desktop model checksum mismatch')
    (out/'manifest.json').write_text(json.dumps(manifest))
    package=Path('node_modules/@wllama/wllama')
    shutil.copyfile(package/'esm/single-thread/wllama.wasm',out/'wllama.wasm')
    shutil.copyfile(package/'LICENCE',out/'wllama-license.txt')
    print('Prepared PP-OCRv5 + Qwen2.5',len(manifest),'verified parts')
