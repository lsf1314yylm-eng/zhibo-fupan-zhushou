import unittest
from video import screen, merge, prompts, accept
import analysis

def line(text,x=32,y=410,score=.98):
    return dict(text=text,score=score,box=[x,y,x+300,y+35])
def frame(t,*lines):
    return dict(t=t,width=1000,height=700,lines=list(lines))

class VideoTests(unittest.TestCase):
    def test_filter_deduplicate_and_mask(self):
        a=line("小林：怎么报名 13800000000")
        b=line("老师今天讲的是摄影课",350,432)
        rows=screen([frame(0,a,b,line('异常：有优惠',score=.7),line('在线人数：1450',480,26)),
                     frame(2,a,b),frame(4),frame(6,a)],"own")
        self.assertEqual([r['t'] for r in rows if 'comment' in r],[0,6])
        self.assertNotIn('小林',str(rows))
        self.assertNotIn('13800000000',str(rows))
        self.assertEqual([r['online'] for r in rows if 'online'in r],[1450])
        self.assertEqual(sum('text' in r for r in rows),1)
    def test_peer_metrics_overlap_and_conflicts(self):
        a=line("近30秒进入人数：45",0,21)
        b=line("近30秒订单：9",380,36)
        frames=[frame(0,a),frame(30,a,b),frame(32,a,b),frame(60,a,line("近30秒进入人数：66"))]
        rows=screen(frames,"own")
        self.assertEqual([(r['t'],r['enters']) for r in rows if 'enters' in r],[(0,45)])
        self.assertFalse(screen(frames,"peer"))
        final=merge([dict(t=0,enters=5,interval=30)],rows)
        self.assertEqual([r['enters'] for r in final if 'enters' in r],[5])
        self.assertEqual([r['orders'] for r in final if 'orders' in r],[9])
    def test_side_comments_and_subtitle_priority(self):
        rows=screen([frame(30,line('访客：请问课程价格多少',675,360),line("今天讲构图的三个步骤",340,471))],"own")
        final=merge([dict(t=29,end=32,text="语音原话")],rows)
        self.assertEqual([r.get('text') for r in final if 'text' in r],['语音原话'])
        self.assertEqual([r.get('comment') for r in final if 'comment' in r],['请问课程价格多少'])
    def test_second_quote_inside_price_segment(self):
        rows=[dict(t=0,end=5,text='这套课价格是 980 元'),dict(t=17,end=20,text='980元是整期学费')]
        jobs=prompts(rows,analysis.analyze(rows,20,'own'))
        self.assertEqual([job['stage'] for job in jobs],['公布价格','公布价格'])
        self.assertTrue(all(label.startswith('公布价格|') for label in jobs[1]['choices'].values()))

    def test_grounding(self):
        rows=[dict(t=1,text="这套课价格是 980 元"),dict(t=3,comment="能分期吗？")]
        jobs=prompts(rows,analysis.analyze(rows,40,'own'))
        self.assertEqual(len(jobs),1)
        self.assertIn('能分期吗',jobs[0]['prompt'])
        self.assertEqual(jobs[0]['choices']['B'],'公布价格|付款方式')
        self.assertEqual(accept(rows,jobs,['Z']),[])
        self.assertEqual(accept(rows,jobs,['总收入800万']),[])
        result=accept(rows,jobs,['B'])
        self.assertEqual(len(result),1)
        self.assertEqual(result[0]['t'],1)
        self.assertIn('980',result[0]['reason'])
        self.assertNotIn('800万',str(result))

if __name__=='__main__':unittest.main()
