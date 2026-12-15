#pragma once
#include <cmath>
#include <algorithm>
enum class SpeechEvent { none, start, end };
class SpeechEndpoint {
    int voiced=0, silent=0, elapsed=0;
    bool active=false;
public:
    // One call per 32 ms frame. Probability supplied by a future Silero adapter.
    SpeechEvent update(float probability){
        if(!std::isfinite(probability))return SpeechEvent::none;
        if(!active){
            voiced=probability>=0.6f?voiced+1:0;
            if(voiced>=3){active=true;elapsed=0;silent=0;return SpeechEvent::start;}
        }else{
            ++elapsed;
            silent=probability<0.35f?silent+1:0;
            if(silent>=12||elapsed>=937){active=false;voiced=0;return SpeechEvent::end;}
        }
        return SpeechEvent::none;
    }
};
