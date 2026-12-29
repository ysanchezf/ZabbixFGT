from pathlib import Path
from zipfile import ZipFile,ZipInfo,ZIP_DEFLATED
from hashlib import sha256
root=Path(__file__).resolve().parent
dest=root/'teams2.pyz'
with ZipFile(dest,'w') as z:
    for path,name in [('upgrade.py','__main__.py'),('webhook.js','webhook.js')]:
        z.writestr(ZipInfo(name,(2026,1,1,0,0,0)),(root/path).read_bytes(),compress_type=ZIP_DEFLATED)
print(sha256(dest.read_bytes()).hexdigest(),dest.name)
