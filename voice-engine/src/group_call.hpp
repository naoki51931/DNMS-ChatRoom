#pragma once
#include <deque>
#include <set>
#include <optional>
class GroupCall {
    std::set<int> members;
    std::deque<int> pending;
    std::optional<int> speaking;
public:
    bool join(int id){return id>0&&id<=256&&members.size()<24&&members.insert(id).second;}
    void leave(int id){members.erase(id);std::erase(pending,id);if(speaking==id)speaking.reset();}
    bool request(int id){if(!members.contains(id)||speaking==id)return false;for(int queued:pending)if(queued==id)return false;pending.push_back(id);return true;}
    std::optional<int> next(){if(speaking||pending.empty())return {};speaking=pending.front();pending.pop_front();return speaking;}
    bool finish(int id){if(speaking!=id)return false;speaking.reset();return true;}
    void interrupt(){speaking.reset();pending.clear();}
};
