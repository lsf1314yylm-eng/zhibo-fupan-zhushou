"""Use the official ONNX exports of the desktop PaddleOCR mobile models."""
from pathlib import Path
import hashlib
import json
import shutil
import requests
import yaml

REVISIONS = {
    'rec':('ed152b8b495f84de93cda5709d768548a9127622','da72dc72ca4dc220df0dfde68c1dedc31c58d3e76a25871122e5056227d50092'),
    'det':('e6f4fa85f00e168c862bc462aebca69eef9b3d3d','a431985659dc921974177a95adcfbb90fd9e51989a5e04d70d0b75f597b6e61d')
}

def model(key,ext,digest):
    file = Path('.models/ocr')/(key+'.'+ext)
    if not file.exists():
        file.parent.mkdir(exist_ok=True,parents=True)
        repo = f'PaddlePaddle/PP-OCRv5_mobile_{key}_onnx'
        response = requests.get(f'https://huggingface.co/{repo}/resolve/{REVISIONS[key][0]}/inference.{ext}',timeout=90)
        response.raise_for_status()
        file.write_bytes(response.content)
    if hashlib.sha256(file.read_bytes()).hexdigest()!=digest:
        raise ValueError(f'Check {file} before packaging')
    return file

def build(out):
    out.mkdir(exist_ok=True)
    for key,(_,digest) in REVISIONS.items():
        shutil.copyfile(model(key,'onnx',digest),out/(key+'.onnx'))
    config=model('rec','yml','5dfeb2777f6d0db8177d8128a8acfcf6e6276dc4ac73ea3bf0dc06d6a5e85d8e')
    alphabet=yaml.safe_load(config.read_bytes())['PostProcess']['character_dict']
    assert len(alphabet)==18383
    (out/'characters.json').write_text(json.dumps(['',*alphabet,' '],ensure_ascii=False),encoding='utf8')
    for file in ('ort.wasm.min.mjs','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm'):
        shutil.copyfile(Path('node_modules/onnxruntime-web/dist')/file,out/file)
