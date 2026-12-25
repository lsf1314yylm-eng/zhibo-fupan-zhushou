# 逐刻使用说明与部署指南

[打开网页版](https://zhuke-live-review.turfycello64.chatgpt.site/) · [项目主页](https://github.com/lsf1314yylm-eng/zhibo-fupan-zhushou) · [下载源码](https://github.com/lsf1314yylm-eng/zhibo-fupan-zhushou/archive/refs/heads/main.zip) · [在线播放演示](https://lsf1314yylm-eng.github.io/zhibo-fupan-zhushou/)

## 0.7.2 使用路径

在「复盘总览」选择岗位。横轴是开播后的时间（时:分:秒），纵轴是曲线标注的数值和单位。把鼠标移到图上查看时间和数值，点击曲线回放对应时刻。彩色标签标出环节和起止时间。点击「公布价格」会跳到这一轮报价的开头。回放需要关联原始录像。

- 运营看在线、弹幕互动、在线净变化、进入、离开、离开强度和支付订单。
- 广告投流看消耗、进入、每次进场消耗、支付订单、每单消耗、支付金额和支付金额与消耗之比。比值使用同时段数据，包含自然进场，不能直接用于广告归因。
- 技术推流看码率、帧率、丢帧率和断流次数。选择「自家直播」，把推流软件导出的 CSV 或 Excel 随录像导入。表头示例为 `时间,码率(kbps),帧率(fps),丢帧率(%),断流次数`，时间可填开播后秒数。示例行 `120,1500,17,10%,1` 表示第 2 分钟的观测。逐刻不会自动连接推流软件。
- 只展示有可信记录的指标。同行场次排除内部数据。

[技术推流示例表](stream-sample.csv)

从首页点「上传录像」直接开始分析，或点击「开始复盘」补充字幕和经营表。点击首页图表回看在线峰值前 30 秒，点击工作区左上角「逐刻」返回首页。手机可从右上角菜单进入报告、话术库或模型设置。

图表用青绿表示在线，蓝色表示进入，橙红表示离开，金色表示支付，紫色表示评论，玫红表示投流。首页在线和进出分别缩放，线条高度只适合比较同一指标随时间的变化。未采集到的指标留空。

1. 导入一场有权分析的录像，或选择示例资料。把同场的字幕、投流、支付和进出记录一起导入，检查时间偏移和统计周期。
2. 在「复盘总览」先读经营结果、需要核实的判断与下场建议。点击趋势图回到峰值前 30 秒，核对原话与同期评论。点击「导出 PDF」保留老板版报告。
3. 「导出 Excel」生成可以筛选的 .xlsx。自家场次含经营概览、投流明细、运营明细、30秒明细、原话与评论、投放与支付记录、复盘行动。投流先看来源、消耗、订单与每单消耗，运营核对销售环节、原话及评论。不同时间粒度的表不能相加。同一时段支付除以消耗仅用于对照，不能当作归因收益。
4. 空白表示缺数据或口径不足。有在线曲线也不能推算实际进出人次。同行场次不提供投放和支付明细。请复核识别文字及报告里的敏感信息再转发。

### 可选云端复盘

默认本机处理。点击左栏「配置 API」，选择 [DeepSeek](https://platform.deepseek.com/api_keys) 或 [智谱](https://bigmodel.cn/usercenter/proj-mgmt/apikeys)，在官方控制台创建自己的密钥，回到逐刻粘贴，点击「测试连接」。两条通道分别使用 `deepseek-flash` 与 `glm-4.7-flash`。测试只发送简短连通性提示。测试和复盘均可能产生服务商费用，需有网络、相应模型权限和额度。

打开具体报告，点击「云端复盘」。预览将发给所选平台的指标、原话和评论节选，含敏感信息时先关闭并处理原文。确认「同意发送并分析」后，请求直接发往所选服务商。云端只补充片段解释、下一场动作和验证指标，语音、画面识别和数值计算仍在本机完成。不会发送原始影音、截图或表格文件。连接失败时保留本地结果，不会自动切换服务商。

密钥临时保存在当前页面内，刷新后需重新输入。仅在可信设备和官方站点使用个人密钥，勿把企业共用密钥写入静态网页。

### 网页离线准备与恢复

在电脑上的 Edge 或 Chrome 普通窗口先联网点击「准备离线使用」。下载约 119 MB，进度按已准备的文件数显示。若遇中断，在同一浏览器中点击续传，可复用当前版本已完成的文件。看到「离线基础包已就绪」后，同一浏览器可断网刷新，使用轻量语音转写、OCR、规则复盘和 Excel 导出。中文增强和本机千问需要先联网完成一次模型加载，清理浏览器数据或存储被系统回收后要重新准备。部署使用 HTTPS 或 localhost，保持站点位于根路径并允许加载 /offline-worker.js。

中文增强不可用时会尝试 Whisper Tiny，核对报价与人名。分析引擎下载中断可联网后重试。录像太大导致浏览器空间不足时会尝试只保存分析结果，当页仍可回放，刷新后可能需要重新选择原录像。请始终保留原始资料。

## 1. 第一次使用

建议用桌面版 Edge 或 Chrome 普通窗口。**无需注册、无需 API Key**。想先看结果可以使用内置合成摄影课，这条路径已附带逐句时间戳的话术和经营数据。想验证模型，请用下方的纯录像入口。

| 要验证的内容 | 操作 | 可以检查的结果 |
| --- | --- | --- |
| 复盘和数据对齐 | 点击「导入录像」→「填入示例资料」→「生成复盘」 | 3 分钟，335 人累计观看，峰值在线 255 人，5 单共 4,900 元，消耗 205 元 |
| 定位话术 | 点击「分钟明细」，再到「同步回放」选择“这套摄影课的价格是九百八十元” | 录像定位到 02:00，核对报价、同期评论和后续支付 |
| 沉淀经验 | 「话题库」→「购买意向」→「收藏」→「回看原话」 | 原话和对应录像联动。用「通过」和「加入复用计划」记录下一场要验证的内容 |
| 只测录像识别 | 下载[20 秒合成测试录像](https://raw.githubusercontent.com/lsf1314yylm-eng/zhibo-fupan-zhushou/main/docs/ocr-sample.mp4)，回到首页点「一键分析录像」，选择该 MP4，不附表 | 检查语音文字、画面中的在线 1,286、两条评论。没有订单或独立进出明细，相关统计应不可用 |
| 核对接入能力 | 侧栏「平台接入」→ 选择平台 →「运行模拟联调」 | 仅验证合成记录的解析、隔离与核算。不会连接真实账号，也不会写入个人话题库 |

**样例的核算方法**　下载 [example.csv](https://raw.githubusercontent.com/lsf1314yylm-eng/zhibo-fupan-zhushou/main/public/example.csv) 和 [example.mp4](https://raw.githubusercontent.com/lsf1314yylm-eng/zhibo-fupan-zhushou/main/public/example.mp4)。第 120 秒和第 150 秒起的两个区间各有 2 单和 3 单，金额为 1,960 元和 2,940 元。六段消耗相加为 205 元，支付金额除以消耗约为 23.90。这个比值没有扣掉退款、交付和其他成本。累计观看取同口径累计值，不能把每个时点的在线人数相加。

## 2. 用自己的资料复盘

1. **核对授权和场次**。自家场次用有权处理的录像、字幕和本场后台导出。同行场次选择「同行」模式，仅处理有权使用的公开内容。先删去姓名、手机号、账号、收货信息等无关字段。
2. **导入录像**。优先用浏览器可播放的 H.264/AAC MP4，也可用兼容的 WebM。选择文件即可开始处理音轨。只需文字时可先保存转写。首次使用须联网取得模型，全部能力约需 1.5 GB 下载，受带宽、浏览器缓存与设备性能影响。初稿可能被后续中文模型校准。
3. **补充数据**。用「添加数据文件」导入 CSV、XLSX、带时间戳的 SRT、VTT 字幕或逐刻 JSON。另见[字段模板](https://raw.githubusercontent.com/lsf1314yylm-eng/zhibo-fupan-zhushou/main/public/template.csv)和[平台格式说明](平台接入.md)。每行明确时间和统计周期。保留区间流量、累计流量、支付时刻的原始口径。表头不匹配时手动绑定列，先看导入预检。
4. **校准时间**。用录像里可核对的同一事件对齐。若表格第 125 秒的事件在录像第 120 秒发生，给该表填 −5 秒。再抽查靠近结尾的一个事件，排除剪辑造成的漂移。已生成的场次可点「补传与校准」。
5. **识别与核对**。启用本地 AI 和画面识别，必要时框定弹幕与数字区域。导入字幕或已有话术优先。生成报告后，先检查来源和覆盖范围，再从异常片段回看前后文。口音、音乐、遮挡、滚动和数字重叠可能造成错误，在「同步回放」里用「校对」修改原话，保存后重算。需要重新运行千问时进入「补传与校准」。
6. **安排下一场**。从问题对应的原话和评论提炼一项改变，分配负责人，约定验证指标。例如把交付说明提前到报价之前，随后比较同一销售环节的离开强度、价格异议和订单。到「话题库」关联实际复用场次和片段，保存人工结论。可用「导出 PDF」留存当前报告。
7. **实时采集可选**。平台规则和权利人均允许时，在「平台接入」选择「接入直播窗口」。需要第二个画面时先「连接数据窗口」，再「选择窗口并录制」并勾选可共享的声音。短录后先试听，避免录到通知、账号等私人内容。具体见[授权与限制](platform-access.md)。

### 如何解读结论

- **只有录像**可以做内容分段、校对话术、梳理购买意向。没有明确支付证据时，提问“怎么报名”只能算意向。
- **只有在线人数**可以算在线净变化。100 人变成 90 人无法说明期间究竟有几人进入或离开。
- **有独立进出明细**才评估进人、离开和窗口离开强度。后者等于区间离开人数 ÷（期初在线人数 + 区间进入人数），不能解释成逐用户留存率。
- **零消耗进人**要求有可核对的进人和连续零消耗记录。缺失投流数据不能按零处理。即便记录为零，仍应排查延迟归因和其他渠道。
- **有支付时间**可以查支付前 1、3、5 分钟讲了什么。区间订单只支持对应时间粒度。同期发生无法证明某句话促成了一笔订单。

## 3. 从源码运行

验证环境为 Windows、Node.js 24.16.0、Python 3.12.10、Edge。下面命令在 PowerShell 中执行。请准备 Git、Node.js、带 py 启动器的 Python 3.12 和可用的网络。已下载 ZIP 时先解压到可写目录，直接在包含 package.json 的目录执行第二组命令。

```powershell
git clone https://github.com/lsf1314yylm-eng/zhibo-fupan-zhushou.git
Set-Location zhibo-fupan-zhushou
```

```powershell
py -3.12 -m venv .venv
$env:Path = "$PWD\.venv\Scripts;$env:Path"
$env:PYTHONUTF8 = "1"
python -m pip install -r requirements.txt
npm ci
python prepare_asr.py
npm run build
python -m http.server 4285 --bind 127.0.0.1 --directory dist
```

打开 [本机页面](http://127.0.0.1:4285/)。停止服务按 Ctrl+C。重新打开终端后，进入同一目录，执行 `.\.venv\Scripts\python.exe -m http.server 4285 --bind 127.0.0.1 --directory dist` 即可再次运行已构建版本。

**构建顺序很重要**。prepare_asr.py 准备 Whisper 权重。npm run build 依次完成类型检查、Vite 打包和 build.py 资源准备，包括 Pyodide、Python 分析模块、OCR 资源和大模型校验清单。单独执行 vite build 或直接双击 index.html 会缺少运行时文件。模型文件没有随源码打包。

### 部署到自己的站点

将完整的 dist 目录内容发布到独立域名的根路径，保留所有文件名和层级。使用 HTTPS，允许 Web Workers 和 WebAssembly。为 .wasm 返回 application/wasm，为 .mjs 返回 JavaScript MIME 类型。不要把模型、分片和 WASM 请求重写到 index.html。确保站点可读取 /demo.json、/py/review.zip、/sense/model.json、/qwen/manifest.json 和 /example.mp4。

构建时需能访问 npm、PyPI、Hugging Face。运行时浏览器还需能读取所需模型源及其下载重定向，支持跨域 Range 请求。千问有魔搭与 Hugging Face 下载路径。仅复制 dist 到断网电脑不能保证首次完整分析可用。生产环境请用静态站点服务，Python 的 http.server 仅用于本机调试。

## 4. 模型版本和密钥

| 职责 | 模型和文件版本 | 核对位置 |
| --- | --- | --- |
| 中文主转写 | [SenseVoiceSmall](https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17)，sherpa-onnx 2024-07-17，INT8，导出修订 2365baeacb507f821a0c8120fcee3d484dba7a07 | [prepare_sense.py](../prepare_sense.py) |
| 轻量初稿和回退 | [Xenova/whisper-tiny](https://huggingface.co/Xenova/whisper-tiny)，多语种量化 ONNX，修订 5332fcc35e32a33b86612b9a57a89be7906102b1 | [prepare_asr.py](../prepare_asr.py) |
| 文字检测和识别 | PaddleOCR PP-OCRv5 mobile ONNX，[检测](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_det_onnx) e6f4fa85f00e168c862bc462aebca69eef9b3d3d，[识别](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_rec_onnx) ed152b8b495f84de93cda5709d768548a9127622 | [prepare_ocr.py](../prepare_ocr.py) |
| 经营诊断 | [Qwen2.5-1.5B-Instruct-GGUF](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF)，Q4_K_M，修订 91cad51170dc346986eccefdc2dd33a9da36ead9 | [prepare_qwen.py](../prepare_qwen.py)、[推理逻辑](../src/qwen.ts) |

**本地模式无需密钥**。本地模型在浏览器运行。可选云端复盘使用自己的密钥，配置步骤见上文。统计程序计算金额、时间窗、榜单和证据，千问在限定选项中做判断，话题库结合规则和人工审核。千问不可用时可查看已有数据的规则分析，具体以本场状态和警告为准。界面里的平台入口不提供生产账号授权。若另建正式接口服务，应用密钥、刷新凭证和回调验签必须留在服务端，避免写入前端或提交到 Git。

### 数据保存和排障

- 场次和记录保存在当前浏览器的站点存储中，模型可缓存。更换设备、域名、浏览器或清理站点数据会影响历史记录。保留原始录像、后台文件并单独备份必要报告。共用设备操作结束后删除不再需要的场次。
- 无法出字时先确认录音有声、浏览器能解码和模型网络可达。尝试带时间戳的字幕或短片。缓存空间不足时先备份资料，再释放存储。初次处理请保持页面打开。
- 识别不到评论时核对画面是否真的包含弹幕以及选区是否正确。导入业务表后仍缺指标时看字段绑定、统计周期、场次和时间偏移，不要填造零值。
- 下载或校验报错时核对对应 prepare 脚本、网络和缓存，修复后重跑失败步骤。禁止跳过模型文件校验。

## 5. 开发者复验

构建完成后，在相同 Python 环境、项目根目录运行下列测试。浏览器测试需要本机安装 Microsoft Edge，在另一个终端保持上面的本机服务运行。

```powershell
$env:PYTHONPATH = "engine"
.\.venv\Scripts\python.exe -m unittest discover -s tests -p "test_*.py"
node --test tests/media-resume.cjs tests/topics.cjs tests/decisions.cjs tests/speech.cjs
node tests/browser.cjs http://127.0.0.1:4285/ sample
node tests/platforms.cjs http://127.0.0.1:4285/
node tests/owner.cjs http://127.0.0.1:4285/
node tests/workflow.cjs http://127.0.0.1:4285/
```

额外验证完整模型时，准备充足缓存空间和能访问模型源的网络，执行以下命令。也可以用 Windows、微软雅黑与 FFmpeg 运行 [fixture.ps1](../tests/fixture.ps1) 生成相同场景。

```powershell
New-Item -ItemType Directory -Force .test | Out-Null
Copy-Item docs/ocr-sample.mp4 .test/class.mp4
node tests/auto.cjs http://127.0.0.1:4285/
```
