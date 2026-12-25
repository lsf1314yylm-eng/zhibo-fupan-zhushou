"""Pin hashes for range downloads of the verified SenseVoiceSmall export."""
import hashlib
import json
from pathlib import Path
import requests

BASE = 'https://huggingface.co/'
UPSTREAM = 'FunAudioLLM/SenseVoiceSmall/resolve/3a2c3f2061d13149951b81310803041396fd224f/'
EXPORT = 'csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/2365baeacb507f821a0c8120fcee3d484dba7a07/'
FILES = {
    "model.int8.onnx": (EXPORT, 'c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51'),
    "tokens.txt": (EXPORT, 'f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc'),
    "am.mvn": (UPSTREAM, '29b3c740a2c0cfc6b308126d31d7f265fa2be74f3bb095cd2f143ea970896ae5'),
    "MODEL_LICENSE.md": (UPSTREAM, '43e61671aac902b3b60ca4f86f66c0e2b682f1326140ff3a7a7f602b184d8f91')
}
def verified(name):
    repo, digest = FILES[name]
    file = Path('.models/sense') / name
    file.parent.mkdir(parents=True, exist_ok=True)
    if not file.exists():
        response = requests.get(BASE + repo + name, timeout=240)
        response.raise_for_status()
        content = response.content
        if hashlib.sha256(content).hexdigest() != digest:
            raise ValueError('Incomplete SenseVoiceSmall asset ' + name)
        file.write_bytes(content)
    data = file.read_bytes()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError('SenseVoiceSmall integrity error ' + name)
    return data

def build(out):
    out.mkdir(parents=True,exist_ok=True)
    license_text=verified("MODEL_LICENSE.md").decode()
    (out/'license.txt').write_text('SenseVoiceSmall by FunAudioLLM / FunASR, Alibaba Group.\n'
        'Original https://huggingface.co/FunAudioLLM/SenseVoiceSmall\n'
        'ONNX INT8 conversion and vocabulary https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17\n\n'
        +license_text,encoding='utf8')
    tokens=[line.rsplit(' ',1)[0] for line in verified('tokens.txt').decode().splitlines()]
    norm=[[float(x) for x in line.split()[3:-1]] for line in verified('am.mvn').decode().splitlines()
          if line.startswith('<LearnRateCoef>')]
    assert len(tokens)==25055 and [len(x) for x in norm]==[560,560]
    data=verified('model.int8.onnx')
    parts=[]
    step=12*1024**2
    for i in range(0,len(data),step):
        chunk=data[i:i+step]
        digest=hashlib.sha256(chunk).hexdigest()
        parts.append(digest)
    (out/'model.json').write_text(json.dumps(dict(url=BASE+EXPORT+'model.int8.onnx',partSize=step,
                                             parts=parts,size=len(data),tokens=tokens,cmvn=norm),
                                             ensure_ascii=False,separators=(',',':')),encoding='utf8')
    print('Prepared SenseVoiceSmall INT8',len(parts),'parts')
if __name__=='__main__':
    build(Path('dist/sense'))
