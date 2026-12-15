import unittest
from call_policy import CallPolicy,CallRequest
from call_controller import CallController

class Fake:
    def __init__(self):self.calls=0;self.fail=False;self.off=False
    def verify(self,r):return dict(verified=True,consent=True,routing_ready=True)
    def matches(self,r):return True
    def begin(self,r):
        self.calls+=1
        if self.fail:raise RuntimeError("unknown")
    def end(self,r):pass
    def confirm_disconnected(self,r):return self.off

class ControllerTest(unittest.TestCase):
    def test_lifecycle(self):
        a=Fake();c=CallController(CallPolicy([("line","peer")],auto_answer=True),a)
        r=CallRequest("line","peer","incoming","1")
        self.assertTrue(c.start(r));self.assertFalse(c.start(r))
        self.assertTrue(c.connected("1"));self.assertTrue(c.end("1"))
        self.assertFalse(c.disconnected("1"));a.off=True
        self.assertTrue(c.disconnected("1"));self.assertFalse(c.start(r))
    def test_uncertain_no_retry(self):
        a=Fake();a.fail=True;c=CallController(CallPolicy([("x","peer")],auto_dial=True),a)
        r=CallRequest("x","peer","outgoing","1")
        with self.assertRaises(RuntimeError):c.start(r)
        self.assertEqual(c.state,"uncertain");self.assertFalse(c.start(r));self.assertEqual(a.calls,1)
