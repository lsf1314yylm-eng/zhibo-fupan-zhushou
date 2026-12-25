import json
import unittest
from pathlib import Path
from unittest.mock import patch
import web


def parse(*payloads, platform='抖音', mode='own', **extra):
    data = [json.dumps(p).encode() if isinstance(p, dict) else p for p in payloads]
    files = [dict(path=f'p{i}.'+('json' if isinstance(p, dict) else 'csv'), offset=2, **extra)
             for i, p in enumerate(payloads)]
    with patch.object(Path, 'read_bytes', side_effect=data):
        return web.parse(dict(files=files, platform=platform, mode=mode, start='2026-06-11T20:00:00'))


def packet(platform='抖音'):
    return dict(format='zhuke.live.v1', platform=platform, session_id='L1',
                timeline=[dict(t=0, online=58, interval=30, enters=12, leaves=8, spend=0),
                          dict(t=8, text='今天直播课报名价是980元', end=13),
                          dict(t=12, comment='小李：怎么报名 13800000000')],
                payments=[dict(order_id='T1', paid_at=15, payment_status='已支付', amount=980)])


class PlatformTests(unittest.TestCase):
    def test_six_sources_parse_with_provenance_and_payment_idempotence(self):
        for name in ('抖音','快手','哔哩哔哩','小红书','视频号','小鹅通'):
            with self.subTest(name=name):
                data = packet(name)
                rows = parse(data, data, platform=name)['rows']
                self.assertTrue(rows)
                self.assertEqual(sum(r.get('orders',0) for r in rows),1)
                self.assertEqual(next(r['t'] for r in rows if 'orders' in r),17)
                self.assertIn(name,rows[0]['source'])
                self.assertEqual(rows[0]['spend'],0)
                self.assertNotIn('小李',str(rows))
                self.assertNotIn('13800000000',str(rows))
                self.assertNotIn('T1',str(rows))
                self.assertEqual(len([r for r in rows if r.get('comment')]),1)

    def test_cross_platform_and_mixed_live_rejected(self):
        for inputs in [(packet('快手'),),(packet(),dict(packet(),session_id='L2'))]:
            with self.assertRaisesRegex(ValueError,'平台|场次'):
                parse(*inputs)

    def test_simulation_packets_cannot_be_saved_as_sessions(self):
        with self.assertRaisesRegex(ValueError, '模拟'):
            parse(dict(packet(),simulation=True))

    def test_unknown_packet_fields_are_not_silently_lost(self):
        with self.assertRaisesRegex(ValueError,'字段'):
            parse(dict(packet(),paid_orders=[]))

    def test_mapped_xlsx(self):
        from openpyxl import Workbook
        from tempfile import TemporaryDirectory
        import ingest
        with TemporaryDirectory() as folder:
            path=Path(folder)/'本场.xlsx'
            workbook=Workbook()
            sheet=workbook.active
            sheet.append(['相对秒','讨论区文字'])
            sheet.append([34,'观众：报名入口在哪'])
            workbook.save(path)
            workbook.close()
            rows,_=ingest.read_file(path,mapping={'相对秒':'t','讨论区文字':'comment'})
            self.assertEqual(rows[0]['comment'],'报名入口在哪')

    def test_missing_and_peer_metrics_are_not_invented(self):
        for payload,mode in [(packet(),'peer'),(dict(packet(),timeline=[dict(t=0,online=65)],payments=[]),'own')]:
            result=parse(payload,mode=mode)
            self.assertTrue(result['rows'])
            for row in result['rows']:
                self.assertFalse(set(row)&{'enters','leaves','orders','revenue','spend'})

    def test_malformed_payload_and_unscoped_metrics_fail_closed(self):
        for bad in [dict(packet(),timeline=[dict(t=0,enters=55)]),
                    dict(packet(),timeline=[dict(t=0,online=-1)]),
                    dict(packet(),payments=[dict(order_id='1',paid_at=8,amount=55)]),
                    dict(packet(),access_token='synthetic'),
                    dict(packet(),timeline=[dict(t=0,orders=1,interval=30)])]:
            with self.assertRaises(ValueError):
                parse(bad)

    def test_xe_points_require_confirmed_period_and_skip_interpolation(self):
        def sample(t,fill):
            return dict(time_stamp='2026-06-11 20:00:'+t,online_user_num=50,enter_user_num=7,
                        out_user_num=2,is_fill=fill,goods_sale_num=5,goods_sale_price=800)
        p=dict(code=0,data=dict(list=[sample('00',True),sample('30',False)]))
        raw=parse(p,platform='小鹅通')
        self.assertEqual(len(raw['rows']),1)
        self.assertNotIn('enters',raw['rows'][0])
        rows=parse(p,platform='小鹅通',period=30)['rows']
        self.assertEqual((rows[0]['t'],rows[0]['enters'],rows[0]['leaves']),(32,7,2))
        self.assertNotIn('orders',rows[0])
        self.assertNotIn('revenue',rows[0])
        with self.assertRaises(ValueError):
            parse(dict(p,code=100),platform='小鹅通')

    def test_xe_doudian_paid_fen_scoped_and_no_refunds(self):
        paid=dict(doudian_order_id='871',order_status=105,doudian_pay_time='2026-06-11 20:00:03',pay_amount=1090)
        p=dict(code=0,data=dict(list=[paid,paid,dict(paid,doudian_order_id='872',order_status=39)]))
        with self.assertRaisesRegex(ValueError,'本场'):
            parse(p)
        rows=parse(p,scoped=True)['rows']
        self.assertEqual([(r['t'],r['revenue']) for r in rows],[(5,10.9)])

    def test_export_column_binding_requires_original_header(self):
        csv='采集秒,场观快照,渠道花费,统计周期\n0,12,5,60'.encode()
        mapping={'采集秒':'t','场观快照':'online','渠道花费':'spend'}
        result=parse(csv,platform='快手',mapping=mapping)
        self.assertEqual(result['rows'],[dict(t=2,online=12,interval=60,spend=5,source='p0.csv')])
        self.assertEqual(result['columns'][0]['采集秒'],'t')
        with self.assertRaises(ValueError):
            parse(csv,mapping={'采集秒':'t','渠道花费':'t'})

    def test_live_frame_uses_capture_time_and_keeps_ocr_unverified(self):
        def frame(t):
            return dict(t=t,height=300,width=600,lines=[dict(text='在线人数：165',score=.97,box=[1,1,180,32])])
        samples=web.run(json.dumps(dict(action='screen',mode='own',live=True,frames=[frame(1.3),frame(4.5),frame(31.5)])))
        self.assertEqual([r['t'] for r in samples],[1.3,31.5])
        self.assertTrue(all(r['source']=='画面识别' for r in samples))
