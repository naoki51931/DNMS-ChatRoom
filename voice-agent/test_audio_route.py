import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import audio_route as ar
class Fake:
    def __init__(self):
        self.values={(flow,role):f"old-{flow}-{role}" for flow in (0,1) for role in range(3)}
        self.fail=None
    def current(self,flow,role):return self.values[flow,role]
    def set(self,id,role):
        flow=0 if "speaker" in id or id.startswith("old-0") else 1
        if (id,role)==self.fail:raise RuntimeError("switch failed")
        self.values[flow,role]=id
    def plan(self):
        return [{"flow":f,"role":r,"before":v,"target":"speaker" if f==0 else "cable"} for (f,r),v in self.values.items()]
class RouteTest(unittest.TestCase):
    def test_restore_respects_manual_change(self):
        with tempfile.TemporaryDirectory() as tmp,patch.object(ar,"JOURNAL",Path(tmp)/"route.json"):
            a=Fake();plan=a.plan();ar.apply(a,plan)
            self.assertEqual(a.values[1,2],"cable")
            a.values[1,2]="manual"
            self.assertTrue(ar.restore(a,plan))
            self.assertEqual(a.values[1,2],"manual")
            self.assertEqual(a.values[0,1],"old-0-1")
            self.assertFalse(ar.JOURNAL.exists())
    def test_failed_switch_rolls_back(self):
        with tempfile.TemporaryDirectory() as tmp,patch.object(ar,"JOURNAL",Path(tmp)/"route.json"):
            a=Fake();old=a.values.copy();a.fail=("cable",1)
            with self.assertRaises(RuntimeError):ar.apply(a,a.plan())
            self.assertEqual(a.values,old)
            self.assertFalse(ar.JOURNAL.exists())
if __name__=="__main__":unittest.main()
