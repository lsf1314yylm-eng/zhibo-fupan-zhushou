# 抖音与小鹅通接入指南

逐刻当前提供文件导入、浏览器授权窗口采集和六个平台的模拟联调。以下是正式取得数据的申请路径，尚未在真实商家账号上验证。请按实际业务、具体权限和平台审核结果接入。

## 先选数据源

| 老板要回答的问题 | 需要取得的证据 | 拿不到时可以说什么 |
| --- | --- | --- |
| 哪段话带来进人 | 同一时钟的进人明细、话术、投放计划和流量来源 | 只有在线人数时，展示在线净变化 |
| 为什么后面人越来越少 | 同周期进入、离开、期初在线、投放及来源变化 | 标出下降区间和同期内容，列出待核数据 |
| 哪句话之后出现成交 | 已支付订单、支付时刻、场次关联、支付前原话 | 有提问时可标购买意向，不能推算收入 |
| 没投流时讲了什么 | 覆盖完整的零消耗记录和独立进人数据 | 缺消耗时标投流待核，不标自然增长 |

**建议先试小鹅通。** 找已有开放服务权限的店铺，用一场自家直播核对进场、离场、在线与支付时间。抖音先从商家获准导出的数据开始。不同平台、不同接口的时间粒度均需实测。

## 抖音

### 个人可以入驻，直播数据权限另有边界

在[开发者入驻说明](https://developer.open-douyin.com/docs/resource/zh-CN/developer/join/join-into-developer-platform/)核对主体。个人根据页面准备本人身份信息、身份证正反面及匹配的实名手机号，适用的应用类型见[官方入驻问答](https://developer.open-douyin.com/docs/resource/zh-CN/developer/join/issues)。公司或个体工商户按对应入口提供营业执照、法定代表人或经营者与运营人信息，按页面完成主体核验。随后创建符合业务场景的应用，逐项申请权限并取得必要的用户或商家授权。

抖音已停止原直播间基础、互动与看播数据三项接口的新申请，并在 2025 年 3 月 30 日停止旧接口调用。涉及 live.room.base、live.room.interactive 和 live.room.audience。企业认证不能恢复这三项接口。[官方下线通知](https://developer.open-douyin.com/forum/synthesize/post/66cd430b73a9173bf14f8c66)

- [直播互动玩法评论](https://developer.open-douyin.com/docs/resource/zh-CN/interaction/jierushuoming/hudongshuju/pinglunshuju)面向特定玩法指令，不能当作所有直播间的完整评论流。
- [挂载小程序的直播数据](https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/server/operation/data-analysis/transaction-analysis/live-room-data-analysis-datav3)有特定授权、归属和统计周期。请先核对是否覆盖自己的挂载业务，不能承诺通用实时进离场。

### 订单与投放需要分开申请

1. **抖店自研**。先看[业务场景](https://op.jinritemai.com/docs/guide-docs/205)及[申请流程](https://op.jinritemai.com/docs/guide-docs/140/583?docLabel=1)。在账号管理的资质信息中选择相应类目。以[商家后台系统](https://op.jinritemai.com/docs/guide-docs/1608)为例，该类目限企业，不接受个人或个体工商户。需核对店铺与公司主体关系、软件著作权和研发或系统投入证明等要求。不要把该类目限制推广至全部抖音开发者。
2. **服务多个商家**。逐刻对外服务时须按软件服务商等适用类目申请，逐店授权。不能借某一家店的自研资格访问其他客户。也可选择已获授权且支持合法导出的服务商。
3. **投流**。在[巨量引擎开放平台](https://open.oceanengine.com/labels/9)核对营销接口及千川相关业务，按要求完成认证、应用创建、报表权限申请和广告主授权。核实报表粒度、统计延迟、计划及直播间关联。日级金额不能平均分到每 30 秒。

## 小鹅通

**个人能否用，先看店铺权益。** [开放服务公告](https://api-doc.xiaoe-tech.com/xiaoe_cloud_charge.html)对知识店铺的旗舰版及历史店铺有专门规定。公开说明不足以保证普通个人开发者能独立获取任意店铺数据。个人经营者应先让店铺管理员在控制台核实版本、接口包、费用、额度和主体要求，再决定是否升级。多商家服务商另行核验准入。

1. 从店铺管理台的 API 自主开发入口进入云服务控制台，参照[接入指南](https://api-doc.xiaoe-tech.com/read_before/access_guide.html)创建应用，选择自有店铺并由有权管理员[确认应用授权](https://api-doc.xiaoe-tech.com/develop_guide/application_authorize.html)。
2. 按[权限说明](https://api-doc.xiaoe-tech.com/develop_guide/open_permiss.html)申请直播管理查询、订单管理查询等最小权限，按控制台配置出口 IP 白名单。服务端使用应用标识和密钥按[稳定访问令牌说明](https://api-doc.xiaoe-tech.com/api_list/get_access_token_stable.html)取得和更新凭证。
3. [直播趋势统计](https://api-doc.xiaoe-tech.com/api_list/live_broad/live_data/get_analysis_api.html)的 xe.alive.user_analysis.get/1.0.0 包含 enter_user_num、out_user_num、online_user_num 等字段。核对 is_fill、采样间隔、重复进入口径和原始时区，留存来源，避免将补点当成实测。
4. [订单查询](https://api-doc.xiaoe-tech.com/api_list/order/get_order_list_1.0.2.html)核对支付状态与 pay_state_time，按订单去重，并确认直播场次、商品和渠道归属。不能把店铺同期的全部订单计入单场。
5. [进离场推送](https://api-doc.xiaoe-tech.com/api_list/provider/message_push/alive_im.html)和[互动查询](https://api-doc.xiaoe-tech.com/api_list/provider/live/live_interact_data_get.html)属于服务商文档。自有应用仍需核实权限和具体返回字段，不能提前承诺完整弹幕。

## 暂时没有接口权限

| 路径 | 自动化范围 | 落地状态 |
| --- | --- | --- |
| 获准录制的自有素材 | 本地保存推流前的主播和课件画面，导入后自动转写、分类、提取可见文字 | 已支持文件分析。推流前录制不会自动包含平台后台数据 |
| 商家官方导出 | 运营下载本场表格，逐刻自动绑定可识别字段、对齐、汇总 | 已支持文件导入。计划导出和自动同步取决于平台与商家授权 |
| 自有订单系统 | 商家服务端接收合法支付回调，保留场次标识、支付时间、金额和脱敏去重标识，生成[逐刻 JSON](平台接入.md) | 已支持导入。商家回调与定时任务需另建服务 |
| 获准的服务商 | 在双方合同和授权允许的字段、用途及期限内交换数据 | 须逐店核实并对账 |

浏览器的共享许可只允许网页读取所选画面。平台规则、内容权利及个人信息处理仍需分别核对。[抖音用户服务协议](https://www.douyin.com/draft/douyin_agreement/douyin_agreement_user.html?id=6773906068725565448&ug_source=2345)限制未经许可的自动采集和复制。请勿通过非公开接口、复用登录凭据、自动抓屏或绕过录制保护取得受限数据。另见[小鹅通开放平台服务协议](https://admin.xiaoe-tech.com/p/static_page/protocol/cloud_charge_protocol_page)。

处理观众信息时，先确认合法处理依据和必要范围。仅保留分析所需列，对评论去标识化，限定访问、保存和删除周期。委托第三方处理时约定用途和安全责任。公开信息仍有合理使用范围。参见[个人信息保护法第六、十三、二十一、二十七条](https://www.cac.gov.cn/2021-08/20/c_1631050028355286.htm)。

## 第一场真实试点的核对项

给每个字段记录来源、权限、更新间隔、统计口径和误差。用开场、报价、结束三个时间点校准。将进入、离开、支付和投放汇总逐项与后台对账，抽查评论重复和语音错误。数据缺失或不同源口径冲突时保留待核标记。用同一段原始数据复算榜单，最后由运营核对原话和行动项。
