"""Three hours of synthetic events. Media model performance is tested separately."""
import unittest
import json

import web


class FullSession(unittest.TestCase):
    def test_long_timeline_and_boundaries(self):
        def call(action,**data):
            result=json.loads(web.dispatch(json.dumps(dict(action=action,**data))))
            self.assertNotIn('error',result)
            return result['result']

        duration=10800
        rows=[]
        orders=0
        audience=900
        for t in range(0,duration,30):
            # Repeat the same teaching/offer sequence every five minutes.
            offset=t%300
            incoming=180 if offset==120 else 20
            outgoing=180 if offset==210 else 20
            spend=0 if t<5400 else 4.25
            rows.append(dict(t=t,interval=30,online=audience,enters=incoming,leaves=outgoing,
                             channel='推荐' if not spend else '广告',spend=spend,source='经营.csv'))
            audience+=incoming-outgoing
            for second,text in [(0,'欢迎大家'),(10,'大家拍照时有没有遇到这个难题'),(20,'第一步先看光线方向')]:
                if offset==90:
                    text=['先看学员案例','我们会逐份点评作业','这套课程的价格是980元'][second//10]
                rows.append(dict(t=t+second,end=t+second+5,text=text,source='课堂.srt'))
            if offset==120:
                rows.extend([dict(t=t+1,comment='怎么报名',source='弹幕.csv'),dict(t=t+2,orders=1,revenue=980,source='订单.csv')])
                orders+=1
        rows.append(dict(t=duration,online=audience,source='经营.csv'))
        result=call('finalize',mode='own',duration=duration,rows=rows)
        self.assertEqual(len(result['report']['bins']),360)
        self.assertEqual(result['report']['summary']['orders'],orders)
        self.assertEqual(result['report']['summary']['revenue'],980*orders)
        self.assertEqual(result['report']['summary']['spend'],180*4.25)
        self.assertEqual(sum(item.get('pay',{}).get('count',0) for item in result['items']),orders)
        self.assertEqual(sum(item.get('intent',{}).get('count',0) for item in result['items']),36)
        self.assertEqual({c['surge']['status'] for c in result['items'] if 'surge' in c},{'zero','paid'})
        self.assertTrue(any('学员案例' in c['context'] and c.get('pay') for c in result['items']))
        self.assertTrue(any(c.get('risk') for c in result['items']))
        self.assertGreaterEqual(len(result['briefs']),3)
        jobs=call('prompts',mode='own',report=result['report'],rows=result['rows'],items=result['items'])
        self.assertTrue(1<=len(jobs)<=6)
        peer=call('finalize',mode='peer',duration=duration,rows=rows)
        self.assertIsNone(peer['report']['summary']['orders'])
        self.assertFalse(any(k in c for c in peer['items'] for k in ('pay','risk','surge','steady')))
        self.assertFalse(any(k in r for r in peer['rows'] for k in ('orders','revenue','spend','channel','enters','leaves')))


if __name__=='__main__':unittest.main()
