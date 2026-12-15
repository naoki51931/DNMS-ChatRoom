#pragma once
#include <atomic>
#include <cstdint>
class InterruptGate {
    std::atomic<std::uint64_t> generation{0};
public:
    using Ticket=std::uint64_t;
    Ticket begin() noexcept {return generation.fetch_add(1)+1;}
    void interrupt() noexcept {generation.fetch_add(1);}
    bool valid(Ticket ticket) const noexcept {return generation.load()==ticket;}
};
