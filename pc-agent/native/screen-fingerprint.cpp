// Native screen-text fingerprint. UTF-8 bytes are preserved exactly.
#include <iostream>
#include <string>
#include <cstdint>
#include <iomanip>
int main() {
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);
    std::string line;
    while (std::getline(std::cin,line)) {
        std::uint64_t hash=14695981039346656037ULL;
        for (unsigned char c:line) { hash^=c; hash*=1099511628211ULL; }
        std::cout << std::hex << std::setw(16) << std::setfill('0') << hash << '\n' << std::flush;
    }
}
