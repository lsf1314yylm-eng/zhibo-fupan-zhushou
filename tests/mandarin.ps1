# Create isolated, synthetic audio for a screen-recorded sales presentation. Requires Windows Chinese voices.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
New-Item -ItemType Directory -Force .test/mandarin | Out-Null
$script = @(
  '各位晚上好，欢迎来到直播间。今天我们聊一聊手机摄影。'
  '如果你是零基础，先别急着换设备，我给大家演示一下构图。'
  '拍人像的时候，请把焦点放在眼睛上，再把曝光往下调一点。'
  '来看这位学员的作业，同一个地方，换了光线，效果就不一样。'
  '有朋友问，平时工作忙，错过直播还能看回放吗？'
  '可以看回放，老师每周都会点评作业，周末还安排了在线答疑。'
  '这套摄影课的原价是两千九百八十元，今天的报名价格是九百八十元。'
  '注意，九百八十元是整期学费，里面已经包含了作业点评。'
  '课程一共十二节，下周三晚上八点开课，大家记得提前安排时间。'
  '可以分期吗？请以付款页面为准，提交订单之前先看清退款说明。'
  '想报名的朋友请点击下方的课程链接，核对一下开课日期。'
  '如果你还在犹豫，可以先听一节体验课，再决定是否购买。'
)
$names=@('Microsoft Huihui Desktop','Microsoft Kangkang','Microsoft Yaoyao')
$synth=New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  for($i=0;$i -lt $script.Count;$i++){
    $index=[int][math]::Floor($i/4)
    $synth.SelectVoice($names[$index])
    $synth.Rate=@(0,1,2)[$index]
    $synth.Volume=@(100,85,65)[$index]
    $file=[System.IO.Path]::GetFullPath(".test/mandarin/$i.wav")
    $synth.SetOutputToWaveFile($file)
    $synth.Speak($script[$i])
    $synth.SetOutputToNull()
  }
} finally {$synth.Dispose()}
$script | ConvertTo-Json | Set-Content -Encoding utf8 .test/mandarin/script.json
node tests/record-mandarin.cjs
if($LASTEXITCODE){throw 'Tab recording failed'}
ffmpeg -loglevel error -y -i .test/mandarin/screen.webm -c:v libx264 -pix_fmt yuv420p -preset veryfast -crf 23 -c:a aac -ar 44100 -ac 2 -b:a 96k -movflags +faststart .test/mandarin/course.mp4
if($LASTEXITCODE){throw 'MP4 encoding failed'}
ffprobe -loglevel error -show_entries format=duration,size -show_entries stream=codec_name,sample_rate .test/mandarin/course.mp4
ffmpeg -loglevel error -y -i .test/mandarin/course.mp4 -f lavfi -i 'anoisesrc=color=pink:amplitude=0.04:r=44100:seed=723' -filter_complex '[0:a][1:a]amix=inputs=2:duration=first:normalize=0[a]' -map 0:v -map '[a]' -c:v copy -c:a aac -ac 1 -b:a 40k .test/mandarin/noise.mp4
if($LASTEXITCODE){throw 'Noise variant failed'}
