#pragma once
#include <mutex>
#include <condition_variable>
#include <deque>
#include <optional>
#include <utility>
#include <cstddef>
template<class T,std::size_t Capacity> class WorkQueue {
    static_assert(Capacity>0);
    std::mutex mutex;
    std::condition_variable ready;
    std::deque<T> queue;
    bool closed=false;
public:
    bool push(T value){
        {std::lock_guard lock(mutex);if(closed||queue.size()>=Capacity)return false;queue.push_back(std::move(value));}
        ready.notify_one();return true;
    }
    std::optional<T> pop(){
        std::unique_lock lock(mutex);ready.wait(lock,[&]{return closed||!queue.empty();});
        if(queue.empty())return std::nullopt;
        T value=std::move(queue.front());queue.pop_front();return value;
    }
    void close(){
        {std::lock_guard lock(mutex);closed=true;}
        ready.notify_all();
    }
};
