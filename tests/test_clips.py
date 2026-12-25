import unittest
import analysis
import topics
import video


def clips(rows, mode='own', duration=360):
    return topics.extract(dict(rows=rows, duration=duration, mode=mode))


def speech(t, text):
    return dict(t=t,end=t+5,text=text,source='本地转写')


class ClipTests(unittest.TestCase):
    def setUp(self):
        self.lines=[speech(90,'先看一个学员案例'),speech(100,'我们会逐份点评作业'),speech(110,'这套课今天的价格是980元')]
        self.lines += [dict(t=125,comment='怎么报名'),dict(t=159,orders=1,revenue=980)]

    def test_sequence_not_three_conversions(self):
        items=clips(self.lines)
        self.assertEqual(len(items),1)
        clip=items[0]
        self.assertEqual(len(clip['quotes']),3)
        self.assertIn('学员案例',clip['context'])
        self.assertIn('公布价格',clip['context'])
        self.assertEqual(clip['intent']['count'],1)
        self.assertEqual(clip['pay']['count'],1)
        self.assertEqual(clip['pay']['events'],1)

    def test_nearest_completed_clip_and_intervening_event(self):
        items=clips(self.lines+[speech(140,'有没有遇到新的问题'),dict(t=145,comment='退款怎么办')])
        self.assertEqual([r['t'] for r in items if r.get('intent')],[90])
        self.assertEqual([r['t'] for r in items if r.get('pay')],[140])
        self.assertIn('objection',items[-1])
        self.assertEqual(len(clips(self.lines+[dict(t=99,comment='我想报名')])),2)

    def test_one_payment_bucket_never_prorated(self):
        rows=self.lines[:3]+[dict(t=90,interval=30,orders=8),dict(t=120,interval=60,orders=2)]
        self.assertEqual(clips(rows)[0]['pay']['count'],2)
        self.assertFalse(clips(rows+[dict(t=130,orders=1)])[0].get('pay'))
        self.assertFalse(clips(rows,'peer')[0].get('pay'))
        self.assertFalse(clips(self.lines[:3]+[dict(t=296,orders=1)])[0].get('pay'))

    def test_feedback_mid_sentence_preserves_completed_quote(self):
        a=dict(t=0,end=5.8,text="摄影课价格是980元")
        b=dict(t=5.8,end=9.8,text="大家先听完介绍")
        rows=[a,b,dict(t=8,comment="怎么报名"),dict(t=12,comment="可以分期吗")]
        items=clips(rows)
        self.assertEqual([(c["end"],c["intent"]["count"]) for c in items if c.get("intent")],[(5.8,1)])
        self.assertEqual([c["t"] for c in items if c.get("ask")],[5.8])

    def test_corroboration_and_risk(self):
        stats=[dict(t=t,interval=30,enters=60 if t==120 else 10,
                    leaves=80 if t==120 else 10,online=100,spend=0) for t in range(0,300,30)]
        base=stats+self.lines
        first=clips(base)[0]
        self.assertEqual(first['surge']['status'],'zero')
        self.assertEqual(first['risk']['count'],.5)
        self.assertNotIn('risk',clips(base,'peer')[0])
        stats[3].pop('spend')
        self.assertEqual(clips(base)[0]['surge']['status'],'unknown')
        stats[3].update(spend=0,channel='广告')
        self.assertEqual(clips(base)[0]['surge']['status'],'conflict')

    def test_stage_matches_the_report_between_two_price_cues(self):
        rows=[speech(0,'价格是980元'),speech(6,'还有这几项'),dict(t=8,comment='怎么报名'),
              dict(t=12,comment='可以分期吗'),speech(17,'980元是整期学费'),speech(60,'回到这里')]
        items=clips(rows)
        self.assertEqual(items[1]['context'],'公布价格')
        self.assertEqual(items[-1]['stage'],'其他话术')

    def test_refund_question_gets_aftercare_advice(self):
        rows=[speech(0,'先听完介绍'),dict(t=7,comment='可以退款吗')]
        card=topics.brief(clips(rows),rows,'own')[0]
        self.assertIn('售后',card['advice'])
        self.assertIn('退款',str(card['evidence']))

    def test_evidence_and_ai(self):
        rows=self.lines
        items=clips(rows)
        report=analysis.analyze(rows,360,'own')
        brief=topics.brief(items,rows,'own')
        self.assertEqual(len(brief),1)
        self.assertIn('支付',brief[0]['fact'])
        self.assertIn('怎么报名',str(brief[0]['evidence']))
        jobs=video.prompts(rows,report,items)
        self.assertEqual(len(jobs),1)
        self.assertIn('怎么报名',jobs[0]['prompt'])
        self.assertIn('支付',jobs[0]['prompt'])
        self.assertIn('980',jobs[0]['prompt'])
        self.assertIn('点评',jobs[0]['prompt'])
        self.assertEqual(video.accept(rows,jobs,['订单500单']),[])
        self.assertNotIn('支付',str(topics.brief(clips(rows,'peer'),rows,'peer')))

    def test_calibration_scope(self):
        lines=[{'text':'请问怎么报名','score':.98,'box':[20,18,350,50],'key':'comment'},
               {'text':'1286','score':.98,'box':[400,40,480,80],'key':'online'}]
        obs=video.screen([dict(t=0,width=640,height=480,lines=lines)],'own')
        self.assertEqual([r.get('comment') for r in obs if 'comment' in r],['请问怎么报名'])
        self.assertTrue(any(r.get('online')==1286 for r in obs))

    def test_dashboard_is_never_a_comment(self):
        labels=['支付金额：199元','投流消耗：99元','某类销售：200元']
        lines=[dict(text=t,key='metrics',score=.99,box=[20,300,300,320]) for t in labels]
        lines.append(dict(text='近30秒支付金额：99元',key='metrics',score=.99,box=[20,330,300,350]))
        frame=dict(t=30,width=960,height=540,lines=lines)
        self.assertEqual(video.screen([frame],'peer'),[])
        self.assertEqual([r.get('revenue') for r in video.screen([frame],'own')],[99])

    def test_peer_edits_are_masked_before_storage_and_on_reanalysis(self):
        import web
        data=dict(mode='peer',duration=60,rows=[dict(t=8,source='样本',text='原话')])
        edited='添加手机号 13800000000'
        result=web.finalize(dict(**data,edits=[dict(t=8,source='样本',before='原话',after=edited)]))
        self.assertNotIn('13800000000',str(result))
        data['rows'][0]['text']=edited
        self.assertNotIn('13800000000',str(web.rebuild(data)))

    def test_sales_workflow_explains_uncertainty(self):
        rows=self.lines
        items=clips(rows)
        jobs=video.prompts(rows,analysis.analyze(rows,360,'own'),items)
        self.assertIn('支付延迟',jobs[0]['prompt'])
        self.assertIn('报名路径',jobs[0]['prompt'])
        self.assertNotIn('13800000000',str(jobs))
        self.assertTrue(all(job['choices'] for job in jobs))


if __name__=='__main__':unittest.main()
