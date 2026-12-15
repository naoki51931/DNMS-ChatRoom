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
int probe_stt(const char* model);
int transcribe_pcm(const char*,const char*);
int main(int argc, char** argv) {
    if(argc==4 && std::string_view(argv[1])=="--transcribe-pcm") return transcribe_pcm(argv[2],argv[3]);
    if(argc==2 && std::string_view(argv[1])=="--probe-capture") return probe_capture();
    if(argc==3 && std::string_view(argv[1])=="--probe-stt") return probe_stt(argv[2]);
    if (argc == 2 && std::string_view(argv[1]) == "--self-test") {
        RingBuffer<2> b; float v = 0;
        if (b.pop(v) || !b.push(1) || !b.push(2) || b.push(3) || !b.pop(v) || v != 1 || !b.push(3) || !b.pop(v) || v != 2 || !b.pop(v) || v != 3 || b.pop(v)) return 1;
        return 0;
    }
    std::cout << "DNMS Voice Agent: foundation only; audio not connected\n";
    return 0;
}
