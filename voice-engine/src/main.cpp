#include "group_call.hpp"
#include "call_state.hpp"
#include "interrupt.hpp"
#include "sse.hpp"
#include "work_queue.hpp"
#include <thread>
#include "noise.hpp"
#include "vad.hpp"
#include <charconv>
#include <iostream>
#include <string_view>
#include <array>
#include <cstddef>

template <std::size_t N> class RingBuffer {
    static_assert(N > 0);
    std::array<float, N> data{};
    std::size_t head = 0, tail = 0, count = 0;
public:
    bool push(float value) { if (count == N) return false; data[tail] = value; tail = (tail + 1) % N; ++count; return true; }
    bool pop(float& value) { if (!count) return false; value = data[head]; head = (head + 1) % N; --count; return true; }
};
int probe_capture();
int check_capture_endpoint(const wchar_t*);
int probe_stt(const char* model);
int stt_worker(const char* model);
int transcribe_pcm(const char*,const char*);
int record_pcm(const char*,int,const wchar_t*,bool);
int list_audio_devices();
int probe_onnx(const char*);
int run_onnx_fixture(const char*,const char*,const char*);
int run_onnx_audio(const char*,const char*,const char*);
int main(int argc, char** argv) {
    if(argc==3&&std::string_view(argv[1])=="--check-capture"){std::wstring id;for(unsigned char ch:std::string_view(argv[2])){if(ch>=128)return 1;id+=static_cast<wchar_t>(ch);}return check_capture_endpoint(id.c_str());}
    if(argc==3&&std::string_view(argv[1])=="--stt-worker")return stt_worker(argv[2]);
    if(argc==5&&std::string_view(argv[1])=="--run-onnx-fixture")return run_onnx_fixture(argv[2],argv[3],argv[4]);
    if(argc==5&&std::string_view(argv[1])=="--run-onnx-audio")return run_onnx_audio(argv[2],argv[3],argv[4]);
    if(argc==3&&std::string_view(argv[1])=="--probe-onnx")return probe_onnx(argv[2]);
    if(argc==2 && std::string_view(argv[1])=="--list-audio")return list_audio_devices();
    if((argc==4||argc==5) && (std::string_view(argv[1])=="--record-pcm"||std::string_view(argv[1])=="--record-utterance")) {
        int seconds=0;std::string_view value(argv[3]);auto r=std::from_chars(value.data(),value.data()+value.size(),seconds);
        if(r.ec!=std::errc{}||r.ptr!=value.data()+value.size())return 1;
        std::wstring endpoint;
        if(argc==5){for(unsigned char ch:std::string_view(argv[4])){if(ch>=128)return 1;endpoint+=static_cast<wchar_t>(ch);}}
        return record_pcm(argv[2],seconds,argc==5?endpoint.c_str():nullptr,std::string_view(argv[1])=="--record-utterance");
    }
    if(argc==4 && std::string_view(argv[1])=="--transcribe-pcm") return transcribe_pcm(argv[2],argv[3]);
    if(argc==2 && std::string_view(argv[1])=="--probe-capture") return probe_capture();
    if(argc==3 && std::string_view(argv[1])=="--probe-stt") return probe_stt(argv[2]);
    if (argc == 2 && std::string_view(argv[1]) == "--self-test") {
        NoiseReducer noise; std::array<float,480> silence{};
#ifdef DNMS_WITH_RNNOISE
        if(!noise.process(silence))return 1;
#else
        if(noise.process(silence))return 1;
#endif
        SseParser parser;std::string events;
        auto emit=[&](const std::string& value){events+=value+"|";};
        parser.feed("data: hel",emit);parser.feed("lo\r\n\r\ndata: [DONE]\n\n",emit);
        if(events!="hello|[DONE]|")return 1;
        WorkQueue<int,2> queue;int total=0;
        std::thread worker([&]{while(auto value=queue.pop())total+=*value;});
        bool pushed=queue.push(2)&&queue.push(3);queue.close();worker.join();
        if(!pushed||total!=5||queue.push(4))return 1;
        InterruptGate gate;auto first=gate.begin();
        if(!gate.valid(first))return 1;
        std::thread interrupter([&]{gate.interrupt();});interrupter.join();
        if(gate.valid(first))return 1;
        auto second=gate.begin();if(!gate.valid(second)||gate.valid(first))return 1;
        GroupCall group;
        for(int id=1;id<=24;++id)if(!group.join(id))return 1;
        if(group.join(25)||group.join(1)||!group.request(2)||!group.request(1)||group.request(2))return 1;
        if(group.next()!=2||group.next()||!group.finish(2)||group.next()!=1)return 1;
        group.interrupt();if(group.next()||!group.request(3))return 1;
        group.leave(3);if(group.next())return 1;
        CallSession call;
        if(!call.begin(CallChannel::line)||call.begin(CallChannel::x)||!call.connected()||!call.end()||!call.disconnected())return 1;
        if(!call.begin(CallChannel::x))return 1;
        call.fail();if(!call.reset()||call.state()!=CallState::idle)return 1;
        SpeechEndpoint vad;
        if(vad.update(0.8f)!=SpeechEvent::none || vad.update(0.8f)!=SpeechEvent::none || vad.update(0.8f)!=SpeechEvent::start)return 1;
        for(int i=0;i<11;++i)if(vad.update(0.1f)!=SpeechEvent::none)return 1;
        if(vad.update(0.1f)!=SpeechEvent::end)return 1;
        RingBuffer<2> b; float v = 0;
        if (b.pop(v) || !b.push(1) || !b.push(2) || b.push(3) || !b.pop(v) || v != 1 || !b.push(3) || !b.pop(v) || v != 2 || !b.pop(v) || v != 3 || b.pop(v)) return 1;
        return 0;
    }
    std::cout << "DNMS Voice Agent: foundation only; audio not connected\n";
    return 0;
}
