import tempfile
import unittest
from pathlib import Path
import ingest

class StreamSignals(unittest.TestCase):
    def test_monitors_are_timestamped_private_samples(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / '推流.csv'
            path.write_text('时间,码率(kbps),帧率(fps),丢帧率(%),断流次数,在线人数\n'
                            '00:00:10,3240,29.97,1.2%,0,200\n'
                            '00:00:40,1800,24,102,1,213\n', encoding='utf-8-sig')
            rows,warnings = ingest.read_file(path,offset=5)
            self.assertEqual([rows[0][k] for k in ('t','bitrate','fps','dropPct','outages')],[15,3240,29.97,1.2,0])
            self.assertNotIn('dropPct',rows[1])
            self.assertTrue(warnings)
            public,_ = ingest.read_file(path,mode='peer')
            self.assertEqual(public[0]['online'],200)
            self.assertTrue(all(not row.keys() & {'bitrate','fps','dropPct','outages'} for row in public))
