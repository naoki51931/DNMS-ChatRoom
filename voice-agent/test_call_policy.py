import unittest
from call_policy import CallPolicy,CallRequest

class CallPolicyTest(unittest.TestCase):
    def test_default_denial(self):
        r=CallRequest("line","peer","incoming","1")
        self.assertFalse(CallPolicy().authorize(r,verified=True,consent=True,routing_ready=True))
    def test_authorization_and_replay(self):
        p=CallPolicy([("line","peer")],auto_answer=True)
        r=CallRequest("line","peer","incoming","1")
        self.assertFalse(p.authorize(r,verified=True,consent=False,routing_ready=True))
        self.assertTrue(p.authorize(r,verified=True,consent=True,routing_ready=True))
        self.assertFalse(p.authorize(CallRequest("line","peer","incoming","2"),verified=True,consent=True,routing_ready=True))
        self.assertTrue(p.finish("1"))
        self.assertFalse(p.authorize(r,verified=True,consent=True,routing_ready=True))
        self.assertFalse(p.authorize(CallRequest("x","peer","incoming","3"),verified=True,consent=True,routing_ready=True))
        self.assertFalse(p.authorize(CallRequest("line","peer","outgoing","4"),verified=True,consent=True,routing_ready=True))
