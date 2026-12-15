"""Policy foundation; does not operate LINE or X clients."""
from dataclasses import dataclass

@dataclass(frozen=True)
class CallRequest:
    channel: str
    peer_id: str
    direction: str
    event_id: str

class CallPolicy:
    def __init__(self, allowed_peers=(), auto_answer=False, auto_dial=False):
        self.allowed_peers=frozenset(allowed_peers)
        self.auto_answer=auto_answer
        self.auto_dial=auto_dial
        self.active=None
        self.seen=set()

    def authorize(self, request, *, verified=False, consent=False, routing_ready=False):
        if request.channel not in ("line","x") or request.direction not in ("incoming","outgoing"):
            return False
        if not request.peer_id or not request.event_id or not verified or not consent or not routing_ready:
            return False
        if (request.channel,request.peer_id) not in self.allowed_peers:
            return False
        if not (self.auto_answer if request.direction=="incoming" else self.auto_dial):
            return False
        if self.active is not None or request.event_id in self.seen or len(self.seen)>=10000:
            return False
        self.seen.add(request.event_id)
        self.active=request.event_id
        return True

    def finish(self,event_id):
        if self.active!=event_id or self.active is None:
            return False
        self.active=None
        return True
