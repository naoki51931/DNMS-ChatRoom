"""Adapter contract for external calls. No real client adapter is bundled."""
from threading import RLock
from call_policy import CallRequest

class CallController:
    def __init__(self,policy,adapter):
        self.policy=policy
        self.adapter=adapter
        self.lock=RLock()
        self.active=None
        self.state="idle"

    def start(self,request:CallRequest):
        with self.lock:
            if self.state!="idle": return False
            # Adapter must independently verify identity, consent and audio routing.
            checks=self.adapter.verify(request)
            if not self.policy.authorize(request,verified=checks.get("verified") is True,consent=checks.get("consent") is True,routing_ready=checks.get("routing_ready") is True): return False
            self.active=request
            self.state="connecting"
            try:
                # Recheck observed client state immediately before acting.
                if not self.adapter.matches(request): raise RuntimeError("Client state changed")
                self.adapter.begin(request)
                return True
            except Exception:
                # Unknown action outcome: never automatically retry or release the slot.
                self.state="uncertain"
                raise

    def connected(self,event_id):
        with self.lock:
            if self.state!="connecting" or not self.active or self.active.event_id!=event_id:return False
            self.state="active"
            return True

    def end(self,event_id):
        with self.lock:
            if not self.active or self.active.event_id!=event_id or self.state not in ("connecting","active"):return False
            self.state="ending"
            try:self.adapter.end(self.active)
            except Exception:
                self.state="uncertain"
                raise
            return True

    def disconnected(self,event_id):
        with self.lock:
            if not self.active or self.active.event_id!=event_id:return False
            if not self.adapter.confirm_disconnected(self.active):return False
            self.policy.finish(event_id)
            self.active=None
            self.state="idle"
            return True
