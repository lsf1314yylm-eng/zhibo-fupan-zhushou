import unittest
from copy import deepcopy
from itertools import permutations
from pathlib import Path
from unittest.mock import patch

from openpyxl import Workbook

import analysis
import ingest
import topics
from quality import reconcile


def csv_rows(data, **kwargs):
    with patch.object(Path, "read_bytes", return_value=data.encode("utf-8-sig")):
        return ingest.read_file("后台.csv", **kwargs)


class ImportTests(unittest.TestCase):
    def test_speech_engine_survives_reconciliation(self):
        rows=[dict(t=1,end=3,source='本地转写',asr='SenseVoiceSmall',text='下午开课')]
        for mode in ('own','peer'):
            self.assertEqual(reconcile(rows,[],mode,8)[0][0].get('asr'),'SenseVoiceSmall')

    def test_child_amount_does_not_fall_back_to_repeated_parent_total(self):
        for columns in permutations(["子订单实付金额", "实付金额"]):
            lines = ["主订单号,子订单号,支付时间,支付状态," + ",".join(columns)]
            for child, amount in (("A", "12"), ("B", "8"), ("C", "")):
                values = {"子订单实付金额": amount, "实付金额": "20"}
                lines.append(f"P,{child},7,已支付," + ",".join(values[k] for k in columns))
            rows, warnings = csv_rows("\n".join(lines))
            self.assertEqual([r.get("revenue") for r in rows], [12, 8])
            self.assertTrue(any("缺失" in w and "子订单" in w for w in warnings))

    def test_parent_and_child_columns_require_identifiable_child_details(self):
        for ids in permutations(("主订单号", "子订单号")):
            def table(columns):
                lines = [",".join(ids) + "," + columns]
                for child in ("A", "A", "B", ""):
                    values = {"主订单号": "P", "子订单号": child}
                    lines.append(",".join(values[k] for k in ids) + ",5,已支付,25")
                return csv_rows("\n".join(lines))

            rows, warnings = table("支付时间,支付状态,实付金额")
            self.assertFalse(rows)
            self.assertTrue(any("子订单" in w and "跳过" in w for w in warnings))
            rows, warnings = table("子订单支付时间,子订单支付状态,子订单实付金额")
            self.assertEqual([(r["orders"], r["revenue"]) for r in rows], [(1, 25)] * 2)
            self.assertTrue(any("子订单号" in w and "去重" in w for w in warnings))
            self.assertTrue(any("缺失" in w for w in warnings))

    def test_background_intervals_and_units(self):
        rows, warnings = csv_rows(
            "统计开始时间,统计结束时间,在线观众数,进入直播间人数,离开直播间人数,支付单数,支付GMV（元）,广告花费（元）,来源渠道\n"
            "00:01:00,00:02:00,13,4,0,2,36.8,9,推荐", offset=5)
        self.assertEqual(rows, [dict(t=65, interval=60, online=13, enters=4, leaves=0, orders=2,
                                     revenue=36.8, spend=9, source="后台.csv", channel="推荐")])
        self.assertFalse(warnings)
        rows, _ = csv_rows("区间开始（秒）,统计时长（分钟）,进场人次,离场人次,成交订单量,投流花费\n0,1,3,2,1,5")
        self.assertEqual(rows, [dict(t=0, interval=60, enters=3, leaves=2, orders=1, spend=5, source="后台.csv")])

    def test_bad_interval_keeps_point_observation(self):
        rows, warnings = csv_rows("统计时间,区间结束时间,实时在线,进场人数\n30,20,5,4")
        self.assertEqual(rows, [dict(t=30, online=5, source="后台.csv")])
        self.assertIn("区间", str(warnings))

    def test_explicit_period_and_aggregate_payment_amount(self):
        rows, _ = csv_rows("统计时间,统计周期,支付订单数,实付金额（元）\n0,1分钟,3,19\n60,30秒,0,0")
        self.assertEqual([(r["interval"], r["orders"], r["revenue"]) for r in rows],
                         [(60, 3, 19), (30, 0, 0)])
        rows, warnings = csv_rows("统计时间,统计周期,统计结束时间,订单数\n0,30,60,2")
        self.assertFalse(rows)
        self.assertIn("区间", str(warnings))

    def test_require_paid_evidence_and_unique_ids(self):
        rows, _ = csv_rows("商家订单号,订单支付时间,是否支付,实际付款金额\nA,4,是,9\nB,6,否,9\nC,8,,9")
        self.assertEqual(rows, [dict(t=4, orders=1, revenue=9, source="后台.csv")])
        rows, _ = csv_rows("订单ID,支付时间,支付状态,订单状态,支付金额\nX,1,成功,已完成,2\nY,2,,已完成,3")
        self.assertEqual(rows, [dict(t=1, orders=1, revenue=2, source="后台.csv")])

    def test_cumulative_and_ambiguous_counts(self):
        rows, _ = csv_rows("数据时间,累计支付单数,累计支付金额（元）,成交人数,下单人数,观看人次\n0,4,10,8,12,40\n60,5,17,9,14,52")
        self.assertEqual(rows, [dict(t=0, interval=60, orders=1, revenue=7, source="后台.csv")])

    def test_paid_xlsx_rows_and_shared_order_ids(self):
        book = Workbook()
        sheet = book.active
        sheet.append(["平台订单号", "支付成功时间", "付款状态", "订单状态", "买家实付金额（元）", "订单金额"])
        for order_id, state in [("001", "已付款"), ("001", "已付款"), ("002", "待支付"),
                                ("003", "支付完成"), ("004", "已退款"), (None, "已支付")]:
            sheet.append([order_id, "2026-01-01 12:00:05", state, "已完成", 19, 25])
        seen = set()
        with patch("openpyxl.load_workbook", return_value=book):
            rows, warnings = ingest.read_file("订单.xlsx", start="2026-01-01T12:00", seen_orders=seen)
        self.assertEqual(seen, {"001", "003"})
        self.assertEqual([(r["t"], r["orders"], r["revenue"]) for r in rows], [(5, 1, 19)] * 2)
        self.assertIn("缺失订单号", str(warnings))
        self.assertNotIn("001", str(rows))
        rows, _ = csv_rows("主订单编号,付款完成时间,订单支付状态,订单实付金额\n001,5,支付成功,19", seen_orders=seen)
        self.assertFalse(rows)

    def test_public_chat_only(self):
        rows, _ = csv_rows("评论时间,评论文本,评论用户昵称,直播间在线人数,订单数,投放金额\n2,小张：多少钱,小张,8,5,20",mode="peer")
        self.assertEqual(rows, [dict(t=2, online=8, comment="多少钱", source="后台.csv")])


class ReconcileTests(unittest.TestCase):
    merge = staticmethod(reconcile)

    def test_full_duration_bucket_and_missing_payment_amount_cannot_produce_average(self):
        for pair in permutations([dict(t=0, interval=60, orders=5, revenue=500), dict(t=15, orders=1)]):
            rows, warnings = reconcile(pair, [], "own", 60)
            s = analysis.analyze(rows, 60, "own")["summary"]
            self.assertEqual((s["orders"], s["revenue"], s["price"]), (None, None, None))
            self.assertIn("冲突", str(warnings))

    def test_implicit_thirty_second_spend_overlaps_explicit_bucket(self):
        for pair in permutations([dict(t=0, spend=0), dict(t=15, interval=30, spend=4)]):
            rows, warnings = reconcile(pair, [], "own", 60)
            self.assertFalse(any("spend" in r for r in rows))
            self.assertIn("冲突", str(warnings))

    def test_mixed_payments_excluded_in_both_file_orders(self):
        speech = dict(t=2, end=5, text="今天课程介绍")
        bucket = dict(t=30, interval=60, orders=5, revenue=500, enters=9)
        for point in (dict(t=30, orders=1), dict(t=70, orders=1, revenue=20)):
            for pair in permutations([bucket, point]):
                rows, warnings = reconcile([speech, *pair], [], "own", 120)
                summary = analysis.analyze(rows, 120, "own")["summary"]
                self.assertTrue(all(summary[k] is None for k in ("orders", "revenue", "price")))
                self.assertEqual(analysis.window(rows, 120, "own", 30, 90)["enters"], 9)
                self.assertNotIn("pay", topics.extract(dict(rows=rows, mode="own", duration=120))[0])
                self.assertTrue(any("订单" in w and "冲突" in w for w in warnings))
                valid = [dict(t=90, orders=1, revenue=v) for v in (20, 30)]
                rows, _ = reconcile([*pair, *valid], [], "own", 120)
                self.assertEqual([(r["t"], r["orders"]) for r in rows if r.get("orders")], [(90, 1)] * 2)
                self.assertEqual(analysis.analyze(rows, 120, "own")["summary"]["price"], 25)

    def test_disputed_bucket_invalidates_both_amount_and_count(self):
        base = dict(t=0, interval=60, orders=5, revenue=500)
        for other in (dict(orders=2), dict(revenue=400), dict(t=15, interval=30, revenue=200)):
            for pair in permutations([base, dict(t=0, interval=60) | other]):
                rows, warnings = reconcile(pair, [], "own", 60)
                self.assertFalse(any("orders" in r or "revenue" in r for r in rows))
                self.assertIn("冲突", str(warnings))

    def test_duplicate_metrics_keep_channel_and_disputed_spend_cannot_prove_zero(self):
        stats = [dict(t=t, interval=30, enters=10, spend=0) for t in range(0, 120, 30)]
        stats.append(dict(t=90, end=95, text="课程介绍"))
        surge = dict(t=120, interval=30, enters=60, spend=0)
        for extra, expected in [(dict(channel="千川"), "conflict"), (dict(spend=4), "unknown")]:
            for pair in permutations([surge, surge | extra]):
                rows, warnings = reconcile([*stats, *pair], [dict(t=120, interval=30, enters=90, spend=7)], "own", 150)
                b = analysis.window(rows, 150, "own", 120, 150)
                self.assertEqual(b["enters"], 60)
                self.assertEqual(b["spend"], None if "spend" in extra else 0)
                if "spend" in extra:
                    self.assertTrue(any("消耗" in w and "冲突" in w for w in warnings))
                self.assertEqual(topics.extract(dict(rows=rows, mode="own", duration=150))[0]["surge"]["status"], expected)

    def test_spend_overlap_invalidates_all_disputed_windows_only(self):
        spend = [dict(t=t, interval=30, spend=v) for t, v in [(0, 0), (15, 4), (30, 0)]]
        for order in permutations(spend):
            rows, _ = reconcile([*order, dict(t=60, interval=30, spend=9)], [], "own", 90)
            self.assertEqual([r["spend"] for r in rows if "spend" in r], [9])

    def test_table_only_session_detects_shorter_metric(self):
        _, warnings = self.merge([dict(t=0, interval=60, enters=10), dict(t=0, interval=30, leaves=1)],
                                 [], "own", None)
        self.assertTrue(any("离场" in w and "00:00:30–00:01:00" in w for w in warnings))
        self.assertFalse(any("进场" in w for w in warnings))

    def test_conflict_shows_numeric_evidence_and_clipped_window_is_not_prorated(self):
        rows, warnings = self.merge([dict(t=0, enters=4, interval=60)],
                                    [dict(t=0, enters=137, interval=60)], "own", 40)
        self.assertTrue(any("画面识别" in w and "137" in w and "冲突" in w for w in warnings))
        self.assertTrue(any("进场" in w and "超出" in w for w in warnings))
        self.assertIsNone(analysis.window(rows, 40, "own", 0, 40)["enters"])

    def test_trusted_subtitles_keep_real_overlap_and_suppress_ocr_until_end(self):
        primary = [dict(t=10, end=14, text="第一句"), dict(t=13, end=17, text="第二句")]
        rows, _ = self.merge(primary, [dict(t=16, text="画面"), dict(t=17, text="新内容")], "own", 30)
        self.assertEqual([r["text"] for r in rows], ["第一句", "第二句", "新内容"])

    def test_mixed_ocr_row_is_split_by_metric_and_trust(self):
        exports = [dict(t=0, interval=30, enters=0, online=12, source="后台")]
        observed = [dict(t=30, interval=30, online=16, enters=4, orders=1, revenue=10, spend=4),
                    dict(t=0, interval=30, online=10, enters=3, leaves=2, source="画面识别")]
        before = deepcopy((exports, observed))
        rows, warnings = self.merge(exports, observed, "own", 60)
        self.assertEqual((exports, observed), before)
        self.assertEqual([r["t"] for r in rows], sorted(r["t"] for r in rows))
        self.assertEqual([r["online"] for r in rows if "online" in r], [12, 16])
        self.assertEqual([r["enters"] for r in rows if "enters" in r], [0, 4])
        refs = [r for r in rows if r.get("quality") == "low"]
        self.assertTrue(all(r["source"] == "画面识别" and "online" not in r for r in refs))
        self.assertEqual([r["leaves"] for r in refs if "leaves" in r], [2])
        self.assertTrue(any("进场" in w and "冲突" in w for w in warnings))
        self.assertTrue(any("在线" in w and "冲突" in w for w in warnings))
        self.assertTrue(any("进场" in w and "缺口" in w for w in warnings))
        report = analysis.analyze(rows, 60, "own")
        self.assertEqual(report["summary"]["peak"], 16)
        for key in ("orders", "revenue", "spend", "roi"):
            self.assertIsNone(report["summary"][key])
        self.assertEqual([b["enters"] for b in report["bins"]], [0, None])
        self.assertEqual(self.merge(rows, [], "own", 60)[0], rows)

    def test_overlapping_windows_do_not_split_or_double_count(self):
        rows, warnings = self.merge(
            [dict(t=0, interval=60, spend=5), dict(t=0, interval=60, spend=5, orders=3),
             dict(t=30, interval=30, orders=2), dict(t=90, interval=30, spend=4)],
            [dict(t=45, interval=30, spend=9), dict(t=60, interval=30, orders=1)] * 2, "own", 120)
        self.assertEqual([r["orders"] for r in rows if "orders" in r], [1])
        self.assertFalse(any("orders" in r and r.get("quality") != "low" for r in rows))
        self.assertTrue(any("订单" in w and "冲突" in w for w in warnings))
        self.assertTrue(any("消耗" in w and "缺口" in w for w in warnings))
        self.assertIsNone(analysis.window(rows, 120, "own", 0, 120)["spend"])
        self.assertEqual(analysis.window(rows, 120, "own", 0, 60)["spend"], 5)

    def test_distinct_payments_at_same_time_remain_point_events(self):
        rows, warnings = self.merge([dict(t=5, orders=1, revenue=10)] * 2, [], "own", 60)
        self.assertEqual(analysis.analyze(rows, 60, "own")["summary"]["orders"], 2)
        self.assertFalse(any("缺口" in w for w in warnings))

    def test_subtitle_and_chat_fill_gaps_without_repeating_nearby_text(self):
        rows, _ = self.merge([dict(t=10, end=14, text="主播原话", stage="答疑互动"),
                              dict(t=10, comment="有回放吗？")],
                             [dict(t=11, text="重叠字幕", comment="有 回放吗"),
                              dict(t=10, comment="多少钱"), dict(t=14, text="下一段"),
                              dict(t=50, comment="有回放吗？")] * 2, "own", 60)
        self.assertEqual([r["text"] for r in rows if "text" in r], ["主播原话", "下一段"])
        self.assertEqual([r["comment"] for r in rows if "comment" in r], ["有回放吗？", "多少钱", "有回放吗？"])
        self.assertEqual(rows[0]["stage"], "答疑互动")

    def test_peer_uses_allowlist_for_both_inputs(self):
        private = dict(orders=7, revenue=1234, enters=8, leaves=5, spend=300, viewers=120, interval=30,
                       channel="私密渠道", order_id="私密编号", nickname="私密昵称")
        rows, warnings = self.merge([dict(t=0, online=9, **private), dict(t=20, **private)],
                                    [dict(t=30, text="公开话术", **private)], "peer", 60)
        self.assertEqual(len(rows), 2)
        for row in rows:
            self.assertLessEqual(set(row), {"t", "source", "online", "text"})
        self.assertNotIn("私密", str((rows, warnings)))
        self.assertNotIn("订单", str(warnings))

    def test_low_export_does_not_block_public_observations(self):
        rows, _ = self.merge([dict(t=10, online=20, quality="low")],
                             [dict(t=10, online=3)] * 2, "own", 30)
        self.assertEqual([r["online"] for r in rows if r.get("quality") != "low"], [3])


if __name__ == "__main__":
    unittest.main()
