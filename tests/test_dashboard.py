import unittest
import json
from dashboard import observe


def line(text, score=.99, box=(10, 10, 230, 36)):
    return dict(text=text, score=score, box=box)


def sample(state, t, *lines, role="dashboard", mode="own"):
    return observe([line(x) if isinstance(x, str) else x for x in lines], role, mode, t, state)


class Screens(unittest.TestCase):
    def test_live_totals_and_time_slots(self):
        state = {}
        initial = sample(state, 0, "当前在线人数：1,218", "累计进入人数 190", "累计支付金额￥2,000.10")
        self.assertEqual([r.get('online') for r in initial], [1218])
        state = json.loads(json.dumps(state))
        rows = sample(state, 30, "累计进入人数 201", "累计支付金额￥2,020.30", "近30秒离开人数：8",
                      "近30秒支付订单数：1单", "累计观看人数 20万人")
        self.assertEqual([(r['t'], r['interval']) for r in rows], [(0, 30)] * 4)
        data = {k: v for r in rows for k, v in r.items()}
        self.assertEqual((data['enters'], data['revenue'], data['leaves'], data['orders']), (11, 20.2, 8, 1))
        self.assertTrue(all(r['source'].startswith("直播后台") for r in rows))
        self.assertEqual(sample(state, 30, "近30秒支付订单数 2"), [])

    def test_cost_reset_gaps_conflict(self):
        s = {}
        def cost(t, *items):
            return sample(s, t, *items, role="ads")
        self.assertFalse(cost(0, "累计消耗 10.1元"))
        self.assertEqual(cost(30, "累计消耗 12.3元", "在线人数 5")[0]['spend'], 2.2)
        self.assertFalse(cost(60, "累计消耗 6元"))
        self.assertFalse(cost(90, "累计消耗 7元", "累计消耗 8元"))
        self.assertFalse(cost(120, "累计消耗 10元"))
        self.assertFalse(cost(180, "累计消耗 20元"))
        self.assertFalse(cost(210, line("累计消耗 22元", .78)))
        self.assertFalse(cost(240, "消耗 99", "投放预算:2000"))
        self.assertEqual(cost(270, "近30秒消耗：￥0.00")[0]["spend"], 0)

    def test_technical_gauges(self):
        rows = sample({}, 6, "推流码率：4.5 Mbps", "29.97 FPS", "丢帧（网络）: 320 (2.4%)",
                      "断流次数：1次", role="stream")
        data = {k: v for r in rows for k, v in r.items()}
        self.assertEqual([data[k] for k in ('bitrate','fps','dropPct','outages')], [4500,29.97,2.4,1])
        self.assertTrue(all(r['t'] == 6 for r in rows))
        self.assertFalse(sample({}, 12, "FPS:999", "丢帧率120%", "码率:0.5 MB/s", role="stream"))
        self.assertFalse(sample({}, 12, "30 fps", "丢帧率2%", role="stream", mode="peer"))

    def test_card_and_privacy(self):
        label = line("累计消耗（元）", box=(10,10,160,40))
        price = line("360.20", box=(12,46,120,77))
        s = {}
        sample(s, 0, label, price, role='ads')
        self.assertEqual(sample(s, 30, label, line("390",box=(15,48,110,80)), role='ads')[0]["spend"], 29.8)
        self.assertFalse(sample({},30,"近30秒消耗120","用户：我的手机是13800000000",role='ads',mode='peer'))
        self.assertFalse(sample({},30,"小王：近30秒消耗120","观看人数：120","近30秒成交金额99万",role='dashboard'))
        self.assertFalse(sample({},30,"在线人数1","在线人数2",role="dashboard"))

    def test_window_finalization(self):
        import web
        state = {}
        def read(role, t, *lines):
            frame = dict(width=960,height=540,t=t+.2,sample=t,lines=[line(v) for v in lines],role=role)
            return web.run(json.dumps(dict(action='window', frame=frame, state=state.setdefault(role,{}), mode='own')))
        obs = []
        for t, val in [(0,10),(30,17)]:
            for role, text in [('ads','累计消耗'+str(val)),('dashboard','累计支付订单数'+str(val)),('stream','30fps')]:
                result=read(role,t,text)
                state[role]=result["state"]
                obs += result["rows"]
        data=web.finalize(dict(rows=[],mode='own',duration=31,observations=obs))
        b=data["report"]["bins"][0]
        self.assertEqual((b["orders"],b["spend"]),(7,7))
        self.assertEqual([r["fps"] for r in data["rows"] if "fps" in r],[30,30])
        paid=[dict(t=0,interval=30,spend=5,source="投流导出")]
        data=web.finalize(dict(rows=paid,mode='own',duration=31,observations=obs))
        self.assertEqual(data["report"]["bins"][0]["spend"],5)
        self.assertEqual(web.finalize(dict(rows=[],mode='peer',duration=31,observations=obs))["rows"],[])
