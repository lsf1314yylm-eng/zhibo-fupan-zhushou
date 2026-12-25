import unittest
from io import BytesIO
from openpyxl import load_workbook
import analysis
import workbook


class Workbooks(unittest.TestCase):
    def export(self, mode):
        rows=[dict(t=0,online=90,enters=40,leaves=10,orders=2,revenue=1960,spend=100,interval=60,channel='广告'),
              dict(t=15,end=22,text='=1+1',source='字幕'),dict(t=16,comment='怎么报名'),
              dict(t=17,comment='bad',quality='low'),dict(t=60,online=120)]
        s=dict(title='测试',platform='其他',mode=mode,start='',duration=60,rows=rows,report=analysis.analyze(rows,60,mode))
        return load_workbook(BytesIO(workbook.export(s)))

    def test_values_and_safety(self):
        w=self.export('own')
        self.assertIn('运营明细',w.sheetnames)
        self.assertEqual(w['投流明细']['C2'].value,40)
        self.assertEqual(w['投流明细']['F2'].value,100)
        self.assertEqual(w['投流明细']['I2'].value,19.6)
        self.assertEqual(w['投流明细']['J2'].value,50)
        self.assertEqual(w['30秒明细']['C2'].value,90)
        self.assertIsNone(w['30秒明细']['H2'].value)
        self.assertEqual(w['原话与评论']['C2'].value,'=1+1')
        self.assertEqual(w['原话与评论']['C2'].data_type,'s')
        self.assertEqual(w['原话与评论'].max_row,3)
        self.assertEqual(w['运营明细'].freeze_panes,'A2')
        self.assertTrue(w['运营明细'].auto_filter.ref)

    def test_public_only(self):
        w=self.export('peer')
        self.assertNotIn('投流明细',w.sheetnames)
        text=str([list(sheet.values) for sheet in w])
        for word in ['1960','广告','投流消耗','进入人次','订单数','bad']:
            self.assertNotIn(word,text)
