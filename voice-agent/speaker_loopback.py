"""WASAPI receive loopback: never use the cable as incoming audio."""
import queue
def open_loopback(endpoint):
    import pyaudiowpatch as pa
    import numpy as np
    from audio_route import Audio,virtual
    audio=Audio()
    if audio.current(0,1)!=endpoint or virtual(audio.name(endpoint)):raise RuntimeError("DNMS_CAPTURE_OPEN_FAILED")
    p=pa.PyAudio()
    try:
        d=p.get_default_wasapi_loopback()
        if not d["isLoopbackDevice"] or virtual(d["name"]):raise ValueError()
        rate=int(d["defaultSampleRate"]);channels=int(d["maxInputChannels"])
        if not 1<=channels<=32:raise ValueError()
        frames=max(1,round(rate*.03));packets=queue.Queue(maxsize=32)
        def callback(data,count,t,status):
            try:packets.put_nowait((data,bool(status & pa.paInputOverflow)))
            except queue.Full:pass
            return (None,pa.paContinue)
        stream=p.open(format=pa.paFloat32,channels=channels,rate=rate,input=True,input_device_index=d["index"],frames_per_buffer=frames,stream_callback=callback)
        class Reader:
            pending=np.empty((0,channels),dtype=np.float32)
            def read(self,n):
                overflow=False
                while len(self.pending)<n:
                    try:raw,flag=packets.get(timeout=.03);overflow|=flag
                    except queue.Empty:raw=np.zeros((n-len(self.pending),channels),dtype=np.float32).tobytes()
                    self.pending=np.concatenate((self.pending,np.frombuffer(raw,dtype=np.float32).reshape(-1,channels)))
                out=self.pending[:n];self.pending=self.pending[n:]
                return out,overflow
            def close(self):
                try:stream.close()
                finally:p.terminate()
        return Reader(),rate
    except Exception:
        p.terminate()
        raise RuntimeError("DNMS_CAPTURE_OPEN_FAILED") from None
