#pragma once
#include <array>
#ifdef DNMS_WITH_RNNOISE
#include <rnnoise.h>
#endif
class NoiseReducer {
#ifdef DNMS_WITH_RNNOISE
    DenoiseState* state=rnnoise_create(nullptr);
#endif
public:
    NoiseReducer()=default;
    NoiseReducer(const NoiseReducer&)=delete;
    NoiseReducer& operator=(const NoiseReducer&)=delete;
    ~NoiseReducer(){
#ifdef DNMS_WITH_RNNOISE
        if(state)rnnoise_destroy(state);
#endif
    }
    // 480 samples at 48 kHz, PCM16 amplitude scale. Not 16 kHz Whisper input.
    bool process(std::array<float,480>& frame){
#ifdef DNMS_WITH_RNNOISE
        if(!state)return false;
        rnnoise_process_frame(state,frame.data(),frame.data());
        return true;
#else
        (void)frame;return false;
#endif
    }
};
