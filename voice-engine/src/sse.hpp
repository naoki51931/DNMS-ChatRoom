#pragma once
#include <string>
#include <string_view>
#include <stdexcept>
class SseParser {
    std::string line,event;
public:
    template<class Callback> void feed(std::string_view bytes,Callback emit){
        for(char c:bytes){
            if(c!='\n'){if(line.size()>=262144)throw std::length_error("SSE line");line+=c;continue;}
            if(!line.empty()&&line.back()=='\r')line.pop_back();
            if(line.empty()){
                if(!event.empty()){event.pop_back();emit(event);event.clear();}
            }else if(line=="data"||line.starts_with("data:")){
                auto value=line=="data"?std::string_view{}:std::string_view(line).substr(5);
                if(!value.empty()&&value.front()==' ')value.remove_prefix(1);
                if(event.size()+value.size()+1>262144)throw std::length_error("SSE event");
                event.append(value);event+='\n';
            }
            line.clear();
        }
    }
};
