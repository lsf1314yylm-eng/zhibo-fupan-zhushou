# Run from the web project root with FFmpeg installed.
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force .test | Out-Null
Copy-Item -LiteralPath "$env:WINDIR/Fonts/msyh.ttc" -Destination .test/qa.ttc
$font = 'drawtext=fontfile=.test/qa.ttc:fontcolor=white:fontsize=34'
$graphics = @(
    "drawtext=fontfile=.test/qa.ttc:text='在线人数 1286':fontcolor=white:fontsize=32:x=40:y=30"
    "$font"+":text='小雨：怎么报名':x=32:y=280:enable='gte(t,8)'"
    "$font"+":text='小林：可以分期吗':x=32:y=344:enable='gte(t,12)'"
) -join ','
ffmpeg -hide_banner -loglevel error -y -f lavfi -i 'color=c=0x15253a:s=960x540:r=10:d=20' -ss 117 -i public/example.mp4 -vf $graphics -map 0:v -map 1:a -c:v libx264 -pix_fmt yuv420p -c:a aac -t 20 .test/class.mp4
if ($LASTEXITCODE -ne 0) { throw 'Synthetic fixture generation failed' }
