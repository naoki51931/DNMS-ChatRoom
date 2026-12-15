#pragma once
enum class CallChannel { chatroom, line, x };
enum class CallState { idle, connecting, active, ending, failed };
class CallSession {
    CallState state_=CallState::idle;
    CallChannel channel_=CallChannel::chatroom;
public:
    CallState state() const{return state_;}
    CallChannel channel() const{return channel_;}
    bool begin(CallChannel channel){if(state_!=CallState::idle)return false;channel_=channel;state_=CallState::connecting;return true;}
    bool connected(){if(state_!=CallState::connecting)return false;state_=CallState::active;return true;}
    bool end(){if(state_!=CallState::active&&state_!=CallState::connecting)return false;state_=CallState::ending;return true;}
    bool disconnected(){if(state_!=CallState::ending)return false;state_=CallState::idle;return true;}
    void fail(){if(state_!=CallState::idle)state_=CallState::failed;}
    bool reset(){if(state_!=CallState::failed)return false;state_=CallState::idle;return true;}
};
